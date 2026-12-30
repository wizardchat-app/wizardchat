use std::{
    collections::{HashMap, HashSet},
    future::IntoFuture,
    sync::{Arc, Mutex},
    time::Duration,
};

use futures_util::{stream, Stream, StreamExt};
use matrix_sdk::{
    config::RequestConfig,
    ruma::{
        api::client::{
            membership::joined_rooms::v3::Request as JoinedRoomsRequest,
            state::get_state_event_for_key::v3::{Request as StateEventRequest, StateEventFormat},
            sync::sync_events::msc4186,
        },
        events::{direct::DirectEventContent, AnySyncStateEvent, StateEventType},
        serde::Raw,
        uint, OwnedRoomId, RoomId,
    },
    Room, RoomState,
};
use matrix_sdk_base::{RawStateEventWithKeys, RoomInfoNotableUpdateReasons};
use matrix_sdk_ui::room_list_service::{self, RoomList, RoomListLoadingState, RoomListService};
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast::error::RecvError;

use crate::{
    rooms::{parse_user_id, RoomSummary},
    Error, Result, WizardClient,
};

const STORE_KEY: &[u8] = b"wizardchat.joined_here";

/// What the invite showed of a room this device joined, for as long as the room has no state
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct JoinedHere {
    name: Option<String>,
    avatar_url: Option<String>,
    dm_user_id: Option<String>,
    dm_user_name: Option<String>,
    dm_user_avatar: Option<String>,
}

impl JoinedHere {
    pub(crate) fn from_summary(summary: &RoomSummary) -> Self {
        Self {
            name: summary.name.clone(),
            avatar_url: summary.avatar_url.clone(),
            dm_user_id: summary.dm_user_id.clone(),
            dm_user_name: summary.dm_user_name.clone(),
            dm_user_avatar: summary.dm_user_avatar.clone(),
        }
    }

    pub(crate) fn dm_user_id(&self) -> Option<&str> {
        self.dm_user_id.as_deref()
    }
}

type Rooms = HashMap<OwnedRoomId, JoinedHere>;

struct JoinedElsewhere {
    room: Room,
    shown_as: RoomState,
    state: Vec<Raw<AnySyncStateEvent>>,
}

/// Rooms whose membership the sync got wrong, with the state they were wrongly shown in
#[derive(Default)]
pub(crate) struct ChangedElsewhere {
    left: Vec<(Room, RoomState)>,
    joined: Vec<JoinedElsewhere>,
}

/// Rooms known to be joined whose `m.room.create` hasn't synced yet. A remote join with partial
/// state can take minutes to deliver it, and the room list mustn't take them for ghost rooms.
pub(crate) struct JoinedHereState {
    rooms: Arc<Mutex<Option<Rooms>>>,
    changes: tokio::sync::watch::Sender<u64>,
}

impl Default for JoinedHereState {
    fn default() -> Self {
        Self {
            rooms: Default::default(),
            changes: tokio::sync::watch::channel(0).0,
        }
    }
}

fn pending(room: &Room) -> bool {
    room.create_content().is_none()
        && matches!(room.state(), RoomState::Joined | RoomState::Invited)
}

impl WizardClient {
    async fn joined_here_rooms(&self) -> Arc<Mutex<Option<Rooms>>> {
        let state = &self.joined_here;
        if state.rooms.lock().expect("joined here").is_some() {
            return state.rooms.clone();
        }
        let mut stored: Rooms = self
            .sdk()
            .state_store()
            .get_custom_value(STORE_KEY)
            .await
            .ok()
            .flatten()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let before = stored.len();
        stored.retain(|id, _| self.sdk().get_room(id).is_some_and(|room| pending(&room)));
        let pruned = stored.len() != before;
        {
            let mut rooms = state.rooms.lock().expect("joined here");
            if rooms.is_none() {
                *rooms = Some(stored);
            }
        }
        if pruned {
            self.save_joined_here().await;
        }
        state.rooms.clone()
    }

    async fn save_joined_here(&self) {
        let bytes = {
            let rooms = self.joined_here.rooms.lock().expect("joined here");
            serde_json::to_vec(rooms.as_ref().unwrap_or(&Rooms::new())).unwrap_or_default()
        };
        if let Err(e) = self
            .sdk()
            .state_store()
            .set_custom_value(STORE_KEY, bytes)
            .await
        {
            tracing::warn!("Couldn't save the rooms joined here: {e}");
        }
    }

    /// Remembers a room this device is joining before the join request, so the room list shows
    /// it as soon as the SDK counts it as joined. Returns whether it was new.
    pub(crate) async fn remember_join(&self, room_id: &RoomId, info: JoinedHere) -> bool {
        let rooms = self.joined_here_rooms().await;
        let added = {
            let mut rooms = rooms.lock().expect("joined here");
            let rooms = rooms.get_or_insert_with(Rooms::new);
            match rooms.get_mut(room_id) {
                Some(existing) if *existing == JoinedHere::default() => {
                    *existing = info;
                    false
                }
                Some(_) => false,
                None => {
                    rooms.insert(room_id.to_owned(), info);
                    true
                }
            }
        };
        self.save_joined_here().await;
        self.joined_here.changes.send_modify(|n| *n += 1);
        added
    }

    pub(crate) async fn forget_join(&self, room_id: &RoomId) {
        let removed = self
            .joined_here
            .rooms
            .lock()
            .expect("joined here")
            .as_mut()
            .and_then(|rooms| rooms.remove(room_id))
            .is_some();
        if removed {
            self.save_joined_here().await;
            self.joined_here.changes.send_modify(|n| *n += 1);
        }
    }

    /// Drops the rooms among `rooms` whose state has arrived or that were left
    pub(crate) async fn settle_joins(&self, rooms: &[Room]) {
        let removed = {
            let mut guard = self.joined_here.rooms.lock().expect("joined here");
            let Some(joined) = guard.as_mut() else {
                return;
            };
            let before = joined.len();
            for room in rooms {
                if !pending(room) {
                    joined.remove(room.room_id());
                }
            }
            joined.len() != before
        };
        if removed {
            self.save_joined_here().await;
        }
    }

    /// A filter that is true for rooms joined here that are still waiting for their state
    pub(crate) async fn joined_here_filter(&self) -> impl Fn(&RoomId) -> bool + Send + Sync {
        let rooms = self.joined_here_rooms().await;
        move |id| {
            rooms
                .lock()
                .expect("joined here")
                .as_ref()
                .is_some_and(|rooms| rooms.contains_key(id))
        }
    }

    // SDK workaround (0.21): it only believes the sync, which can miss joins and leaves elsewhere
    /// Rooms joined or left on another device that the sync didn't tell about. Synapse skips rooms
    /// left during a break and can send joined ones without their state. Continuwuity never tells
    /// sliding sync about left rooms, nor that a known room is joined now: the room count drops, or
    /// the room gets an update.
    pub(crate) fn memberships_elsewhere(
        &self,
        service: &RoomListService,
        list: &RoomList,
    ) -> impl Stream<Item = ChangedElsewhere> + '_ {
        use room_list_service::State;
        enum Hint {
            Sync(State),
            Count(Option<u32>),
            Room,
        }
        let states = service.state();
        let states = stream::iter([states.get()]).chain(states).map(Hint::Sync);
        let counts = list.loading_state().map(|state| {
            Hint::Count(match state {
                RoomListLoadingState::Loaded {
                    maximum_number_of_rooms,
                } => maximum_number_of_rooms,
                RoomListLoadingState::NotLoaded => None,
            })
        });
        let hints = stream::select(
            stream::select(states, counts),
            self.unexpected_room_updates().map(|()| Hint::Room),
        )
        .ready_chunks(64);
        stream::unfold(
            (Box::pin(hints), true, None),
            move |(mut hints, mut behind, mut count)| async move {
                loop {
                    let mut check = false;
                    for hint in hints.next().await? {
                        match hint {
                            Hint::Sync(state) => {
                                behind |= state != State::Running;
                                check |= behind
                                    && matches!(
                                        state,
                                        State::SettingUp | State::Recovering | State::Running
                                    );
                            }
                            Hint::Count(new) => {
                                check |= new.is_some() && count.is_some() && new != count;
                                count = new;
                            }
                            Hint::Room => check = true,
                        }
                    }
                    if !check {
                        continue;
                    }
                    match self.changed_elsewhere(count).await {
                        Ok(changed) => return Some((changed, (hints, false, count))),
                        Err(e) => {
                            tracing::warn!("Couldn't check for missed joins and leaves: {e}");
                            behind = true;
                        }
                    }
                }
            },
        )
    }

    /// Rooms that got something new but aren't joined as far as we know, or lack their state
    fn unexpected_room_updates(&self) -> impl Stream<Item = ()> + '_ {
        let changes = self.sdk().room_info_notable_update_receiver();
        stream::unfold(changes, move |mut changes| async move {
            loop {
                let update = match changes.recv().await {
                    Ok(update) => update,
                    Err(RecvError::Lagged(_)) => return Some(((), changes)),
                    Err(RecvError::Closed) => return None,
                };
                let Some(room) = self.sdk().get_room(&update.room_id) else {
                    continue;
                };
                let unexpected = if room.state() == RoomState::Joined {
                    room.create_content().is_none()
                        && !self.joined_here_filter().await(room.room_id())
                } else {
                    let reasons = update.reasons;
                    reasons.intersects(
                        RoomInfoNotableUpdateReasons::RECENCY_STAMP
                            | RoomInfoNotableUpdateReasons::NONE,
                    ) && !reasons.contains(RoomInfoNotableUpdateReasons::MEMBERSHIP)
                };
                if unexpected {
                    return Some(((), changes));
                }
            }
        })
    }

    async fn changed_elsewhere(&self, count: Option<u32>) -> Result<ChangedElsewhere> {
        let rooms: Vec<(Room, RoomState)> = self
            .sdk()
            .rooms()
            .into_iter()
            .map(|room| {
                let state = room.state();
                (room, state)
            })
            .collect();
        let joined: HashSet<OwnedRoomId> = self
            .sdk()
            .send(JoinedRoomsRequest::new())
            .await?
            .joined_rooms
            .into_iter()
            .collect();
        let mut left = Vec::new();
        let mut missed = Vec::new();
        let mut invites = Vec::new();
        for (room, state) in rooms {
            match (state, joined.contains(room.room_id())) {
                (RoomState::Joined, false) => left.push((room, state)),
                (RoomState::Joined, true) if room.create_content().is_some() => {}
                (_, true) => missed.push((room, state)),
                (RoomState::Invited, false) => invites.push((room, state)),
                _ => {}
            }
        }
        let expected = joined.len() + invites.len();
        if !invites.is_empty() && count.is_none_or(|count| (count as usize) < expected) {
            match self.open_invites().await {
                Ok(open) => left.extend(
                    invites
                        .into_iter()
                        .filter(|(room, _)| !open.contains(room.room_id())),
                ),
                Err(e) => tracing::warn!("Couldn't check for invites answered elsewhere: {e}"),
            }
        }
        Ok(ChangedElsewhere {
            left,
            joined: self.load_missing_state(missed).await,
        })
    }

    async fn open_invites(&self) -> Result<HashSet<OwnedRoomId>> {
        let mut list = msc4186::request::List::default();
        list.ranges = vec![(uint!(0), uint!(999))];
        let mut filters = msc4186::request::ListFilters::default();
        filters.is_invite = Some(true);
        list.filters = Some(filters);
        let mut request = msc4186::Request::new();
        request.conn_id = Some("invites".to_owned());
        request.timeout = Some(Duration::ZERO);
        request.lists.insert("invites".to_owned(), list);
        Ok(self.sdk().send(request).await?.rooms.into_keys().collect())
    }

    pub(crate) async fn apply_elsewhere(&self, changed: ChangedElsewhere) {
        for (room, shown_as) in changed.left {
            if room.state() != shown_as {
                continue;
            }
            if let Err(e) = self.mark_left(&room).await {
                tracing::warn!("Couldn't mark {} as left: {e}", room.room_id());
            }
        }
        for joined in changed.joined {
            self.show_joined_elsewhere(joined).await;
        }
    }

    /// Skips rooms whose encryption is unknown: messages there could be sent in plain text
    async fn load_missing_state(&self, rooms: Vec<(Room, RoomState)>) -> Vec<JoinedElsewhere> {
        stream::iter(rooms)
            .map(|(room, shown_as)| async move {
                let load = |event_type: StateEventType| {
                    let mut request = StateEventRequest::new(
                        room.room_id().to_owned(),
                        event_type,
                        String::new(),
                    );
                    request.format = StateEventFormat::Event;
                    self.sdk()
                        .send(request)
                        .with_request_config(RequestConfig::short_retry())
                        .into_future()
                };
                let (create, encryption, name, avatar) = futures_util::join!(
                    load(StateEventType::RoomCreate),
                    load(StateEventType::RoomEncryption),
                    load(StateEventType::RoomName),
                    load(StateEventType::RoomAvatar),
                );
                if let Err(e) = &encryption {
                    let unencrypted = e
                        .as_client_api_error()
                        .is_some_and(|e| e.status_code.as_u16() == 404);
                    if !unencrypted {
                        tracing::warn!("Couldn't load the state of {}: {e}", room.room_id());
                        return None;
                    }
                }
                let state = [create, encryption, name, avatar]
                    .into_iter()
                    .flatten()
                    .map(|response| Raw::from_json(response.event_or_content))
                    .collect();
                Some(JoinedElsewhere {
                    room,
                    shown_as,
                    state,
                })
            })
            .buffer_unordered(4)
            .filter_map(|joined| async { joined })
            .collect()
            .await
    }

    async fn show_joined_elsewhere(&self, joined: JoinedElsewhere) {
        let JoinedElsewhere {
            room,
            shown_as,
            state,
        } = joined;
        let complete = shown_as == RoomState::Joined && room.create_content().is_some();
        if room.state() != shown_as || complete {
            return;
        }
        let saved = room
            .update_and_save_room_info(|mut info| {
                info.mark_as_joined();
                if shown_as != RoomState::Joined {
                    info.mark_members_missing();
                }
                for mut event in state
                    .into_iter()
                    .filter_map(RawStateEventWithKeys::try_from_raw_state_event)
                {
                    info.handle_state_event(&mut event);
                }
                (info, RoomInfoNotableUpdateReasons::MEMBERSHIP)
            })
            .await;
        if let Err(e) = saved {
            tracing::warn!("Couldn't save the state of {}: {e}", room.room_id());
        }
        if room.create_content().is_none() {
            self.remember_join(room.room_id(), JoinedHere::default())
                .await;
        } else if room.is_space() {
            self.joined_here.changes.send_modify(|n| *n += 1);
        }
    }

    pub(crate) fn joined_here_changes(&self) -> impl Stream<Item = ()> {
        stream::unfold(self.joined_here.changes.subscribe(), |mut changes| async {
            changes.changed().await.ok()?;
            Some(((), changes))
        })
    }

    /// Adds a room to the user's DMs with `user_id`, without loading its members first
    pub(crate) async fn mark_direct(&self, room_id: &RoomId, user_id: &str) -> Result<()> {
        let user = parse_user_id(user_id)?;
        self.update_direct(|content| {
            let rooms = content.entry(user.to_owned().into()).or_default();
            if !rooms.iter().any(|id| id == room_id) {
                rooms.push(room_id.to_owned());
            }
        })
        .await
    }

    /// Changes the user's DM list, and saves it only if that made a difference
    pub(crate) async fn update_direct(
        &self,
        change: impl FnOnce(&mut DirectEventContent),
    ) -> Result<()> {
        let account = self.sdk().account();
        let mut content = account
            .account_data::<DirectEventContent>()
            .await?
            .map(|raw| raw.deserialize())
            .transpose()
            .map_err(|e| Error::Sdk(e.to_string()))?
            .unwrap_or_default();
        let before = content.clone();
        change(&mut content);
        if content.0 != before.0 {
            account.set_account_data(content).await?;
        }
        Ok(())
    }

    /// A joined room without its state yet is named as in the invite
    pub(crate) fn apply_joined_here(&self, room: &Room, summary: &mut RoomSummary) {
        if room.state() != RoomState::Joined || room.create_content().is_some() {
            return;
        }
        let guard = self.joined_here.rooms.lock().expect("joined here");
        let Some(info) = guard.as_ref().and_then(|rooms| rooms.get(room.room_id())) else {
            return;
        };
        summary.name = summary.name.take().or_else(|| info.name.clone());
        summary.avatar_url = summary
            .avatar_url
            .take()
            .or_else(|| info.avatar_url.clone());
        summary.dm_user_id = summary
            .dm_user_id
            .take()
            .or_else(|| info.dm_user_id.clone());
        summary.dm_user_name = summary
            .dm_user_name
            .take()
            .or_else(|| info.dm_user_name.clone());
        summary.dm_user_avatar = summary
            .dm_user_avatar
            .take()
            .or_else(|| info.dm_user_avatar.clone());
        summary.is_direct = summary.dm_user_id.is_some();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stored_rooms_round_trip() {
        let mut rooms = Rooms::new();
        rooms.insert(
            "!abc".try_into().unwrap(),
            JoinedHere {
                name: Some("Alice".into()),
                dm_user_id: Some("@alice:hs1".into()),
                ..Default::default()
            },
        );
        let bytes = serde_json::to_vec(&rooms).unwrap();
        let back: Rooms = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(back, rooms);
    }
}
