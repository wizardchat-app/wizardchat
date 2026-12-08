use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use futures_util::{stream, Stream};
use matrix_sdk::{
    ruma::{OwnedRoomId, RoomId},
    Room, RoomState,
};
use serde::{Deserialize, Serialize};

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

/// Rooms joined on this device whose `m.room.create` hasn't synced yet. A remote join with partial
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

    pub(crate) fn joined_here_changes(&self) -> impl Stream<Item = ()> {
        stream::unfold(self.joined_here.changes.subscribe(), |mut changes| async {
            changes.changed().await.ok()?;
            Some(((), changes))
        })
    }

    /// Adds a room to the user's DMs with `user_id`, without loading its members first
    pub(crate) async fn mark_direct(&self, room_id: &RoomId, user_id: &str) -> Result<()> {
        use matrix_sdk::ruma::events::direct::DirectEventContent;
        let user = parse_user_id(user_id)?;
        let account = self.sdk().account();
        let mut content = account
            .account_data::<DirectEventContent>()
            .await?
            .map(|raw| raw.deserialize())
            .transpose()
            .map_err(|e| Error::Sdk(e.to_string()))?
            .unwrap_or_default();
        let rooms = content.entry(user.to_owned().into()).or_default();
        if rooms.iter().any(|id| id == room_id) {
            return Ok(());
        }
        rooms.push(room_id.to_owned());
        account.set_account_data(content).await?;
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
