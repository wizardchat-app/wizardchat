use matrix_sdk::cross_process_lock::CrossProcessLockConfig;
use matrix_sdk::ruma::{
    api::client::{
        filter::{FilterDefinition, RoomEventFilter},
        push::{delete_pushrule, set_pushrule, PusherIds, PusherInit, PusherKind},
        sync::sync_events,
    },
    events::{
        room::member::{MembershipState, StrippedRoomMemberEvent},
        AnySyncTimelineEvent,
    },
    presence::PresenceState,
    push::{
        Action, EventMatchConditionData, HttpPusherData, NewConditionalPushRule, NewPushRule,
        PushCondition, PushFormat, RuleKind, Tweak,
    },
    serde::Raw,
    EventId, MilliSecondsSinceUnixEpoch, UserId,
};
use matrix_sdk_ui::notification_client::{
    NotificationClient, NotificationItem, NotificationProcessSetup, NotificationStatus,
    RawNotificationEvent,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    calls::{incoming_call, is_call_notification, IncomingCall},
    features::{notification_for, NotificationKind},
    rooms::parse_room_id,
    timeline::parse_event_id,
    Error, Notification, Result, WizardClient,
};

#[derive(Clone, Debug, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PusherConfig {
    pub app_id: String,
    pub pushkey: String,
    pub gateway_url: String,
    pub app_name: String,
    pub device_name: String,
    pub lang: String,
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub alert_key: Option<String>,
}

const RING_PUSH_RULE: &str = "org.wizardchat.rtc_notification";
const REFERENCE_PUSH_RULE: &str = "org.wizardchat.suppress_references";

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum PushedEvent {
    Message { notification: Notification },
    Call { call: IncomingCall },
}

impl WizardClient {
    pub async fn set_pusher(&self, config: PusherConfig) -> Result<()> {
        let user_id = self.user_id().ok_or(Error::NotSignedIn)?;
        let mut data = HttpPusherData::new(config.gateway_url);
        data.format = Some(PushFormat::EventIdOnly);
        let mut payload = json!({ "user_id": user_id });
        if let Some(key) = config.alert_key {
            payload["aps"] = json!({
                "mutable-content": 1,
                "alert": { "loc-key": key },
                "sound": "default",
            });
        }
        data.data.insert("default_payload".into(), payload);
        let pusher = PusherInit {
            ids: PusherIds::new(config.pushkey, config.app_id),
            kind: PusherKind::Http(data),
            app_display_name: config.app_name,
            device_display_name: config.device_name,
            profile_tag: None,
            lang: config.lang,
        };
        self.sdk().pusher().set(pusher.into(), false).await?;
        if let Err(error) = self.add_ring_push_rule().await {
            tracing::warn!("couldn't add the push rule for calls: {error}");
        }
        if let Err(error) = self.remove_reference_push_rule().await {
            tracing::warn!("couldn't remove the old push rule for references: {error}");
        }
        if let Err(error) = self.update_room_mention_sounds().await {
            tracing::warn!("couldn't update the sounds of room mentions: {error}");
        }
        Ok(())
    }

    async fn remove_reference_push_rule(&self) -> Result<()> {
        let request =
            delete_pushrule::v3::Request::new(RuleKind::Override, REFERENCE_PUSH_RULE.to_owned());
        match self.sdk().send(request).await {
            Ok(_) => Ok(()),
            Err(error)
                if error.client_api_error_kind()
                    == Some(&matrix_sdk::ruma::api::error::ErrorKind::NotFound) =>
            {
                Ok(())
            }
            Err(error) => Err(error.into()),
        }
    }

    async fn add_ring_push_rule(&self) -> Result<()> {
        let rule = NewConditionalPushRule::new(
            RING_PUSH_RULE.to_owned(),
            vec![PushCondition::EventMatch(EventMatchConditionData::new(
                "type".to_owned(),
                "*rtc.notification".to_owned(),
            ))],
            vec![
                Action::Notify,
                Action::SetTweak(Tweak::Sound("ring".into())),
            ],
        );
        self.sdk()
            .send(set_pushrule::v3::Request::new(NewPushRule::Underride(rule)))
            .await?;
        Ok(())
    }

    pub async fn remove_pusher(&self, app_id: String, pushkey: String) -> Result<()> {
        self.sdk()
            .pusher()
            .delete(PusherIds::new(pushkey, app_id))
            .await?;
        Ok(())
    }

    async fn filtered_event(
        &self,
        room: Option<matrix_sdk::Room>,
        event_id: &EventId,
        own_user: &UserId,
    ) -> Option<PushedEvent> {
        let room = room?;
        let event = room.load_or_fetch_event(event_id, None).await.ok()?;
        let raw = event.raw();
        let kind = raw.get_field::<String>("type").ok().flatten()?;
        if is_call_notification(&kind) {
            return self.pushed_call(&room, raw, event_id).await;
        }
        if kind != "m.sticker" {
            return None;
        }
        notification_for(&room, raw, None, own_user, 0)
            .await
            .map(|notification| PushedEvent::Message { notification })
    }

    async fn pushed_call(
        &self,
        room: &matrix_sdk::Room,
        raw: &Raw<AnySyncTimelineEvent>,
        event_id: &EventId,
    ) -> Option<PushedEvent> {
        let mut event: Value = raw.deserialize_as_unchecked().ok()?;
        if event.get("event_id").is_none() {
            event["event_id"] = json!(event_id.as_str());
        }
        let call = incoming_call(&event, room, &self.own_device(), true).await?;
        Some(PushedEvent::Call { call })
    }

    pub async fn read_rooms(&self, room_ids: Vec<String>) -> Result<Vec<String>> {
        let rooms = room_ids
            .iter()
            .filter_map(|id| parse_room_id(id).ok().map(ToOwned::to_owned))
            .collect::<Vec<_>>();
        if rooms.is_empty() {
            return Ok(Vec::new());
        }
        let mut filter = FilterDefinition::ignore_all();
        filter.room.rooms = Some(rooms);
        filter.room.timeline = RoomEventFilter::empty();
        filter.room.timeline.limit = Some(1u32.into());
        let mut request = sync_events::v3::Request::new();
        request.filter = Some(sync_events::v3::Filter::FilterDefinition(filter));
        request.set_presence = PresenceState::Offline;
        request.timeout = Some(std::time::Duration::ZERO);
        // Only tidies up notifications, so it mustn't hold back the one being shown
        let config = matrix_sdk::config::RequestConfig::new()
            .disable_retry()
            .timeout(std::time::Duration::from_secs(4));
        let response = self.sdk().send(request).with_request_config(config).await?;
        Ok(response
            .rooms
            .join
            .into_iter()
            .filter(|(_, room)| {
                let counts = &room.unread_notifications;
                counts.notification_count.is_none_or(|n| n == 0u32.into())
                    && counts.highlight_count.is_none_or(|n| n == 0u32.into())
            })
            .map(|(id, _)| id.to_string())
            .collect())
    }

    pub async fn pushed_notification(
        &self,
        room_id: &str,
        event_id: &str,
    ) -> Result<Option<Notification>> {
        Ok(match self.pushed_event(room_id, event_id).await? {
            Some(PushedEvent::Message { notification }) => Some(notification),
            _ => None,
        })
    }

    pub async fn pushed_event(&self, room_id: &str, event_id: &str) -> Result<Option<PushedEvent>> {
        let started = std::time::Instant::now();
        let result = self.fetch_pushed_event(room_id, event_id).await;
        let elapsed_ms = started.elapsed().as_millis() as u64;
        match &result {
            Ok(Some(PushedEvent::Message { notification })) => tracing::info!(
                elapsed_ms,
                undecrypted = notification.encrypted,
                "push ready as a message"
            ),
            Ok(Some(PushedEvent::Call { .. })) => {
                tracing::info!(elapsed_ms, "push ready as a call")
            }
            Ok(None) => tracing::info!(elapsed_ms, "push needs no notification"),
            Err(error) => tracing::warn!(elapsed_ms, "push failed: {error}"),
        }
        result
    }

    async fn fetch_pushed_event(
        &self,
        room_id: &str,
        event_id: &str,
    ) -> Result<Option<PushedEvent>> {
        let room_id = parse_room_id(room_id)?;
        let event_id = parse_event_id(event_id)?;
        let own_user = self.sdk().user_id().ok_or(Error::NotSignedIn)?.to_owned();
        let separate_process = !self.is_syncing()
            && matches!(
                self.sdk().cross_process_lock_config(),
                CrossProcessLockConfig::MultiProcess { .. }
            );
        let setup = if separate_process {
            NotificationProcessSetup::MultipleProcesses
        } else {
            NotificationProcessSetup::SingleProcess {
                sync_service: self.built_sync_service().await?,
            }
        };
        let client = NotificationClient::new(self.sdk().clone(), setup)
            .await
            .map_err(|e| Error::Sdk(e.to_string()))?;
        let item = match client
            .get_notification(room_id, &event_id)
            .await
            .map_err(|e| Error::Sdk(e.to_string()))?
        {
            NotificationStatus::Event(item) => item,
            NotificationStatus::EventFilteredOut => {
                let room = client
                    .get_room(room_id)
                    .or_else(|| self.sdk().get_room(room_id));
                return Ok(self.filtered_event(room, &event_id, &own_user).await);
            }
            NotificationStatus::EventRedacted => return Ok(None),
            NotificationStatus::EventNotFound => {
                return Err(Error::Sdk("the pushed event wasn't found".into()))
            }
        };
        let raw = match &item.raw_event {
            RawNotificationEvent::Timeline(raw) => raw,
            RawNotificationEvent::Invite(invite) => {
                return Ok(invite_notification(
                    &item,
                    invite,
                    &own_user,
                    room_id.as_str(),
                    event_id.as_str(),
                )
                .map(|notification| PushedEvent::Message { notification }));
            }
        };
        let Some(room) = self
            .sdk()
            .get_room(room_id)
            .or_else(|| client.get_room(room_id))
        else {
            return Err(Error::Sdk("the pushed event's room isn't known".into()));
        };
        let kind = raw.get_field::<String>("type").ok().flatten();
        if kind.as_deref().is_some_and(is_call_notification) {
            let room = client.get_room(room_id).unwrap_or(room);
            return Ok(self.pushed_call(&room, raw, &event_id).await);
        }
        let undecrypted = kind.as_deref() == Some("m.room.encrypted");
        let notification = if undecrypted {
            undecrypted_notification(room_id.as_str(), raw, &own_user)
        } else {
            notification_for(&room, raw, item.actions.clone(), &own_user, 0).await
        };
        let content: Option<Value> = raw.get_field("content").ok().flatten();
        let room_avatar_url = crate::rooms::room_avatar(&room).await;
        Ok(notification.map(|n| {
            let mut notification = Notification {
                room_name: Some(item.room_computed_display_name.clone()),
                room_avatar_url,
                is_direct: item.is_direct_message_room,
                sender_name: item.sender_display_name.clone().or(n.sender_name),
                sender_avatar_url: item.sender_avatar_url.clone().or(n.sender_avatar_url),
                ..n
            };
            crate::persona::apply_to_notification(&mut notification, content.as_ref());
            PushedEvent::Message { notification }
        }))
    }
}

fn invite_notification(
    item: &NotificationItem,
    invite: &Raw<StrippedRoomMemberEvent>,
    own_user: &UserId,
    room_id: &str,
    event_id: &str,
) -> Option<Notification> {
    let event = invite.deserialize().ok()?;
    if event.state_key != own_user || event.content.membership != MembershipState::Invite {
        return None;
    }
    Some(Notification {
        room_id: room_id.to_owned(),
        room_name: Some(item.room_computed_display_name.clone()),
        room_avatar_url: item.room_avatar_url.clone(),
        event_id: event_id.to_owned(),
        sender: event.sender.to_string(),
        sender_name: item.sender_display_name.clone(),
        sender_avatar_url: item.sender_avatar_url.clone(),
        persona_id: None,
        body: String::new(),
        spoiler: false,
        encrypted: false,
        highlight: true,
        sound: true,
        is_direct: item.is_direct_message_room || event.content.is_direct == Some(true),
        ts: u64::from(MilliSecondsSinceUnixEpoch::now().get()),
        kind: NotificationKind::Invite,
        thread_id: None,
    })
}

fn undecrypted_notification(
    room_id: &str,
    raw: &Raw<AnySyncTimelineEvent>,
    own_user: &UserId,
) -> Option<Notification> {
    let sender: String = raw.get_field("sender").ok().flatten()?;
    if sender == own_user.as_str() {
        return None;
    }
    // m.relates_to stays readable in encrypted events: reactions, edits, poll answers and call
    // reactions are never messages worth a notification
    let content: Option<Value> = raw.get_field("content").ok().flatten();
    let rel_type = content
        .as_ref()
        .and_then(|c| c.pointer("/m.relates_to/rel_type"))
        .and_then(Value::as_str);
    if matches!(rel_type, Some("m.annotation" | "m.replace" | "m.reference")) {
        return None;
    }
    Some(Notification {
        room_id: room_id.to_owned(),
        room_name: None,
        room_avatar_url: None,
        event_id: raw.get_field("event_id").ok().flatten()?,
        sender,
        sender_name: None,
        sender_avatar_url: None,
        persona_id: None,
        body: String::new(),
        spoiler: false,
        encrypted: true,
        highlight: false,
        sound: true,
        is_direct: false,
        kind: NotificationKind::Message,
        thread_id: None,
        ts: raw
            .get_field("origin_server_ts")
            .ok()
            .flatten()
            .unwrap_or_default(),
    })
}
