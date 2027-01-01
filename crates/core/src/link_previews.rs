//! Link previews: from the homeserver (`/preview_url`) and bundled into messages (MSC4095).

use std::time::Duration;

use matrix_sdk::{
    media::{MediaFormat, MediaRequestParameters, MediaThumbnailSettings},
    ruma::{
        api::client::authenticated_media::get_media_preview, events::room::MediaSource,
        media::Method, OwnedMxcUri, UInt,
    },
    Client, Room,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use url::Url;

use crate::{Error, Result, UrlPreview};

const PREVIEWS_KEY: &str = "m.url_previews";
const UNSTABLE_PREVIEWS_KEY: &str = "com.beeper.linkpreviews";
const ENCRYPTED_IMAGE_KEY: &str = "matrix:image:encrypted";
const UNSTABLE_ENCRYPTED_IMAGE_KEYS: [&str; 2] =
    ["beeper:image:encryption", "matrix:image:encryption"];
const BUNDLE_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024;

/// What a text message says about previews of its links (MSC4095)
#[derive(Clone, Debug, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum LinkPreviewChoice {
    /// Attach the homeserver's preview of `url`; sent without one if it can't be made
    Attach { url: String },
    /// The sender removed the preview: nobody should preview the message's links
    Hide,
}

/// In the EU, YouTube Music sends homeservers to a cookie page; the same video on YouTube doesn't
fn previewable_url(url: &str) -> String {
    let Ok(mut parsed) = Url::parse(url) else {
        return url.to_owned();
    };
    if parsed.host_str() != Some("music.youtube.com")
        || parsed.path() != "/watch"
        || parsed.set_host(Some("www.youtube.com")).is_err()
    {
        return url.to_owned();
    }
    parsed.into()
}

/// YouTube's cookie page instead of the linked one. Only real pages have a site name.
fn is_youtube_consent(url: &str, og: &Value) -> bool {
    let on_youtube = Url::parse(url).is_ok_and(|u| {
        u.host_str()
            .is_some_and(|h| h == "youtu.be" || h == "youtube.com" || h.ends_with(".youtube.com"))
    });
    on_youtube
        && text(og, "og:site_name").is_none()
        && text(og, "og:title").is_some_and(|t| t.starts_with("Before you continue"))
}

async fn open_graph(client: &Client, url: &str) -> Result<Option<Value>> {
    let response = client
        .send(get_media_preview::v1::Request::new(previewable_url(url)))
        .await?;
    let Some(data) = response.data else {
        return Ok(None);
    };
    let og = serde_json::from_str(data.get()).map_err(|e| Error::Sdk(e.to_string()))?;
    Ok(Some(og).filter(|og| !is_youtube_consent(url, og)))
}

fn text(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

fn has_content(preview: &UrlPreview) -> bool {
    preview.title.is_some() || preview.description.is_some() || preview.image_source.is_some()
}

fn preview_of(url: &str, og: &Value) -> UrlPreview {
    let image_url = text(og, "og:image").filter(|u| u.starts_with("mxc://"));
    UrlPreview {
        url: url.to_owned(),
        title: text(og, "og:title"),
        description: text(og, "og:description"),
        site_name: text(og, "og:site_name"),
        image_source: image_url.as_ref().map(|mxc| json!({ "url": mxc })),
        image_url,
        image_width: og.get("og:image:width").and_then(Value::as_u64),
        image_height: og.get("og:image:height").and_then(Value::as_u64),
    }
}

/// The homeserver's preview of `url`, if it can make one.
pub(crate) async fn fetch(client: &Client, url: &str) -> Result<Option<UrlPreview>> {
    Ok(open_graph(client, url)
        .await?
        .map(|og| preview_of(url, &og))
        .filter(has_content))
}

fn previews_in(content: &Value) -> Option<&Vec<Value>> {
    content
        .get(PREVIEWS_KEY)
        .or_else(|| content.get(UNSTABLE_PREVIEWS_KEY))
        .and_then(Value::as_array)
}

fn bundled_preview(entry: &Value, body: &str) -> Option<UrlPreview> {
    let matched = text(entry, "matrix:matched_url").or_else(|| text(entry, "matched_url"))?;
    if !body.contains(&matched) {
        return None;
    }
    let encrypted = std::iter::once(ENCRYPTED_IMAGE_KEY)
        .chain(UNSTABLE_ENCRYPTED_IMAGE_KEYS)
        .find_map(|key| entry.get(key).filter(|file| file.is_object()));
    let image_url = text(entry, "og:image")
        .or_else(|| text(entry, "og:image:url"))
        .filter(|u| u.starts_with("mxc://"));
    let image_source = match encrypted {
        Some(file) => Some(json!({ "file": file })),
        None => image_url.as_ref().map(|mxc| json!({ "url": mxc })),
    };
    Some(UrlPreview {
        url: matched,
        title: text(entry, "og:title"),
        description: text(entry, "og:description"),
        site_name: text(entry, "og:site_name"),
        image_url: if encrypted.is_some() { None } else { image_url },
        image_source,
        image_width: entry.get("og:image:width").and_then(Value::as_u64),
        image_height: entry.get("og:image:height").and_then(Value::as_u64),
    })
}

/// The previews a message carries, for the links still in `body`. `None` when it carries none
/// (fall back to the homeserver where that's allowed), empty when the sender hid them. An entry
/// with only its URL asks the reader to make the preview themselves. Edits without previews
/// keep the original's.
pub(crate) fn bundled(
    latest: Option<&Value>,
    original: Option<&Value>,
    body: &str,
) -> Option<Vec<UrlPreview>> {
    fn content_of(raw: Option<&Value>) -> Option<&Value> {
        raw.and_then(|r| r.get("content"))
    }
    let edited = content_of(latest)
        .and_then(|c| c.get("m.new_content"))
        .and_then(previews_in);
    let entries = edited.or_else(|| content_of(original).and_then(previews_in))?;
    Some(
        entries
            .iter()
            .filter_map(|entry| bundled_preview(entry, body))
            .collect(),
    )
}

async fn image_entry(room: &Room, mxc: &str, encrypted: bool) -> Option<Map<String, Value>> {
    let client = room.client();
    let request = MediaRequestParameters {
        source: MediaSource::Plain(OwnedMxcUri::from(mxc)),
        format: MediaFormat::Thumbnail(MediaThumbnailSettings::with_method(
            Method::Scale,
            UInt::from(800u32),
            UInt::from(600u32),
        )),
    };
    let bytes = client
        .media()
        .get_media_content(&request, true)
        .await
        .ok()?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return None;
    }
    let format = image::guess_format(&bytes).ok()?;
    let mimetype = format.to_mime_type();
    let (width, height) = image::ImageReader::with_format(std::io::Cursor::new(&bytes), format)
        .into_dimensions()
        .ok()?;
    let mut entry = Map::new();
    entry.insert("og:image:type".into(), json!(mimetype));
    entry.insert("og:image:width".into(), json!(width));
    entry.insert("og:image:height".into(), json!(height));
    entry.insert("matrix:image:size".into(), json!(bytes.len()));
    // The preview's own mxc is the homeserver's cache entry and may expire, so it's uploaded again
    if encrypted {
        let mut reader = std::io::Cursor::new(bytes);
        let file = client.upload_encrypted_file(&mut reader).await.ok()?;
        entry.insert(ENCRYPTED_IMAGE_KEY.into(), serde_json::to_value(file).ok()?);
    } else {
        let mime: mime::Mime = mimetype.parse().ok()?;
        let response = client.media().upload(&mime, bytes, None).await.ok()?;
        entry.insert("og:image".into(), json!(response.content_uri));
    }
    Some(entry)
}

async fn bundle_entry(room: &Room, url: &str) -> Option<Value> {
    let og = open_graph(&room.client(), url).await.ok()??;
    let preview = preview_of(url, &og);
    if !has_content(&preview) {
        return None;
    }
    let mut entry = Map::new();
    entry.insert("matrix:matched_url".into(), json!(url));
    for key in ["og:url", "og:title", "og:description", "og:site_name"] {
        if let Some(value) = text(&og, key) {
            entry.insert(key.into(), json!(value));
        }
    }
    if let Some(mxc) = &preview.image_url {
        let encrypted = room
            .latest_encryption_state()
            .await
            .is_ok_and(|state| state.is_encrypted());
        if let Some(image) = image_entry(room, mxc, encrypted).await {
            entry.extend(image);
        }
    }
    Some(Value::Object(entry))
}

/// The fields to add to a message's content for `choice`; `None` when there's nothing to add.
pub(crate) async fn content_for(
    room: &Room,
    choice: LinkPreviewChoice,
) -> Option<Map<String, Value>> {
    let previews = match choice {
        LinkPreviewChoice::Hide => vec![],
        LinkPreviewChoice::Attach { url } => {
            let entry = matrix_sdk::timeout::timeout(bundle_entry(room, &url), BUNDLE_TIMEOUT)
                .await
                .ok()
                .flatten()?;
            vec![entry]
        }
    };
    let mut fields = Map::new();
    fields.insert(PREVIEWS_KEY.into(), Value::Array(previews));
    Some(fields)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(content: Value) -> Value {
        json!({ "content": content })
    }

    #[test]
    fn reads_stable_and_unstable_previews() {
        let stable = event(json!({
            "body": "look https://example.org",
            "m.url_previews": [{
                "matrix:matched_url": "https://example.org",
                "og:title": "Example",
                "og:image": "mxc://server/abc",
                "og:image:width": 800,
            }],
        }));
        let previews = bundled(None, Some(&stable), "look https://example.org").unwrap();
        assert_eq!(previews.len(), 1);
        assert_eq!(previews[0].title.as_deref(), Some("Example"));
        assert_eq!(
            previews[0].image_source,
            Some(json!({ "url": "mxc://server/abc" }))
        );
        assert_eq!(previews[0].image_width, Some(800));

        let unstable = event(json!({
            "com.beeper.linkpreviews": [{
                "matched_url": "https://example.org",
                "og:title": "Example",
                "beeper:image:encryption": { "url": "mxc://server/enc" },
            }],
        }));
        let previews = bundled(None, Some(&unstable), "https://example.org").unwrap();
        assert_eq!(
            previews[0].image_source,
            Some(json!({ "file": { "url": "mxc://server/enc" } }))
        );
        assert_eq!(previews[0].image_url, None);
    }

    #[test]
    fn youtube_music_videos_are_previewed_from_youtube() {
        assert_eq!(
            previewable_url("https://music.youtube.com/watch?v=jNQXAC9IVRw&si=abc"),
            "https://www.youtube.com/watch?v=jNQXAC9IVRw&si=abc"
        );
        for url in [
            "https://www.youtube.com/watch?v=jNQXAC9IVRw",
            "https://m.youtube.com/watch?v=jNQXAC9IVRw",
            "https://youtu.be/jNQXAC9IVRw",
            "https://www.youtube.com/shorts/jNQXAC9IVRw",
            "https://music.youtube.com/playlist?list=abc",
            "https://music.youtube.com.example.org/watch?v=jNQXAC9IVRw",
            "https://example.org",
            "not a url",
        ] {
            assert_eq!(previewable_url(url), url);
        }
    }

    #[test]
    fn youtube_cookie_pages_are_no_preview() {
        let consent = json!({
            "og:title": "Before you continue",
            "og:description": "Sign in\n\nA Google company",
            "og:image": "mxc://server/logo",
            "og:image:width": 118,
        });
        assert!(is_youtube_consent(
            "https://music.youtube.com/playlist?list=abc",
            &consent
        ));
        assert!(!is_youtube_consent("https://example.org", &consent));
        let video = json!({ "og:title": "Before you continue", "og:site_name": "YouTube" });
        assert!(!is_youtube_consent("https://youtu.be/jNQXAC9IVRw", &video));
    }

    #[test]
    fn hidden_missing_and_stale_previews() {
        let hidden = event(json!({ "m.url_previews": [] }));
        assert_eq!(
            bundled(None, Some(&hidden), "https://a.org").map(|p| p.len()),
            Some(0)
        );
        assert!(bundled(None, Some(&event(json!({}))), "https://a.org").is_none());
        let other = event(json!({
            "m.url_previews": [{ "matrix:matched_url": "https://b.org", "og:title": "B" }],
        }));
        assert_eq!(
            bundled(None, Some(&other), "https://a.org").map(|p| p.len()),
            Some(0)
        );
    }

    #[test]
    fn edits_keep_the_original_previews_unless_they_carry_their_own() {
        let original = event(json!({
            "m.url_previews": [{ "matrix:matched_url": "https://a.org", "og:title": "A" }],
        }));
        let plain_edit = event(json!({ "m.new_content": { "body": "https://a.org !" } }));
        let kept = bundled(Some(&plain_edit), Some(&original), "https://a.org !").unwrap();
        assert_eq!(kept[0].title.as_deref(), Some("A"));
        let hiding_edit = event(json!({ "m.new_content": { "m.url_previews": [] } }));
        assert_eq!(
            bundled(Some(&hiding_edit), Some(&original), "https://a.org").map(|p| p.len()),
            Some(0)
        );
    }
}
