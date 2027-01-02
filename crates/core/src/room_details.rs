use matrix_sdk::{
    deserialized_responses::RawAnySyncOrStrippedState,
    ruma::events::{
        room::{
            history_visibility::HistoryVisibility,
            member::{MembershipState, SyncRoomMemberEvent},
            power_levels::{RoomPowerLevels, UserPowerLevel},
            topic::RoomTopicEventContent,
        },
        MessageLikeEventType, StateEventType,
    },
    ruma::OwnedUserId,
    EncryptionState, Room, RoomMemberships, RoomState,
};
use serde::Serialize;

use crate::{Result, WizardClient};

/// What the user may do in a room, for showing or hiding actions
#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoomPermissions {
    pub invite: bool,
    pub kick: bool,
    pub ban: bool,
    pub redact_others: bool,
    pub change_name: bool,
    pub change_topic: bool,
    pub change_avatar: bool,
    pub change_permissions: bool,
    pub pin: bool,
    pub manage_widgets: bool,
    pub enable_encryption: bool,
}

/// Who can read a room's older messages
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum HistoryReaders {
    /// Only from when they were invited or joined
    Members,
    NewMembers,
    Anyone,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoomDetails {
    pub id: String,
    pub name: Option<String>,
    pub topic: Option<String>,
    pub topic_html: Option<String>,
    pub topic_blocks: Vec<crate::rich_text::RichBlock>,
    pub avatar_url: Option<String>,
    pub canonical_alias: Option<String>,
    pub is_encrypted: bool,
    pub history_readers: HistoryReaders,
    pub is_public: bool,
    pub is_direct: bool,
    pub is_space: bool,
    pub is_favourite: bool,
    pub member_count: u64,
    /// Pinned messages, oldest first
    pub pinned_event_ids: Vec<String>,
    /// `None` for the room's creators, who outrank everyone (room v12)
    pub own_power_level: Option<i64>,
    pub permissions: RoomPermissions,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub user_id: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
    /// `None` for creators
    pub power_level: Option<i64>,
    pub is_invite: bool,
}

pub(crate) async fn can_send(room: &Room, event_type: &str) -> bool {
    room.power_levels_or_default()
        .await
        .user_can_send_message(room.own_user_id(), MessageLikeEventType::from(event_type))
}

fn level(level: UserPowerLevel) -> Option<i64> {
    match level {
        UserPowerLevel::Infinite => None,
        UserPowerLevel::Int(value) => Some(value.into()),
        _ => None,
    }
}

/// Creators and everyone above the room's default level, highest first
fn role_holders(power_levels: &RoomPowerLevels) -> Vec<(OwnedUserId, Option<i64>)> {
    let creators = power_levels.rules.privileged_creators.iter().flatten();
    let mut holders: Vec<_> = creators
        .chain(
            power_levels
                .users
                .iter()
                .filter(|(_, level)| **level > power_levels.users_default)
                .map(|(id, _)| id),
        )
        .map(|id| (id.clone(), level(power_levels.for_user(id))))
        .collect();
    holders.sort_by(|a, b| {
        let rank = |level: Option<i64>| std::cmp::Reverse(level.unwrap_or(i64::MAX));
        rank(a.1).cmp(&rank(b.1)).then_with(|| a.0.cmp(&b.0))
    });
    holders.dedup_by(|a, b| a.0 == b.0);
    holders
}

async fn details_of(room: &Room) -> RoomDetails {
    let own_id = room.own_user_id().to_owned();
    let power_levels = room.power_levels().await.ok();
    let permissions = power_levels
        .as_ref()
        .map(|pl| RoomPermissions {
            invite: pl.user_can_invite(&own_id),
            kick: pl.user_can_kick(&own_id),
            ban: pl.user_can_ban(&own_id),
            redact_others: pl.user_can_redact_event_of_other(&own_id),
            change_name: pl.user_can_send_state(&own_id, StateEventType::RoomName),
            change_topic: pl.user_can_send_state(&own_id, StateEventType::RoomTopic),
            change_avatar: pl.user_can_send_state(&own_id, StateEventType::RoomAvatar),
            change_permissions: pl.user_can_send_state(&own_id, StateEventType::RoomPowerLevels),
            pin: pl.user_can_send_state(&own_id, StateEventType::RoomPinnedEvents),
            manage_widgets: pl
                .user_can_send_state(&own_id, StateEventType::from(crate::widgets::WIDGET_EVENT)),
            enable_encryption: pl.user_can_send_state(&own_id, StateEventType::RoomEncryption),
        })
        .unwrap_or_default();
    let is_encrypted = matches!(
        room.latest_encryption_state().await,
        Ok(EncryptionState::Encrypted)
    );
    let history_readers = match room.history_visibility_or_default() {
        HistoryVisibility::Shared => HistoryReaders::NewMembers,
        HistoryVisibility::WorldReadable => HistoryReaders::Anyone,
        _ => HistoryReaders::Members,
    };
    let topic = room.topic().filter(|t| !t.trim().is_empty());
    let topic_html = match topic {
        Some(_) => topic_html(room).await,
        None => None,
    };
    let topic_blocks = topic
        .as_deref()
        .map(|plain| crate::rich_text::topic_blocks(plain, topic_html.as_deref()))
        .unwrap_or_default();
    RoomDetails {
        id: room.room_id().to_string(),
        name: crate::rooms::room_name(room),
        topic,
        topic_html,
        topic_blocks,
        avatar_url: crate::rooms::room_avatar(room).await,
        canonical_alias: room.canonical_alias().map(|a| a.to_string()),
        is_encrypted,
        history_readers,
        is_public: room.is_public().unwrap_or(false),
        is_direct: room.direct_targets_length() > 0,
        is_space: room.is_space(),
        is_favourite: room.is_favourite(),
        member_count: room.joined_members_count(),
        pinned_event_ids: room
            .pinned_event_ids()
            .unwrap_or_default()
            .iter()
            .map(ToString::to_string)
            .collect(),
        own_power_level: power_levels
            .as_ref()
            .and_then(|pl| level(pl.for_user(&own_id))),
        permissions,
    }
}

async fn topic_html(room: &Room) -> Option<String> {
    let raw = room
        .get_state_event(StateEventType::RoomTopic, "")
        .await
        .ok()??;
    let event: serde_json::Value = match raw {
        RawAnySyncOrStrippedState::Sync(raw) => raw.deserialize_as_unchecked().ok()?,
        RawAnySyncOrStrippedState::Stripped(raw) => raw.deserialize_as_unchecked().ok()?,
    };
    html_of_topic(event.get("content")?.clone())
}

fn html_of_topic(content: serde_json::Value) -> Option<String> {
    let content: RoomTopicEventContent = serde_json::from_value(content).ok()?;
    content
        .topic_block
        .text
        .find_html()
        .map(crate::content::sanitize)
        .filter(|html| !html.trim().is_empty())
}

async fn stored_members(room: &Room) -> Result<Vec<Member>> {
    let power_levels = room.power_levels().await.ok();
    let members = room
        .members_no_sync(RoomMemberships::JOIN | RoomMemberships::INVITE)
        .await?;
    Ok(sorted(members.iter().map(|member| {
        Member {
            user_id: member.user_id().to_string(),
            display_name: member.display_name().map(ToOwned::to_owned),
            avatar_url: member.avatar_url().map(ToString::to_string),
            power_level: power_levels
                .as_ref()
                .and_then(|pl| level(pl.for_user(member.user_id()))),
            is_invite: *member.membership() == MembershipState::Invite,
        }
    })))
}

async fn members_in(room: &Room, events: Vec<SyncRoomMemberEvent>) -> Vec<Member> {
    let power_levels = room.power_levels().await.ok();
    sorted(events.iter().filter_map(|event| {
        let content = &event.as_original()?.content;
        let is_invite = content.membership == MembershipState::Invite;
        (is_invite || content.membership == MembershipState::Join).then(|| Member {
            user_id: event.state_key().to_string(),
            display_name: content.displayname.clone(),
            avatar_url: content.avatar_url.as_ref().map(ToString::to_string),
            power_level: power_levels
                .as_ref()
                .and_then(|pl| level(pl.for_user(event.state_key()))),
            is_invite,
        })
    }))
}

fn sorted(members: impl Iterator<Item = Member>) -> Vec<Member> {
    let mut members: Vec<Member> = members.collect();
    members.sort_by_cached_key(|m| {
        (
            m.is_invite,
            std::cmp::Reverse(m.power_level.unwrap_or(i64::MAX)),
            m.display_name.as_ref().unwrap_or(&m.user_id).to_lowercase(),
        )
    });
    members
}

impl WizardClient {
    pub async fn room_details(&self, room_id: &str) -> Result<RoomDetails> {
        Ok(details_of(&self.room(room_id)?).await)
    }

    pub async fn can_send_state(&self, room_id: &str, event_type: &str) -> Result<bool> {
        let room = self.room(room_id)?;
        Ok(room.power_levels().await.ok().is_some_and(|pl| {
            pl.user_can_send_state(room.own_user_id(), StateEventType::from(event_type))
        }))
    }

    pub async fn can_send_event(&self, room_id: &str, event_type: &str) -> Result<bool> {
        let room = self.room(room_id)?;
        Ok(can_send(&room, event_type).await)
    }

    /// Reports the room's details now and whenever its state changes.
    pub async fn watch_room_details(
        &self,
        room_id: &str,
        mut on_change: impl FnMut(RoomDetails),
    ) -> Result<()> {
        let room = self.room(room_id)?;
        let mut info = room.subscribe_info();
        on_change(details_of(&room).await);
        while info.next().await.is_some() {
            on_change(details_of(&room).await);
        }
        Ok(())
    }

    /// Joined and invited members, highest power level first.
    pub async fn members(&self, room_id: &str) -> Result<Vec<Member>> {
        let room = self.room(room_id)?;
        self.opening.messages_first().await;
        match self.fetch_members(&room).await? {
            Some(events) => Ok(members_in(&room, events).await),
            None => stored_members(&room).await,
        }
    }

    pub async fn local_members(&self, room_id: &str) -> Result<Vec<Member>> {
        let room = self.room(room_id)?;
        self.opening.messages_first().await;
        stored_members(&room).await
    }

    pub async fn chat_members(&self, room_id: &str) -> Result<Vec<Member>> {
        let room = self.room(room_id)?;
        self.opening.messages_first().await;
        let events = self.fetch_chat_members(&room).await?;
        Ok(members_in(&room, events).await)
    }

    /// People with a role who left the room or never joined it, highest power level first.
    pub async fn role_holders_outside(&self, room_id: &str) -> Result<Vec<Member>> {
        let room = self.room(room_id)?;
        if room.state() != RoomState::Joined {
            return Ok(Vec::new());
        }
        self.sync_members(&room).await?;
        let power_levels = room.power_levels().await.map_err(matrix_sdk::Error::from)?;
        let mut outside = Vec::new();
        for (user_id, power_level) in role_holders(&power_levels) {
            let member = room.get_member_no_sync(&user_id).await?;
            if member
                .as_ref()
                .is_some_and(|m| *m.membership() != MembershipState::Leave)
            {
                continue;
            }
            outside.push(Member {
                user_id: user_id.to_string(),
                display_name: member
                    .as_ref()
                    .and_then(|m| m.display_name().map(ToOwned::to_owned)),
                avatar_url: member
                    .as_ref()
                    .and_then(|m| m.avatar_url().map(ToString::to_string)),
                power_level,
                is_invite: false,
            });
        }
        Ok(outside)
    }

    pub async fn kick(&self, room_id: &str, user_id: &str, reason: Option<&str>) -> Result<()> {
        Ok(self
            .room(room_id)?
            .kick_user(crate::rooms::parse_user_id(user_id)?, reason)
            .await?)
    }

    pub async fn ban(&self, room_id: &str, user_id: &str, reason: Option<&str>) -> Result<()> {
        Ok(self
            .room(room_id)?
            .ban_user(crate::rooms::parse_user_id(user_id)?, reason)
            .await?)
    }

    pub async fn set_room_name(&self, room_id: &str, name: &str) -> Result<()> {
        self.room(room_id)?.set_name(name.to_owned()).await?;
        Ok(())
    }

    pub async fn set_room_topic(&self, room_id: &str, topic: &str) -> Result<()> {
        self.room(room_id)?.set_room_topic(topic).await?;
        Ok(())
    }

    pub async fn set_room_topic_markdown(&self, room_id: &str, topic: &str) -> Result<()> {
        self.room(room_id)?
            .send_state_event(RoomTopicEventContent::markdown(topic))
            .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use matrix_sdk::ruma::{
        events::room::power_levels::RoomPowerLevelsEventContent,
        room_version_rules::AuthorizationRules,
    };

    use crate::rich_text::{topic_blocks, RichBlock};

    fn holders(
        content: serde_json::Value,
        rules: &AuthorizationRules,
    ) -> Vec<(String, Option<i64>)> {
        let content: RoomPowerLevelsEventContent = serde_json::from_value(content).unwrap();
        let creator = OwnedUserId::try_from("@creator:example.org").unwrap();
        role_holders(&RoomPowerLevels::new(content.into(), rules, [creator]))
            .into_iter()
            .map(|(id, level)| (id.to_string(), level))
            .collect()
    }

    #[test]
    fn role_holders_are_above_the_default_level() {
        let content = serde_json::json!({
            "users_default": 10,
            "users": {
                "@admin:example.org": 100,
                "@custom:example.org": 25,
                "@default:example.org": 10,
                "@muted:example.org": -1,
            },
        });
        assert_eq!(
            holders(content, &AuthorizationRules::V11),
            [
                ("@admin:example.org".to_owned(), Some(100)),
                ("@custom:example.org".to_owned(), Some(25)),
            ]
        );
    }

    #[test]
    fn role_holders_start_with_the_creators() {
        let content = serde_json::json!({ "users": { "@admin:example.org": 100 } });
        assert_eq!(
            holders(content, &AuthorizationRules::V12),
            [
                ("@creator:example.org".to_owned(), None),
                ("@admin:example.org".to_owned(), Some(100)),
            ]
        );
    }

    #[test]
    fn markdown_topic_reads_back_formatted() {
        let source = "**Rules**\n\nSee [the wiki](https://example.org)";
        let content = serde_json::to_value(RoomTopicEventContent::markdown(source)).unwrap();
        assert_eq!(content["topic"], source);
        let html = html_of_topic(content).unwrap();
        let blocks = topic_blocks(source, Some(&html));
        assert_eq!(blocks.len(), 2);
        let RichBlock::Paragraph { spans } = &blocks[1] else {
            panic!("{blocks:?}")
        };
        assert_eq!(spans[1].link.as_deref(), Some("https://example.org"));
    }

    #[test]
    fn plain_markdown_topic_has_no_html() {
        let content = serde_json::to_value(RoomTopicEventContent::markdown("just text")).unwrap();
        assert_eq!(html_of_topic(content), None);
    }
}
