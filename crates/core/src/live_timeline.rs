// SDK workaround: this whole file can go once matrix-sdk (0.21) keeps threads complete itself

//! Threads miss replies, edits and deletions that arrive in a gap of the room's sync, or before
//! they were opened. They are compared with the server and repaired here.

use std::{collections::HashSet, sync::Arc, time::Duration};

use matrix_sdk::{
    cross_process_lock::MappedCrossProcessLockState::{Clean, Dirty},
    deserialized_responses::TimelineEvent,
    executor::spawn,
    linked_chunk::{ChunkIdentifier, LinkedChunkId, Position, Update},
    room::{IncludeRelations, RelationsOptions},
    ruma::{EventId, OwnedEventId, UInt},
    sleep::sleep,
    sync::RoomUpdate,
    Room,
};
use matrix_sdk_base::event_cache::Gap;
use matrix_sdk_ui::timeline::{Timeline, TimelineFocus};
use tokio::sync::{broadcast::error::RecvError, watch, Mutex};

use crate::{
    deleted_replies::stored_events,
    timeline::{build_timeline, event_count},
    Error, Result,
};

const CHECKED_EVENTS: u32 = 30;
const REPAIRED_EVENTS: u32 = 100;
const SYNC_DELAY: Duration = Duration::from_secs(1);
const POLL: Duration = Duration::from_millis(20);
const POLLS: usize = 100;

/// A room's or thread's timeline. A thread's can be replaced while it is shown.
pub(crate) struct LiveTimeline {
    room: Room,
    current: watch::Sender<Option<Arc<Timeline>>>,
    repairing: Mutex<()>,
}

struct Repaired {
    events: Vec<TimelineEvent>,
    older: Option<String>,
}

impl LiveTimeline {
    pub(crate) fn new(timeline: Timeline) -> Self {
        Self {
            room: timeline.room().clone(),
            current: watch::Sender::new(Some(Arc::new(timeline))),
            repairing: Mutex::default(),
        }
    }

    pub(crate) fn room(&self) -> &Room {
        &self.room
    }

    pub(crate) async fn get(&self) -> Arc<Timeline> {
        next(&mut self.changes()).await
    }

    pub(crate) fn changes(&self) -> watch::Receiver<Option<Arc<Timeline>>> {
        self.current.subscribe()
    }

    /// Repairs the thread now, after every gap in the room's sync and after deletions, which the
    /// SDK sometimes doesn't pass on to threads. Never returns.
    pub(crate) async fn keep_up(self: &Arc<Self>, root: &EventId, paginating: &Arc<Mutex<()>>) {
        let mut updates = self
            .room
            .client()
            .subscribe_to_room_updates(self.room.room_id());
        loop {
            self.catch_up(root, paginating).await;
            loop {
                match updates.recv().await {
                    Ok(RoomUpdate::Joined { updates, .. })
                        if updates.timeline.limited
                            || updates.timeline.events.iter().any(is_redaction) =>
                    {
                        break
                    }
                    Ok(_) => {}
                    Err(RecvError::Lagged(_)) => break,
                    Err(RecvError::Closed) => return std::future::pending().await,
                }
            }
        }
    }

    pub(crate) async fn catch_up(self: &Arc<Self>, root: &EventId, paginating: &Arc<Mutex<()>>) {
        let (this, root, paginating) = (self.clone(), root.to_owned(), paginating.clone());
        // On its own, so closing the thread can't stop it halfway
        let done = spawn(async move {
            let _repairing = this.repairing.lock().await;
            if let Err(error) = this.repair_if_outdated(&root, &paginating).await {
                tracing::warn!("couldn't bring a thread up to date: {error}");
            }
        });
        let _ = done.await;
    }

    async fn repair_if_outdated(&self, root: &OwnedEventId, paginating: &Mutex<()>) -> Result<()> {
        if self.compare(root, CHECKED_EVENTS).await?.is_none() {
            return Ok(());
        }
        // The sync may just not have brought the latest replies yet
        sleep(SYNC_DELAY).await;
        let _paginating = paginating.lock().await;
        let Some(repaired) = self.compare(root, REPAIRED_EVENTS).await? else {
            return Ok(());
        };
        let Some(old) = self.current.send_replace(None) else {
            return Ok(());
        };
        let shown = event_count(&old).await;
        // A thread is only read from the store again once nothing shows it
        for _ in 0..POLLS {
            if Arc::strong_count(&old) == 1 {
                break;
            }
            sleep(POLL).await;
        }
        if Arc::strong_count(&old) > 1 {
            self.current.send_replace(Some(old));
            return Err(Error::Sdk("the thread is in use".into()));
        }
        drop(old);
        let stored = self.store(root, repaired).await;
        let timeline = loop {
            let focus = TimelineFocus::Thread {
                thread_id: root.clone(),
            };
            match build_timeline(&self.room, focus).await {
                Ok(timeline) => break timeline,
                Err(error) => tracing::warn!("couldn't open the repaired thread: {error}"),
            }
            sleep(SYNC_DELAY).await;
        };
        while event_count(&timeline).await < shown {
            if !matches!(timeline.paginate_backwards(50).await, Ok(false)) {
                break;
            }
        }
        self.current.send_replace(Some(Arc::new(timeline)));
        stored
    }

    /// The thread as the server has it, with its deleted replies, when ours differs
    async fn compare(&self, root: &EventId, limit: u32) -> Result<Option<Repaired>> {
        let ours = stored_events(&self.room, root).await.map_err(Error::Sdk)?;
        if ours.is_empty() {
            return Ok(None);
        }
        let options = RelationsOptions {
            limit: Some(UInt::from(limit)),
            include_relations: IncludeRelations::AllRelations,
            recurse: true,
            ..Default::default()
        };
        let relations = self.room.relations(root.to_owned(), options).await?;
        let (mut events, older) = (relations.chunk, relations.next_batch_token);
        events.reverse();
        let mut outdated = lacks_newer(&ids(&events), &ids(&ours));

        let theirs: HashSet<OwnedEventId> = ids(&events).into_iter().collect();
        let mut covered = older.is_none();
        let mut deleted = vec![];
        let mut after = older.is_none().then(|| root.to_owned());
        for event in ours {
            let Some(id) = event.event_id().map(ToOwned::to_owned) else {
                continue;
            };
            if id == root {
                continue;
            }
            if theirs.contains(&id) {
                covered = true;
            } else if !covered || is_redaction(&event) {
                continue;
            } else if is_deleted(&event) {
                deleted.push((after.clone(), event));
            } else {
                match self.room.event(&id, None).await {
                    Ok(event) if is_deleted(&event) => {
                        outdated = true;
                        deleted.push((after.clone(), event));
                    }
                    _ => continue,
                }
            }
            after = Some(id);
        }
        if !outdated {
            return Ok(None);
        }
        if older.is_none() {
            events.insert(0, self.room.load_or_fetch_event(root, None).await?);
        }
        for (after, event) in deleted {
            let index = events
                .iter()
                .position(|e| e.event_id() == after.as_deref())
                .map_or(0, |index| index + 1);
            events.insert(index, event);
        }
        Ok(Some(Repaired { events, older }))
    }

    async fn store(&self, root: &EventId, repaired: Repaired) -> Result<()> {
        let expected = repaired
            .events
            .chunks(REPAIRED_EVENTS as usize)
            .last()
            .map(states)
            .unwrap_or_default();
        let client = self.room.client();
        {
            let store = client.event_cache_store();
            let (Clean(store) | Dirty(store)) = store.lock().await.map_err(sdk)?;
            store
                .handle_linked_chunk_updates(
                    LinkedChunkId::Thread(self.room.room_id(), root),
                    chunks(repaired),
                )
                .await
                .map_err(sdk)?;
        }
        for _ in 0..POLLS {
            // Reading it is also what makes the SDK load it again
            let events = stored_events(&self.room, root).await.map_err(Error::Sdk)?;
            if states(&events).starts_with(&expected) {
                return Ok(());
            }
            sleep(POLL).await;
        }
        Err(Error::Sdk("the repaired thread wasn't loaded".into()))
    }
}

pub(crate) async fn next(changes: &mut watch::Receiver<Option<Arc<Timeline>>>) -> Arc<Timeline> {
    let current = match changes.wait_for(Option::is_some).await {
        Ok(current) => current.clone(),
        Err(_) => None,
    };
    match current {
        Some(timeline) => timeline,
        None => std::future::pending().await,
    }
}

fn sdk(error: impl ToString) -> Error {
    Error::Sdk(error.to_string())
}

fn ids(events: &[TimelineEvent]) -> Vec<OwnedEventId> {
    events
        .iter()
        .filter_map(|event| event.event_id().map(ToOwned::to_owned))
        .collect()
}

fn states(events: &[TimelineEvent]) -> Vec<(Option<OwnedEventId>, bool)> {
    events
        .iter()
        .map(|event| (event.event_id().map(ToOwned::to_owned), is_deleted(event)))
        .collect()
}

/// Whether we lack an event newer than one we have. Older ones just aren't loaded yet.
fn lacks_newer(theirs: &[OwnedEventId], ours: &[OwnedEventId]) -> bool {
    let ours: HashSet<&OwnedEventId> = ours.iter().collect();
    theirs
        .iter()
        .skip_while(|id| !ours.contains(id))
        .any(|id| !ours.contains(id))
        || (!theirs.is_empty() && !theirs.iter().any(|id| ours.contains(id)))
}

fn is_deleted(event: &TimelineEvent) -> bool {
    event
        .raw()
        .deserialize()
        .is_ok_and(|event| event.is_redacted())
}

fn is_redaction(event: &TimelineEvent) -> bool {
    event
        .raw()
        .get_field::<String>("type")
        .is_ok_and(|kind| kind.as_deref() == Some("m.room.redaction"))
}

fn chunks(repaired: Repaired) -> Vec<Update<TimelineEvent, Gap>> {
    let mut updates = vec![Update::Clear];
    let mut previous = None;
    let mut new = 0;
    if let Some(token) = repaired.older {
        updates.push(Update::NewGapChunk {
            previous,
            new: ChunkIdentifier::new(new),
            next: None,
            gap: Gap { token },
        });
        previous = Some(ChunkIdentifier::new(new));
        new += 1;
    }
    for events in repaired.events.chunks(REPAIRED_EVENTS as usize) {
        let id = ChunkIdentifier::new(new);
        updates.push(Update::NewItemsChunk {
            previous,
            new: id,
            next: None,
        });
        updates.push(Update::PushItems {
            at: Position::new(id, 0),
            items: events.to_vec(),
        });
        previous = Some(id);
        new += 1;
    }
    updates
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lacks(theirs: &[&str], ours: &[&str]) -> bool {
        let ids = |ids: &[&str]| -> Vec<OwnedEventId> {
            ids.iter()
                .map(|id| EventId::parse(format!("${id}")).unwrap())
                .collect()
        };
        lacks_newer(&ids(theirs), &ids(ours))
    }

    #[test]
    fn only_newer_replies_count_as_missed() {
        assert!(!lacks(&["a", "b"], &["root", "a", "b"]));
        assert!(!lacks(&["a", "b", "c"], &["c"]));
        assert!(!lacks(&[], &["root"]));
        assert!(lacks(&["a", "b", "c"], &["root", "a", "b"]));
        assert!(lacks(&["a", "b", "c"], &["a", "c"]));
        assert!(lacks(&["b", "c"], &["root", "a"]));
    }
}
