//! Message search: what this device has stored, encrypted rooms included, plus the server's
//! results for unencrypted rooms

use matrix_sdk::{
    ruma::{
        api::client::{
            filter::RoomEventFilter,
            search::search_events::v3::{Categories, Criteria, OrderBy, Request as SearchRequest},
        },
        OwnedRoomId,
    },
    timeout::timeout,
    Client,
};
use serde::Serialize;
use serde_json::Value;

use crate::{rooms::parse_room_id, Result, SearchHit, WizardClient};

const MAX_HITS: usize = 50;
const SERVER_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MessageSearch {
    pub hits: Vec<SearchHit>,
    pub searching: bool,
}

fn keep_newest(hits: &mut Vec<SearchHit>) {
    hits.sort_by(|a, b| {
        b.timestamp
            .cmp(&a.timestamp)
            .then_with(|| a.event_id.cmp(&b.event_id))
    });
    hits.dedup_by(|a, b| a.event_id == b.event_id);
    hits.truncate(MAX_HITS);
}

fn is_edit(content: &Value) -> bool {
    content
        .pointer("/m.relates_to/rel_type")
        .and_then(Value::as_str)
        == Some("m.replace")
}

fn thread_root(content: &Value) -> Option<String> {
    let relation = content.get("m.relates_to")?;
    (relation.get("rel_type")?.as_str()? == "m.thread")
        .then(|| relation.get("event_id")?.as_str().map(ToOwned::to_owned))
        .flatten()
}

impl WizardClient {
    pub async fn watch_message_search(
        &self,
        term: &str,
        room_id: Option<&str>,
        mut on_change: impl FnMut(MessageSearch),
    ) -> Result<()> {
        let room_id = room_id
            .map(|id| parse_room_id(id).map(ToOwned::to_owned))
            .transpose()?;
        let mut rooms: Vec<matrix_sdk::Room> = self
            .sdk()
            .joined_rooms()
            .into_iter()
            .filter(|room| match &room_id {
                Some(id) => room.room_id() == id,
                None => !room.is_space(),
            })
            .collect();
        rooms.sort_by_key(|room| std::cmp::Reverse(room.recency_stamp()));
        let ask_server = !term.trim().is_empty()
            && rooms
                .iter()
                .any(|room| !room.encryption_state().is_encrypted());
        let mut hits = Vec::new();
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _open = self.stores.open().await;
            self.message_texts
                .search(self.sdk(), &rooms, term, |found| {
                    hits.extend(found);
                    keep_newest(&mut hits);
                    on_change(MessageSearch {
                        hits: self.with_room_names(hits.clone()),
                        searching: true,
                    });
                })
                .await;
        }
        if ask_server {
            match timeout(on_server(self.sdk(), term, room_id), SERVER_TIMEOUT).await {
                Ok(Ok(found)) => hits.extend(found),
                Ok(Err(error)) => tracing::warn!("the server's message search failed: {error}"),
                Err(_) => tracing::warn!("the server's message search timed out"),
            }
            keep_newest(&mut hits);
        }
        on_change(MessageSearch {
            hits: self.with_room_names(hits),
            searching: false,
        });
        Ok(())
    }

    fn with_room_names(&self, mut hits: Vec<SearchHit>) -> Vec<SearchHit> {
        for hit in &mut hits {
            hit.room_name = parse_room_id(&hit.room_id)
                .ok()
                .and_then(|id| self.sdk().get_room(id))
                .and_then(|room| room.cached_display_name())
                .map(|name| name.to_string());
        }
        hits
    }
}

async fn on_server(
    client: &Client,
    term: &str,
    room_id: Option<OwnedRoomId>,
) -> Result<Vec<SearchHit>> {
    let mut filter = RoomEventFilter::default();
    filter.rooms = room_id.map(|id| vec![id]);
    let mut criteria = Criteria::new(term.to_owned());
    criteria.filter = filter;
    criteria.order_by = Some(OrderBy::Recent);
    let mut categories = Categories::new();
    categories.room_events = Some(criteria);
    let response = client.send(SearchRequest::new(categories)).await?;
    Ok(response
        .search_categories
        .room_events
        .results
        .into_iter()
        .filter_map(|result| {
            let event: Value = result.result?.deserialize_as().ok()?;
            let content = event.get("content")?;
            if is_edit(content) {
                return None;
            }
            hit(event.get("room_id")?.as_str()?, &event, content)
        })
        .collect())
}

fn hit(room_id: &str, event: &Value, content: &Value) -> Option<SearchHit> {
    let persona = crate::persona::persona_in(Some(content));
    Some(SearchHit {
        room_id: room_id.to_owned(),
        room_name: None,
        event_id: event.get("event_id")?.as_str()?.to_owned(),
        thread_root: thread_root(content),
        sender: event.get("sender")?.as_str()?.to_owned(),
        body: crate::content::preview_body(
            content,
            persona.as_ref().and_then(crate::PersonaView::fallback_name),
        )?,
        persona,
        timestamp: event.get("origin_server_ts")?.as_u64()?,
    })
}

/// Lowercase and without accents, as the apps highlight matches
#[cfg(not(target_arch = "wasm32"))]
fn fold(text: &str) -> String {
    use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    text.nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase)
        .collect()
}

#[cfg(not(target_arch = "wasm32"))]
fn messages(room_id: &str, events: impl Iterator<Item = Value>) -> Vec<SearchHit> {
    use std::collections::HashMap;
    let mut found = Vec::new();
    let mut edits: HashMap<(String, String), (u64, Value)> = HashMap::new();
    for event in events {
        let Some(content) = event.get("content") else {
            continue;
        };
        if !is_edit(content) {
            found.extend(hit(room_id, &event, content));
            continue;
        }
        let (Some(target), Some(sender), Some(timestamp), Some(new)) = (
            content
                .pointer("/m.relates_to/event_id")
                .and_then(Value::as_str),
            event.get("sender").and_then(Value::as_str),
            event.get("origin_server_ts").and_then(Value::as_u64),
            content.get("m.new_content"),
        ) else {
            continue;
        };
        let edit = edits
            .entry((target.to_owned(), sender.to_owned()))
            .or_default();
        if timestamp >= edit.0 {
            *edit = (timestamp, new.clone());
        }
    }
    if !edits.is_empty() {
        for message in &mut found {
            let key = (message.event_id.clone(), message.sender.clone());
            let Some((_, content)) = edits.get(&key) else {
                continue;
            };
            let name = message
                .persona
                .as_ref()
                .and_then(crate::PersonaView::fallback_name);
            if let Some(body) = crate::content::preview_body(content, name) {
                message.body = body;
            }
        }
    }
    found
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) use local::MessageTexts;

#[cfg(not(target_arch = "wasm32"))]
mod local {
    use std::{
        collections::HashMap,
        sync::{
            atomic::{AtomicBool, Ordering},
            Arc, Mutex,
        },
        time::{Duration, Instant},
    };

    use futures_util::{stream, StreamExt};
    use matrix_sdk::{
        cross_process_lock::MappedCrossProcessLockState::{Clean, Dirty},
        event_cache::RedecryptorReport,
        executor::spawn,
        ruma::RoomId,
        Room,
    };
    use tokio::sync::broadcast::error::RecvError;

    use super::*;

    const LOADS_AT_ONCE: usize = 4;
    const REPORT_EVERY: Duration = Duration::from_millis(300);
    const LARGE_ROOM: usize = 5000;
    const LARGE_ROOM_REFRESH: Duration = Duration::from_secs(5);

    #[derive(Clone, Default)]
    pub(crate) struct MessageTexts(Arc<State>);

    #[derive(Default)]
    struct State {
        rooms: Mutex<HashMap<OwnedRoomId, Loaded>>,
        /// Counts a room's changes, so messages loaded before one aren't used after it
        changes: Mutex<Changes>,
        watching: AtomicBool,
    }

    #[derive(Default)]
    struct Changes {
        all: u64,
        rooms: HashMap<OwnedRoomId, u64>,
    }

    struct Loaded {
        change: (u64, u64),
        at: Instant,
        messages: Arc<Vec<SearchHit>>,
    }

    impl MessageTexts {
        pub(crate) async fn search(
            &self,
            client: &Client,
            rooms: &[Room],
            term: &str,
            mut on_found: impl FnMut(Vec<SearchHit>),
        ) {
            let folded = fold(term);
            let words: Vec<&str> = folded.split_whitespace().collect();
            if words.is_empty() {
                return;
            }
            self.watch_changes(client);
            let mut loading = stream::iter(rooms.to_vec())
                .map(|room| {
                    let texts = self.clone();
                    async move { texts.of(&room).await }
                })
                .buffer_unordered(LOADS_AT_ONCE);
            let mut found = Vec::new();
            let mut reported = Instant::now();
            while let Some(messages) = loading.next().await {
                found.extend(
                    messages
                        .iter()
                        .filter(|message| {
                            let body = fold(&message.body);
                            words.iter().all(|word| body.contains(word))
                        })
                        .cloned(),
                );
                keep_newest(&mut found);
                if reported.elapsed() > REPORT_EVERY {
                    reported = Instant::now();
                    on_found(std::mem::take(&mut found));
                }
            }
            on_found(found);
        }

        pub(crate) fn clear(&self) {
            self.0.rooms.lock().unwrap().clear();
        }

        pub(crate) fn changed(&self, room_id: &RoomId) {
            let mut changes = self.0.changes.lock().unwrap();
            *changes.rooms.entry(room_id.to_owned()).or_default() += 1;
        }

        fn change(&self, room_id: &RoomId) -> (u64, u64) {
            let changes = self.0.changes.lock().unwrap();
            (
                changes.all,
                changes.rooms.get(room_id).copied().unwrap_or_default(),
            )
        }

        async fn of(&self, room: &Room) -> Arc<Vec<SearchHit>> {
            let change = self.change(room.room_id());
            if let Some(loaded) = self.0.rooms.lock().unwrap().get(room.room_id()) {
                let recent =
                    loaded.messages.len() > LARGE_ROOM && loaded.at.elapsed() < LARGE_ROOM_REFRESH;
                if loaded.change == change || recent {
                    return loaded.messages.clone();
                }
            }
            let messages = match stored(room).await {
                Ok(messages) => Arc::new(messages),
                Err(error) => {
                    tracing::warn!("couldn't read a room's stored messages: {error}");
                    return Arc::default();
                }
            };
            self.0.rooms.lock().unwrap().insert(
                room.room_id().to_owned(),
                Loaded {
                    change,
                    at: Instant::now(),
                    messages: messages.clone(),
                },
            );
            messages
        }

        fn watch_changes(&self, client: &Client) {
            let Some(cache) = client.event_cache() else {
                return;
            };
            if self.0.watching.swap(true, Ordering::SeqCst) {
                return;
            }
            let mut updates = cache.subscribe_to_room_generic_updates();
            let mut decrypted = Box::pin(cache.subscribe_to_decryption_reports());
            let texts = self.clone();
            spawn(async move {
                loop {
                    match updates.recv().await {
                        Ok(update) => texts.changed(&update.room_id),
                        Err(RecvError::Lagged(_)) => texts.0.changes.lock().unwrap().all += 1,
                        Err(RecvError::Closed) => break,
                    }
                }
            });
            let texts = self.clone();
            spawn(async move {
                while let Some(report) = decrypted.next().await {
                    match report {
                        Ok(RedecryptorReport::ResolvedUtds { room_id, .. }) => {
                            texts.changed(&room_id)
                        }
                        Ok(_) => {}
                        Err(_) => texts.0.changes.lock().unwrap().all += 1,
                    }
                }
            });
        }
    }

    async fn stored(room: &Room) -> std::result::Result<Vec<SearchHit>, String> {
        let client = room.client();
        let events = {
            let store = client.event_cache_store();
            let (Clean(store) | Dirty(store)) = store.lock().await.map_err(|e| e.to_string())?;
            store
                .get_room_events(room.room_id(), Some("m.room.message"), None)
                .await
                .map_err(|e| e.to_string())?
        };
        Ok(messages(
            room.room_id().as_str(),
            events
                .iter()
                .filter_map(|event| event.raw().deserialize_as_unchecked().ok()),
        ))
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use serde_json::json;

    use super::*;

    fn message(id: &str, sender: &str, timestamp: u64, content: Value) -> Value {
        json!({
            "type": "m.room.message", "event_id": id, "sender": sender,
            "origin_server_ts": timestamp, "content": content,
        })
    }

    fn edit(of: &str, body: &str) -> Value {
        json!({
            "msgtype": "m.text", "body": format!("* {body}"),
            "m.new_content": { "msgtype": "m.text", "body": body },
            "m.relates_to": { "rel_type": "m.replace", "event_id": of },
        })
    }

    #[test]
    fn folds_case_and_accents() {
        assert_eq!(fold("Größe in KÖLN"), "große in koln");
        assert_eq!(fold("Autobahn"), "autobahn");
        assert_eq!(fold("你好"), "你好");
    }

    #[test]
    fn shows_the_senders_latest_edit() {
        let text = |body: &str| json!({ "msgtype": "m.text", "body": body });
        let events = vec![
            message("$3", "@a:x", 30, edit("$1", "newest")),
            message("$1", "@a:x", 10, text("first")),
            message("$2", "@a:x", 20, edit("$1", "newer")),
            message("$4", "@b:x", 40, edit("$1", "not theirs to edit")),
            message("$5", "@a:x", 50, json!({})),
        ];
        let found = messages("!room:x", events.into_iter());
        let bodies: Vec<_> = found
            .iter()
            .map(|m| (m.event_id.as_str(), m.body.as_str()))
            .collect();
        assert_eq!(bodies, [("$1", "newest")]);
    }

    #[test]
    fn knows_the_thread() {
        let relation = json!({ "rel_type": "m.thread", "event_id": "$root" });
        let reply = json!({ "body": "hi", "m.relates_to": relation });
        assert_eq!(thread_root(&reply).as_deref(), Some("$root"));
        assert_eq!(thread_root(&edit("$1", "hi")), None);
        assert_eq!(thread_root(&json!({ "body": "hi" })), None);
    }

    #[test]
    fn keeps_the_newest_hits_once() {
        let mut hits: Vec<_> = (0..60)
            .chain(30..60)
            .map(|n| {
                let event = message(&format!("${n}"), "@a:x", n, json!({ "body": "hi" }));
                hit("!room:x", &event, &event["content"]).unwrap()
            })
            .collect();
        keep_newest(&mut hits);
        assert_eq!(hits.len(), MAX_HITS);
        assert_eq!(hits[0].timestamp, 59);
        assert_eq!(hits[49].timestamp, 10);
    }
}
