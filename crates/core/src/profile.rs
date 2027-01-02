use std::future::Future;

use futures_util::{future::abortable, stream, StreamExt};
use matrix_sdk::ruma::{
    events::room::member::MembershipState, presence::PresenceState, Int,
    MilliSecondsSinceUnixEpoch, OwnedMxcUri,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use unicode_segmentation::UnicodeSegmentation;

use crate::{rooms::parse_user_id, Error, Result, WizardClient};

const NICKNAME_SYNC_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

/// The custom status, shared with other clients (MSC4426)
pub const STATUS_FIELD: &str = "org.matrix.msc4426.status";
/// Where WizardChat kept the status before; still read, and removed on the next change
const LEGACY_STATUS_FIELD: &str = "org.wizardchat.status";
const STATUS_EXPIRES_KEY: &str = "org.wizardchat.expires_at";
const STATUS_NO_EMOJI_KEY: &str = "org.wizardchat.no_emoji";
/// Other clients ignore a status without an emoji
const DEFAULT_STATUS_EMOJI: &str = "💬";
pub const MAX_STATUS_LENGTH: usize = 128;
const MAX_STATUS_TEXT_BYTES: usize = 256;
const MAX_STATUS_EMOJI_BYTES: usize = 32;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct CustomStatus {
    pub text: String,
    /// Milliseconds since the Unix epoch; `None` keeps it until cleared
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub expires_at: Option<u64>,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum Presence {
    Online,
    Unavailable,
    Offline,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PresenceInfo {
    pub state: Presence,
    pub currently_active: bool,
    pub last_active_ago_ms: Option<u64>,
    pub status_msg: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub user_id: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
    pub custom_status: Option<CustomStatus>,
    /// `None` when the server doesn't share presence
    pub presence: Option<PresenceInfo>,
    pub is_ignored: bool,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MutualRoom {
    pub room_id: String,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
    pub is_space: bool,
    pub is_direct: bool,
}

const MUTUAL_ROOM_MEMBER_FETCH_LIMIT: u64 = 1000;

fn now_ms() -> u64 {
    u64::from(MilliSecondsSinceUnixEpoch::now().0)
}

fn first_emoji(text: &str) -> Option<&str> {
    text.graphemes(true)
        .next()
        .filter(|first| emojis::get(first).is_some())
}

fn status_value(text: &str, expires_at: Option<u64>) -> Value {
    // Text equal to the emoji means a lone emoji, so the same one twice stays in the text
    let emoji = first_emoji(text).filter(|emoji| {
        emoji.len() <= MAX_STATUS_EMOJI_BYTES && text[emoji.len()..].trim() != *emoji
    });
    let rest = emoji.map_or(text, |emoji| text[emoji.len()..].trim_start());
    let end = rest
        .grapheme_indices(true)
        .map(|(at, grapheme)| at + grapheme.len())
        .take_while(|end| *end <= MAX_STATUS_TEXT_BYTES)
        .last()
        .unwrap_or(0);
    let mut value = json!({
        // Other clients ignore a status without text too, so a lone emoji goes in both
        "text": if end == 0 { emoji.unwrap_or_default() } else { &rest[..end] },
        "emoji": emoji.unwrap_or(DEFAULT_STATUS_EMOJI),
    });
    if emoji.is_none() {
        value[STATUS_NO_EMOJI_KEY] = json!(true);
    }
    if let Some(at) = expires_at {
        value[STATUS_EXPIRES_KEY] = json!(at);
    }
    value
}

fn status_text(value: &Value) -> Option<String> {
    let text = value.get("text")?.as_str()?.trim();
    let emoji = value
        .get("emoji")
        .and_then(Value::as_str)
        .and_then(first_emoji)
        .filter(|_| value.get(STATUS_NO_EMOJI_KEY).and_then(Value::as_bool) != Some(true));
    Some(match emoji {
        Some(emoji) if text.is_empty() || text == emoji => emoji.to_owned(),
        Some(emoji) => format!("{emoji} {text}"),
        None => text.to_owned(),
    })
}

/// The status in a profile, dropping empty and expired ones
fn parse_status<'a>(field: impl Fn(&str) -> Option<&'a Value>) -> Option<CustomStatus> {
    let shared = field(STATUS_FIELD).filter(|value| value.is_object());
    let (value, expires_key) = match shared {
        Some(value) => (value, STATUS_EXPIRES_KEY),
        None => (field(LEGACY_STATUS_FIELD)?, "expires_at"),
    };
    let text = status_text(value).filter(|text| !text.is_empty())?;
    let expires_at = value.get(expires_key).and_then(Value::as_u64);
    if expires_at.is_some_and(|at| at <= now_ms()) {
        return None;
    }
    Some(CustomStatus {
        text: text.chars().take(MAX_STATUS_LENGTH).collect(),
        expires_at,
    })
}

fn presence_of(state: &PresenceState) -> Presence {
    match state {
        PresenceState::Online => Presence::Online,
        PresenceState::Unavailable => Presence::Unavailable,
        _ => Presence::Offline,
    }
}

impl WizardClient {
    pub async fn presence(&self, user_id: &str) -> Option<PresenceInfo> {
        let user_id = parse_user_id(user_id).ok()?.to_owned();
        let response = self.sdk().fetch_presence(&user_id).await.ok()?;
        Some(PresenceInfo {
            state: presence_of(&response.presence),
            currently_active: response.currently_active.unwrap_or(false),
            last_active_ago_ms: response.last_active_ago.map(|d| d.as_millis() as u64),
            status_msg: response.status_msg.filter(|m| !m.is_empty()),
        })
    }

    /// Someone's profile, custom status and presence, fetched from their server.
    pub async fn user_profile(&self, user_id: &str) -> Result<UserProfile> {
        let id = parse_user_id(user_id)?.to_owned();
        let profile = self.sdk().account().fetch_user_profile_of(&id).await?.data;
        let is_ignored = self.sdk().is_user_ignored(&id).await;
        Ok(UserProfile {
            user_id: id.to_string(),
            display_name: profile
                .get("displayname")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            avatar_url: profile
                .get("avatar_url")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
            custom_status: parse_status(|field| profile.get(field)),
            presence: self.presence(user_id).await,
            is_ignored,
        })
    }

    pub async fn shares_room_with(&self, user_id: &str) -> Result<Option<bool>> {
        let id = parse_user_id(user_id)?.to_owned();
        match self.sdk().get_mutual_rooms(&id, None).await {
            Ok(response) => return Ok(Some(!response.joined.is_empty())),
            Err(e) => tracing::info!("Server can't list mutual rooms, checking locally: {e}"),
        }
        let mut complete = true;
        for room in self.sdk().joined_rooms() {
            let member = if room.joined_members_count() <= MUTUAL_ROOM_MEMBER_FETCH_LIMIT {
                room.get_member(&id).await
            } else {
                room.get_member_no_sync(&id).await
            };
            match member {
                Ok(Some(m)) if *m.membership() == MembershipState::Join => return Ok(Some(true)),
                Ok(_) => complete &= room.are_members_synced(),
                Err(_) => complete = false,
            }
        }
        Ok(complete.then_some(false))
    }

    pub async fn mutual_rooms(&self, user_id: &str) -> Result<Vec<MutualRoom>> {
        let id = parse_user_id(user_id)?.to_owned();
        if self.user_id().as_deref() == Some(id.as_str()) {
            return Ok(Vec::new());
        }
        let mut rooms: Vec<MutualRoom> = stream::iter(self.sdk().joined_rooms())
            .map(|room| {
                let id = id.clone();
                async move {
                    if room.is_tombstoned() {
                        return None;
                    }
                    let is_direct = room.is_direct().await.unwrap_or(false);
                    let member = if room.joined_members_count() <= MUTUAL_ROOM_MEMBER_FETCH_LIMIT {
                        room.get_member(&id).await
                    } else {
                        room.get_member_no_sync(&id).await
                    };
                    let member = member.ok().flatten()?;
                    (*member.membership() == MembershipState::Join).then(|| MutualRoom {
                        room_id: room.room_id().to_string(),
                        name: crate::rooms::room_name(&room),
                        avatar_url: room
                            .avatar_url()
                            .or_else(|| {
                                is_direct
                                    .then(|| member.avatar_url().map(ToOwned::to_owned))
                                    .flatten()
                            })
                            .map(|url| url.to_string()),
                        is_space: room.is_space(),
                        is_direct,
                    })
                }
            })
            .buffer_unordered(8)
            .filter_map(|room| async move { room })
            .collect()
            .await;
        let group = |r: &MutualRoom| {
            if r.is_space {
                0
            } else if r.is_direct {
                2
            } else {
                1
            }
        };
        let name = |r: &MutualRoom| r.name.clone().unwrap_or_default().to_lowercase();
        rooms.sort_by(|a, b| group(a).cmp(&group(b)).then_with(|| name(a).cmp(&name(b))));
        Ok(rooms)
    }

    pub async fn own_profile(&self) -> Result<UserProfile> {
        let user_id = self.user_id().ok_or(Error::NotSignedIn)?;
        self.user_profile(&user_id).await
    }

    pub async fn set_display_name(&self, name: &str) -> Result<()> {
        let name = name.trim();
        Ok(self
            .sdk()
            .account()
            .set_display_name(Some(name).filter(|n| !n.is_empty()))
            .await?)
    }

    /// Someone's custom status from their profile; `None` when unset or expired
    pub async fn custom_status(&self, user_id: &str) -> Result<Option<CustomStatus>> {
        let id = parse_user_id(user_id)?.to_owned();
        let profile = self.sdk().account().fetch_user_profile_of(&id).await?.data;
        Ok(parse_status(|field| profile.get(field)))
    }

    /// Our display name in one room, when it differs from the global one
    pub async fn room_nickname(&self, room_id: &str) -> Result<Option<String>> {
        let room = self.room(room_id)?;
        let Some(member) = room.get_member_no_sync(room.own_user_id()).await? else {
            return Ok(None);
        };
        let Some(name) = member.display_name().map(str::to_owned) else {
            return Ok(None);
        };
        let global = self.sdk().account().get_display_name().await.ok().flatten();
        Ok((global.as_deref() != Some(name.as_str())).then_some(name))
    }

    /// Sets our display name in one room; an empty name goes back to the global one
    pub async fn set_room_nickname(&self, room_id: &str, name: &str) -> Result<()> {
        let room = self.room(room_id)?;
        let name = match name.trim() {
            "" => self.sdk().account().get_display_name().await?,
            name => Some(name.to_owned()),
        };
        room.set_own_member_display_name(name.clone()).await?;
        let client = self.sdk();
        let synced = async {
            loop {
                let member = room
                    .get_member_no_sync(room.own_user_id())
                    .await
                    .ok()
                    .flatten();
                if member.and_then(|m| m.display_name().map(str::to_owned)) == name {
                    break;
                }
                client.wait_for_sync().await;
            }
        };
        let _ = matrix_sdk::timeout::timeout(synced, NICKNAME_SYNC_WAIT).await;
        Ok(())
    }

    /// Sets our display name in a space and every joined room in it; resolves to how many
    /// rooms couldn't be changed
    pub async fn set_space_nickname(&self, space_id: &str, name: &str) -> Result<u32> {
        self.set_room_nickname(space_id, name).await?;
        let mut failed = 0;
        for child in self.space_children(space_id).await? {
            if child.joined && self.set_room_nickname(&child.id, name).await.is_err() {
                failed += 1;
            }
        }
        Ok(failed)
    }

    /// Uploads a new avatar and sets it; resolves to its `mxc://` URI.
    pub async fn set_avatar(&self, bytes: Vec<u8>, mimetype: &str) -> Result<String> {
        let mimetype: mime::Mime = mimetype.parse().unwrap_or(mime::IMAGE_PNG);
        let uri: OwnedMxcUri = self.sdk().account().upload_avatar(&mimetype, bytes).await?;
        Ok(uri.to_string())
    }

    pub async fn remove_avatar(&self) -> Result<()> {
        Ok(self.sdk().account().set_avatar_url(None).await?)
    }

    /// Stores the custom status in the profile; an empty text removes it.
    pub async fn store_custom_status(&self, text: &str, expires_at: Option<u64>) -> Result<()> {
        let text: String = text.trim().chars().take(MAX_STATUS_LENGTH).collect();
        let stored = if text.is_empty() {
            self.delete_profile_field(STATUS_FIELD).await
        } else {
            self.set_profile_field(STATUS_FIELD, status_value(&text, expires_at))
                .await
        };
        if stored.is_ok() {
            let _ = self.delete_profile_field(LEGACY_STATUS_FIELD).await;
        }
        stored
    }

    /// Sets the custom status, also as presence message for clients without profile fields.
    pub async fn set_custom_status(
        &self,
        text: &str,
        expires_at: Option<u64>,
        presence: Presence,
    ) -> Result<()> {
        let text: String = text.trim().chars().take(MAX_STATUS_LENGTH).collect();
        let stored = self.store_custom_status(&text, expires_at).await;
        // Servers limit presence to one update in several seconds, too long to wait for
        let update = self.presence_update(presence, Some(text).filter(|t| !t.is_empty()));
        matrix_sdk::executor::spawn(async move {
            if let Err(e) = update.await {
                tracing::warn!("Couldn't send the custom status with the presence: {e}");
            }
        });
        stored
    }

    pub async fn clear_custom_status(&self, presence: Presence) -> Result<()> {
        self.set_custom_status("", None, presence).await
    }

    pub async fn set_presence(&self, presence: Presence, status_msg: Option<&str>) -> Result<()> {
        self.presence_update(presence, status_msg.map(ToOwned::to_owned))
            .await
    }

    /// Replaces an update still waiting for the server's rate limit, so an older one can't win
    fn presence_update(
        &self,
        presence: Presence,
        status_msg: Option<String>,
    ) -> impl Future<Output = Result<()>> + 'static {
        let state = match presence {
            Presence::Online => PresenceState::Online,
            Presence::Unavailable => PresenceState::Unavailable,
            Presence::Offline => PresenceState::Offline,
        };
        let client = self.sdk().clone();
        let (update, handle) =
            abortable(async move { client.set_presence(state, status_msg, true).await });
        if let Some(waiting) = self.presence_update.lock().unwrap().replace(handle) {
            waiting.abort();
        }
        async move {
            match update.await {
                Ok(sent) => Ok(sent?),
                Err(_) => Ok(()),
            }
        }
    }

    /// Whether the server shares presence: going online must show up when read back.
    pub async fn presence_supported(&self) -> bool {
        let Some(user_id) = self.user_id() else {
            return false;
        };
        // Fails soon after an earlier start, as servers limit how often it can be set
        let _ = self
            .sdk()
            .set_presence(PresenceState::Online, None, true)
            .await;
        self.presence(&user_id)
            .await
            .is_some_and(|p| p.state == Presence::Online)
    }

    pub async fn ignore_user(&self, user_id: &str) -> Result<()> {
        let user_id = parse_user_id(user_id)?;
        self.sdk().account().ignore_user(user_id).await?;
        for room in self.sdk().invited_rooms() {
            let Ok(invite) = room.invite_details().await else {
                continue;
            };
            if invite.inviter_id != user_id {
                continue;
            }
            if let Err(e) = room.leave().await {
                tracing::warn!("Couldn't decline an invite from an ignored user: {e}");
            }
        }
        Ok(())
    }

    pub async fn unignore_user(&self, user_id: &str) -> Result<()> {
        Ok(self
            .sdk()
            .account()
            .unignore_user(parse_user_id(user_id)?)
            .await?)
    }

    /// Changes someone's power level in a room (0 member, 50 moderator, 100 admin).
    pub async fn set_power_level(&self, room_id: &str, user_id: &str, level: i64) -> Result<()> {
        let user = parse_user_id(user_id)?.to_owned();
        let level =
            Int::new(level).ok_or_else(|| Error::InvalidId("power level out of range".into()))?;
        self.room(room_id)?
            .update_power_levels(vec![(&user, level)])
            .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(field: &str, value: Value) -> Option<CustomStatus> {
        parse_status(|name| (name == field).then_some(&value))
    }

    #[test]
    fn legacy_status_is_still_read() {
        let legacy = |value| parse(LEGACY_STATUS_FIELD, value);
        assert_eq!(legacy(json!({ "text": "  " })), None);
        assert_eq!(legacy(json!({ "text": "hi", "expires_at": 1 })), None);
        let future = now_ms() + 60_000;
        assert_eq!(
            legacy(json!({ "text": " 🍕 lunch ", "expires_at": future })),
            Some(CustomStatus {
                text: "🍕 lunch".into(),
                expires_at: Some(future)
            })
        );
        let long = legacy(json!({ "text": "x".repeat(400) })).unwrap();
        assert_eq!(long.text.len(), MAX_STATUS_LENGTH);
    }

    #[test]
    fn shared_status_wins_over_the_legacy_one() {
        let shared = json!({ "text": "new", "emoji": "🌴" });
        let legacy = json!({ "text": "old" });
        let status = parse_status(|name| match name {
            STATUS_FIELD => Some(&shared),
            LEGACY_STATUS_FIELD => Some(&legacy),
            _ => None,
        });
        assert_eq!(status.unwrap().text, "🌴 new");
    }

    #[test]
    fn status_value_always_has_one_emoji_and_text() {
        let future = now_ms() + 60_000;
        assert_eq!(
            status_value("🌴 On holiday", Some(future)),
            json!({ "text": "On holiday", "emoji": "🌴", STATUS_EXPIRES_KEY: future })
        );
        assert_eq!(
            status_value("🌴", None),
            json!({ "text": "🌴", "emoji": "🌴" })
        );
        assert_eq!(
            status_value("Busy", None),
            json!({ "text": "Busy", "emoji": "💬", STATUS_NO_EMOJI_KEY: true })
        );
        assert_eq!(status_value("❤ love", None)["emoji"], "❤");
        assert_eq!(status_value("5 minutes", None)["text"], "5 minutes");
        let long = status_value(&"語".repeat(MAX_STATUS_LENGTH), None);
        assert_eq!(long["text"].as_str().unwrap().len(), 255);
    }

    #[test]
    fn status_reads_back_as_written() {
        for text in [
            "🌴 On holiday",
            "Busy",
            "🌴",
            "💬 chatting",
            "🌴🌴",
            "👨‍👩‍👧‍👦 family",
            "🇩🇪 trip",
            "👩🏻‍❤️‍💋‍👨🏼 date",
            "👩🏻‍❤️‍💋‍👨🏼",
        ] {
            let value = status_value(text, None);
            assert!(value["emoji"].as_str().unwrap().len() <= MAX_STATUS_EMOJI_BYTES);
            assert!(!value["text"].as_str().unwrap().is_empty());
            let read = parse(STATUS_FIELD, value).unwrap().text;
            assert_eq!(read.replace(' ', ""), text.replace(' ', ""));
        }
    }

    #[test]
    fn status_from_other_clients_is_checked() {
        let shared = |value| parse(STATUS_FIELD, value).map(|status| status.text);
        assert_eq!(
            shared(json!({ "text": "hi", "emoji": "" })),
            Some("hi".into())
        );
        assert_eq!(
            shared(json!({ "text": "hi", "emoji": "Bob" })),
            Some("hi".into())
        );
        assert_eq!(
            shared(json!({ "text": "hi", "emoji": "🌴🌵" })),
            Some("🌴 hi".into())
        );
        assert_eq!(shared(json!({ "text": "", "emoji": "" })), None);
        assert_eq!(shared(json!({ "emoji": "🌴" })), None);
        assert_eq!(shared(Value::Null), None);
    }
}
