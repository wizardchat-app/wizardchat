//! SDK workaround (0.21): in the browser, `Room::sync_members` blocks everything else while it
//! stores a big room's members, after every start. This stores only changes, in small steps.

use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    sync::Arc,
    time::Duration,
};

use futures_util::future::join_all;
use matrix_sdk::{
    deserialized_responses::{DisplayName, RawAnySyncOrStrippedState},
    ruma::{
        api::client::{
            membership::get_member_events::v3::Request,
            state::get_state_event_for_key::v3::{Request as StateEventRequest, StateEventFormat},
        },
        events::{
            room::member::{MembershipState, RoomMemberEvent, SyncRoomMemberEvent},
            StateEventType,
        },
        serde::Raw,
        OwnedEventId, OwnedRoomId, OwnedUserId, RoomId,
    },
    sleep::sleep,
    EncryptionState, Room, RoomMemberships, RoomState, StateChanges,
};
use matrix_sdk_base::{RoomInfoNotableUpdateReasons, RoomMembersUpdate};
use tokio::sync::{
    broadcast::{error::TryRecvError, Receiver},
    watch, Mutex,
};

use crate::{opening::Opening, Result, WizardClient};

const BIG_ROOM: u64 = 200;
const STEP: usize = 100;
const SLOW_SERVER: Duration = Duration::from_secs(1);
const MAX_SINGLE_MEMBERS: usize = 20;

#[derive(Default)]
pub(crate) struct MemberSync {
    /// Rooms whose members are being loaded (`false`) or stored (`true`)
    rooms: watch::Sender<BTreeMap<OwnedRoomId, bool>>,
    store: Arc<Mutex<()>>,
}

struct Syncing(watch::Sender<BTreeMap<OwnedRoomId, bool>>, OwnedRoomId);

impl Syncing {
    fn loaded(&self) {
        self.0.send_modify(|rooms| {
            rooms.insert(self.1.clone(), true);
        });
    }
}

impl Drop for Syncing {
    fn drop(&mut self) {
        self.0.send_modify(|rooms| {
            rooms.remove(&self.1);
        });
    }
}

impl MemberSync {
    async fn start(&self, room_id: &RoomId) -> Syncing {
        let start = |rooms: &mut BTreeMap<_, _>| {
            let free = !rooms.contains_key(room_id);
            if free {
                rooms.insert(room_id.to_owned(), false);
            }
            free
        };
        while !self.rooms.send_if_modified(start) {
            self.finished(room_id).await;
        }
        Syncing(self.rooms.clone(), room_id.to_owned())
    }

    async fn finished(&self, room_id: &RoomId) {
        let mut rooms = self.rooms.subscribe();
        let _ = rooms.wait_for(|rooms| !rooms.contains_key(room_id)).await;
    }

    fn is_loaded(&self, room_id: &RoomId) -> bool {
        self.rooms.borrow().get(room_id) == Some(&true)
    }
}

impl WizardClient {
    pub(crate) async fn sync_members(&self, room: &Room) -> Result<()> {
        if self.fetch_members(room).await?.is_some() {
            self.member_sync.finished(room.room_id()).await;
        }
        Ok(room.sync_members().await?)
    }

    /// `None` when the store has them.
    pub(crate) async fn fetch_members(
        &self,
        room: &Room,
    ) -> Result<Option<Vec<SyncRoomMemberEvent>>> {
        let in_steps = cfg!(target_family = "wasm")
            && room.joined_members_count() > BIG_ROOM
            && is_plain(room);
        if !in_steps {
            room.sync_members().await?;
            return Ok(None);
        }
        let syncing = self.member_sync.start(room.room_id()).await;
        if room.are_members_synced() {
            return Ok(None);
        }
        let updates = room.room_member_updates_sender.subscribe();
        let response = room
            .client()
            .send(Request::new(room.room_id().to_owned()))
            .await
            .map_err(matrix_sdk::Error::from)?;
        syncing.loaded();
        self.opening.messages_loaded().await;
        let members = parsed(&response.chunk)
            .into_iter()
            .map(|(_, m)| m)
            .collect();

        let (room, opening, store) = (
            room.clone(),
            self.opening.clone(),
            self.member_sync.store.clone(),
        );
        matrix_sdk::executor::spawn(async move {
            let _syncing = syncing;
            let _one_at_a_time = store.lock().await;
            if let Err(error) = store_members(&room, &opening, &response.chunk, updates).await {
                tracing::warn!("storing the members failed: {error}");
            }
        });
        Ok(Some(members))
    }

    /// Empty if the server is quick to send all members, as those include the people in the chat.
    pub(crate) async fn fetch_chat_members(&self, room: &Room) -> Result<Vec<SyncRoomMemberEvent>> {
        sleep(SLOW_SERVER).await;
        let room_id = room.room_id();
        if room.are_members_synced() || self.member_sync.is_loaded(room_id) {
            return Ok(Vec::new());
        }
        let known: BTreeSet<_> = room
            .client()
            .state_store()
            .get_user_ids(room_id, RoomMemberships::empty())
            .await
            .map_err(matrix_sdk::Error::from)?
            .into_iter()
            .collect();
        let unknown = self.recent_timelines.people_in(room_id).await;
        let requests = unknown
            .into_iter()
            .filter(|user_id| !known.contains(user_id))
            .take(MAX_SINGLE_MEMBERS)
            .map(|user_id| async move {
                let mut request = StateEventRequest::new(
                    room_id.to_owned(),
                    StateEventType::RoomMember,
                    user_id.to_string(),
                );
                request.format = StateEventFormat::Event;
                let response = room.client().send(request).await.ok()?;
                let raw: Raw<RoomMemberEvent> = Raw::from_json(response.event_or_content);
                Some(raw.deserialize().ok()?.into())
            });
        Ok(join_all(requests).await.into_iter().flatten().collect())
    }
}

/// For encrypted rooms, the SDK also starts to track the members' devices.
fn is_plain(room: &Room) -> bool {
    room.state() == RoomState::Joined && room.encryption_state() == EncryptionState::NotEncrypted
}

/// Leaves the members marked as missing if it is unclear which ones changed meanwhile.
async fn store_members(
    room: &Room,
    opening: &Opening,
    events: &[Raw<RoomMemberEvent>],
    mut updates: Receiver<RoomMembersUpdate>,
) -> Result<()> {
    let room_id = room.room_id();
    let mut newer = BTreeSet::new();
    let mut names: HashMap<DisplayName, BTreeSet<OwnedUserId>> = HashMap::new();
    for step in events.chunks(STEP) {
        opening.messages_loaded().await;
        let members = parsed(step);
        for (_, member) in &members {
            if let SyncRoomMemberEvent::Original(event) = member {
                let content = &event.content;
                if matches!(
                    content.membership,
                    MembershipState::Join | MembershipState::Invite
                ) {
                    if let Some(name) = &content.displayname {
                        names
                            .entry(DisplayName::new(name))
                            .or_default()
                            .insert(event.state_key.clone());
                    }
                }
            }
        }
        let stored = stored_events(room, &members).await?;
        if !note_updates(&mut updates, &mut newer) {
            return Ok(());
        }
        let changes = changes_of(room, members, |user_id, event_id| {
            newer.contains(user_id) || stored.get(user_id) == Some(event_id)
        });
        if !changes.state.is_empty() {
            save(room, &changes).await?;
        }
    }

    let all: Vec<DisplayName> = names.keys().cloned().collect();
    for step in all.chunks(STEP) {
        opening.messages_loaded().await;
        let stored = room
            .client()
            .state_store()
            .get_users_with_display_names(room_id, step)
            .await
            .map_err(matrix_sdk::Error::from)?;
        if !note_updates(&mut updates, &mut newer) {
            return Ok(());
        }
        let none = BTreeSet::new();
        let changed: HashMap<_, _> = step
            .iter()
            .filter_map(|name| {
                let stored = stored.get(name).unwrap_or(&none);
                let users: BTreeSet<_> = names[name]
                    .difference(&newer)
                    .chain(stored.intersection(&newer))
                    .cloned()
                    .collect();
                (users != *stored).then(|| (name.clone(), users))
            })
            .collect();
        if !changed.is_empty() {
            let mut changes = StateChanges::default();
            changes.ambiguity_maps.insert(room_id.to_owned(), changed);
            save(room, &changes).await?;
        }
    }

    if !is_plain(room) {
        return Ok(());
    }
    room.update_and_save_room_info(|mut info| {
        info.mark_members_synced();
        (info, RoomInfoNotableUpdateReasons::empty())
    })
    .await
    .map_err(matrix_sdk::Error::from)?;
    let _ = room
        .room_member_updates_sender
        .send(RoomMembersUpdate::FullReload);
    room.update_active_service_members()
        .await
        .map_err(matrix_sdk::Error::from)?;
    Ok(())
}

type Parsed<'a> = (&'a Raw<RoomMemberEvent>, SyncRoomMemberEvent);

fn parsed(events: &[Raw<RoomMemberEvent>]) -> Vec<Parsed<'_>> {
    events
        .iter()
        .filter_map(|raw| Some((raw, raw.deserialize().ok()?.into())))
        .collect()
}

/// `false` if some were missed.
fn note_updates(
    updates: &mut Receiver<RoomMembersUpdate>,
    newer: &mut BTreeSet<OwnedUserId>,
) -> bool {
    loop {
        match updates.try_recv() {
            Ok(RoomMembersUpdate::Partial { user_ids, .. }) => newer.extend(user_ids),
            Err(TryRecvError::Empty) => return true,
            _ => return false,
        }
    }
}

async fn stored_events(
    room: &Room,
    members: &[Parsed<'_>],
) -> Result<BTreeMap<OwnedUserId, OwnedEventId>> {
    let users: Vec<&str> = members
        .iter()
        .map(|(_, m)| m.state_key().as_str())
        .collect();
    let events = room
        .client()
        .state_store()
        .get_state_events_for_keys(room.room_id(), StateEventType::RoomMember, &users)
        .await
        .map_err(matrix_sdk::Error::from)?;
    Ok(events
        .into_iter()
        .filter_map(|event| match event {
            RawAnySyncOrStrippedState::Sync(raw) => Some((
                raw.get_field("state_key").ok()??,
                raw.get_field("event_id").ok()??,
            )),
            RawAnySyncOrStrippedState::Stripped(_) => None,
        })
        .collect())
}

fn changes_of(
    room: &Room,
    members: Vec<Parsed<'_>>,
    skip: impl Fn(&OwnedUserId, &OwnedEventId) -> bool,
) -> StateChanges {
    let mut state = BTreeMap::new();
    let mut profiles = BTreeMap::new();
    let mut without_profile = Vec::new();
    for (raw, member) in members {
        let user_id = member.state_key().clone();
        if skip(&user_id, &member.event_id().to_owned()) {
            continue;
        }
        match member.membership() {
            MembershipState::Invite | MembershipState::Ban => without_profile.push(user_id.clone()),
            MembershipState::Leave => {}
            _ if *member.sender() == user_id => {
                profiles.insert(user_id.clone(), (&member).into());
            }
            _ => {}
        }
        state.insert(user_id.to_string(), raw.clone().cast());
    }
    let mut changes = StateChanges::default();
    if !state.is_empty() {
        let room_id = room.room_id().to_owned();
        changes.profiles.insert(room_id.clone(), profiles);
        changes
            .profiles_to_delete
            .insert(room_id.clone(), without_profile);
        changes.state.insert(
            room_id,
            BTreeMap::from([(StateEventType::RoomMember, state)]),
        );
    }
    changes
}

async fn save(room: &Room, changes: &StateChanges) -> Result<()> {
    Ok(room
        .client()
        .state_store()
        .save_changes(changes)
        .await
        .map_err(matrix_sdk::Error::from)?)
}
