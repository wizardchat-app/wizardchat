use std::collections::{HashMap, HashSet};

use eyeball_im::VectorDiff;
use futures_util::{pin_mut, stream, Stream, StreamExt};
use matrix_sdk::ruma::events::room::message::{OriginalSyncRoomMessageEvent, Relation};
use matrix_sdk::{
    deserialized_responses::{RawAnySyncOrStrippedState, TimelineEvent},
    ruma::RoomVersionId,
    ruma::{
        api::client::membership::joined_rooms::v3::Request as JoinedRoomsRequest,
        api::client::room::{
            create_room::v3::{CreationContent, Request as CreateRoomRequest, RoomPreset},
            Visibility,
        },
        events::{
            receipt::{ReceiptThread, SyncReceiptEvent},
            room::encryption::RoomEncryptionEventContent,
            space::{child::SpaceChildEventContent, parent::SpaceParentEventContent},
            InitialStateEvent, StateEventType,
        },
        room::RoomType,
        serde::Raw,
        EventId, OwnedEventId, OwnedRoomId, OwnedServerName, RoomId, RoomOrAliasId, UserId,
    },
    Room, RoomDisplayName, RoomState,
};
use matrix_sdk_base::RoomInfoNotableUpdateReasons;
use matrix_sdk_ui::room_list_service::{
    self,
    filters::{
        new_filter_all, new_filter_category, new_filter_deduplicate_versions, new_filter_favourite,
        new_filter_identifiers, new_filter_invite, new_filter_non_left,
        new_filter_normalized_match_room_name, new_filter_read_receipts, BoxedFilterFn,
        ReadReceiptsCategory, RoomCategory,
    },
    RoomListItem, RoomListService,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{joining::JoinedElsewhere, Error, ListDiff, Result, WizardClient};
use matrix_sdk::notification_settings::RoomNotificationMode;

/// What a room list row needs, without touching the SDK.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoomSummary {
    pub id: String,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
    pub is_direct: bool,
    pub is_invite: bool,
    pub is_favourite: bool,
    pub unread_messages: u64,
    pub unread_mentions: u64,
    pub unread_threads: u64,
    pub unread_notifications: u64,
    pub marked_unread: bool,
    pub is_voice: bool,
    /// Every message is a post with its own thread
    pub is_forum: bool,
    pub is_low_priority: bool,
    /// Replaced by a newer room (upgraded)
    pub is_tombstoned: bool,
    pub is_encrypted: bool,
    /// The other person in a direct chat
    pub dm_user_id: Option<String>,
    pub topic: Option<String>,
    pub canonical_alias: Option<String>,
    pub member_count: u64,
    /// The room's own notification setting, if it has one: `all`, `mentions` or `mute`
    pub notification_mode: Option<crate::NotificationMode>,
    /// Users in the room's call, oldest first, once each
    pub call_participants: Vec<String>,
    /// This device is in the room's call
    pub in_call: bool,
    /// The user is in the room's call on another device, not on this one
    pub in_call_elsewhere: bool,
    /// Milliseconds since the Unix epoch of the latest conversation activity (messages,
    /// stickers, polls, call starts, undecryptable events; not reactions, edits or state
    /// changes), for sorting and "5 min ago"
    pub last_activity: Option<u64>,
    pub latest_event_ts: Option<u64>,
    pub is_space: bool,
    /// Asked to join ("knocked") and waiting for an answer; not a member yet
    pub is_knocked: bool,
    /// The other person's name in a direct chat (or the inviter's for a DM invite)
    pub dm_user_name: Option<String>,
    pub dm_user_avatar: Option<String>,
    pub last_message: Option<LastMessage>,
    /// Everyone else left; `name` is what the room was called before
    pub is_empty: bool,
    pub can_send_messages: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LastMessage {
    pub sender: String,
    pub sender_name: Option<String>,
    pub kind: String,
    pub body: String,
    pub timestamp: u64,
}

/// A DM without its own picture shows the other person's, from the room's heroes
fn dm_avatar(room: &Room) -> Option<matrix_sdk::ruma::OwnedMxcUri> {
    let target = room.direct_targets().into_iter().next()?;
    let info = room.clone_info();
    let heroes = info.heroes();
    heroes
        .iter()
        .find(|hero| target.as_user_id() == Some(hero.user_id.as_ref()))
        .or_else(|| heroes.first())
        .and_then(|hero| hero.avatar_url.clone())
}

/// Some servers sync the other member's picture as the picture of a room with two members, so
/// outside DMs only the room's own avatar event counts
pub(crate) async fn room_avatar(room: &Room) -> Option<String> {
    let synced = room.avatar_url().map(|url| url.to_string());
    if synced.is_none() || room.state() != RoomState::Joined || room.direct_targets_length() > 0 {
        return synced;
    }
    let Ok(event) = room.get_state_event(StateEventType::RoomAvatar, "").await else {
        return synced;
    };
    let event: Value = match event? {
        RawAnySyncOrStrippedState::Sync(raw) => raw.deserialize_as_unchecked().ok()?,
        RawAnySyncOrStrippedState::Stripped(raw) => raw.deserialize_as_unchecked().ok()?,
    };
    str_at(&event, "/content/url")
        .filter(|url| !url.is_empty())
        .map(ToOwned::to_owned)
}

/// What a room list row needs beyond the room's cached info, read from the store and the event
/// cache (see [`room_extras`])
#[derive(Clone, Debug, Default)]
pub(crate) struct RoomExtras {
    avatar_url: Option<String>,
    dm_user_id: Option<String>,
    dm_user_name: Option<String>,
    dm_user_avatar: Option<String>,
    unread: Option<UnreadCounts>,
    unread_threads: u64,
    last_activity: Option<u64>,
    latest_event_ts: Option<u64>,
    last_message: Option<LastMessage>,
    call: crate::calls::RoomCallState,
    counted: Option<std::sync::Arc<CountedUnreads>>,
    can_send_messages: bool,
}

/// Kept for the inbox, because the counted events may have left memory since
#[derive(Debug, Default)]
pub(crate) struct CountedUnreads {
    mentions: Vec<(Value, u64)>,
    threads: Vec<ThreadScan>,
}

pub(crate) type CountedUnreadsByRoom =
    std::sync::Mutex<HashMap<OwnedRoomId, std::sync::Arc<CountedUnreads>>>;

#[derive(Clone, Copy, Debug, Default)]
struct UnreadCounts {
    notifications: u64,
    mentions: u64,
    /// Main-timeline messages only; thread replies show on the thread instead
    messages: u64,
}

impl RoomSummary {
    pub(crate) fn with_extras(room: &Room, extras: Option<&RoomExtras>) -> Self {
        let dm_user_id = extras.and_then(|e| e.dm_user_id.clone()).or_else(|| {
            room.direct_targets()
                .into_iter()
                .next()
                .map(|t| t.to_string())
        });
        let is_direct = dm_user_id.is_some();
        let unread = extras.and_then(|e| e.unread);
        Self {
            id: room.room_id().to_string(),
            name: room_name(room),
            is_empty: matches!(
                room.cached_display_name(),
                Some(RoomDisplayName::EmptyWas(_))
            ),
            avatar_url: extras
                .and_then(|e| e.avatar_url.clone())
                .or_else(|| dm_avatar(room).map(|url| url.to_string())),
            is_direct,
            is_invite: room.state() == RoomState::Invited,
            is_favourite: room.is_favourite(),
            unread_messages: unread.map_or(room.num_unread_messages(), |u| u.messages),
            unread_mentions: unread.map_or(room.num_unread_mentions(), |u| u.mentions),
            unread_threads: extras.map_or(0, |e| e.unread_threads),
            unread_notifications: unread
                .map_or(room.num_unread_notifications(), |u| u.notifications),
            marked_unread: room.is_marked_unread(),
            is_low_priority: room.is_low_priority(),
            is_tombstoned: room.is_tombstoned(),
            is_encrypted: room.encryption_state().is_encrypted(),
            dm_user_id,
            topic: room.topic(),
            canonical_alias: room.canonical_alias().map(|a| a.to_string()),
            member_count: room.joined_members_count(),
            notification_mode: room.cached_user_defined_notification_mode().map(Into::into),
            is_voice: room
                .room_type()
                .is_some_and(|t| t.to_string() == crate::calls::VOICE_ROOM_TYPE),
            is_forum: crate::forum::is_forum(room),
            call_participants: extras
                .map(|e| e.call.participants.clone())
                .unwrap_or_default(),
            in_call: extras.is_some_and(|e| e.call.joined),
            in_call_elsewhere: extras.is_some_and(|e| e.call.joined_elsewhere),
            last_activity: extras
                .and_then(|e| e.last_activity)
                .or_else(|| latest_event_activity(room, is_direct)),
            latest_event_ts: extras.and_then(|e| e.latest_event_ts),
            is_space: room.is_space(),
            is_knocked: room.state() == RoomState::Knocked,
            dm_user_name: extras.and_then(|e| e.dm_user_name.clone()),
            dm_user_avatar: extras.and_then(|e| e.dm_user_avatar.clone()),
            last_message: extras.and_then(|e| e.last_message.clone()),
            can_send_messages: extras.is_none_or(|e| e.can_send_messages),
        }
    }
}

/// Which rooms the list shows
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum RoomKind {
    #[default]
    All,
    People,
    Groups,
    Unread,
    Favourites,
    Invites,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
pub struct RoomFilter {
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub kind: RoomKind,
    /// Only rooms inside this joined space (at any depth)
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub space_id: Option<String>,
    /// Fuzzy room-name search
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub query: Option<String>,
}

/// Options for a new room or space
#[derive(Clone, Debug, Default, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
pub struct CreateRoomOptions {
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub name: String,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub topic: Option<String>,
    /// Listed in the room directory and joinable by anyone
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub is_public: bool,
    /// `#alias:server` local part for public rooms
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub alias: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub is_space: bool,
    /// A room that is a call: joining it joins the call (MSC3417)
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub is_voice: bool,
    /// A room of posts, each with its own thread
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub is_forum: bool,
    /// Adds the new room to this space
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub parent_space_id: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub invite: Vec<String>,
    /// End-to-end encryption for private rooms (on unless false)
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub encrypted: Option<bool>,
    /// Other homeservers may join (on unless false)
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub federate: Option<bool>,
    /// `knock` (ask to join) or `restricted` (members of the parent space may join); private
    /// rooms are invite-only otherwise
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub access: Option<String>,
    /// Extra room creators (room version 12)
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub founders: Vec<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub room_version: Option<String>,
    /// Sent as the power level override (the server replaces each top-level key it contains);
    /// voice rooms get call-friendly levels when this is empty
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub power_levels: Option<serde_json::Value>,
    /// Extra state at creation: `{ type, state_key, content }`
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub initial_state: Vec<serde_json::Value>,
}

/// Who invited the user to a room
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct InviteInfo {
    pub inviter_id: String,
    pub inviter_name: Option<String>,
    pub inviter_avatar: Option<String>,
    /// When the invite was sent, or else the room's latest event
    pub timestamp: Option<u64>,
    pub reason: Option<String>,
}

const VOICE_ROOM_CALL_STATE: &str = "org.matrix.msc3401.call";

/// The power levels a new voice room gets unless the app passes its own. The server applies an
/// override key by key, so `events` is the whole map: anything left out would fall back to
/// `state_default`.
fn voice_room_power_levels(is_public: bool) -> Value {
    let mut events = serde_json::json!({
        "m.room.name": 50,
        "m.room.avatar": 50,
        "m.room.canonical_alias": 50,
        "m.room.history_visibility": 100,
        "m.room.power_levels": 100,
        "m.room.encryption": 100,
        "m.room.server_acl": 100,
        "m.room.tombstone": 100,
        crate::calls::CALL_MEMBER_EVENT: 0,
    });
    if is_public {
        events["m.call.invite"] = serde_json::json!(50);
    }
    serde_json::json!({ "events": events })
}

/// The SDK's "Empty Room" placeholders never reach the apps
pub(crate) fn room_name(room: &Room) -> Option<String> {
    match room.cached_display_name()? {
        RoomDisplayName::Named(name) | RoomDisplayName::Aliased(name) => Some(name),
        // The cached name can be older than a name loaded for a room that synced without state
        RoomDisplayName::Calculated(name) | RoomDisplayName::EmptyWas(name) => {
            Some(room.name().unwrap_or(name))
        }
        RoomDisplayName::Empty => room.name(),
    }
}

pub(crate) fn parse_room_id(id: &str) -> Result<&RoomId> {
    <&RoomId>::try_from(id).map_err(|e| Error::InvalidId(e.to_string()))
}

pub(crate) fn parse_user_id(id: &str) -> Result<&UserId> {
    <&UserId>::try_from(id).map_err(|e| Error::InvalidId(e.to_string()))
}

impl WizardClient {
    pub(crate) fn room(&self, room_id: &str) -> Result<Room> {
        let id = parse_room_id(room_id)?;
        self.sdk()
            .get_room(id)
            .ok_or_else(|| Error::UnknownRoom(room_id.to_owned()))
    }

    async fn extras_of(&self, room: &Room) -> RoomExtras {
        room_extras(room, self.server_threads.missed(room.room_id())).await
    }

    fn summary_of(&self, room: &Room, extras: Option<&RoomExtras>) -> RoomSummary {
        let mut summary = RoomSummary::with_extras(room, extras);
        if let Some(extras) = extras {
            let mut counted = self.counted_unreads.lock().unwrap();
            match &extras.counted {
                Some(unreads) => counted.insert(room.room_id().to_owned(), unreads.clone()),
                None => counted.remove(room.room_id()),
            };
        }
        self.apply_joined_here(room, &mut summary);
        summary
    }

    /// What the invite showed of a room, before joining it
    async fn invite_snapshot(&self, room_id: &RoomId) -> crate::joining::JoinedHere {
        match self.sdk().get_room(room_id) {
            Some(room) if room.state() == RoomState::Invited => {
                let extras = room_extras(&room, vec![]).await;
                crate::joining::JoinedHere::from_summary(&RoomSummary::with_extras(
                    &room,
                    Some(&extras),
                ))
            }
            _ => Default::default(),
        }
    }

    async fn build_filter(&self, filter: &RoomFilter) -> BoxedFilterFn {
        let joined_here = self.joined_here_filter().await;
        let mut filters: Vec<BoxedFilterFn> = vec![
            Box::new(new_filter_non_left()),
            Box::new(new_filter_deduplicate_versions()),
            Box::new(|room: &RoomListItem| !room.is_space() || room.state() == RoomState::Invited),
            // Synapse can send a declined remote invite without any state, which the SDK keeps as
            // joined. A room that was really joined can also lack its state after a remote join.
            Box::new(move |room: &RoomListItem| {
                room.state() != RoomState::Joined
                    || room.create_content().is_some()
                    || joined_here(room.room_id())
            }),
        ];
        match filter.kind {
            RoomKind::All => {}
            RoomKind::People => filters.push(Box::new(new_filter_category(RoomCategory::People))),
            RoomKind::Groups => filters.push(Box::new(new_filter_category(RoomCategory::Group))),
            RoomKind::Unread => filters.push(Box::new(new_filter_read_receipts(
                ReadReceiptsCategory::Notifications,
            ))),
            RoomKind::Favourites => filters.push(Box::new(new_filter_favourite())),
            RoomKind::Invites => filters.push(Box::new(new_filter_invite())),
        }
        if let Some(space_id) = &filter.space_id {
            filters.push(Box::new(new_filter_identifiers(
                self.space_descendants(space_id).await,
            )));
        }
        if let Some(query) = filter
            .query
            .as_deref()
            .map(str::trim)
            .filter(|q| !q.is_empty())
        {
            filters.push(Box::new(new_filter_normalized_match_room_name(query)));
        }
        Box::new(new_filter_all(filters))
    }

    /// Streams the room list (newest first; spaces only while invited, knocked rooms flagged) as
    /// diffs, starting with the current list. Every item of `filters` replaces the filter; runs until sync stops.
    pub async fn watch_rooms(
        &self,
        page_size: usize,
        filters: impl Stream<Item = RoomFilter>,
        mut on_update: impl FnMut(Vec<ListDiff<RoomSummary>>),
    ) -> Result<()> {
        let service = self.sync_service()?.room_list_service();
        let list = service.all_rooms().await?;
        let (entries, controller) = list.entries_with_dynamic_adapters(page_size);
        let mut current = RoomFilter::default();
        controller.set_filter(self.build_filter(&current).await);
        // A space's rooms change as children are added or synced, so its filter is rebuilt then
        let (_, space_changes) = self
            .space_service()
            .await
            .subscribe_to_space_filters()
            .await;

        enum Update {
            Diffs(Vec<eyeball_im::VectorDiff<RoomListItem>>),
            Filter(RoomFilter),
            SpacesChanged,
            Tick,
            PushRules,
            Receipt(OwnedRoomId),
            JoinsChanged,
            LeftElsewhere(Vec<Room>),
            JoinedElsewhere(Vec<JoinedElsewhere>),
        }
        // The SDK updates a room's notification mode without telling the room list, so a change
        // from another device would only show after the room's next event
        let settings = self.notification_settings().await;
        let rule_changes = stream::unfold(settings.subscribe_to_changes(), |mut changes| async {
            loop {
                match changes.recv().await {
                    Ok(()) => return Some((Update::PushRules, changes)),
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => return None,
                }
            }
        });
        // Thread and unthreaded receipts change nothing the room list watches, so reading a thread
        // (here or on another device) would only show after the room's next event
        let (receipt_sender, receipts) = futures_channel::mpsc::unbounded();
        let receipt_sender_for_edits = receipt_sender.clone();
        let receipt_handle =
            self.sdk()
                .add_event_handler(move |event: SyncReceiptEvent, room: Room| {
                    let sender = receipt_sender.clone();
                    async move {
                        let own = room.own_user_id();
                        let ours =
                            event
                                .content
                                .values()
                                .flat_map(|types| types.values())
                                .any(|users| {
                                    users
                                        .get(own)
                                        .is_some_and(|r| r.thread != ReceiptThread::Main)
                                });
                        if ours {
                            let _ = sender.unbounded_send(room.room_id().to_owned());
                        }
                    }
                });
        let _receipt_guard = self.sdk().event_handler_drop_guard(receipt_handle);
        let edit_sender = receipt_sender_for_edits;
        let edit_handle =
            self.sdk()
                .add_event_handler(move |event: OriginalSyncRoomMessageEvent, room: Room| {
                    let sender = edit_sender.clone();
                    async move {
                        if matches!(event.content.relates_to, Some(Relation::Replacement(_))) {
                            let _ = sender.unbounded_send(room.room_id().to_owned());
                        }
                    }
                });
        let _edit_guard = self.sdk().event_handler_drop_guard(edit_handle);
        // Call memberships also run out without a new event, so rooms in a call are checked
        // again now and then
        let ticks = stream::unfold((), |_| async {
            matrix_sdk::sleep::sleep(std::time::Duration::from_secs(30)).await;
            Some((Update::Tick, ()))
        });
        let updates = stream::select(
            stream::select(entries.map(Update::Diffs), filters.map(Update::Filter)),
            stream::select(
                space_changes.map(|_| Update::SpacesChanged),
                stream::select(
                    stream::select(ticks, rule_changes),
                    stream::select(
                        stream::select(receipts, self.server_threads.found()).map(Update::Receipt),
                        stream::select(
                            self.joined_here_changes().map(|_| Update::JoinsChanged),
                            stream::select(
                                self.missed_memberships(&service)
                                    .flat_map(|(left, joined)| {
                                        stream::iter([
                                            Update::LeftElsewhere(left),
                                            Update::JoinedElsewhere(joined),
                                        ])
                                    }),
                                self.joins_elsewhere().map(Update::JoinedElsewhere),
                            ),
                        ),
                    ),
                ),
            ),
        );
        pin_mut!(updates);
        let mut shown: eyeball_im::Vector<RoomListItem> = eyeball_im::Vector::new();
        let mut in_call: HashMap<OwnedRoomId, crate::calls::RoomCallState> = HashMap::new();
        // The notification mode each room was last sent with. The SDK updates its cached mode
        // before the change reaches us, so that cache can't tell what the app still shows.
        let mut sent_modes: HashMap<OwnedRoomId, Option<RoomNotificationMode>> = HashMap::new();
        while let Some(update) = updates.next().await {
            let _open = self.stores.open().await;
            match update {
                Update::LeftElsewhere(rooms) => {
                    for room in rooms.iter().filter(|r| r.state() == RoomState::Joined) {
                        if let Err(e) = self.mark_left(room).await {
                            tracing::warn!("Couldn't mark {} as left: {e}", room.room_id());
                        }
                    }
                }
                Update::JoinedElsewhere(rooms) => {
                    for joined in rooms {
                        self.show_joined_elsewhere(joined).await;
                    }
                }
                Update::PushRules => {
                    let mut changed = Vec::new();
                    for (index, item) in shown.iter().enumerate() {
                        let mode = settings
                            .get_user_defined_room_notification_mode(item.room_id())
                            .await;
                        if sent_modes.get(item.room_id()) == Some(&mode) {
                            continue;
                        }
                        match mode {
                            Some(mode) => item.update_cached_user_defined_notification_mode(mode),
                            None => item.clear_user_defined_notification_mode(),
                        }
                        sent_modes.insert(item.room_id().to_owned(), mode);
                        let extras = self.extras_of(item).await;
                        changed.push(ListDiff::Set {
                            index,
                            value: self.summary_of(item, Some(&extras)),
                        });
                    }
                    if !changed.is_empty() {
                        on_update(changed);
                    }
                }
                Update::Receipt(room_id) => {
                    if let Some(index) = shown.iter().position(|item| item.room_id() == room_id) {
                        let extras = self.extras_of(&shown[index]).await;
                        on_update(vec![ListDiff::Set {
                            index,
                            value: self.summary_of(&shown[index], Some(&extras)),
                        }]);
                    }
                }
                Update::Tick => {
                    let mut changed = Vec::new();
                    for (index, item) in shown.iter().enumerate() {
                        let Some(before) = in_call.get(item.room_id()) else {
                            continue;
                        };
                        if crate::calls::room_call_state(item).await != *before {
                            let extras = self.extras_of(item).await;
                            in_call.insert(item.room_id().to_owned(), extras.call.clone());
                            changed.push(ListDiff::Set {
                                index,
                                value: self.summary_of(item, Some(&extras)),
                            });
                        }
                    }
                    in_call.retain(|_, call| !call.participants.is_empty());
                    if !changed.is_empty() {
                        on_update(changed);
                    }
                }
                Update::Diffs(diffs) => {
                    for diff in &diffs {
                        diff.clone().apply(&mut shown);
                    }
                    let rooms: Vec<Room> = diffs
                        .iter()
                        .flat_map(|diff| match diff {
                            VectorDiff::Append { values } | VectorDiff::Reset { values } => {
                                values.iter().map(|item| (**item).clone()).collect()
                            }
                            VectorDiff::PushFront { value }
                            | VectorDiff::PushBack { value }
                            | VectorDiff::Insert { value, .. }
                            | VectorDiff::Set { value, .. } => vec![(**value).clone()],
                            _ => Vec::new(),
                        })
                        .collect();
                    self.settle_joins(&rooms).await;
                    // SDK workaround (0.21): an upgraded room stays listed when its replacement is joined later
                    let replaced = rooms
                        .iter()
                        .filter(|room| room.state() == RoomState::Joined)
                        .filter_map(|room| self.upgraded_to(room.room_id()))
                        .any(|old| shown.iter().any(|item| item.room_id() == old.room_id()));
                    if replaced {
                        controller.set_filter(self.build_filter(&current).await);
                    }
                    for room in &rooms {
                        sent_modes.insert(
                            room.room_id().to_owned(),
                            room.cached_user_defined_notification_mode(),
                        );
                    }
                    let extras: HashMap<OwnedRoomId, RoomExtras> = stream::iter(rooms)
                        .map(|room| async move {
                            (room.room_id().to_owned(), self.extras_of(&room).await)
                        })
                        .buffer_unordered(16)
                        .collect()
                        .await;
                    for (room_id, extras) in &extras {
                        if extras.call.participants.is_empty() {
                            in_call.remove(room_id);
                        } else {
                            in_call.insert(room_id.clone(), extras.call.clone());
                        }
                    }
                    on_update(
                        diffs
                            .into_iter()
                            .map(|diff| {
                                ListDiff::map(diff, |item: &RoomListItem| {
                                    self.summary_of(item, extras.get(item.room_id()))
                                })
                            })
                            .collect(),
                    )
                }
                Update::Filter(filter) => {
                    current = filter;
                    controller.set_filter(self.build_filter(&current).await);
                }
                Update::SpacesChanged if current.space_id.is_some() => {
                    controller.set_filter(self.build_filter(&current).await);
                }
                Update::SpacesChanged => {}
                Update::JoinsChanged => {
                    controller.set_filter(self.build_filter(&current).await);
                }
            }
        }
        Ok(())
    }

    /// Joins a room by ID or `#alias:server`, optionally through specific servers.
    pub async fn join(&self, id_or_alias: &str, via: &[String]) -> Result<String> {
        let target =
            <&RoomOrAliasId>::try_from(id_or_alias).map_err(|e| Error::InvalidId(e.to_string()))?;
        let servers: Vec<OwnedServerName> = via
            .iter()
            .filter_map(|s| s.as_str().try_into().ok())
            .collect();
        let known = <&RoomId>::try_from(target).ok().map(ToOwned::to_owned);
        let added = match &known {
            Some(id) => {
                let info = self.invite_snapshot(id).await;
                self.remember_join(id, info).await
            }
            None => false,
        };
        let replaced = known.as_deref().and_then(|id| self.upgraded_to(id));
        match self.sdk().join_room_by_id_or_alias(target, &servers).await {
            Ok(room) => {
                if known.is_none() {
                    self.remember_join(room.room_id(), Default::default()).await;
                }
                if let Some(old) = replaced {
                    self.joined_replacement(&old, room.room_id()).await;
                }
                Ok(room.room_id().to_string())
            }
            Err(e) => match &known {
                Some(id)
                    if self.sdk().get_room(id).map(|r| r.state()) == Some(RoomState::Joined) =>
                {
                    tracing::warn!("Joined {id}, but finishing the join failed: {e}");
                    Ok(id.to_string())
                }
                Some(id) => {
                    if added {
                        self.forget_join(id).await;
                    }
                    Err(e.into())
                }
                None => Err(e.into()),
            },
        }
    }

    pub async fn leave(&self, room_id: &str) -> Result<()> {
        let room = self.room(room_id)?;
        let replaced = self.space_replacements().replaced_by(room.room_id());
        self.leave_room(&room).await?;
        // An upgraded space would show up again without its replacement
        for old in replaced.iter().filter_map(|id| self.sdk().get_room(id)) {
            if let Err(error) = self.leave_room(&old).await {
                tracing::warn!("couldn't leave an upgraded space: {error}");
            }
        }
        Ok(())
    }

    // SDK workaround (0.21): a room purged on the server never syncs as left, and leaving it fails with a 404
    async fn leave_room(&self, room: &Room) -> Result<()> {
        let Err(error) = room.leave().await else {
            return Ok(());
        };
        let not_found = error
            .as_client_api_error()
            .is_some_and(|e| e.status_code.as_u16() == 404);
        if !not_found {
            return Err(error.into());
        }
        let joined = self.sdk().send(JoinedRoomsRequest::new()).await;
        if !joined.is_ok_and(|r| !r.joined_rooms.iter().any(|id| id == room.room_id())) {
            return Err(error.into());
        }
        self.mark_left(room).await
    }

    async fn mark_left(&self, room: &Room) -> Result<()> {
        room.update_and_save_room_info(|mut info| {
            info.mark_as_left();
            info.mark_state_partially_synced();
            info.mark_members_missing();
            (info, RoomInfoNotableUpdateReasons::MEMBERSHIP)
        })
        .await
        .map_err(matrix_sdk::Error::from)?;
        self.forget_join(room.room_id()).await;
        Ok(())
    }

    // SDK workaround (0.21): after a break, the sync can skip rooms that were left on another device
    fn missed_memberships(
        &self,
        service: &RoomListService,
    ) -> impl Stream<Item = (Vec<Room>, Vec<JoinedElsewhere>)> + '_ {
        use room_list_service::State::{Recovering, Running, SettingUp};
        let changes = service.state();
        let states = stream::iter([changes.get()]).chain(changes);
        stream::unfold((states, true), move |(mut states, mut behind)| async move {
            loop {
                let state = states.next().await?;
                behind |= state != Running;
                if !behind || !matches!(state, SettingUp | Recovering | Running) {
                    continue;
                }
                let before = self.sdk().joined_rooms();
                match self.sdk().send(JoinedRoomsRequest::new()).await {
                    Ok(response) => {
                        let joined: HashSet<OwnedRoomId> =
                            response.joined_rooms.into_iter().collect();
                        let (still_joined, left): (Vec<Room>, Vec<Room>) = before
                            .into_iter()
                            .partition(|room| joined.contains(room.room_id()));
                        let stateless = still_joined
                            .into_iter()
                            .filter(|room| room.create_content().is_none())
                            .collect();
                        let stateless = self.load_missing_state(stateless).await;
                        return Some(((left, stateless), (states, false)));
                    }
                    Err(e) => tracing::warn!("Couldn't check for missed joins and leaves: {e}"),
                }
            }
        })
    }

    pub async fn accept_invite(&self, room_id: &str) -> Result<()> {
        let room = self.room(room_id)?;
        // The crypto layer drops a verification request from a sender whose devices it doesn't
        // know yet, and the join can sync before it would fetch the inviter's
        if let Some(inviter) = room.invite_details().await.ok().and_then(|i| i.inviter) {
            if let Err(e) = self
                .sdk()
                .encryption()
                .request_user_identity(inviter.user_id())
                .await
            {
                tracing::warn!("Couldn't fetch the inviter's keys: {e}");
            }
        }
        let info = self.invite_snapshot(room.room_id()).await;
        let dm_with = info.dm_user_id().map(ToOwned::to_owned);
        let added = self.remember_join(room.room_id(), info).await;
        // After the join, the SDK loads the members to mark a DM, which the server holds back
        // until a remote join has its full state. The room is joined before that, so this
        // returns as soon as it is and leaves the rest running.
        let (done_sender, done) = futures_channel::oneshot::channel();
        let joining = room.clone();
        matrix_sdk::executor::spawn(async move {
            let _ = done_sender.send(joining.join().await);
        });
        let mut info = room.subscribe_info();
        let joined = async {
            while room.state() != RoomState::Joined {
                if info.next().await.is_none() {
                    futures_util::future::pending::<()>().await;
                }
            }
        };
        pin_mut!(joined);
        match futures_util::future::select(done, joined).await {
            futures_util::future::Either::Left((Ok(Err(e)), _))
                if room.state() != RoomState::Joined =>
            {
                if added {
                    self.forget_join(room.room_id()).await;
                }
                return Err(e.into());
            }
            futures_util::future::Either::Left((Ok(Err(e)), _)) => {
                tracing::warn!("Joined, but finishing the join failed: {e}");
            }
            _ => {}
        }
        if let Some(user) = dm_with {
            if let Err(e) = self.mark_direct(room.room_id(), &user).await {
                tracing::warn!("Couldn't mark the joined room as a DM: {e}");
            }
        }
        Ok(())
    }

    pub async fn decline_invite(&self, room_id: &str) -> Result<()> {
        self.leave_room(&self.room(room_id)?).await
    }

    pub async fn invite_info(&self, room_id: &str) -> Result<InviteInfo> {
        let room = self.room(room_id)?;
        let invite = room.invite_details().await?;
        let inviter = invite.inviter;
        let own = own_invite(&room).await;
        let reason = own
            .as_ref()
            .and_then(|e| e.pointer("/content/reason"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|r| !r.is_empty())
            .map(ToOwned::to_owned);
        let mut timestamp = own
            .as_ref()
            .and_then(|e| e.get("origin_server_ts").and_then(Value::as_u64));
        if timestamp.is_none() {
            if let Ok((cache, _handles)) = crate::rooms::room_event_cache(&room).await {
                timestamp = cache
                    .rfind_map_event_in_memory_by(|event| event.timestamp())
                    .await
                    .ok()
                    .flatten()
                    .map(|ts| u64::from(ts.0));
            }
        }
        Ok(InviteInfo {
            inviter_id: invite.inviter_id.to_string(),
            inviter_name: inviter
                .as_ref()
                .and_then(|m| m.display_name().map(ToOwned::to_owned)),
            inviter_avatar: inviter
                .as_ref()
                .and_then(|m| m.avatar_url().map(ToString::to_string)),
            timestamp,
            reason,
        })
    }

    /// Creates a room or space; private rooms are end-to-end encrypted.
    pub async fn create_room_with(&self, options: CreateRoomOptions) -> Result<String> {
        let mut request = CreateRoomRequest::new();
        request.name = Some(options.name.clone()).filter(|n| !n.trim().is_empty());
        request.topic = options.topic.clone().filter(|t| !t.trim().is_empty());
        request.invite = options
            .invite
            .iter()
            .map(|id| parse_user_id(id).map(ToOwned::to_owned))
            .collect::<Result<_>>()?;
        if options.is_public {
            request.visibility = Visibility::Public;
            request.preset = Some(RoomPreset::PublicChat);
            request.room_alias_name = options.alias.clone().filter(|a| !a.trim().is_empty());
        } else {
            request.preset = Some(RoomPreset::PrivateChat);
            if !options.is_space && options.encrypted != Some(false) {
                request.initial_state = vec![InitialStateEvent::with_empty_state_key(
                    RoomEncryptionEventContent::with_recommended_defaults(),
                )
                .to_raw_any()];
            }
            let join_rule = match options.access.as_deref() {
                Some("knock") => Some(serde_json::json!({ "join_rule": "knock" })),
                Some("restricted") => options.parent_space_id.as_ref().map(|space| {
                    serde_json::json!({
                        "join_rule": "restricted",
                        "allow": [{ "type": "m.room_membership", "room_id": space }],
                    })
                }),
                _ => None,
            };
            if let Some(content) = join_rule {
                let event = serde_json::json!({ "type": "m.room.join_rules", "state_key": "", "content": content });
                request.initial_state.push(
                    Raw::new(&event)
                        .map_err(|e| Error::Sdk(e.to_string()))?
                        .cast_unchecked(),
                );
            }
        }
        if let Some(version) = options
            .room_version
            .as_deref()
            .or((!options.founders.is_empty()).then_some("12"))
        {
            request.room_version = Some(
                RoomVersionId::try_from(version).map_err(|e| Error::InvalidId(e.to_string()))?,
            );
        }
        // Link to the parent space from the start; the space's own child event follows below
        let parent = options
            .parent_space_id
            .as_deref()
            .map(parse_room_id)
            .transpose()?
            .map(ToOwned::to_owned);
        let via: Vec<OwnedServerName> = self
            .sdk()
            .user_id()
            .map(|u| u.server_name().to_owned())
            .into_iter()
            .collect();
        if let Some(parent) = &parent {
            let mut link = SpaceParentEventContent::new(via.clone());
            link.canonical = true;
            request
                .initial_state
                .push(InitialStateEvent::new(parent.clone(), link).to_raw_any());
        }
        let room_type = if options.is_space {
            Some(RoomType::Space)
        } else if options.is_voice {
            Some(RoomType::from(crate::calls::VOICE_ROOM_TYPE))
        } else if options.is_forum {
            Some(RoomType::from(crate::forum::FORUM_ROOM_TYPE))
        } else {
            None
        };
        if room_type.is_some() || options.federate == Some(false) || !options.founders.is_empty() {
            let mut creation = CreationContent::new();
            creation.federate = options.federate != Some(false);
            if !options.founders.is_empty() {
                creation.additional_creators = options
                    .founders
                    .iter()
                    .map(|id| parse_user_id(id).map(ToOwned::to_owned))
                    .collect::<Result<_>>()?;
            }
            creation.room_type = room_type;
            request.creation_content =
                Some(Raw::new(&creation).map_err(|e| Error::Sdk(e.to_string()))?);
        }
        let has_call_state = options
            .initial_state
            .iter()
            .any(|e| e.get("type").and_then(Value::as_str) == Some(VOICE_ROOM_CALL_STATE));
        if options.is_voice && !has_call_state {
            let event = serde_json::json!({ "type": VOICE_ROOM_CALL_STATE, "state_key": "", "content": {} });
            request.initial_state.push(
                Raw::new(&event)
                    .map_err(|e| Error::Sdk(e.to_string()))?
                    .cast_unchecked(),
            );
        }
        for event in &options.initial_state {
            request.initial_state.push(
                Raw::new(event)
                    .map_err(|e| Error::Sdk(e.to_string()))?
                    .cast_unchecked(),
            );
        }
        let power_levels = options.power_levels.clone().or_else(|| {
            options
                .is_voice
                .then(|| voice_room_power_levels(options.is_public))
        });
        if let Some(power_levels) = power_levels {
            request.power_level_content_override = Some(
                Raw::new(&power_levels)
                    .map_err(|e| Error::Sdk(e.to_string()))?
                    .cast_unchecked(),
            );
        }
        let room = self.sdk().create_room(request).await?;
        let room_id = room.room_id().to_owned();
        if let Some(parent) = parent {
            let space = self
                .sdk()
                .get_room(&parent)
                .ok_or_else(|| Error::UnknownRoom(parent.to_string()))?;
            space
                .send_state_event_for_key(&room_id, SpaceChildEventContent::new(via))
                .await?;
        }
        Ok(room_id.to_string())
    }

    /// Creates a private, encrypted room with just a name.
    pub async fn create_room(&self, name: &str) -> Result<String> {
        self.create_room_with(CreateRoomOptions {
            name: name.to_owned(),
            ..Default::default()
        })
        .await
    }

    /// Opens the existing direct chat with a user, or starts a new encrypted one.
    pub async fn start_dm(&self, user_id: &str) -> Result<String> {
        let user_id = parse_user_id(user_id)?;
        if let Some(room) = self.sdk().get_dm_room(user_id) {
            return Ok(room.room_id().to_string());
        }
        Ok(self.sdk().create_dm(user_id).await?.room_id().to_string())
    }

    pub async fn invite(&self, room_id: &str, user_id: &str) -> Result<()> {
        use matrix_sdk::ruma::api::client::membership::invite_user::v3::{
            InvitationRecipient, InviteUserId, Request as InviteRequest,
        };
        use matrix_sdk_crypto::OlmError;

        let room = self.room(room_id)?;
        let user = parse_user_id(user_id)?;
        match room.invite_user_by_id(user).await {
            Err(matrix_sdk::Error::OlmError(error))
                if matches!(*error, OlmError::SessionRecipientCollectionError(_)) =>
            {
                tracing::warn!("Inviting without room history: {error}");
                let recipient = InvitationRecipient::UserId(InviteUserId::new(user.to_owned()));
                room.client()
                    .send(InviteRequest::new(room.room_id().to_owned(), recipient))
                    .await?;
                room.mark_members_missing();
                Ok(())
            }
            result => Ok(result?),
        }
    }

    pub async fn set_favourite(&self, room_id: &str, favourite: bool) -> Result<()> {
        Ok(self
            .room(room_id)?
            .set_is_favourite(favourite, None)
            .await?)
    }

    pub async fn set_marked_unread(&self, room_id: &str, unread: bool) -> Result<()> {
        Ok(self.room(room_id)?.set_unread_flag(unread).await?)
    }
}

/// Events the unread count includes (when the push rules say they notify)
const NOTIFYING_TYPES: [&str; 5] = [
    "m.room.message",
    "m.sticker",
    "m.room.encrypted",
    "m.poll.start",
    "org.matrix.msc3381.poll.start",
];
const MAX_SCANNED_EVENTS: usize = 200;

/// A message that mentions the user and hasn't been read yet
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UnreadMention {
    pub event_id: String,
    /// The thread the message is in
    pub thread_root: Option<String>,
    pub sender: String,
    pub sender_name: Option<String>,
    /// Per-message profile (MSC4144) the message was sent with
    pub persona: Option<crate::PersonaView>,
    pub timestamp: u64,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UnreadThread {
    pub root_event_id: String,
    pub root_body: Option<String>,
    pub unread: u64,
    pub mentions: u64,
    pub latest_event_id: String,
    pub latest_sender: String,
    pub latest_sender_name: Option<String>,
    /// Per-message profile (MSC4144) the latest reply was sent with
    pub latest_persona: Option<crate::PersonaView>,
    pub latest_body: Option<String>,
    pub latest_timestamp: u64,
}

/// A thread's unread replies, for the dots on its summary and the threads button
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThreadUnread {
    pub root_event_id: String,
    pub unread: u64,
    pub mentions: u64,
}

#[derive(Debug)]
struct ThreadScan {
    root: String,
    root_event: Option<Value>,
    unread: u64,
    mentions: u64,
    mention_events: Vec<(Value, u64)>,
    /// Unread replies that notify under the push rules, for the app icon
    notifying: u64,
    participated: bool,
    latest: Value,
}

impl ThreadScan {
    /// Threads the user takes part in or is mentioned in, as the inbox lists them
    fn involves_user(&self) -> bool {
        self.participated || self.mentions > 0
    }
}

pub(crate) async fn room_event_cache(
    room: &Room,
) -> std::result::Result<
    (
        matrix_sdk::event_cache::RoomEventCache,
        std::sync::Arc<matrix_sdk::event_cache::EventCacheDropHandles>,
    ),
    String,
> {
    let client = room.client();
    let cache = client.event_cache().ok_or("the event cache is off")?;
    cache.room(room.room_id()).await.map_err(|e| e.to_string())
}

pub(crate) async fn thread_read_up_to(room: &Room, root: &EventId) -> u64 {
    use matrix_sdk::ruma::events::receipt::ReceiptThread;
    let thread = receipt_time(room, &ReceiptThread::Thread(root.to_owned())).await;
    thread.max(receipt_time(room, &ReceiptThread::Unthreaded).await)
}

async fn receipt_time(
    room: &Room,
    thread: &matrix_sdk::ruma::events::receipt::ReceiptThread,
) -> u64 {
    use matrix_sdk::ruma::events::receipt::ReceiptType;
    let mut latest = 0;
    for receipt_type in [ReceiptType::Read, ReceiptType::ReadPrivate] {
        if let Ok(Some((event_id, receipt))) = room
            .load_user_receipt(receipt_type, thread, room.own_user_id())
            .await
        {
            let sent = crate::readers::sent_at(room, &event_id).await;
            let read = receipt.ts.map(|ts| u64::from(ts.0));
            latest = latest.max(sent.or(read).unwrap_or(0));
        }
    }
    latest
}

/// `missed`: unread replies from a gap in the sync, which aren't among the loaded events
async fn scan_threads(room: &Room, missed: Vec<TimelineEvent>) -> Vec<ThreadScan> {
    use matrix_sdk::ruma::events::receipt::ReceiptThread;
    let own = room.own_user_id().to_owned();
    let Ok((cache, _handles)) = crate::rooms::room_event_cache(room).await else {
        return Vec::new();
    };
    let Ok(loaded) = cache.events().await else {
        return Vec::new();
    };
    let known: HashSet<OwnedEventId> = loaded
        .iter()
        .filter_map(|event| event.event_id().map(ToOwned::to_owned))
        .collect();
    let mut all = missed;
    all.retain(|event| !event.event_id().is_some_and(|id| known.contains(id)));
    all.extend(loaded);
    let with_actions: Vec<(Value, Option<Vec<matrix_sdk::ruma::push::Action>>)> = all
        .iter()
        .filter_map(|event| {
            let actions = event.push_actions().map(<[_]>::to_vec);
            Some((
                event.raw().deserialize_as_unchecked::<Value>().ok()?,
                actions,
            ))
        })
        .collect();
    let events: Vec<Value> = with_actions.iter().map(|(e, _)| e.clone()).collect();
    let ts_of = |event: &Value| {
        event
            .get("origin_server_ts")
            .and_then(Value::as_u64)
            .unwrap_or(0)
    };
    let own_event = |id: &str| {
        events.iter().any(|e| {
            str_at(e, "/event_id") == Some(id) && str_at(e, "/sender") == Some(own.as_str())
        })
    };

    let mut threads: Vec<(String, Vec<&Value>)> = Vec::new();
    for event in &events {
        if str_at(event, "/content/m.relates_to/rel_type") != Some("m.thread")
            || event.pointer("/unsigned/redacted_because").is_some()
            || !NOTIFYING_TYPES.contains(&str_at(event, "/type").unwrap_or_default())
        {
            continue;
        }
        let Some(root) = str_at(event, "/content/m.relates_to/event_id") else {
            continue;
        };
        match threads.iter_mut().find(|(id, _)| id == root) {
            Some((_, replies)) => replies.push(event),
            None => threads.push((root.to_owned(), vec![event])),
        }
    }

    if threads.is_empty() {
        return Vec::new();
    }
    let unthreaded_ts = receipt_time(room, &ReceiptThread::Unthreaded).await;

    let mut found = Vec::new();
    for (root, mut replies) in threads {
        replies.sort_by_key(|reply| ts_of(reply));
        let Ok(root_id) = matrix_sdk::ruma::EventId::parse(&root) else {
            continue;
        };
        let root_event = match events
            .iter()
            .find(|e| str_at(e, "/event_id") == Some(root.as_str()))
        {
            Some(event) => Some(event.clone()),
            None => cache
                .find_event(&root_id)
                .await
                .ok()
                .flatten()
                .and_then(|event| event.raw().deserialize_as_unchecked::<Value>().ok()),
        };
        let participated = replies
            .iter()
            .any(|e| str_at(e, "/sender") == Some(own.as_str()))
            || root_event.as_ref().is_some_and(|root| {
                str_at(root, "/sender") == Some(own.as_str())
                    || root
                        .pointer("/unsigned/m.relations/m.thread/current_user_participated")
                        .and_then(Value::as_bool)
                        == Some(true)
            });
        let mut read_ts = receipt_time(room, &ReceiptThread::Thread(root_id.clone()))
            .await
            .max(unthreaded_ts);
        if let Some(own_reply) = replies
            .iter()
            .filter(|e| str_at(e, "/sender") == Some(own.as_str()))
            .map(|e| ts_of(e))
            .max()
        {
            read_ts = read_ts.max(own_reply);
        }
        let unread: Vec<&&Value> = replies
            .iter()
            .filter(|e| str_at(e, "/sender") != Some(own.as_str()) && ts_of(e) > read_ts)
            .collect();
        let Some(latest) = unread.last() else {
            continue;
        };
        let mut mention_events = Vec::new();
        let mut notifying = 0;
        for event in &unread {
            let id = str_at(event, "/event_id");
            let actions = match with_actions
                .iter()
                .find(|(e, _)| str_at(e, "/event_id") == id)
                .and_then(|(_, a)| a.clone())
            {
                Some(actions) => actions,
                None => match Raw::<Value>::new(**event) {
                    Ok(raw) => room
                        .event_push_actions(&raw)
                        .await
                        .ok()
                        .flatten()
                        .unwrap_or_default(),
                    Err(_) => Vec::new(),
                },
            };
            if is_mention(event, &actions, own.as_str(), &own_event) {
                mention_events.push(((**event).clone(), ts_of(event)));
            }
            if actions.iter().any(|a| a.should_notify()) {
                notifying += 1;
            }
        }
        found.push(ThreadScan {
            root,
            root_event,
            unread: unread.len() as u64,
            mentions: mention_events.len() as u64,
            mention_events,
            notifying,
            participated,
            latest: (**latest).clone(),
        });
    }
    found.sort_by_key(|thread| std::cmp::Reverse(ts_of(&thread.latest)));
    found
}

struct UnreadScan {
    count: u64,
    messages: u64,
    mentions: Vec<(Value, u64)>,
    boundary_found: bool,
}

fn str_at<'a>(value: &'a Value, pointer: &str) -> Option<&'a str> {
    value.pointer(pointer).and_then(Value::as_str)
}

/// Walks the loaded events after the user's read receipts (or their own latest message), newest
/// first, counting notifying messages and collecting the ones that mention the user: a highlight
/// from the push rules, an intentional mention or a reply to one of their messages.
async fn scan_unread(room: &Room, mention_limit: usize) -> Option<UnreadScan> {
    use matrix_sdk::ruma::events::receipt::{ReceiptThread, ReceiptType};
    let own = room.own_user_id().to_owned();
    let (cache, _handles) = crate::rooms::room_event_cache(room).await.ok()?;
    let events: Vec<(Value, Option<Vec<matrix_sdk::ruma::push::Action>>)> = cache
        .events()
        .await
        .ok()?
        .into_iter()
        .filter_map(|event| {
            let actions = event.push_actions().map(<[_]>::to_vec);
            Some((
                event.raw().deserialize_as_unchecked::<Value>().ok()?,
                actions,
            ))
        })
        .collect();
    let ts_of = |event: &Value| event.get("origin_server_ts").and_then(Value::as_u64);

    let mut receipt_ids = std::collections::HashSet::new();
    let mut receipt_ts = 0;
    for receipt_type in [ReceiptType::Read, ReceiptType::ReadPrivate] {
        for thread in [ReceiptThread::Unthreaded, ReceiptThread::Main] {
            let Ok(Some((event_id, receipt))) = room
                .load_user_receipt(receipt_type.clone(), &thread, &own)
                .await
            else {
                continue;
            };
            let target = events
                .iter()
                .find(|(e, _)| str_at(e, "/event_id") == Some(event_id.as_str()))
                .and_then(|(e, _)| ts_of(e));
            receipt_ts = receipt_ts.max(
                target
                    .or_else(|| receipt.ts.map(|ts| u64::from(ts.0)))
                    .unwrap_or(0),
            );
            receipt_ids.insert(event_id.to_string());
        }
    }
    let boundary = events.iter().rposition(|(e, _)| {
        str_at(e, "/event_id").is_some_and(|id| receipt_ids.contains(id))
            || (str_at(e, "/sender") == Some(own.as_str())
                && !matches!(
                    str_at(e, "/content/m.relates_to/rel_type"),
                    Some("m.thread" | "m.replace")
                ))
    });

    let own_event = |id: &str| {
        events.iter().any(|(e, _)| {
            str_at(e, "/event_id") == Some(id) && str_at(e, "/sender") == Some(own.as_str())
        })
    };
    let mut scan = UnreadScan {
        count: 0,
        messages: 0,
        mentions: Vec::new(),
        boundary_found: boundary.is_some(),
    };
    for (index, (event, actions)) in events.iter().enumerate().rev().take(MAX_SCANNED_EVENTS) {
        let read = match boundary {
            Some(boundary) => index <= boundary,
            None => ts_of(event).unwrap_or(0) <= receipt_ts,
        };
        if read {
            break;
        }
        if str_at(event, "/sender") == Some(own.as_str()) {
            continue;
        }
        let rel_type = str_at(event, "/content/m.relates_to/rel_type");
        if event.pointer("/unsigned/redacted_because").is_some() {
            continue;
        }
        // Thread replies count on their thread (scan_threads), which has its own read state.
        // Edits aren't new messages, and an edit of a thread reply can't take a main receipt.
        // References and annotations (poll votes, reactions) aren't messages even undecrypted
        if matches!(
            rel_type,
            Some("m.thread" | "m.replace" | "m.reference" | "m.annotation")
        ) {
            continue;
        }
        let actions = match actions {
            Some(actions) => actions.clone(),
            None => {
                let raw = Raw::<Value>::new(event).ok()?;
                room.event_push_actions(&raw)
                    .await
                    .ok()
                    .flatten()
                    .unwrap_or_default()
            }
        };
        let event_type = str_at(event, "/type").unwrap_or_default();
        if scan.mentions.len() < mention_limit
            && is_mention(event, &actions, own.as_str(), &own_event)
        {
            scan.mentions
                .push((event.clone(), ts_of(event).unwrap_or_default()));
        }
        if NOTIFYING_TYPES.contains(&event_type) {
            scan.messages += 1;
            if actions.iter().any(|a| a.should_notify()) {
                scan.count += 1;
            }
        }
    }
    Some(scan)
}

/// A highlight from the push rules, an intentional mention or a reply to one of the user's messages
fn is_mention(
    event: &Value,
    actions: &[matrix_sdk::ruma::push::Action],
    own: &str,
    own_event: &dyn Fn(&str) -> bool,
) -> bool {
    str_at(event, "/type") == Some("m.room.message")
        && str_at(event, "/content/m.relates_to/rel_type") != Some("m.replace")
        && (actions.iter().any(|a| a.is_highlight())
            || event
                .pointer("/content/m.mentions/user_ids")
                .and_then(Value::as_array)
                .is_some_and(|ids| ids.iter().any(|id| id.as_str() == Some(own)))
            || (event
                .pointer("/content/m.relates_to/is_falling_back")
                .and_then(Value::as_bool)
                != Some(true)
                && str_at(event, "/content/m.relates_to/m.in_reply_to/event_id")
                    .is_some_and(own_event)))
}

fn is_muted(room: &Room) -> bool {
    matches!(
        room.cached_user_defined_notification_mode(),
        Some(matrix_sdk::notification_settings::RoomNotificationMode::Mute)
    )
}

/// Unread counts the way the room list shows them: notifying messages after the read marker
/// (none for muted rooms) and mentions, whatever the room's notification mode. The server can't
/// read encrypted messages and counts poll votes and other references there, so its count only
/// stands in when the marker isn't loaded.
async fn unread_counts(
    room: &Room,
    threads: &[ThreadScan],
) -> Option<(UnreadCounts, Vec<(Value, u64)>)> {
    if room.state() != RoomState::Joined {
        return None;
    }
    let thread_mentions: u64 = threads.iter().map(|thread| thread.mentions).sum();
    let muted = is_muted(room);
    // Thread replies that notify count for the app icon, in threads the user is part of
    let thread_notifying: u64 = if muted {
        0
    } else {
        threads
            .iter()
            .filter(|thread| thread.involves_user())
            .map(|thread| thread.notifying)
            .sum()
    };
    let server_counts = room.unread_notification_counts();
    let server = server_counts.notification_count;
    let fallback = server.max(room.num_unread_notifications());
    if room.num_unread_messages() == 0 && room.read_receipts().latest_active.is_some() {
        let counts = UnreadCounts {
            notifications: if muted { 0 } else { thread_notifying },
            mentions: thread_mentions,
            messages: 0,
        };
        return Some((counts, Vec::new()));
    }
    let scan = scan_unread(room, MAX_SCANNED_EVENTS).await?;
    let counts = UnreadCounts {
        notifications: match (muted, scan.boundary_found) {
            (true, _) => 0,
            (false, true) => scan.count + thread_notifying,
            (false, false) => fallback.max(scan.count + thread_notifying),
        },
        messages: if scan.boundary_found {
            scan.messages
        } else {
            room.num_unread_messages().max(scan.messages)
        },
        mentions: if scan.boundary_found {
            scan.mentions.len() as u64 + thread_mentions
        } else {
            server_counts
                .highlight_count
                .max(scan.mentions.len() as u64 + thread_mentions)
        },
    };
    Some((counts, scan.mentions))
}

fn member_name(member: &matrix_sdk::room::RoomMember) -> String {
    let name = member.name();
    if member.name_ambiguous() {
        format!("{name} ({})", member.user_id())
    } else {
        name.to_owned()
    }
}

/// The user's own membership event in an invited room: who sent it, whether it's a DM invite and
/// when (stripped state often has no timestamp)
async fn own_invite(room: &Room) -> Option<Value> {
    let raw = room
        .get_state_event(StateEventType::RoomMember, room.own_user_id().as_str())
        .await
        .ok()??;
    match raw {
        RawAnySyncOrStrippedState::Sync(raw) => raw.deserialize_as_unchecked().ok(),
        RawAnySyncOrStrippedState::Stripped(raw) => raw.deserialize_as_unchecked().ok(),
    }
}

/// Reads what [`RoomSummary`] can't get synchronously: the DM partner (an invite with
/// `is_direct` counts as a DM from its inviter), their name and picture, the unread counts and
/// the time of the latest loaded event of any kind.
pub(crate) async fn room_extras(room: &Room, missed: Vec<TimelineEvent>) -> RoomExtras {
    let mut extras = RoomExtras {
        avatar_url: room_avatar(room).await,
        can_send_messages: crate::room_details::can_send(room, "m.room.message").await,
        ..Default::default()
    };
    let partner = if room.state() == RoomState::Invited {
        own_invite(room).await.and_then(|invite| {
            (invite
                .pointer("/content/is_direct")
                .and_then(Value::as_bool)
                == Some(true))
            .then(|| str_at(&invite, "/sender").map(ToOwned::to_owned))
            .flatten()
        })
    } else {
        room.direct_targets()
            .into_iter()
            .next()
            .map(|t| t.to_string())
    };
    if let Some(partner) = &partner {
        let member = match parse_user_id(partner) {
            Ok(id) => room.get_member_no_sync(id).await.ok().flatten(),
            Err(_) => None,
        };
        if let Some(member) = member {
            extras.dm_user_name = Some(member_name(&member));
            extras.dm_user_avatar = member.avatar_url().map(ToString::to_string);
        } else {
            let info = room.clone_info();
            if let Some(hero) = info.heroes().iter().find(|h| h.user_id.as_str() == partner) {
                extras.dm_user_name = hero.display_name.clone();
                extras.dm_user_avatar = hero.avatar_url.as_ref().map(ToString::to_string);
            }
        }
    }
    extras.dm_user_id = partner;
    let threads = if room.state() == RoomState::Joined {
        scan_threads(room, missed).await
    } else {
        Vec::new()
    };
    let unread = unread_counts(room, &threads).await;
    extras.unread_threads = threads
        .iter()
        .filter(|thread| thread.involves_user())
        .count() as u64;
    if let Some((counts, mentions)) = unread {
        extras.unread = Some(counts);
        extras.counted = Some(std::sync::Arc::new(CountedUnreads { mentions, threads }));
    }
    extras.call = crate::calls::room_call_state(room).await;
    if let Ok((cache, _handles)) = crate::rooms::room_event_cache(room).await {
        let is_direct = !room.direct_targets().is_empty();
        extras.last_activity = cache
            .rfind_map_event_in_memory_by(|event| {
                let value = event.raw().deserialize_as_unchecked::<Value>().ok()?;
                is_activity(&value, is_direct)
                    .then(|| event.timestamp())
                    .flatten()
            })
            .await
            .ok()
            .flatten()
            .map(|ts| u64::from(ts.0));
        extras.latest_event_ts = cache
            .rfind_map_event_in_memory_by(|event| {
                event
                    .raw()
                    .get_field::<u64>("origin_server_ts")
                    .ok()
                    .flatten()
            })
            .await
            .ok()
            .flatten();
        let latest = match tracked_last_message(room).await {
            Some(latest) => Some(latest),
            None => cache
                .rfind_map_event_in_memory_by(|event| {
                    let value = event.raw().deserialize_as_unchecked::<Value>().ok()?;
                    last_message_of(&value).is_some().then_some(value)
                })
                .await
                .ok()
                .flatten(),
        };
        let latest = match latest {
            Some(event) => {
                let edit = match str_at(&event, "/event_id") {
                    Some(id) => latest_edit_content(&cache, id, str_at(&event, "/sender")).await,
                    None => None,
                };
                last_message_of(&with_content(event, edit))
            }
            None => None,
        };
        if let Some(mut latest) = latest {
            let id = parse_user_id(&latest.sender).ok();
            if let Some(id) = id.filter(|_| latest.sender_name.is_none()) {
                latest.sender_name = room
                    .get_member_no_sync(id)
                    .await
                    .ok()
                    .flatten()
                    .map(|m| member_name(&m));
            }
            extras.last_message = Some(latest);
        }
    }
    extras
}

async fn latest_edit_content(
    cache: &matrix_sdk::event_cache::RoomEventCache,
    event_id: &str,
    sender: Option<&str>,
) -> Option<Value> {
    cache
        .rfind_map_event_in_memory_by(|event| {
            let value = event.raw().deserialize_as_unchecked::<Value>().ok()?;
            let relation = value.pointer("/content/m.relates_to")?;
            let is_edit = str_at(relation, "/rel_type") == Some("m.replace")
                && str_at(relation, "/event_id") == Some(event_id)
                && str_at(&value, "/sender") == sender;
            if !is_edit {
                return None;
            }
            value.pointer("/content/m.new_content").cloned()
        })
        .await
        .ok()
        .flatten()
}

fn with_content(mut event: Value, content: Option<Value>) -> Value {
    if let (Some(content), Some(object)) = (content, event.as_object_mut()) {
        object.insert("content".to_owned(), content);
    }
    event
}

fn is_activity(event: &Value, is_direct: bool) -> bool {
    if event.get("state_key").is_some() {
        return false;
    }
    let Some(event_type) = str_at(event, "/type") else {
        return false;
    };
    let content = event.get("content").unwrap_or(&Value::Null);
    if matches!(
        str_at(content, "/m.relates_to/rel_type"),
        Some("m.replace" | "m.annotation")
    ) {
        return false;
    }
    let redacted = event.pointer("/unsigned/redacted_because").is_some();
    match event_type {
        "m.room.message" if redacted => true,
        "m.room.message" => match str_at(content, "/msgtype") {
            Some("m.key.verification.request") | None => false,
            Some(
                "m.text" | "m.emote" | "m.notice" | "m.image" | "m.video" | "m.audio" | "m.file"
                | "m.location",
            ) => true,
            Some(gallery) if crate::content::GALLERY_MSGTYPES.contains(&gallery) => true,
            Some(_) => str_at(content, "/body").is_some_and(|b| !b.trim().is_empty()),
        },
        "m.sticker"
        | "m.poll.start"
        | "org.matrix.msc3381.poll.start"
        | "m.room.encrypted"
        | "m.rtc.notification"
        | "org.matrix.msc4075.rtc.notification"
        | "m.call.notify"
        | "org.matrix.msc4075.call.notify" => true,
        "m.call.invite" => is_direct,
        _ => false,
    }
}

fn latest_event_activity(room: &Room, is_direct: bool) -> Option<u64> {
    use matrix_sdk::latest_events::LatestEventValue;
    let latest = room.latest_event();
    let event = match &latest {
        LatestEventValue::None => return None,
        LatestEventValue::RemoteInvite { .. } => None,
        LatestEventValue::Remote(event) => event.raw().deserialize_as_unchecked::<Value>().ok(),
        LatestEventValue::LocalIsSending(local)
        | LatestEventValue::LocalCannotBeSent(local)
        | LatestEventValue::LocalHasBeenSent { value: local, .. } => {
            let (content, event_type) = local.content.raw();
            Some(serde_json::json!({
                "type": event_type,
                "content": content.deserialize_as_unchecked::<Value>().ok()?,
            }))
        }
    };
    if event.is_some_and(|event| !is_activity(&event, is_direct)) {
        return None;
    }
    latest.timestamp().map(|ts| u64::from(ts.0))
}

async fn tracked_last_message(room: &Room) -> Option<Value> {
    use matrix_sdk::latest_events::LatestEventValue;
    if let Some(latest) = room.client().latest_events().await {
        let _ = latest.listen_to_room(room.room_id()).await;
    }
    let event = match room.latest_event() {
        LatestEventValue::Remote(event) => event.raw().deserialize_as_unchecked::<Value>().ok()?,
        LatestEventValue::LocalIsSending(local)
        | LatestEventValue::LocalCannotBeSent(local)
        | LatestEventValue::LocalHasBeenSent { value: local, .. } => {
            let (content, event_type) = local.content.raw();
            serde_json::json!({
                "type": event_type,
                "content": content.deserialize_as_unchecked::<Value>().ok()?,
                "sender": room.own_user_id().to_string(),
                "origin_server_ts": u64::from(local.timestamp.0),
            })
        }
        _ => return None,
    };
    last_message_of(&event).is_some().then_some(event)
}

const PREVIEW_CHARS: usize = 200;

fn last_message_of(event: &Value) -> Option<LastMessage> {
    if event.pointer("/unsigned/redacted_because").is_some() {
        return None;
    }
    let content = event.get("content")?;
    if content
        .pointer("/m.relates_to/rel_type")
        .and_then(Value::as_str)
        == Some("m.replace")
    {
        return None;
    }
    if content
        .pointer("/m.relates_to/rel_type")
        .and_then(Value::as_str)
        == Some("m.thread")
    {
        return None;
    }
    let event_type = str_at(event, "/type")?;
    let kind = match event_type {
        "m.room.message" => match str_at(content, "/msgtype")? {
            "m.text" | "m.notice" => "text",
            "m.emote" => "emote",
            "m.image" => "image",
            "m.video" => "video",
            "m.audio" if content.get("org.matrix.msc3245.voice").is_some() => "voice",
            "m.audio" => "audio",
            "m.file" => "file",
            "m.location" => "location",
            gallery if crate::content::GALLERY_MSGTYPES.contains(&gallery) => {
                if str_at(content, "/body").is_some_and(|b| !b.trim().is_empty()) {
                    "text"
                } else {
                    "image"
                }
            }
            _ if str_at(content, "/body").is_some_and(|b| !b.trim().is_empty()) => "text",
            _ => return None,
        },
        "m.sticker" => "sticker",
        "m.poll.start" | "org.matrix.msc3381.poll.start" => "poll",
        _ => return None,
    };
    let body = match kind {
        "poll" => content
            .pointer("/m.poll/question/m.text/0/body")
            .or_else(|| {
                content.pointer("/org.matrix.msc3381.poll.start/question/org.matrix.msc1767.text")
            })
            .and_then(Value::as_str)
            .unwrap_or_default(),
        _ => str_at(content, "/body").unwrap_or_default(),
    };
    let persona = crate::persona::persona_in(Some(content));
    let fallback = persona
        .as_ref()
        .and_then(crate::persona::PersonaView::fallback_name);
    let formatted = (str_at(content, "/format") == Some("org.matrix.custom.html"))
        .then(|| str_at(content, "/formatted_body"))
        .flatten()
        .and_then(|html| {
            crate::content::formatted_text(&crate::persona::strip_html_fallback(html, fallback))
        });
    let plain = crate::persona::strip_body_fallback(strip_reply_fallback(body), fallback);
    let body = formatted.as_deref().unwrap_or(&plain);
    let mut preview: String = body.split_whitespace().collect::<Vec<_>>().join(" ");
    if preview.chars().count() > PREVIEW_CHARS {
        preview = preview.chars().take(PREVIEW_CHARS).collect();
    }
    Some(LastMessage {
        sender: str_at(event, "/sender")?.to_owned(),
        sender_name: persona.and_then(|p| p.display_name),
        kind: kind.to_owned(),
        body: preview,
        timestamp: event
            .get("origin_server_ts")
            .and_then(Value::as_u64)
            .unwrap_or_default(),
    })
}

/// The body without the per-message profile's name prefix
fn strip_reply_fallback(body: &str) -> &str {
    if !body.starts_with("> ") {
        return body;
    }
    match body.find("\n\n") {
        Some(end) => &body[end + 2..],
        None => body,
    }
}

impl WizardClient {
    async fn counted_unreads(&self, room: &Room) -> std::sync::Arc<CountedUnreads> {
        let counted = self
            .counted_unreads
            .lock()
            .unwrap()
            .get(room.room_id())
            .cloned();
        match counted {
            Some(counted) => counted,
            None => std::sync::Arc::new(CountedUnreads {
                mentions: scan_unread(room, MAX_SCANNED_EVENTS)
                    .await
                    .map(|scan| scan.mentions)
                    .unwrap_or_default(),
                threads: scan_threads(room, self.server_threads.missed(room.room_id())).await,
            }),
        }
    }

    /// The unread messages in a room that mention the user, newest first
    pub async fn unread_mentions(&self, room_id: &str, limit: u32) -> Result<Vec<UnreadMention>> {
        let room = self.room(room_id)?;
        let counted = self.counted_unreads(&room).await;
        let mut found = counted.mentions.clone();
        for thread in &counted.threads {
            found.extend(thread.mention_events.iter().cloned());
        }
        found.sort_by_key(|(_, ts)| std::cmp::Reverse(*ts));
        found.truncate(limit as usize);
        let mut mentions = Vec::with_capacity(found.len());
        for (event, timestamp) in found {
            let thread_root = (str_at(&event, "/content/m.relates_to/rel_type")
                == Some("m.thread"))
            .then(|| str_at(&event, "/content/m.relates_to/event_id").map(str::to_owned))
            .flatten();
            let sender = str_at(&event, "/sender").unwrap_or_default().to_owned();
            let sender_name = match parse_user_id(&sender) {
                Ok(id) => room
                    .get_member_no_sync(id)
                    .await
                    .ok()
                    .flatten()
                    .map(|m| member_name(&m)),
                Err(_) => None,
            };
            mentions.push(UnreadMention {
                event_id: str_at(&event, "/event_id").unwrap_or_default().to_owned(),
                thread_root,
                sender,
                sender_name,
                persona: crate::persona::persona_in(event.get("content")),
                timestamp,
            });
        }
        Ok(mentions)
    }
}

impl WizardClient {
    /// Every thread in the room with unread replies, and how many of them mention the user
    pub async fn thread_unreads(&self, room_id: &str) -> Result<Vec<ThreadUnread>> {
        let room = self.room(room_id)?;
        Ok(
            scan_threads(&room, self.server_threads.missed(room.room_id()))
                .await
                .into_iter()
                .map(|thread| ThreadUnread {
                    root_event_id: thread.root,
                    unread: thread.unread,
                    mentions: thread.mentions,
                })
                .collect(),
        )
    }

    pub async fn unread_threads(&self, room_id: &str) -> Result<Vec<UnreadThread>> {
        let room = self.room(room_id)?;
        let mut threads = Vec::new();
        let counted = self.counted_unreads(&room).await;
        for thread in counted.threads.iter().filter(|t| t.involves_user()) {
            let latest = &thread.latest;
            let sender = str_at(latest, "/sender").unwrap_or_default().to_owned();
            let sender_name = match parse_user_id(&sender) {
                Ok(id) => room
                    .get_member_no_sync(id)
                    .await
                    .ok()
                    .flatten()
                    .map(|m| member_name(&m)),
                Err(_) => None,
            };
            threads.push(UnreadThread {
                root_event_id: thread.root.clone(),
                root_body: thread
                    .root_event
                    .as_ref()
                    .and_then(crate::persona::authored_body),
                unread: thread.unread,
                mentions: thread.mentions,
                latest_event_id: str_at(latest, "/event_id").unwrap_or_default().to_owned(),
                latest_sender: sender,
                latest_sender_name: sender_name,
                latest_persona: crate::persona::persona_in(latest.get("content")),
                latest_body: crate::persona::authored_body(latest),
                latest_timestamp: latest
                    .get("origin_server_ts")
                    .and_then(Value::as_u64)
                    .unwrap_or_default(),
            });
        }
        Ok(threads)
    }
}

impl WizardClient {
    /// Calls `on_update` with every room's account data of one type (`[roomId, content]`
    /// pairs) now and whenever one of them changes, e.g. the favourite tag orders in `m.tag`.
    pub async fn watch_room_account_data(
        &self,
        event_type: &str,
        mut on_update: impl FnMut(Vec<(String, Value)>),
    ) {
        use matrix_sdk::ruma::events::{AnyRoomAccountDataEvent, RoomAccountDataEventType};
        let (sender, mut receiver) = futures_channel::mpsc::unbounded::<(String, Value)>();
        let wanted = event_type.to_owned();
        let handle =
            self.sdk()
                .add_event_handler(move |raw: Raw<AnyRoomAccountDataEvent>, room: Room| {
                    let sender = sender.clone();
                    let wanted = wanted.clone();
                    async move {
                        let Ok(event) = raw.deserialize_as_unchecked::<Value>() else {
                            return;
                        };
                        if str_at(&event, "/type") != Some(wanted.as_str()) {
                            return;
                        }
                        let content = event.get("content").cloned().unwrap_or(Value::Null);
                        let _ = sender.unbounded_send((room.room_id().to_string(), content));
                    }
                });
        let _guard = self.sdk().event_handler_drop_guard(handle);
        let kind = RoomAccountDataEventType::from(event_type);
        let mut contents = std::collections::BTreeMap::new();
        for room in self.sdk().rooms() {
            let Ok(Some(raw)) = room.account_data(kind.clone()).await else {
                continue;
            };
            if let Some(content) = raw
                .deserialize_as_unchecked::<Value>()
                .ok()
                .and_then(|event| event.get("content").cloned())
            {
                contents.insert(room.room_id().to_string(), content);
            }
        }
        on_update(contents.clone().into_iter().collect());
        while let Some(first) = receiver.next().await {
            let mut changed = vec![first];
            while let Ok(next) = receiver.try_recv() {
                changed.push(next);
            }
            for (room_id, content) in changed {
                contents.insert(room_id, content);
            }
            on_update(contents.clone().into_iter().collect());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_counts_conversation_events_only() {
        let event = |event_type: &str, content: Value| serde_json::json!({ "type": event_type, "sender": "@a:x", "content": content });
        let message = |content: Value| event("m.room.message", content);
        let counts = |e: &Value| is_activity(e, false);
        for msgtype in [
            "m.text",
            "m.emote",
            "m.notice",
            "m.image",
            "m.video",
            "m.audio",
            "m.file",
            "m.location",
            "m.gallery",
        ] {
            assert!(counts(&message(
                serde_json::json!({ "msgtype": msgtype, "body": "" })
            )));
        }
        assert!(counts(&message(
            serde_json::json!({ "msgtype": "org.example.custom", "body": "hi" })
        )));
        assert!(!counts(&message(
            serde_json::json!({ "msgtype": "org.example.custom", "body": " " })
        )));
        assert!(!counts(&message(
            serde_json::json!({ "msgtype": "m.key.verification.request", "body": "verify" })
        )));
        assert!(!counts(&message(serde_json::json!({
            "msgtype": "m.text",
            "body": "* fixed",
            "m.relates_to": { "rel_type": "m.replace", "event_id": "$e" },
        }))));
        assert!(counts(&message(serde_json::json!({
            "msgtype": "m.text",
            "body": "in a thread",
            "m.relates_to": { "rel_type": "m.thread", "event_id": "$e" },
        }))));
        let mut redacted = message(serde_json::json!({}));
        redacted["unsigned"] = serde_json::json!({ "redacted_because": {} });
        assert!(counts(&redacted));

        for counted in [
            "m.sticker",
            "m.poll.start",
            "org.matrix.msc3381.poll.start",
            "m.room.encrypted",
            "m.rtc.notification",
            "org.matrix.msc4075.rtc.notification",
            "m.call.notify",
            "org.matrix.msc4075.call.notify",
        ] {
            assert!(counts(&event(counted, serde_json::json!({}))), "{counted}");
        }
        assert!(!counts(&event(
            "m.room.encrypted",
            serde_json::json!({ "m.relates_to": { "rel_type": "m.replace", "event_id": "$e" } }),
        )));

        for ignored in [
            "m.reaction",
            "m.room.redaction",
            "m.poll.response",
            "org.matrix.msc3381.poll.response",
            "m.poll.end",
            "org.matrix.msc3381.poll.end",
            "m.call.hangup",
            "org.example.unknown",
        ] {
            assert!(!counts(&event(ignored, serde_json::json!({}))), "{ignored}");
        }
        for state in [
            "m.room.member",
            "m.room.name",
            "m.room.topic",
            "m.call.member",
            "org.matrix.msc3401.call.member",
            "im.vector.modular.widgets",
            "m.space.child",
        ] {
            let mut e = event(
                state,
                serde_json::json!({ "membership": "join", "displayname": "New" }),
            );
            e["state_key"] = Value::String("@a:x".into());
            assert!(!counts(&e), "{state}");
        }

        let invite = event("m.call.invite", serde_json::json!({ "call_id": "c" }));
        assert!(is_activity(&invite, true));
        assert!(!is_activity(&invite, false));
    }

    #[test]
    fn last_message_shows_formatted_text() {
        let event = serde_json::json!({
            "type": "m.room.message",
            "sender": "@a:x",
            "origin_server_ts": 1,
            "content": {
                "msgtype": "m.text",
                "body": "# News\n**bold**",
                "format": "org.matrix.custom.html",
                "formatted_body": "<h1>News</h1>\n<p><strong>bold</strong></p>",
            },
        });
        assert_eq!(last_message_of(&event).unwrap().body, "News bold");
    }

    #[test]
    fn last_message_of_galleries_and_unknown_msgtypes() {
        let event = |content: Value| serde_json::json!({ "type": "m.room.message", "sender": "@a:x", "content": content });
        let kind = |content: Value| last_message_of(&event(content)).map(|m| (m.kind, m.body));
        assert_eq!(
            kind(serde_json::json!({ "msgtype": "m.gallery", "body": "Trip", "itemtypes": [] })),
            Some(("text".into(), "Trip".into()))
        );
        assert_eq!(
            kind(
                serde_json::json!({ "msgtype": "dm.filament.gallery", "body": "", "itemtypes": [] })
            ),
            Some(("image".into(), String::new()))
        );
        assert_eq!(
            kind(serde_json::json!({ "msgtype": "org.example.custom", "body": "hi" })),
            Some(("text".into(), "hi".into()))
        );
        assert_eq!(
            kind(serde_json::json!({ "msgtype": "org.example.custom", "body": "" })),
            None
        );
    }
}
