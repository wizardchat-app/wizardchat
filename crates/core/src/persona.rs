use serde::Serialize;
use serde_json::Value;

pub(crate) const KEYS: [&str; 2] = ["m.per_message_profile", "com.beeper.per_message_profile"];
const MAX_FIELD_BYTES: usize = 255;

/// The name and avatar a single message was sent with (MSC4144), shown instead of the sender's
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PersonaView {
    pub id: Option<String>,
    /// `None`: keep the sender's name
    pub display_name: Option<String>,
    /// `mxc://` avatar; `None`: keep the sender's unless `clearsAvatar`
    pub avatar_url: Option<String>,
    /// Show the placeholder avatar instead of the sender's
    pub clears_avatar: bool,
    /// Messages with the same key from the same sender belong to one group
    pub key: String,
    #[serde(skip)]
    pub(crate) has_fallback: bool,
}

impl PersonaView {
    /// The `name: ` prefix old clients see in the body, when the sender added one
    pub(crate) fn fallback_name(&self) -> Option<&str> {
        self.display_name.as_deref().filter(|_| self.has_fallback)
    }
}

fn field(profile: &Value, key: &str) -> Option<String> {
    profile
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= MAX_FIELD_BYTES && !s.contains('\0'))
        .map(ToOwned::to_owned)
}

/// The per-message profile in a message's content (or an edit's `m.new_content`)
pub(crate) fn persona_in(content: Option<&Value>) -> Option<PersonaView> {
    let content = content?;
    let content = content.get("m.new_content").unwrap_or(content);
    let profile = KEYS
        .iter()
        .find_map(|key| content.get(*key))
        .filter(|p| p.is_object())?;
    let id = field(profile, "id");
    let display_name = field(profile, "displayname");
    let raw_avatar = profile.get("avatar_url").and_then(Value::as_str);
    let avatar_url = raw_avatar
        .filter(|url| url.starts_with("mxc://"))
        .map(ToOwned::to_owned)
        .or_else(|| {
            profile
                .get("avatar_file")
                .filter(|f| f.is_object())
                .and_then(crate::personas::register_encrypted_avatar)
        });
    let clears_avatar = avatar_url.is_none() && raw_avatar.is_some();
    if id.is_none() && display_name.is_none() && avatar_url.is_none() && !clears_avatar {
        return None;
    }
    let key = format!(
        "{}\u{1f}{}",
        id.as_deref()
            .or(display_name.as_deref())
            .unwrap_or_default(),
        avatar_url.as_deref().unwrap_or_default()
    );
    Some(PersonaView {
        has_fallback: profile.get("has_fallback").and_then(Value::as_bool) == Some(true),
        id,
        display_name,
        avatar_url,
        clears_avatar,
        key,
    })
}

/// Notifications name the persona like the timeline does
pub(crate) fn apply_to_notification(
    notification: &mut crate::Notification,
    content: Option<&Value>,
) {
    let Some(persona) = persona_in(content) else {
        return;
    };
    if let Some(name) = persona.display_name {
        notification.sender_name = Some(name);
        notification.persona_id = persona.id;
    }
    if persona.avatar_url.is_some() || persona.clears_avatar {
        notification.sender_avatar_url = persona.avatar_url;
    }
}

pub(crate) fn strip_body_fallback(body: &str, name: Option<&str>) -> String {
    name.and_then(|name| body.strip_prefix(&format!("{name}: ")))
        .unwrap_or(body)
        .to_owned()
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// Drops `<strong data-mx-profile-fallback>name: </strong>`. Sanitised HTML has lost the
/// attribute, so a bare `<strong>name: </strong>` at the start goes too.
pub(crate) fn strip_html_fallback(html: &str, name: Option<&str>) -> String {
    let Some(name) = name else {
        return html.to_owned();
    };
    let label = format!("{}: ", escape_html(name));
    let mut from = 0;
    while let Some(offset) = html[from..].find("<strong") {
        let start = from + offset;
        let Some(tag_len) = html[start..].find('>') else {
            break;
        };
        let tag = &html[start..start + tag_len + 1];
        let marked = tag.contains("data-mx-profile-fallback");
        let leading = html[..start]
            .trim_start()
            .trim_start_matches("<p>")
            .is_empty();
        if marked || (leading && tag == "<strong>") {
            let rest = &html[start + tag.len()..];
            if let Some(after) = rest.strip_prefix(&label) {
                if let Some(close) = after.find('>').filter(|_| after.starts_with("</strong")) {
                    return format!("{}{}", &html[..start], &after[close + 1..]);
                }
            }
        }
        from = start + tag.len();
    }
    html.strip_prefix(&label).unwrap_or(html).to_owned()
}

pub(crate) fn authored_body(event: &Value) -> Option<String> {
    let body = event.pointer("/content/body")?.as_str()?;
    let persona = persona_in(event.get("content"));
    Some(strip_body_fallback(
        body,
        persona.as_ref().and_then(PersonaView::fallback_name),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_both_keys_and_edits() {
        for key in KEYS {
            let content = json!({ "body": "hi", key: { "id": "meow", "displayname": "cat" } });
            let persona = persona_in(Some(&content)).expect("persona");
            assert_eq!(persona.id.as_deref(), Some("meow"));
            assert_eq!(persona.display_name.as_deref(), Some("cat"));
            assert!(!persona.clears_avatar && persona.fallback_name().is_none());
        }
        let edit = json!({ "body": "* hi", "m.new_content": {
            "body": "hi", "com.beeper.per_message_profile": { "id": "dog", "displayname": "Dog" } } });
        assert_eq!(
            persona_in(Some(&edit))
                .and_then(|p| p.display_name)
                .as_deref(),
            Some("Dog")
        );
        assert!(persona_in(Some(&json!({ "body": "hi" }))).is_none());
        assert!(persona_in(Some(&json!({ "m.per_message_profile": "x" }))).is_none());
    }

    #[test]
    fn avatars_follow_the_msc() {
        let avatar =
            |profile: Value| persona_in(Some(&json!({ "m.per_message_profile": profile })));
        let mxc = avatar(json!({ "id": "a", "avatar_url": "mxc://x/y" })).unwrap();
        assert_eq!(mxc.avatar_url.as_deref(), Some("mxc://x/y"));
        assert!(!mxc.clears_avatar);
        assert!(
            avatar(json!({ "id": "a", "avatar_url": "" }))
                .unwrap()
                .clears_avatar
        );
        let file = avatar(json!({ "id": "a", "avatar_file": { "url": "mxc://x/z" } })).unwrap();
        assert_eq!(file.avatar_url.as_deref(), Some("mxc://x/z"));
        assert!(!file.clears_avatar);
        let foreign = avatar(json!({ "id": "a", "avatar_url": "https://x/y.png" })).unwrap();
        assert!(foreign.avatar_url.is_none());
        let kept = avatar(json!({ "id": "a" })).unwrap();
        assert!(kept.avatar_url.is_none() && !kept.clears_avatar);
    }

    #[test]
    fn ignores_names_over_the_limit_or_blank() {
        let long = "x".repeat(256);
        let persona = persona_in(Some(
            &json!({ "m.per_message_profile": { "id": "a", "displayname": long } }),
        ))
        .unwrap();
        assert!(persona.display_name.is_none());
        let blank = persona_in(Some(
            &json!({ "m.per_message_profile": { "id": "a", "displayname": " " } }),
        ))
        .unwrap();
        assert!(blank.display_name.is_none());
    }

    #[test]
    fn strips_fallbacks_only_when_flagged() {
        let content = json!({ "m.per_message_profile": {
            "id": "meow", "displayname": "c<a>t", "has_fallback": true } });
        let persona = persona_in(Some(&content)).unwrap();
        let name = persona.fallback_name();
        assert_eq!(strip_body_fallback("c<a>t: hello", name), "hello");
        assert_eq!(strip_body_fallback("hello", name), "hello");
        assert_eq!(
            strip_html_fallback(
                "<p><strong data-mx-profile-fallback=\"\">c&lt;a&gt;t: </strong>hello</p>",
                name
            ),
            "<p>hello</p>"
        );
        assert_eq!(
            strip_html_fallback("<strong>c&lt;a&gt;t: </strong><strong>bold</strong>", name),
            "<strong>bold</strong>"
        );
        assert_eq!(
            strip_html_fallback("hi <strong>c&lt;a&gt;t: </strong>there", name),
            "hi <strong>c&lt;a&gt;t: </strong>there"
        );
        let unflagged = json!({ "m.per_message_profile": { "id": "meow", "displayname": "cat" } });
        let name = persona_in(Some(&unflagged)).unwrap();
        assert_eq!(
            strip_body_fallback("cat: hello", name.fallback_name()),
            "cat: hello"
        );
    }
}
