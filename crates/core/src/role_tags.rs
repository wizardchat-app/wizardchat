use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use matrix_sdk::{
    ruma::{
        events::{room::power_levels::RoomPowerLevels, AnySyncStateEvent, StateEventType},
        serde::Raw,
        UserId,
    },
    Client, Room, RoomState,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::{rooms::parse_room_id, Error, Result, WizardClient};

pub(crate) const ROLE_TAGS_EVENT: &str = "in.cinny.room.power_level_tags";

// Sable-next stores the creators' tag here; Cinny ignores it
const FOUNDER_KEY: &str = "9007199254740992";
const MAX_SAFE_LEVEL: i64 = 9_007_199_254_740_991;
const MAX_NAME_LENGTH: usize = 64;

pub(crate) type RoleTagsCache = Arc<Mutex<HashMap<String, Option<Value>>>>;

pub(crate) fn watch_role_tags(client: &Client, cache: RoleTagsCache) {
    client.add_event_handler(move |raw: Raw<AnySyncStateEvent>, room: Room| {
        let cache = cache.clone();
        async move {
            let Ok(event) = raw.deserialize_as_unchecked::<Value>() else {
                return;
            };
            if event.get("type").and_then(Value::as_str) != Some(ROLE_TAGS_EVENT)
                || event.get("state_key").and_then(Value::as_str) != Some("")
            {
                return;
            }
            let content = event.get("content").cloned().filter(non_empty);
            cache
                .lock()
                .unwrap()
                .insert(room.room_id().to_string(), content);
        }
    });
}

fn non_empty(value: &Value) -> bool {
    value.as_object().is_some_and(|o| !o.is_empty())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum DefaultRole {
    Founder,
    Admin,
    Moderator,
    Member,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoleIcon {
    pub key: String,
    pub is_image: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoleTag {
    pub level: Option<i64>,
    pub name: Option<String>,
    pub default_role: Option<DefaultRole>,
    pub color: Option<String>,
    pub icon: Option<RoleIcon>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MemberRole {
    pub level: Option<i64>,
    pub name: Option<String>,
    pub default_role: Option<DefaultRole>,
    pub exact: bool,
    pub color: Option<String>,
    pub icon: Option<RoleIcon>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UserRole {
    pub user_id: String,
    pub role: MemberRole,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoomRoles {
    pub tags: Vec<RoleTag>,
    pub has_event: bool,
    pub can_edit: bool,
    pub has_creators: bool,
    pub users: Vec<UserRole>,
    pub default_role: MemberRole,
}

#[derive(Clone, Debug, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoleTagInput {
    pub name: String,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default)]
    pub color: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoleTagChange {
    pub level: Option<i64>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default)]
    pub tag: Option<RoleTagInput>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoleTagCopy {
    pub updated: Vec<String>,
    pub skipped: Vec<String>,
    pub failed: Vec<String>,
}

fn level_key(level: Option<i64>) -> String {
    level.map_or_else(|| FOUNDER_KEY.to_owned(), |l| l.to_string())
}

fn parse_key(key: &str) -> Option<Option<i64>> {
    if key == FOUNDER_KEY {
        return Some(None);
    }
    let level = key.parse::<i64>().ok()?;
    (level.to_string() == key && level.abs() <= MAX_SAFE_LEVEL).then_some(Some(level))
}

fn valid_color(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

fn parse_icon(value: &Value) -> Option<RoleIcon> {
    let key = value.get("key")?.as_str()?.trim();
    (!key.is_empty()).then(|| RoleIcon {
        key: key.to_owned(),
        is_image: key.starts_with("mxc://"),
    })
}

fn parse_tag(level: Option<i64>, value: &Value) -> Option<RoleTag> {
    let name = value.get("name")?.as_str()?;
    if name.trim().is_empty() {
        return None;
    }
    Some(RoleTag {
        level,
        name: Some(name.to_owned()),
        default_role: None,
        color: value
            .get("color")
            .and_then(Value::as_str)
            .filter(|c| valid_color(c))
            .map(str::to_lowercase),
        icon: value.get("icon").and_then(parse_icon),
    })
}

fn default_tag(level: Option<i64>, role: DefaultRole) -> RoleTag {
    RoleTag {
        level,
        name: None,
        default_role: Some(role),
        color: None,
        icon: None,
    }
}

pub(crate) fn effective_tags(content: Option<&Value>, has_creators: bool) -> Vec<RoleTag> {
    let mut tags: Vec<RoleTag> = match content.and_then(Value::as_object) {
        Some(map) => map
            .iter()
            .filter_map(|(key, value)| parse_tag(parse_key(key)?, value))
            .collect(),
        None => vec![
            default_tag(Some(100), DefaultRole::Admin),
            default_tag(Some(50), DefaultRole::Moderator),
            default_tag(Some(0), DefaultRole::Member),
        ],
    };
    if has_creators && !tags.iter().any(|t| t.level.is_none()) {
        tags.push(default_tag(None, DefaultRole::Founder));
    }
    tags.sort_by_key(|t| std::cmp::Reverse(t.level.unwrap_or(i64::MAX)));
    tags
}

pub(crate) fn resolve(tags: &[RoleTag], level: Option<i64>) -> MemberRole {
    let from = |tag: &RoleTag, exact: bool| MemberRole {
        level,
        name: tag.name.clone(),
        default_role: tag.default_role,
        exact,
        color: tag.color.clone(),
        icon: if exact { tag.icon.clone() } else { None },
    };
    let Some(level) = level else {
        return tags
            .iter()
            .find(|t| t.level.is_none())
            .map(|t| from(t, true))
            .unwrap_or_else(|| from(&default_tag(None, DefaultRole::Founder), true));
    };
    if let Some(tag) = tags.iter().find(|t| t.level == Some(level)) {
        return from(tag, true);
    }
    tags.iter()
        .filter(|t| t.level.is_some_and(|l| l < level))
        .max_by_key(|t| t.level)
        .map(|t| from(t, false))
        .unwrap_or(MemberRole {
            level: Some(level),
            name: None,
            default_role: None,
            exact: false,
            color: None,
            icon: None,
        })
}

fn validate(change: &RoleTagChange) -> Result<()> {
    let invalid = |what: &str| Err(Error::Sdk(format!("invalid role tag: {what}")));
    if change.level.is_some_and(|l| l.abs() > MAX_SAFE_LEVEL) {
        return invalid("level");
    }
    let Some(tag) = &change.tag else {
        return Ok(());
    };
    let name = tag.name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME_LENGTH {
        return invalid("name");
    }
    if tag.color.as_deref().is_some_and(|c| !valid_color(c)) {
        return invalid("color");
    }
    Ok(())
}

pub(crate) fn apply_changes(content: &mut Map<String, Value>, changes: &[RoleTagChange]) {
    for change in changes {
        let key = level_key(change.level);
        let Some(tag) = &change.tag else {
            content.remove(&key);
            continue;
        };
        let mut entry = content
            .get(&key)
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        entry.insert("name".into(), Value::from(tag.name.trim()));
        match tag.color.as_deref() {
            Some(color) => entry.insert("color".into(), Value::from(color.to_lowercase())),
            None => entry.remove("color"),
        };
        match tag.icon.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
            Some(key) => {
                let same = entry
                    .get("icon")
                    .and_then(|i| i.get("key"))
                    .and_then(Value::as_str)
                    == Some(key);
                if !same {
                    entry.insert("icon".into(), serde_json::json!({ "key": key }));
                }
            }
            None => {
                entry.remove("icon");
            }
        }
        content.insert(key, Value::Object(entry));
    }
}

pub(crate) fn merge_tags(target: &mut Map<String, Value>, source: &Map<String, Value>) {
    for (key, value) in source {
        if parse_key(key).is_some() && value.is_object() {
            target.insert(key.clone(), value.clone());
        }
    }
}

fn can_edit(power_levels: Option<&RoomPowerLevels>, user_id: &UserId) -> bool {
    power_levels
        .is_some_and(|pl| pl.user_can_send_state(user_id, StateEventType::from(ROLE_TAGS_EVENT)))
}

fn user_level(power_levels: &RoomPowerLevels, user_id: &UserId) -> Option<i64> {
    use matrix_sdk::ruma::events::room::power_levels::UserPowerLevel;
    match power_levels.for_user(user_id) {
        UserPowerLevel::Int(value) => Some(value.into()),
        _ => None,
    }
}

impl WizardClient {
    async fn cached_role_tags(&self, room_id: &str) -> Result<Option<Value>> {
        if let Some(content) = self.role_tags.lock().unwrap().get(room_id) {
            return Ok(content.clone());
        }
        let content = self.state_event(room_id, ROLE_TAGS_EVENT, "").await?;
        self.role_tags
            .lock()
            .unwrap()
            .insert(room_id.to_owned(), content.clone());
        Ok(content)
    }

    pub async fn room_roles(&self, room_id: &str) -> Result<RoomRoles> {
        let room = self.room(room_id)?;
        let content = self.cached_role_tags(room_id).await?;
        let power_levels = room.power_levels().await.ok();
        let creators = power_levels
            .as_ref()
            .and_then(|pl| pl.rules.privileged_creators.clone())
            .unwrap_or_default();
        let has_creators = !creators.is_empty();
        let tags = effective_tags(content.as_ref(), has_creators);
        let mut users: Vec<UserRole> = creators
            .iter()
            .map(|id| UserRole {
                user_id: id.to_string(),
                role: resolve(&tags, None),
            })
            .collect();
        if let Some(pl) = &power_levels {
            users.extend(
                pl.users
                    .keys()
                    .filter(|id| !creators.contains(*id))
                    .map(|id| UserRole {
                        user_id: id.to_string(),
                        role: resolve(&tags, user_level(pl, id)),
                    }),
            );
        }
        let default_level = power_levels
            .as_ref()
            .map_or(0, |pl| i64::from(pl.users_default));
        Ok(RoomRoles {
            default_role: resolve(&tags, Some(default_level)),
            can_edit: can_edit(power_levels.as_ref(), room.own_user_id()),
            has_event: content.is_some(),
            has_creators,
            tags,
            users,
        })
    }

    pub async fn set_role_tags(&self, room_id: &str, changes: Vec<RoleTagChange>) -> Result<()> {
        for change in &changes {
            validate(change)?;
        }
        let mut content = self
            .state_event(room_id, ROLE_TAGS_EVENT, "")
            .await?
            .and_then(|c| c.as_object().cloned())
            .unwrap_or_default();
        apply_changes(&mut content, &changes);
        self.write_role_tags(room_id, content).await
    }

    async fn write_role_tags(&self, room_id: &str, content: Map<String, Value>) -> Result<()> {
        let content = Value::Object(content);
        self.set_state_event(room_id, ROLE_TAGS_EVENT, "", content.clone())
            .await?;
        self.role_tags
            .lock()
            .unwrap()
            .insert(room_id.to_owned(), Some(content).filter(non_empty));
        Ok(())
    }

    pub async fn copy_role_tags(
        &self,
        from_room_id: &str,
        to_room_ids: &[String],
    ) -> Result<RoleTagCopy> {
        let source = self
            .state_event(from_room_id, ROLE_TAGS_EVENT, "")
            .await?
            .and_then(|c| c.as_object().cloned())
            .unwrap_or_default();
        let mut report = RoleTagCopy::default();
        for room_id in to_room_ids {
            if room_id == from_room_id {
                continue;
            }
            let room = parse_room_id(room_id)
                .ok()
                .and_then(|id| self.sdk().get_room(id))
                .filter(|room| room.state() == RoomState::Joined);
            let allowed = match &room {
                Some(room) => can_edit(room.power_levels().await.ok().as_ref(), room.own_user_id()),
                None => false,
            };
            if !allowed {
                report.skipped.push(room_id.clone());
                continue;
            }
            let result = async {
                let mut target = self
                    .state_event(room_id, ROLE_TAGS_EVENT, "")
                    .await?
                    .and_then(|c| c.as_object().cloned())
                    .unwrap_or_default();
                let before = target.clone();
                merge_tags(&mut target, &source);
                if target != before {
                    self.write_role_tags(room_id, target).await?;
                }
                Ok::<_, Error>(())
            }
            .await;
            match result {
                Ok(()) => report.updated.push(room_id.clone()),
                Err(error) => {
                    tracing::warn!("couldn't copy role tags to {room_id}: {error}");
                    report.failed.push(room_id.clone());
                }
            }
        }
        Ok(report)
    }

    pub async fn copy_role_tags_to_children(&self, space_id: &str) -> Result<RoleTagCopy> {
        let space = self.room(space_id)?;
        let children: Vec<String> = crate::spaces::child_room_ids(&space)
            .await
            .into_iter()
            .filter(|id| {
                parse_room_id(id)
                    .ok()
                    .and_then(|id| self.sdk().get_room(id))
                    .is_some_and(|room| room.state() == RoomState::Joined && !room.is_space())
            })
            .collect();
        self.copy_role_tags(space_id, &children).await
    }

    pub async fn role_tag_parent_spaces(&self, room_id: &str) -> Result<Vec<String>> {
        let mut parents = Vec::new();
        for space in self.sdk().joined_space_rooms() {
            if crate::spaces::child_room_ids(&space)
                .await
                .iter()
                .any(|id| id == room_id)
            {
                parents.push(space.room_id().to_string());
            }
        }
        Ok(parents)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn tag(name: &str) -> RoleTagInput {
        RoleTagInput {
            name: name.into(),
            color: None,
            icon: None,
        }
    }

    #[test]
    fn parses_like_sable() {
        let content = json!({
            "100": { "name": "Admin", "color": "#FF0000", "icon": { "key": "👑" } },
            "50": { "name": "Mod", "color": "red", "icon": { "key": "mxc://x/y", "info": { "w": 1 } } },
            "0": { "name": "  " },
            "007": { "name": "Padded" },
            "+5": { "name": "Plus" },
            "1.5": { "name": "Float" },
            "9007199254740993": { "name": "Too big" },
            "9007199254740992": { "name": "Owner" },
            "-1": { "name": "Muted", "icon": "broken" },
            "other": true
        });
        let tags = effective_tags(Some(&content), false);
        let names: Vec<_> = tags.iter().map(|t| t.name.clone().unwrap()).collect();
        assert_eq!(names, ["Owner", "Admin", "Mod", "Muted"]);
        assert_eq!(tags[1].color.as_deref(), Some("#ff0000"));
        assert_eq!(tags[2].color, None);
        assert_eq!(
            tags[2].icon,
            Some(RoleIcon {
                key: "mxc://x/y".into(),
                is_image: true
            })
        );
        assert_eq!(tags[3].icon, None);
    }

    #[test]
    fn defaults_without_event() {
        let tags = effective_tags(None, true);
        let roles: Vec<_> = tags.iter().map(|t| (t.level, t.default_role)).collect();
        assert_eq!(
            roles,
            [
                (None, Some(DefaultRole::Founder)),
                (Some(100), Some(DefaultRole::Admin)),
                (Some(50), Some(DefaultRole::Moderator)),
                (Some(0), Some(DefaultRole::Member)),
            ]
        );
        assert!(effective_tags(None, false)
            .iter()
            .all(|t| t.level.is_some()));
        assert!(effective_tags(Some(&json!({ "1": { "name": "A" } })), true)
            .iter()
            .any(|t| t.default_role == Some(DefaultRole::Founder)));
    }

    #[test]
    fn falls_back_to_lower_tag() {
        let content = json!({
            "100": { "name": "Admin", "color": "#ff0000" },
            "50": { "name": "Mod", "color": "#00ff00", "icon": { "key": "🛡" } }
        });
        let tags = effective_tags(Some(&content), false);
        let exact = resolve(&tags, Some(50));
        assert!(exact.exact);
        assert!(exact.icon.is_some());
        let between = resolve(&tags, Some(75));
        assert_eq!(between.name.as_deref(), Some("Mod"));
        assert_eq!(between.color.as_deref(), Some("#00ff00"));
        assert!(!between.exact);
        assert_eq!(between.icon, None);
        let below = resolve(&tags, Some(10));
        assert_eq!(
            (below.name, below.default_role, below.color),
            (None, None, None)
        );
        let founder = resolve(&tags, None);
        assert_eq!(founder.default_role, Some(DefaultRole::Founder));
        assert!(founder.exact);
    }

    #[test]
    fn changes_keep_other_clients_data() {
        let mut content = json!({
            "100": { "name": "Admin", "color": "#ff0000", "icon": { "key": "mxc://a/b", "info": { "w": 8 } }, "x.custom": 1 },
            "50": { "name": "Mod" },
            "weird": "kept"
        })
        .as_object()
        .cloned()
        .unwrap();
        apply_changes(
            &mut content,
            &[
                RoleTagChange {
                    level: Some(100),
                    tag: Some(RoleTagInput {
                        name: " Boss ".into(),
                        color: Some("#00FF00".into()),
                        icon: Some("mxc://a/b".into()),
                    }),
                },
                RoleTagChange {
                    level: Some(50),
                    tag: None,
                },
                RoleTagChange {
                    level: None,
                    tag: Some(tag("Founder")),
                },
            ],
        );
        assert_eq!(
            Value::Object(content),
            json!({
                "100": { "name": "Boss", "color": "#00ff00", "icon": { "key": "mxc://a/b", "info": { "w": 8 } }, "x.custom": 1 },
                "9007199254740992": { "name": "Founder" },
                "weird": "kept"
            })
        );
    }

    #[test]
    fn changing_icon_drops_old_info() {
        let mut content =
            json!({ "1": { "name": "A", "icon": { "key": "mxc://a/b", "info": {} } } })
                .as_object()
                .cloned()
                .unwrap();
        apply_changes(
            &mut content,
            &[RoleTagChange {
                level: Some(1),
                tag: Some(RoleTagInput {
                    name: "A".into(),
                    color: None,
                    icon: Some("⭐".into()),
                }),
            }],
        );
        assert_eq!(
            content["1"],
            json!({ "name": "A", "icon": { "key": "⭐" } })
        );
    }

    #[test]
    fn validates_input() {
        let change = |name: &str, color: Option<&str>, level: Option<i64>| RoleTagChange {
            level,
            tag: Some(RoleTagInput {
                name: name.into(),
                color: color.map(Into::into),
                icon: None,
            }),
        };
        assert!(validate(&change("Admin", Some("#abcdef"), Some(100))).is_ok());
        assert!(validate(&change(" ", None, Some(1))).is_err());
        assert!(validate(&change("A", Some("#abc"), Some(1))).is_err());
        assert!(validate(&change("A", None, Some(MAX_SAFE_LEVEL + 1))).is_err());
        assert!(validate(&change(&"x".repeat(65), None, Some(1))).is_err());
    }

    #[test]
    fn merge_replaces_shared_levels_only() {
        let mut target = json!({ "100": { "name": "Old" }, "20": { "name": "Room only" } })
            .as_object()
            .cloned()
            .unwrap();
        let source =
            json!({ "100": { "name": "New" }, "9007199254740992": { "name": "F" }, "junk": 1 })
                .as_object()
                .cloned()
                .unwrap();
        merge_tags(&mut target, &source);
        assert_eq!(
            Value::Object(target),
            json!({ "100": { "name": "New" }, "20": { "name": "Room only" }, "9007199254740992": { "name": "F" } })
        );
    }
}
