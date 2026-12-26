// SDK workaround: this whole file can go once matrix-sdk (0.21) keeps deleted replies in their thread

use std::{
    borrow::Cow,
    collections::{HashMap, HashSet},
    sync::Arc,
};

use eyeball_im::Vector;
use matrix_sdk::ruma::{EventId, OwnedEventId, UserId};
use matrix_sdk_ui::timeline::{MsgLikeKind, TimelineItem, TimelineItemContent};
use serde_json::Value;

use crate::{content::EntryContent, TimelineEntry};

/// Deleted thread replies among a room's messages. Deleting drops the relation to the thread, so
/// they would show in the main timeline; only the stored threads still tell where they belong.
#[derive(Default)]
pub(crate) struct DeletedReplies {
    found: HashSet<OwnedEventId>,
    checked: HashSet<(OwnedEventId, OwnedEventId)>,
    pending: Vec<OwnedEventId>,
    loaded: usize,
}

impl DeletedReplies {
    pub(crate) async fn update(
        &mut self,
        room: &matrix_sdk::Room,
        items: &Vector<Arc<TimelineItem>>,
    ) {
        let mut pending = Vec::new();
        let mut roots = HashSet::new();
        for event in items.iter().filter_map(|item| item.as_event()) {
            let (Some(id), TimelineItemContent::MsgLike(message)) =
                (event.event_id(), event.content())
            else {
                continue;
            };
            if message.thread_summary.is_some() {
                roots.insert(id.to_owned());
            } else if matches!(message.kind, MsgLikeKind::Redacted) && !self.found.contains(id) {
                pending.push(id.to_owned());
            }
        }
        if pending.is_empty() || (pending == self.pending && items.len() == self.loaded) {
            return;
        }
        if let Err(error) = self.search(room, &pending, roots).await {
            tracing::warn!("couldn't look up deleted thread replies: {error}");
        }
        pending.retain(|id| !self.found.contains(id));
        self.pending = pending;
        self.loaded = items.len();
    }

    async fn search(
        &mut self,
        room: &matrix_sdk::Room,
        deleted: &[OwnedEventId],
        mut roots: HashSet<OwnedEventId>,
    ) -> std::result::Result<(), String> {
        use matrix_sdk::{
            cross_process_lock::MappedCrossProcessLockState::{Clean, Dirty},
            linked_chunk::LinkedChunkId,
            serde_helpers::extract_thread_root,
        };
        let (cache, _handles) = crate::rooms::room_event_cache(room).await?;
        let events = cache.events().await.map_err(|e| e.to_string())?;
        roots.extend(events.iter().filter_map(|e| extract_thread_root(e.raw())));
        let client = room.client();
        let store = client.event_cache_store();
        let (Clean(store) | Dirty(store)) = store.lock().await.map_err(|e| e.to_string())?;
        for root in roots {
            let unchecked: Vec<OwnedEventId> = deleted
                .iter()
                .filter(|id| **id != root && self.checked.insert((root.clone(), (*id).clone())))
                .cloned()
                .collect();
            if unchecked.is_empty() {
                continue;
            }
            let in_thread = store
                .filter_duplicated_events(LinkedChunkId::Thread(room.room_id(), &root), unchecked)
                .await
                .map_err(|e| e.to_string())?;
            self.found.extend(in_thread.into_iter().map(|(id, _)| id));
        }
        Ok(())
    }

    /// Hides them, returning the ids of the entries that changed
    pub(crate) fn hide(&self, entries: &mut [TimelineEntry]) -> Vec<String> {
        let mut hidden = Vec::new();
        for entry in entries {
            if let TimelineEntry::Event {
                id,
                event_id: Some(event_id),
                content: content @ EntryContent::Redacted { .. },
                ..
            } = entry
            {
                if self.found.iter().any(|found| found == event_id.as_str()) {
                    *content = EntryContent::Other;
                    hidden.push(id.clone());
                }
            }
        }
        hidden
    }
}

/// The deleted replies of an open thread. The SDK drops them from its thread timeline, as they no
/// longer name the thread, but the stored thread still has them in order.
#[derive(Default)]
pub(crate) struct DeletedInThread {
    order: Vec<String>,
    entries: HashMap<String, TimelineEntry>,
    ui_ids: HashMap<String, String>,
}

const MESSAGE_TYPES: [&str; 5] = [
    "m.room.message",
    "m.room.encrypted",
    "m.sticker",
    "m.poll.start",
    "org.matrix.msc3381.poll.start",
];

impl DeletedInThread {
    /// Returns the ids of the entries that are new
    pub(crate) async fn update(
        &mut self,
        room: &matrix_sdk::Room,
        root: &EventId,
        flat: &[TimelineEntry],
    ) -> Vec<String> {
        for entry in flat {
            if let TimelineEntry::Event {
                id,
                event_id: Some(event_id),
                ..
            } = entry
            {
                self.ui_ids.insert(event_id.clone(), id.clone());
            }
        }
        let events = match stored_events(room, root).await {
            Ok(events) => events,
            Err(error) => {
                tracing::warn!("couldn't look up a thread's deleted replies: {error}");
                return vec![];
            }
        };
        self.order.clear();
        let mut added = vec![];
        for event in events {
            let Some(event_id) = event.event_id().map(ToString::to_string) else {
                continue;
            };
            self.order.push(event_id.clone());
            if event_id == root.as_str() || self.entries.contains_key(&event_id) {
                continue;
            }
            let Ok(raw) = event.raw().deserialize_as_unchecked::<Value>() else {
                continue;
            };
            let id = self.ui_ids.get(&event_id).unwrap_or(&event_id).clone();
            if let Some(entry) = deleted_entry(room, id.clone(), &event_id, &raw).await {
                self.entries.insert(event_id, entry);
                added.push(id);
            }
        }
        added
    }

    pub(crate) fn merged<'a>(&self, flat: &'a [TimelineEntry]) -> Cow<'a, [TimelineEntry]> {
        let known: HashMap<&str, usize> = flat
            .iter()
            .enumerate()
            .filter_map(|(index, entry)| match entry {
                TimelineEntry::Event {
                    event_id: Some(id), ..
                } => Some((id.as_str(), index)),
                _ => None,
            })
            .collect();
        let mut inserts: Vec<(usize, &TimelineEntry)> = vec![];
        let mut leading = vec![];
        let mut next = None;
        for id in &self.order {
            if let Some(&index) = known.get(id.as_str()) {
                if next.is_none() {
                    inserts.extend(leading.drain(..).map(|entry| (index, entry)));
                }
                next = Some(index + 1);
            } else if let Some(entry) = self.entries.get(id) {
                match next {
                    Some(at) => inserts.push((after_dividers(flat, at, entry), entry)),
                    None => leading.push(entry),
                }
            }
        }
        inserts.extend(leading.into_iter().map(|entry| (flat.len(), entry)));
        if inserts.is_empty() {
            return Cow::Borrowed(flat);
        }
        inserts.sort_by_key(|(at, _)| *at);
        let mut merged = Vec::with_capacity(flat.len() + inserts.len());
        let mut done = 0;
        for (at, entry) in inserts {
            merged.extend_from_slice(&flat[done..at]);
            merged.push(entry.clone());
            done = at;
        }
        merged.extend_from_slice(&flat[done..]);
        Cow::Owned(merged)
    }
}

fn after_dividers(flat: &[TimelineEntry], mut at: usize, entry: &TimelineEntry) -> usize {
    let TimelineEntry::Event {
        timestamp: sent, ..
    } = entry
    else {
        return at;
    };
    while matches!(flat.get(at), Some(TimelineEntry::DateDivider { timestamp, .. }) if timestamp <= sent)
    {
        at += 1;
    }
    at
}

pub(crate) async fn stored_events(
    room: &matrix_sdk::Room,
    root: &EventId,
) -> std::result::Result<Vec<matrix_sdk::deserialized_responses::TimelineEvent>, String> {
    let client = room.client();
    let cache = client.event_cache().ok_or("the event cache is off")?;
    let (thread, _handles) = cache
        .thread(room.room_id(), root)
        .await
        .map_err(|e| e.to_string())?;
    let (events, _subscriber) = thread.subscribe().await.map_err(|e| e.to_string())?;
    Ok(events)
}

async fn deleted_entry(
    room: &matrix_sdk::Room,
    id: String,
    event_id: &str,
    raw: &Value,
) -> Option<TimelineEntry> {
    let because = raw.pointer("/unsigned/redacted_because")?;
    if !MESSAGE_TYPES.contains(&raw.get("type")?.as_str()?) {
        return None;
    }
    let sender = <&UserId>::try_from(raw.get("sender")?.as_str()?).ok()?;
    let member = room.get_member_no_sync(sender).await.ok().flatten();
    Some(TimelineEntry::Event {
        id,
        item_key: event_id.to_owned(),
        event_id: Some(event_id.to_owned()),
        sender: sender.to_string(),
        sender_name: member
            .as_ref()
            .and_then(|m| m.display_name().map(ToOwned::to_owned)),
        sender_avatar: member
            .as_ref()
            .and_then(|m| m.avatar_url().map(ToString::to_string)),
        persona: None,
        timestamp: raw.get("origin_server_ts")?.as_u64()?,
        is_own: sender == room.own_user_id(),
        is_editable: false,
        content: EntryContent::Redacted {
            by: because
                .get("sender")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
        },
        in_reply_to: None,
        thread_root: None,
        thread: None,
        thread_title: None,
        edited: false,
        forwarded: false,
        reactions: vec![],
        send_state: None,
        upload: None,
        read_by: vec![],
        mentions: None,
        send_error: None,
        link_previews: None,
        group: None,
        grouped: false,
        member_group: None,
        member_summary: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image_groups::tests::event;

    fn message(id: &str, timestamp: u64) -> TimelineEntry {
        event(id, "@a:x", timestamp, EntryContent::Other)
    }

    fn merged(order: &[&str], deleted: &[(&str, u64)], flat: &[TimelineEntry]) -> Vec<String> {
        let thread = DeletedInThread {
            order: order.iter().map(|id| format!("${id}")).collect(),
            entries: deleted
                .iter()
                .map(|(id, ts)| (format!("${id}"), message(id, *ts)))
                .collect(),
            ..Default::default()
        };
        thread
            .merged(flat)
            .iter()
            .map(|entry| match entry {
                TimelineEntry::Event { id, .. } | TimelineEntry::DateDivider { id, .. } => {
                    id.clone()
                }
                _ => String::new(),
            })
            .collect()
    }

    #[test]
    fn deleted_replies_keep_their_place() {
        let divider = TimelineEntry::DateDivider {
            id: "day".into(),
            timestamp: 5,
        };
        let flat = [message("root", 1), divider, message("b", 7)];
        let order = ["root", "x", "y", "b", "z"];
        assert_eq!(
            merged(&order, &[("x", 2), ("y", 6), ("z", 8)], &flat),
            ["root", "x", "day", "y", "b", "z"]
        );
        assert_eq!(merged(&order, &[], &flat), ["root", "day", "b"]);
        assert_eq!(
            merged(&["x", "b"], &[("x", 6)], &flat[1..]),
            ["day", "x", "b"]
        );
        assert_eq!(merged(&["x"], &[("x", 6)], &[]), ["x"]);
    }
}
