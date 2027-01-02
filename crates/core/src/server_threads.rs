// SDK workaround (0.21): matrix-sdk counts replies among the events it has stored, so deleted ones
// stay counted and missing ones don't count, and it has no unread threads for a gap in the sync

//! What the server knows about threads: how many replies they have, and which ones came in while
//! the app was away.

use std::{
    borrow::Cow,
    collections::{HashMap, HashSet, VecDeque},
    sync::{Arc, Mutex},
    time::Duration,
};

use futures_util::{
    future::{abortable, join3, select, AbortHandle},
    pin_mut, stream, Stream, StreamExt,
};
use matrix_sdk::{
    deserialized_responses::TimelineEvent,
    executor::spawn,
    room::{IncludeRelations, ListThreadsOptions, RelationsOptions, ThreadRoots},
    ruma::{
        events::{relation::RelationType, room::encrypted::OriginalSyncRoomEncryptedEvent},
        serde::Raw,
        time::Instant,
        uint, EventId, MilliSecondsSinceUnixEpoch, OwnedEventId, OwnedRoomId, RoomId,
    },
    serde_helpers::extract_thread_root,
    sleep::sleep,
    sync::RoomUpdate,
    Client, Room,
};
use serde_json::Value;
use tokio::sync::{
    broadcast::{
        self,
        error::{RecvError, TryRecvError},
        Receiver,
    },
    watch, Notify,
};

use crate::{persona::PersonaView, timeline::ThreadSummaryView, TimelineEntry};

const UNCHECKED_KEY: &[u8] = b"org.wizardchat.unchecked_threads";
const MAX_AGE_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const RETRY_DELAY: Duration = Duration::from_secs(30);
const MAX_PAGES: usize = 10;

pub(crate) struct ServerThreads {
    rooms: Mutex<HashMap<OwnedRoomId, Arc<RoomThreads>>>,
    queue: Mutex<Queue>,
    queued: Notify,
    found: broadcast::Sender<OwnedRoomId>,
    checking: Mutex<Option<AbortHandle>>,
}

#[derive(Default)]
struct Queue {
    waiting: VecDeque<OwnedRoomId>,
    active: Vec<OwnedRoomId>,
    saved: Vec<OwnedRoomId>,
    loaded: bool,
}

impl Queue {
    fn add(&mut self, room_id: OwnedRoomId) {
        if !self.waiting.contains(&room_id) {
            self.waiting.push_back(room_id);
        }
    }

    fn next(&mut self) -> Option<OwnedRoomId> {
        let index = self
            .waiting
            .iter()
            .position(|room_id| !self.active.contains(room_id))?;
        let room_id = self.waiting.remove(index)?;
        self.active.push(room_id.clone());
        Some(room_id)
    }

    fn finish(&mut self, room_id: &RoomId) {
        self.active.retain(|active| active != room_id);
    }
}

impl Default for ServerThreads {
    fn default() -> Self {
        Self {
            rooms: Mutex::default(),
            queue: Mutex::default(),
            queued: Notify::new(),
            found: broadcast::channel(64).0,
            checking: Mutex::default(),
        }
    }
}

impl ServerThreads {
    pub(crate) fn of(&self, room_id: &RoomId) -> Arc<RoomThreads> {
        let mut rooms = self.rooms.lock().unwrap();
        rooms.entry(room_id.to_owned()).or_default().clone()
    }

    /// Unread replies (with their threads) the room's loaded events may lack, oldest first
    pub(crate) fn missed(&self, room_id: &RoomId) -> Vec<TimelineEvent> {
        let rooms = self.rooms.lock().unwrap();
        rooms
            .get(room_id)
            .map(|threads| threads.missed.lock().unwrap().clone())
            .unwrap_or_default()
    }

    pub(crate) fn found(&self) -> impl Stream<Item = OwnedRoomId> {
        stream::unfold(self.found.subscribe(), |mut found| async {
            loop {
                match found.recv().await {
                    Ok(room_id) => return Some((room_id, found)),
                    Err(RecvError::Lagged(_)) => {}
                    Err(RecvError::Closed) => return None,
                }
            }
        })
    }

    /// Call it before the sync starts, or it misses the first gaps
    pub(crate) fn start(self: &Arc<Self>, client: &Client) {
        let mut checking = self.checking.lock().unwrap();
        if checking.is_some() {
            return;
        }
        {
            let mut queue = self.queue.lock().unwrap();
            for room_id in std::mem::take(&mut queue.active) {
                queue.add(room_id);
            }
        }
        let updates = client.subscribe_to_all_room_updates();
        let (this, client) = (self.clone(), client.downgrade());
        let (check, handle) = abortable(async move {
            if let Some(client) = client.get() {
                this.load_queue(&client).await;
            }
            let watch = this.watch_gaps(&client, updates);
            let check = join3(
                this.check_rooms(&client),
                this.check_rooms(&client),
                this.watch_keys(&client),
            );
            select(std::pin::pin!(watch), std::pin::pin!(check)).await;
        });
        spawn(async move {
            let _ = check.await;
        });
        *checking = Some(handle);
    }

    pub(crate) fn stop(&self) {
        if let Some(checking) = self.checking.lock().unwrap().take() {
            checking.abort();
        }
    }

    async fn load_queue(&self, client: &Client) {
        if self.queue.lock().unwrap().loaded {
            return;
        }
        let saved = client.state_store().get_custom_value(UNCHECKED_KEY).await;
        let rooms: Vec<OwnedRoomId> = saved
            .ok()
            .flatten()
            .and_then(|saved| serde_json::from_slice(&saved).ok())
            .unwrap_or_default();
        let mut queue = self.queue.lock().unwrap();
        for room_id in &rooms {
            queue.add(room_id.clone());
        }
        queue.saved = rooms;
        queue.loaded = true;
    }

    async fn save_queue(&self, client: &Client) {
        let mut unchecked: Vec<OwnedRoomId> = {
            let rooms = self.rooms.lock().unwrap();
            rooms
                .iter()
                .filter(|(_, threads)| !threads.missed.lock().unwrap().is_empty())
                .map(|(room_id, _)| room_id.clone())
                .collect()
        };
        {
            let mut queue = self.queue.lock().unwrap();
            unchecked.extend(queue.waiting.iter().chain(&queue.active).cloned());
            unchecked.sort();
            unchecked.dedup();
            if unchecked == queue.saved {
                return;
            }
            queue.saved.clone_from(&unchecked);
        }
        let Ok(value) = serde_json::to_vec(&unchecked) else {
            return;
        };
        let store = client.state_store();
        if let Err(error) = store.set_custom_value(UNCHECKED_KEY, value).await {
            tracing::warn!("couldn't save the rooms to check for missed replies: {error}");
        }
    }

    async fn watch_gaps(
        &self,
        client: &matrix_sdk::WeakClient,
        mut updates: broadcast::Receiver<matrix_sdk::sync::RoomUpdates>,
    ) {
        loop {
            let mut deleted = vec![];
            let mut read = vec![];
            let gaps: Vec<OwnedRoomId> = match updates.recv().await {
                Ok(updates) => updates
                    .joined
                    .into_iter()
                    .filter_map(|(room_id, update)| {
                        let events = &update.timeline.events;
                        let redacted: Vec<OwnedEventId> =
                            events.iter().filter_map(redacted_id).collect();
                        let gap = update.timeline.limited
                            && events.iter().filter_map(sent_at).any(is_recent);
                        if !redacted.is_empty() {
                            deleted.push((room_id.clone(), redacted));
                        }
                        if !update.ephemeral.is_empty() {
                            read.push(room_id.clone());
                        }
                        gap.then_some(room_id)
                    })
                    .collect(),
                Err(RecvError::Lagged(_)) => {
                    let Some(client) = client.get() else { return };
                    client
                        .joined_rooms()
                        .iter()
                        .filter(|room| {
                            room.latest_event_timestamp()
                                .is_some_and(|sent| is_recent(sent.0.into()))
                        })
                        .map(|room| room.room_id().to_owned())
                        .collect()
                }
                Err(RecvError::Closed) => return,
            };
            for (room_id, redacted) in deleted {
                if self.of(&room_id).forget(&redacted) {
                    let _ = self.found.send(room_id);
                }
            }
            read.retain(|room_id| !self.missed(room_id).is_empty());
            if gaps.is_empty() && read.is_empty() {
                continue;
            }
            let Some(client) = client.get() else { return };
            for room_id in read {
                if let Some(room) = client.get_room(&room_id) {
                    self.of(&room_id).forget_read(&room).await;
                }
            }
            {
                let mut queue = self.queue.lock().unwrap();
                gaps.into_iter().for_each(|room_id| queue.add(room_id));
            }
            self.queued.notify_waiters();
            self.save_queue(&client).await;
        }
    }

    async fn check_rooms(&self, client: &matrix_sdk::WeakClient) {
        loop {
            let mut queued = std::pin::pin!(self.queued.notified());
            queued.as_mut().enable();
            let next = self.queue.lock().unwrap().next();
            let Some(room_id) = next else {
                queued.await;
                continue;
            };
            let Some(client) = client.get() else { return };
            let mut failed = false;
            if let Some(room) = client.get_room(&room_id).filter(|room| !room.is_space()) {
                match missed_replies(&room).await {
                    Ok(missed) => {
                        let threads = self.of(&room_id);
                        let had = {
                            let mut current = threads.missed.lock().unwrap();
                            !std::mem::replace(&mut *current, missed.clone()).is_empty()
                        };
                        if had || !missed.is_empty() {
                            let _ = self.found.send(room_id.clone());
                        }
                    }
                    Err(error) => {
                        tracing::warn!("couldn't check a room for missed replies: {error}");
                        failed = is_temporary(&error);
                    }
                }
            }
            {
                let mut queue = self.queue.lock().unwrap();
                queue.finish(&room_id);
                if failed {
                    queue.add(room_id);
                }
            }
            self.save_queue(&client).await;
            drop(client);
            if failed {
                sleep(RETRY_DELAY).await;
            }
        }
    }

    async fn watch_keys(&self, client: &matrix_sdk::WeakClient) {
        let keys = match client.get() {
            Some(client) => client.encryption().room_keys_received_stream().await,
            None => None,
        };
        let Some(keys) = keys else { return };
        pin_mut!(keys);
        while let Some(received) = keys.next().await {
            let Some(client) = client.get() else { return };
            let rooms: HashSet<OwnedRoomId> = match received {
                Ok(keys) => keys.into_iter().map(|key| key.room_id).collect(),
                Err(_) => self.rooms.lock().unwrap().keys().cloned().collect(),
            };
            for room_id in rooms {
                if !self.missed(&room_id).iter().any(is_encrypted) {
                    continue;
                }
                let Some(room) = client.get_room(&room_id) else {
                    continue;
                };
                if self.of(&room_id).decrypt_missed(&room).await {
                    let _ = self.found.send(room_id);
                }
            }
        }
    }
}

fn is_temporary(error: &matrix_sdk::Error) -> bool {
    error.as_client_api_error().is_none_or(|error| {
        error.status_code.is_server_error() || error.status_code.as_u16() == 429
    })
}

fn is_encrypted(event: &TimelineEvent) -> bool {
    event
        .raw()
        .get_field::<String>("type")
        .is_ok_and(|kind| kind.as_deref() == Some("m.room.encrypted"))
}

async fn missed_replies(room: &Room) -> matrix_sdk::Result<Vec<TimelineEvent>> {
    let mut missed = vec![];
    let mut from = None;
    for _ in 0..MAX_PAGES {
        let options = ListThreadsOptions {
            limit: Some(uint!(50)),
            from,
            ..Default::default()
        };
        let page = room.list_threads(options).await?;
        if !add_missed(room, page.chunk, &mut missed).await? {
            break;
        }
        from = page.prev_batch_token;
        if from.is_none() {
            break;
        }
    }
    Ok(missed)
}

/// Returns whether older threads may have missed replies too
async fn add_missed(
    room: &Room,
    threads: Vec<TimelineEvent>,
    missed: &mut Vec<TimelineEvent>,
) -> matrix_sdk::Result<bool> {
    for thread in threads {
        let Some(root) = thread.event_id().map(ToOwned::to_owned) else {
            continue;
        };
        let Some(latest) = thread.bundled_latest_thread_event() else {
            continue;
        };
        let sent = sent_at(&latest).unwrap_or_default();
        if !is_recent(sent) {
            return Ok(false);
        }
        let from_us = latest
            .raw()
            .get_field::<String>("sender")
            .is_ok_and(|sender| sender.as_deref() == Some(room.own_user_id().as_str()));
        if from_us || sent <= crate::rooms::thread_read_up_to(room, &root).await {
            continue;
        }
        let options = RelationsOptions {
            limit: Some(uint!(50)),
            include_relations: IncludeRelations::RelationsOfType(RelationType::Thread),
            ..Default::default()
        };
        let replies = match room.relations(root, options).await {
            Ok(relations) => relations.chunk,
            Err(error) if is_temporary(&error) => return Err(error),
            Err(error) => {
                tracing::warn!("couldn't load a thread's missed replies: {error}");
                continue;
            }
        };
        missed.push(thread);
        missed.extend(replies.into_iter().rev());
    }
    Ok(true)
}

#[derive(Clone, Debug)]
struct Reply {
    event_id: OwnedEventId,
    sent: u64,
    event: Value,
}

#[derive(Clone, Debug, Default)]
struct Summary {
    replies: usize,
    latest: Option<Reply>,
    /// Replies that came in after the server counted
    added: HashSet<OwnedEventId>,
}

#[derive(Default)]
struct Summaries {
    by_root: HashMap<OwnedEventId, Summary>,
    complete: bool,
    /// Whether the server tells how many replies a message has
    counted: bool,
    /// Threads it couldn't tell that for
    unknown: HashSet<OwnedEventId>,
}

#[derive(Default)]
pub(crate) struct RoomThreads {
    missed: Mutex<Vec<TimelineEvent>>,
    summaries: Mutex<Summaries>,
    wanted: Mutex<HashSet<OwnedEventId>>,
    asked: Notify,
    changes: watch::Sender<()>,
    keeping_up: tokio::sync::Mutex<()>,
    newest: Mutex<Option<(Arc<ThreadRoots>, Receiver<RoomUpdate>)>>,
}

struct ForgetNewest<'a>(&'a RoomThreads);

impl Drop for ForgetNewest<'_> {
    fn drop(&mut self) {
        self.0.newest.lock().unwrap().take();
    }
}

impl RoomThreads {
    fn forget(&self, redacted: &[OwnedEventId]) -> bool {
        let mut missed = self.missed.lock().unwrap();
        let before = missed.len();
        missed.retain(|event| {
            !event
                .event_id()
                .is_some_and(|id| redacted.iter().any(|r| r == id))
        });
        missed.len() != before
    }

    async fn forget_read(&self, room: &Room) {
        let mut latest: HashMap<OwnedEventId, u64> = HashMap::new();
        for event in self.missed.lock().unwrap().iter() {
            if let (Some(root), Some(sent)) = (extract_thread_root(event.raw()), sent_at(event)) {
                let latest = latest.entry(root).or_default();
                *latest = sent.max(*latest);
            }
        }
        let mut read = HashSet::new();
        for (root, sent) in latest {
            if sent <= crate::rooms::thread_read_up_to(room, &root).await {
                read.insert(root);
            }
        }
        self.missed.lock().unwrap().retain(|event| {
            let root = extract_thread_root(event.raw());
            let root = root.as_deref().or(event.event_id());
            !root.is_some_and(|root| read.contains(root))
        });
    }

    async fn decrypt_missed(&self, room: &Room) -> bool {
        let encrypted: Vec<TimelineEvent> = {
            let missed = self.missed.lock().unwrap();
            missed.iter().filter(|e| is_encrypted(e)).cloned().collect()
        };
        let context = room.push_context().await.ok().flatten();
        let mut any = false;
        for event in encrypted {
            let raw = event
                .raw()
                .cast_ref_unchecked::<OriginalSyncRoomEncryptedEvent>();
            let Ok(decrypted) = room.decrypt_event(raw, context.as_ref()).await else {
                continue;
            };
            if is_encrypted(&decrypted) {
                continue;
            }
            let mut missed = self.missed.lock().unwrap();
            if let Some(old) = missed
                .iter_mut()
                .find(|old| old.event_id() == decrypted.event_id())
            {
                *old = decrypted;
                any = true;
            }
        }
        any
    }

    pub(crate) fn changes(&self) -> watch::Receiver<()> {
        self.changes.subscribe()
    }

    pub(crate) async fn keep_up(&self, room: &Room) {
        let _keeping_up = self.keeping_up.lock().await;
        let _forget = ForgetNewest(self);
        let mut updates = room.client().subscribe_to_room_updates(room.room_id());
        *self.summaries.lock().unwrap() = Summaries::default();
        let mut outdated = true;
        let mut retry_at: Option<Instant> = None;
        loop {
            if outdated && retry_at.is_none_or(|at| Instant::now() >= at) {
                match self.load(room).await {
                    Ok(()) => (outdated, retry_at) = (false, None),
                    Err(error) => {
                        tracing::warn!("couldn't load the room's threads: {error}");
                        if !is_temporary(&error) {
                            return std::future::pending().await;
                        }
                        retry_at = Some(Instant::now() + RETRY_DELAY);
                    }
                }
            }
            self.load_wanted(room).await;
            let retry = async {
                if outdated {
                    sleep(RETRY_DELAY).await;
                } else {
                    std::future::pending::<()>().await;
                }
            };
            let mut received = None;
            {
                let update = std::pin::pin!(async { received = Some(updates.recv().await) });
                let asked = std::pin::pin!(self.asked.notified());
                select(update, select(asked, std::pin::pin!(retry))).await;
            }
            match received {
                Some(Ok(RoomUpdate::Joined { updates, .. })) => {
                    let events = &updates.timeline.events;
                    outdated |= updates.timeline.limited
                        || events.iter().any(|event| redacted_id(event).is_some());
                    if events.iter().filter(|event| self.receive(event)).count() > 0 {
                        self.changes.send_replace(());
                    }
                }
                Some(Err(RecvError::Lagged(_))) => outdated = true,
                Some(Err(RecvError::Closed)) => return std::future::pending().await,
                _ => {}
            }
        }
    }

    /// `None` once something changed in them.
    pub(crate) fn newest(&self) -> Option<Arc<ThreadRoots>> {
        let mut newest = self.newest.lock().unwrap();
        let (page, updates) = newest.as_mut()?;
        loop {
            match updates.try_recv() {
                Ok(RoomUpdate::Joined { updates, .. })
                    if !updates.timeline.limited
                        && !updates.timeline.events.iter().any(changes_another) => {}
                Err(TryRecvError::Empty) => return Some(page.clone()),
                _ => {
                    newest.take();
                    return None;
                }
            }
        }
    }

    async fn load(&self, room: &Room) -> matrix_sdk::Result<()> {
        let options = ListThreadsOptions {
            limit: Some(uint!(50)),
            ..Default::default()
        };
        let updates = room.client().subscribe_to_room_updates(room.room_id());
        let page = room.list_threads(options).await?;
        let counted = page
            .chunk
            .iter()
            .all(|root| root.thread_summary().is_some());
        let complete = counted && page.prev_batch_token.is_none();
        let mut by_root: HashMap<OwnedEventId, Summary> = HashMap::new();
        for root in &page.chunk {
            if let Some(id) = root.event_id() {
                if let Some(summary) = summary(room, root).await {
                    by_root.insert(id.to_owned(), summary);
                }
            }
        }
        {
            let mut summaries = self.summaries.lock().unwrap();
            if !complete {
                let mut wanted = self.wanted.lock().unwrap();
                let oldest = by_root.values().filter_map(Summary::sent).min();
                wanted.extend(
                    summaries
                        .by_root
                        .iter()
                        .filter(|(root, summary)| {
                            !by_root.contains_key(*root) && summary.sent() >= oldest
                        })
                        .map(|(root, _)| root.clone()),
                );
                summaries.by_root.extend(by_root);
            } else {
                summaries.by_root = by_root;
            }
            summaries.complete = complete;
            summaries.counted = counted;
            summaries.unknown.clear();
        }
        *self.newest.lock().unwrap() = Some((Arc::new(page), updates));
        self.changes.send_replace(());
        Ok(())
    }

    async fn load_wanted(&self, room: &Room) {
        let wanted: Vec<OwnedEventId> = self.wanted.lock().unwrap().drain().collect();
        for root in wanted {
            let found = match room.event(&root, None).await {
                Ok(event) => Some(summary(room, &event).await),
                Err(error) => {
                    tracing::warn!("couldn't load a thread's reply count: {error}");
                    None
                }
            };
            {
                let mut summaries = self.summaries.lock().unwrap();
                let uncounted = summaries.counted.then(Summary::default);
                match found.and_then(|summary| summary.or(uncounted)) {
                    Some(summary) => summaries.by_root.insert(root, summary),
                    None => {
                        summaries.unknown.insert(root);
                        continue;
                    }
                };
            }
            self.changes.send_replace(());
        }
    }

    fn receive(&self, event: &TimelineEvent) -> bool {
        let Some(root) = extract_thread_root(event.raw()) else {
            return false;
        };
        let Some(reply) = reply(event) else {
            return false;
        };
        let mut summaries = self.summaries.lock().unwrap();
        let complete = summaries.complete;
        let summary = match summaries.by_root.get_mut(&root) {
            Some(summary) => summary,
            None if complete => summaries.by_root.entry(root.clone()).or_default(),
            None => return false,
        };
        match summary.receive(reply) {
            Received::Counted => true,
            Received::Known => false,
            Received::Unclear => {
                self.wanted.lock().unwrap().insert(root);
                false
            }
        }
    }

    fn is_unasked(&self, root: &EventId) -> bool {
        let summaries = self.summaries.lock().unwrap();
        summaries.counted
            && !summaries.unknown.contains(root)
            && !self.wanted.lock().unwrap().contains(root)
    }

    fn summary_of(&self, root: &EventId) -> Option<Summary> {
        let summaries = self.summaries.lock().unwrap();
        match summaries.by_root.get(root) {
            Some(summary) => Some(summary.clone()),
            None => summaries.complete.then(Summary::default),
        }
    }

    pub(crate) async fn apply(&self, room: &Room, entries: &mut [TimelineEntry]) -> Vec<String> {
        let mut changed = vec![];
        for entry in entries {
            let TimelineEntry::Event {
                id,
                event_id: Some(event_id),
                thread,
                ..
            } = entry
            else {
                continue;
            };
            let Ok(root) = EventId::parse(&*event_id) else {
                continue;
            };
            let Some(summary) = self.summary_of(&root) else {
                if thread.is_some() && self.is_unasked(&root) {
                    self.wanted.lock().unwrap().insert(root);
                    self.asked.notify_one();
                }
                continue;
            };
            if summary.replies == 0 {
                if thread.take().is_some() {
                    changed.push(id.clone());
                }
                continue;
            }
            let count = summary.replies as u32;
            match thread {
                Some(shown)
                    if summary.latest.is_none() || is_latest(room, shown, &summary).await =>
                {
                    if shown.replies != count {
                        shown.replies = count;
                        changed.push(id.clone());
                    }
                }
                _ => {
                    if let Some(latest) = &summary.latest {
                        *thread = Some(summary_view(room, count, latest).await);
                        changed.push(id.clone());
                    }
                }
            }
        }
        changed
    }
}

enum Received {
    Counted,
    Known,
    /// Older than the latest one, so the server may have counted it already
    Unclear,
}

impl Summary {
    fn sent(&self) -> Option<u64> {
        self.latest.as_ref().map(|latest| latest.sent)
    }

    fn receive(&mut self, reply: Reply) -> Received {
        let newest = match &self.latest {
            Some(latest) if latest.event_id == reply.event_id => return Received::Known,
            Some(latest) => reply.sent > latest.sent,
            None => true,
        };
        if self.added.contains(&reply.event_id) {
            return Received::Known;
        }
        if !newest {
            return Received::Unclear;
        }
        self.added.insert(reply.event_id.clone());
        self.replies += 1;
        self.latest = Some(reply);
        Received::Counted
    }
}

/// `None` if the server didn't send the thread along
async fn summary(room: &Room, root: &TimelineEvent) -> Option<Summary> {
    let thread = root.thread_summary()?;
    let mut latest = root.bundled_latest_thread_event().as_ref().and_then(reply);
    if let Some(latest) = &mut latest {
        decrypt_edit(room, &mut latest.event).await;
    }
    Some(Summary {
        replies: thread.num_replies as usize,
        latest,
        added: HashSet::new(),
    })
}

fn reply(event: &TimelineEvent) -> Option<Reply> {
    let value: Value = event.raw().deserialize_as_unchecked().ok()?;
    if value.pointer("/unsigned/redacted_because").is_some() {
        return None;
    }
    Some(Reply {
        event_id: event.event_id()?.to_owned(),
        sent: value.get("origin_server_ts")?.as_u64()?,
        event: value,
    })
}

async fn is_latest(room: &Room, shown: &ThreadSummaryView, summary: &Summary) -> bool {
    let (Some(id), Some(latest)) = (&shown.latest_event_id, &summary.latest) else {
        return false;
    };
    if shown.latest_redacted {
        return false;
    }
    if *id == latest.event_id.as_str() {
        return true;
    }
    let (Ok(id), Ok((cache, _handles))) = (
        EventId::parse(id),
        crate::rooms::room_event_cache(room).await,
    ) else {
        return false;
    };
    let mut found = cache.find_event(&id).await.ok().flatten();
    let edited = found
        .as_ref()
        .and_then(|event| event.raw().deserialize_as_unchecked::<Value>().ok())
        .filter(|event| {
            event
                .pointer("/content/m.relates_to/rel_type")
                .and_then(Value::as_str)
                == Some("m.replace")
        })
        .and_then(|edit| {
            let original = edit.pointer("/content/m.relates_to/event_id")?.as_str()?;
            EventId::parse(original).ok()
        });
    if let Some(edited) = edited {
        if edited == latest.event_id {
            return true;
        }
        found = cache.find_event(&edited).await.ok().flatten();
    }
    found
        .as_ref()
        .and_then(reply)
        .is_some_and(|reply| reply.sent > latest.sent)
}

async fn summary_view(room: &Room, replies: u32, latest: &Reply) -> ThreadSummaryView {
    let event = current_version(&latest.event);
    let text = |key: &str| event.get(key).and_then(Value::as_str);
    let sender = text("sender").unwrap_or_default();
    let persona = crate::persona::persona_in(event.get("content"));
    let member = match crate::rooms::parse_user_id(sender) {
        Ok(user) => room.get_member_no_sync(user).await.ok().flatten(),
        Err(_) => None,
    };
    ThreadSummaryView {
        replies,
        latest_sender: Some(sender.to_owned()),
        latest_sender_name: persona
            .as_ref()
            .and_then(|persona: &PersonaView| persona.display_name.clone())
            .or_else(|| member.and_then(|m| m.display_name().map(ToOwned::to_owned))),
        latest_summary: Some(crate::thread_title::thread_title(&preview(&event)).0),
        latest_persona: persona,
        latest_event_id: Some(latest.event_id.to_string()),
        latest_timestamp: Some(latest.sent),
        latest_redacted: false,
        latest_undecryptable: text("type") == Some("m.room.encrypted"),
    }
}

fn preview(event: &Value) -> String {
    crate::persona::authored_body(event)
        .or_else(|| {
            let question = [
                "/content/m.poll/question/m.text/0/body",
                "/content/org.matrix.msc3381.poll.start/question/org.matrix.msc1767.text",
            ];
            let question = question.iter().find_map(|path| event.pointer(path));
            question.and_then(Value::as_str).map(ToOwned::to_owned)
        })
        .unwrap_or_default()
}

// SDK workaround (0.21): matrix-sdk leaves the edit of a thread's bundled latest reply encrypted
pub(crate) async fn decrypt_edit(room: &Room, event: &mut Value) {
    let Some(edit) = event.pointer_mut("/unsigned/m.relations/m.replace") else {
        return;
    };
    if edit.get("type").and_then(Value::as_str) != Some("m.room.encrypted") {
        return;
    }
    let Ok(raw) = Raw::new(edit) else { return };
    let encrypted = raw.cast_unchecked::<OriginalSyncRoomEncryptedEvent>();
    if let Ok(decrypted) = room.decrypt_event(&encrypted, None).await {
        if let Ok(decrypted) = decrypted.raw().deserialize_as_unchecked() {
            *edit = decrypted;
        }
    }
}

/// The event with the content of its latest edit, if the server sent one along
pub(crate) fn current_version(event: &Value) -> Cow<'_, Value> {
    let edit = event.pointer("/unsigned/m.relations/m.replace/content/m.new_content");
    match edit {
        Some(content) => {
            let mut event = event.clone();
            event["content"] = content.clone();
            Cow::Owned(event)
        }
        None => Cow::Borrowed(event),
    }
}

fn sent_at(event: &TimelineEvent) -> Option<u64> {
    event.raw().get_field("origin_server_ts").ok().flatten()
}

fn is_recent(sent: u64) -> bool {
    sent + MAX_AGE_MS > u64::from(MilliSecondsSinceUnixEpoch::now().0)
}

fn changes_another(event: &TimelineEvent) -> bool {
    redacted_id(event).is_some()
        || event
            .raw()
            .get_field::<Value>("content")
            .ok()
            .flatten()
            .is_some_and(|content| content.get("m.relates_to").is_some())
}

fn redacted_id(event: &TimelineEvent) -> Option<OwnedEventId> {
    let raw = event.raw();
    if raw.get_field::<String>("type").ok()?? != "m.room.redaction" {
        return None;
    }
    let content = || raw.get_field::<Value>("content").ok().flatten();
    raw.get_field::<OwnedEventId>("redacts")
        .ok()
        .flatten()
        .or_else(|| OwnedEventId::try_from(content()?.get("redacts")?.as_str()?).ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn id(name: &str) -> OwnedEventId {
        EventId::parse(format!("${name}")).unwrap()
    }

    fn sent(name: &str, sent: u64) -> Reply {
        Reply {
            event_id: id(name),
            sent,
            event: json!({}),
        }
    }

    #[test]
    fn new_replies_count_once() {
        let mut summary = Summary {
            replies: 3,
            latest: Some(sent("c", 30)),
            ..Default::default()
        };
        assert!(matches!(summary.receive(sent("c", 30)), Received::Known));
        assert!(matches!(summary.receive(sent("a", 10)), Received::Unclear));
        assert!(matches!(summary.receive(sent("d", 40)), Received::Counted));
        assert!(matches!(summary.receive(sent("e", 50)), Received::Counted));
        assert!(matches!(summary.receive(sent("d", 40)), Received::Known));
        assert_eq!(summary.replies, 5);
        assert_eq!(summary.sent(), Some(50));
    }

    #[test]
    fn rooms_are_checked_once_but_again_after_another_gap() {
        let room = |name: &str| OwnedRoomId::try_from(format!("!{name}:x")).unwrap();
        let mut queue = Queue::default();
        queue.add(room("a"));
        queue.add(room("a"));
        queue.add(room("b"));
        assert_eq!(queue.next(), Some(room("a")));
        queue.add(room("a"));
        assert_eq!(queue.next(), Some(room("b")));
        assert_eq!(queue.next(), None);
        queue.finish(&room("a"));
        assert_eq!(queue.next(), Some(room("a")));
        assert_eq!(queue.next(), None);
    }

    #[test]
    fn edits_replace_the_content() {
        let mut event = json!({ "sender": "@a:x", "content": { "body": "old" } });
        assert_eq!(preview(&current_version(&event)), "old");
        event["unsigned"] = json!({ "m.relations": { "m.replace": {
            "content": { "body": "* new", "m.new_content": { "body": "new" } }
        }}});
        assert_eq!(preview(&current_version(&event)), "new");
    }

    #[test]
    fn redactions_name_their_event_in_every_room_version() {
        let event =
            |json: Value| TimelineEvent::from_plaintext(serde_json::from_value(json).unwrap());
        let old = json!({ "type": "m.room.redaction", "redacts": "$a", "content": {} });
        let new = json!({ "type": "m.room.redaction", "content": { "redacts": "$a" } });
        let other = json!({ "type": "m.room.message", "content": { "redacts": "$a" } });
        assert_eq!(redacted_id(&event(old)), Some(id("a")));
        assert_eq!(redacted_id(&event(new)), Some(id("a")));
        assert_eq!(redacted_id(&event(other)), None);
    }
}
