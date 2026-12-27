//! Stores the older messages of encrypted rooms in the background, so search finds them. They
//! are saved next to the room's timeline, not in it, so open rooms don't change.

use std::time::Duration;

use futures_util::{
    future::{abortable, AbortHandle},
    StreamExt,
};
use matrix_sdk::{
    cross_process_lock::MappedCrossProcessLockState::{Clean, Dirty},
    deserialized_responses::TimelineEvent,
    encryption::backups::BackupState,
    executor::spawn,
    linked_chunk::LinkedChunkId,
    room::MessagesOptions,
    ruma::{api::client::filter::RoomEventFilter, uint, MilliSecondsSinceUnixEpoch, OwnedEventId},
    sleep::sleep,
    timeout::timeout,
    Client, Room,
};
use serde::{Deserialize, Serialize};

use crate::{message_search::MessageTexts, Error, Result};

const START_DELAY: Duration = Duration::from_secs(15);
const PAGE_DELAY: Duration = Duration::from_secs(1);
const RETRY_DELAY: Duration = Duration::from_secs(30);
const RETRIES: u32 = 3;
const REPEAT_DELAY: Duration = Duration::from_secs(60 * 60);
const MAX_AGE_MS: u64 = 365 * 24 * 60 * 60 * 1000;
const MAX_EVENTS: usize = 5000;

#[derive(Default, Serialize, Deserialize)]
struct Progress {
    /// Everything up to this time is stored, back to `next`
    covered: u64,
    next: Option<String>,
    done: bool,
    events: usize,
    /// One of the stored messages; when it's gone, the message store was cleared
    stored: Option<OwnedEventId>,
    /// The backup's keys were fetched, for messages stored before this device was verified
    #[serde(default)]
    unlocked: bool,
}

struct Page {
    newest: Option<u64>,
    oldest: Option<u64>,
    next: Option<String>,
    events: usize,
    stored: Option<OwnedEventId>,
}

pub(crate) fn start(client: &Client, texts: MessageTexts) -> AbortHandle {
    let client = client.downgrade();
    let (load, handle) = abortable(async move {
        sleep(START_DELAY).await;
        loop {
            let Some(strong) = client.get() else {
                break;
            };
            let unlocked = strong.encryption().backups().are_enabled().await;
            let mut states = Box::pin(strong.encryption().backups().state_stream());
            let mut rooms: Vec<Room> = strong
                .joined_rooms()
                .into_iter()
                .filter(|room| room.encryption_state().is_encrypted() && !room.is_space())
                .collect();
            drop(strong);
            rooms.sort_by_key(|room| std::cmp::Reverse(room.recency_stamp()));
            for room in rooms {
                for _ in 0..RETRIES {
                    match load_room(&room, &texts).await {
                        Ok(()) => break,
                        Err(error) => {
                            tracing::warn!("couldn't load older messages for search: {error}");
                            sleep(RETRY_DELAY).await;
                        }
                    }
                }
            }
            let unlocking = async {
                while let Some(state) = states.next().await {
                    if !unlocked && matches!(state, Ok(BackupState::Enabled)) {
                        return;
                    }
                }
                std::future::pending().await
            };
            let _ = timeout(unlocking, REPEAT_DELAY).await;
        }
    });
    spawn(async move {
        let _ = load.await;
    });
    handle
}

async fn load_room(room: &Room, texts: &MessageTexts) -> Result<()> {
    let mut progress = saved_progress(room).await?;
    let is_new = room
        .latest_event_timestamp()
        .is_none_or(|latest| u64::from(latest.0) > progress.covered);
    let backups = room.client().encryption().backups();
    let can_unlock = backups.are_enabled().await;
    if is_new {
        progress.unlocked &= can_unlock;
        let mut page = load_page(room, None, texts).await?;
        let newest = page.newest;
        if progress.covered == 0 {
            progress.next = page.next;
            progress.done = progress.next.is_none();
            progress.events = page.events;
        } else {
            let mut events = page.events;
            while page.oldest.is_none_or(|oldest| oldest > progress.covered) && events < MAX_EVENTS
            {
                let Some(next) = page.next else { break };
                page = load_page(room, Some(next), texts).await?;
                events += page.events;
            }
        }
        progress.covered = newest
            .unwrap_or(progress.covered)
            .clamp(1, u64::from(MilliSecondsSinceUnixEpoch::now().0));
        progress.stored = page.stored.or(progress.stored);
        save_progress(room, &progress).await?;
    }
    while !progress.done {
        let page = load_page(room, progress.next.take(), texts).await?;
        progress.events += page.events;
        let cutoff = u64::from(MilliSecondsSinceUnixEpoch::now().0).saturating_sub(MAX_AGE_MS);
        progress.done = page.next.is_none()
            || page.oldest.is_some_and(|oldest| oldest < cutoff)
            || progress.events >= MAX_EVENTS;
        progress.next = page.next;
        progress.stored = page.stored.or(progress.stored);
        save_progress(room, &progress).await?;
    }
    if can_unlock && !progress.unlocked {
        if has_locked(room).await? {
            backups
                .download_room_keys_for_room(room.room_id())
                .await
                .map_err(sdk_error)?;
        }
        progress.unlocked = true;
        save_progress(room, &progress).await?;
    }
    Ok(())
}

async fn has_locked(room: &Room) -> Result<bool> {
    let client = room.client();
    let store = client.event_cache_store();
    let (Clean(store) | Dirty(store)) = store.lock().await.map_err(sdk_error)?;
    let locked = store
        .get_room_events(room.room_id(), Some("m.room.encrypted"), None)
        .await
        .map_err(sdk_error)?;
    Ok(!locked.is_empty())
}

async fn load_page(room: &Room, from: Option<String>, texts: &MessageTexts) -> Result<Page> {
    let mut options = MessagesOptions::backward();
    options.from = from;
    options.limit = uint!(100);
    let mut filter = RoomEventFilter::default();
    filter.types = Some(vec!["m.room.message".into(), "m.room.encrypted".into()]);
    options.filter = filter;
    let messages = room.messages(options).await?;
    let timestamp = |event: Option<&TimelineEvent>| {
        event
            .and_then(|event| event.raw().get_field("origin_server_ts").ok()?)
            .map(|MilliSecondsSinceUnixEpoch(ms)| u64::from(ms))
    };
    let page = Page {
        newest: timestamp(messages.chunk.first()),
        oldest: timestamp(messages.chunk.last()),
        next: messages.end,
        events: messages.chunk.len().max(1),
        stored: messages
            .chunk
            .last()
            .and_then(|event| event.event_id().map(ToOwned::to_owned)),
    };
    store(room, messages.chunk).await?;
    texts.changed(room.room_id());
    sleep(PAGE_DELAY).await;
    Ok(page)
}

/// Leaves the messages of the timeline alone, which know more, like their threads
async fn store(room: &Room, events: Vec<TimelineEvent>) -> Result<()> {
    let client = room.client();
    let store = client.event_cache_store();
    let (Clean(store) | Dirty(store)) = store.lock().await.map_err(sdk_error)?;
    let ids = events
        .iter()
        .filter_map(|event| event.event_id().map(ToOwned::to_owned))
        .collect();
    let known: Vec<OwnedEventId> = store
        .filter_duplicated_events(LinkedChunkId::Room(room.room_id()), ids)
        .await
        .map_err(sdk_error)?
        .into_iter()
        .map(|(id, _)| id)
        .collect();
    for event in events {
        if event
            .event_id()
            .is_some_and(|id| !known.iter().any(|known| known == id))
        {
            store
                .save_event(room.room_id(), event)
                .await
                .map_err(sdk_error)?;
        }
    }
    Ok(())
}

fn key(room: &Room) -> Vec<u8> {
    format!("wizardchat.search_history.{}", room.room_id()).into_bytes()
}

async fn saved_progress(room: &Room) -> Result<Progress> {
    let client = room.client();
    let saved = client
        .state_store()
        .get_custom_value(&key(room))
        .await
        .map_err(sdk_error)?;
    let progress: Progress = saved
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let Some(id) = &progress.stored else {
        return Ok(progress);
    };
    let store = client.event_cache_store();
    let (Clean(store) | Dirty(store)) = store.lock().await.map_err(sdk_error)?;
    let kept = store
        .find_event(room.room_id(), id)
        .await
        .map_err(sdk_error)?
        .is_some();
    Ok(if kept { progress } else { Progress::default() })
}

async fn save_progress(room: &Room, progress: &Progress) -> Result<()> {
    let bytes = serde_json::to_vec(progress).map_err(sdk_error)?;
    room.client()
        .state_store()
        .set_custom_value_no_read(&key(room), bytes)
        .await
        .map_err(sdk_error)
}

fn sdk_error(error: impl std::fmt::Display) -> Error {
    Error::Sdk(error.to_string())
}
