//! A room's or space's audit log: moderation, membership and settings changes, newest first,
//! read from the room history with a server-side type filter.

use futures_util::{stream, StreamExt};
use matrix_sdk::ruma::{
    api::{
        client::{filter::RoomEventFilter, message::get_message_events, room::get_room_event},
        Direction,
    },
    OwnedEventId, UInt,
};
use serde::Serialize;
use serde_json::Value;

use crate::{Error, Result, WizardClient};

const AUDIT_TYPES: [&str; 17] = [
    "m.room.create",
    "m.room.member",
    "m.room.power_levels",
    "m.room.name",
    "m.room.topic",
    "m.room.avatar",
    "m.room.canonical_alias",
    "m.room.join_rules",
    "m.room.history_visibility",
    "m.room.guest_access",
    "m.room.encryption",
    "m.room.server_acl",
    "m.room.tombstone",
    "m.room.pinned_events",
    "m.space.child",
    "m.space.parent",
    "m.room.redaction",
];
const PAGE_SIZE: u32 = 200;
const PARALLEL_LOOKUPS: usize = 8;

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum AuditCategory {
    Moderation,
    Members,
    Settings,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AuditLine {
    pub key: String,
    pub target_id: Option<String>,
    pub value: Option<String>,
    pub from_level: Option<i64>,
    pub to_level: Option<i64>,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AuditItem {
    pub id: String,
    pub ts: u64,
    pub category: AuditCategory,
    pub actor_id: String,
    pub lines: Vec<AuditLine>,
    pub reason: Option<String>,
    pub detail: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AuditPerson {
    pub user_id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AuditLogPage {
    pub items: Vec<AuditItem>,
    pub people: Vec<AuditPerson>,
    pub next: Option<String>,
}

fn str_at<'a>(event: &'a Value, pointer: &str) -> Option<&'a str> {
    event.pointer(pointer).and_then(Value::as_str)
}

fn non_empty<'a>(event: &'a Value, pointer: &str) -> Option<&'a str> {
    str_at(event, pointer).filter(|s| !s.is_empty())
}

fn level(value: Option<&Value>, fallback: i64) -> i64 {
    value.and_then(Value::as_i64).unwrap_or(fallback)
}

fn line(key: &str) -> AuditLine {
    AuditLine {
        key: key.to_owned(),
        target_id: None,
        value: None,
        from_level: None,
        to_level: None,
    }
}

fn targeted(key: &str, target: &str) -> AuditLine {
    AuditLine {
        target_id: Some(target.to_owned()),
        ..line(key)
    }
}

fn valued(key: &str, value: &str) -> AuditLine {
    AuditLine {
        value: Some(value.to_owned()),
        ..line(key)
    }
}

fn membership_line(
    sender: &str,
    target: &str,
    now: &str,
    before: Option<&str>,
) -> Option<(AuditCategory, AuditLine)> {
    use AuditCategory::{Members, Moderation};
    Some(match (now, before) {
        ("join", _) => (Members, line("joined")),
        ("knock", _) => (Members, line("knocked")),
        ("invite", Some("knock")) => (Moderation, targeted("knockAccepted", target)),
        ("invite", _) => (Members, targeted("invited", target)),
        ("ban", _) => (Moderation, targeted("banned", target)),
        ("leave", Some("invite")) if sender == target => (Members, line("declined")),
        ("leave", Some("knock")) if sender == target => (Members, line("knockWithdrawn")),
        ("leave", _) if sender == target => (Members, line("left")),
        ("leave", Some("ban")) => (Moderation, targeted("unbanned", target)),
        ("leave", Some("invite")) => (Moderation, targeted("inviteWithdrawn", target)),
        ("leave", Some("knock")) => (Moderation, targeted("knockDenied", target)),
        ("leave", _) => (Moderation, targeted("kicked", target)),
        _ => return None,
    })
}

fn power_level_lines(content: &Value, prev: &Value) -> Vec<AuditLine> {
    let empty = serde_json::Map::new();
    let users = content
        .get("users")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let prev_users = prev
        .get("users")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let fallback = level(content.get("users_default"), 0);
    let prev_fallback = level(prev.get("users_default"), 0);
    let mut ids: Vec<&String> = users.keys().chain(prev_users.keys()).collect();
    ids.sort();
    ids.dedup();
    let mut lines: Vec<AuditLine> = ids
        .into_iter()
        .filter_map(|user_id| {
            let now = level(users.get(user_id), fallback);
            let before = level(prev_users.get(user_id), prev_fallback);
            (now != before).then(|| AuditLine {
                from_level: Some(before),
                to_level: Some(now),
                ..targeted("roleChanged", user_id)
            })
        })
        .collect();
    let without_users = |value: &Value| {
        let mut map = value.as_object().cloned().unwrap_or_default();
        map.remove("users");
        map
    };
    if without_users(content) != without_users(prev) {
        lines.push(line("permissionsChanged"));
    }
    lines
}

fn pinned_line(content: &Value, prev: &Value) -> Option<AuditLine> {
    let count = |value: &Value| {
        value
            .get("pinned")
            .and_then(Value::as_array)
            .map_or(0, Vec::len)
    };
    match count(content).cmp(&count(prev)) {
        std::cmp::Ordering::Greater => Some(line("pinned")),
        std::cmp::Ordering::Less => Some(line("unpinned")),
        std::cmp::Ordering::Equal => None,
    }
}

pub(crate) fn describe(
    event: &Value,
    redacted_sender: Option<&str>,
    is_space: bool,
) -> Option<AuditItem> {
    let kind = non_empty(event, "/type")?;
    let id = non_empty(event, "/event_id")?.to_owned();
    let actor_id = non_empty(event, "/sender")?.to_owned();
    let null = Value::Null;
    let content = event.get("content").unwrap_or(&null);
    let prev = event.pointer("/unsigned/prev_content").unwrap_or(&null);
    let state_key = str_at(event, "/state_key").unwrap_or_default();
    let ts = event
        .get("origin_server_ts")
        .and_then(Value::as_u64)
        .unwrap_or_default();
    let item = |category, lines: Vec<AuditLine>, reason: Option<&str>, detail: Option<&str>| {
        (!lines.is_empty()).then(|| AuditItem {
            id: id.clone(),
            ts,
            category,
            actor_id: actor_id.clone(),
            lines,
            reason: reason.map(ToOwned::to_owned),
            detail: detail.map(ToOwned::to_owned),
        })
    };
    let settings = |lines: Vec<AuditLine>| item(AuditCategory::Settings, lines, None, None);
    let added = |present: bool, added: &str, removed: &str| {
        settings(vec![valued(
            if present { added } else { removed },
            state_key,
        )])
    };

    match kind {
        "m.room.create" => settings(vec![line(if is_space {
            "createdSpace"
        } else {
            "createdRoom"
        })]),
        "m.room.member" => {
            let now = non_empty(content, "/membership")?;
            if state_key.is_empty() {
                return None;
            }
            let before = non_empty(prev, "/membership");
            let (category, line) = membership_line(&actor_id, state_key, now, before)?;
            item(category, vec![line], non_empty(content, "/reason"), None)
        }
        "m.room.power_levels" => settings(power_level_lines(content, prev)),
        "m.room.name" => settings(vec![match non_empty(content, "/name") {
            Some(name) => valued("renamed", name),
            None => line("nameRemoved"),
        }]),
        "m.room.topic" => {
            let topic = non_empty(content, "/topic");
            let key = if topic.is_some() {
                "topicChanged"
            } else {
                "topicRemoved"
            };
            item(AuditCategory::Settings, vec![line(key)], None, topic)
        }
        "m.room.avatar" => settings(vec![line(if non_empty(content, "/url").is_some() {
            "avatarChanged"
        } else {
            "avatarRemoved"
        })]),
        "m.room.canonical_alias" => {
            let alias = non_empty(content, "/alias");
            settings(vec![if alias == non_empty(prev, "/alias") {
                line("addressesChanged")
            } else {
                match alias {
                    Some(alias) => valued("addressSet", alias),
                    None => line("addressRemoved"),
                }
            }])
        }
        "m.room.join_rules" => settings(vec![valued(
            "joinRuleChanged",
            non_empty(content, "/join_rule").unwrap_or("invite"),
        )]),
        "m.room.history_visibility" => settings(vec![valued(
            "historyChanged",
            non_empty(content, "/history_visibility").unwrap_or("shared"),
        )]),
        "m.room.guest_access" => settings(vec![line(
            if str_at(content, "/guest_access") == Some("can_join") {
                "guestsAllowed"
            } else {
                "guestsForbidden"
            },
        )]),
        "m.room.encryption" => settings(vec![line("encryptionEnabled")]),
        "m.room.server_acl" => item(
            AuditCategory::Moderation,
            vec![line("serverAclChanged")],
            None,
            None,
        ),
        "m.room.tombstone" => settings(vec![line("upgraded")]),
        "m.room.pinned_events" => settings(pinned_line(content, prev).into_iter().collect()),
        "m.space.child" | "m.space.parent" => {
            let present = content.as_object().is_some_and(|map| !map.is_empty());
            if kind == "m.space.child" {
                added(present, "childAdded", "childRemoved")
            } else {
                added(present, "parentAdded", "parentRemoved")
            }
        }
        "m.room.redaction" => item(
            AuditCategory::Moderation,
            vec![match redacted_sender {
                Some(sender) => targeted("messageRemoved", sender),
                None => line("messageRemovedUnknown"),
            }],
            non_empty(content, "/reason"),
            None,
        ),
        _ => None,
    }
}

fn person(event: &Value) -> Option<AuditPerson> {
    if str_at(event, "/type") != Some("m.room.member") {
        return None;
    }
    Some(AuditPerson {
        user_id: non_empty(event, "/state_key")?.to_owned(),
        display_name: non_empty(event, "/content/displayname")?.to_owned(),
        avatar_url: non_empty(event, "/content/avatar_url").map(ToOwned::to_owned),
    })
}

fn is_profile_change(event: &Value) -> bool {
    str_at(event, "/type") == Some("m.room.member")
        && str_at(event, "/content/membership") == Some("join")
        && str_at(event, "/unsigned/prev_content/membership") == Some("join")
}

impl WizardClient {
    pub async fn audit_log(&self, room_id: &str, from: Option<String>) -> Result<AuditLogPage> {
        let room = self.room(room_id)?;
        let mut filter = RoomEventFilter::default();
        filter.types = Some(AUDIT_TYPES.iter().map(|t| (*t).to_owned()).collect());
        let mut request =
            get_message_events::v3::Request::new(room.room_id().to_owned(), Direction::Backward);
        request.from = from;
        request.limit = UInt::from(PAGE_SIZE);
        request.filter = filter;
        let response = self.sdk().send(request).await?;
        let next = if response.chunk.is_empty() {
            None
        } else {
            response.end
        };
        let events: Vec<Value> = response
            .chunk
            .iter()
            .filter_map(|raw| serde_json::from_str::<Value>(raw.json().get()).ok())
            .filter(|event| !is_profile_change(event))
            .collect();

        let mut people: Vec<AuditPerson> = Vec::new();
        for found in events.iter().filter_map(person) {
            if !people.iter().any(|p| p.user_id == found.user_id) {
                people.push(found);
            }
        }

        let room_id = room.room_id();
        let is_space = room.is_space();
        let items: Vec<AuditItem> = stream::iter(events)
            .map(|event| async move {
                if str_at(&event, "/type") != Some("m.room.redaction") {
                    return describe(&event, None, is_space);
                }
                let target = str_at(&event, "/redacts")
                    .or_else(|| str_at(&event, "/content/redacts"))
                    .and_then(|id| OwnedEventId::try_from(id).ok());
                let redacted_sender = match target {
                    Some(id) => self.event_sender(room_id, id).await,
                    None => None,
                };
                if redacted_sender.as_deref() == str_at(&event, "/sender") {
                    return None;
                }
                describe(&event, redacted_sender.as_deref(), is_space)
            })
            .buffered(PARALLEL_LOOKUPS)
            .filter_map(|item| async move { item })
            .collect()
            .await;
        Ok(AuditLogPage {
            items,
            people,
            next,
        })
    }

    async fn event_sender(
        &self,
        room_id: &matrix_sdk::ruma::RoomId,
        event_id: OwnedEventId,
    ) -> Option<String> {
        let request = get_room_event::v3::Request::new(room_id.to_owned(), event_id);
        let event: Value = self
            .sdk()
            .send(request)
            .await
            .ok()?
            .event
            .deserialize_as_unchecked()
            .map_err(|e| Error::Sdk(e.to_string()))
            .ok()?;
        str_at(&event, "/sender").map(ToOwned::to_owned)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn keys(event: Value) -> Vec<String> {
        describe(&event, None, false)
            .map(|item| item.lines.into_iter().map(|l| l.key).collect())
            .unwrap_or_default()
    }

    fn member(sender: &str, target: &str, now: &str, before: Option<&str>) -> Value {
        json!({
            "type": "m.room.member", "event_id": "$e", "sender": sender, "state_key": target,
            "origin_server_ts": 1, "content": { "membership": now },
            "unsigned": { "prev_content": before.map(|b| json!({ "membership": b })) },
        })
    }

    #[test]
    fn memberships() {
        assert_eq!(
            keys(member("@a:x", "@b:x", "leave", Some("ban"))),
            ["unbanned"]
        );
        assert_eq!(
            keys(member("@a:x", "@b:x", "leave", Some("join"))),
            ["kicked"]
        );
        assert_eq!(
            keys(member("@b:x", "@b:x", "leave", Some("invite"))),
            ["declined"]
        );
        assert_eq!(
            keys(member("@a:x", "@b:x", "invite", Some("knock"))),
            ["knockAccepted"]
        );
        assert_eq!(
            keys(member("@a:x", "@b:x", "leave", Some("knock"))),
            ["knockDenied"]
        );
        assert_eq!(keys(member("@b:x", "@b:x", "join", None)), ["joined"]);
    }

    #[test]
    fn power_levels() {
        let event = json!({
            "type": "m.room.power_levels", "event_id": "$e", "sender": "@a:x", "state_key": "",
            "content": { "users": { "@a:x": 100, "@b:x": 50 }, "ban": 50 },
            "unsigned": { "prev_content": { "users": { "@a:x": 100 }, "ban": 75 } },
        });
        let item = describe(&event, None, false).unwrap();
        assert_eq!(item.lines.len(), 2);
        assert_eq!(item.lines[0].target_id.as_deref(), Some("@b:x"));
        assert_eq!(
            (item.lines[0].from_level, item.lines[0].to_level),
            (Some(0), Some(50))
        );
        assert_eq!(item.lines[1].key, "permissionsChanged");
    }

    #[test]
    fn unchanged_settings_are_hidden() {
        let event = json!({
            "type": "m.room.pinned_events", "event_id": "$e", "sender": "@a:x", "state_key": "",
            "content": { "pinned": ["$1"] }, "unsigned": { "prev_content": { "pinned": ["$2"] } },
        });
        assert!(describe(&event, None, false).is_none());
    }

    #[test]
    fn redactions_name_the_author() {
        let event = json!({
            "type": "m.room.redaction", "event_id": "$e", "sender": "@a:x", "redacts": "$1",
            "content": { "reason": "spam" },
        });
        let item = describe(&event, Some("@b:x"), false).unwrap();
        assert_eq!(item.lines[0].key, "messageRemoved");
        assert_eq!(item.lines[0].target_id.as_deref(), Some("@b:x"));
        assert_eq!(item.reason.as_deref(), Some("spam"));
    }
}
