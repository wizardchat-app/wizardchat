use std::{
    collections::{HashMap, HashSet, VecDeque},
    future::IntoFuture,
    sync::Arc,
};

use eyeball_im::{Vector, VectorDiff};

use futures_util::{pin_mut, StreamExt};
use matrix_sdk::ruma::{
    events::{room::message::Relation, AnyMessageLikeEventContent, AnySyncTimelineEvent},
    serde::Raw,
};
use matrix_sdk::{
    attachment::{AttachmentInfo, BaseImageInfo},
    room::edit::EditedContent,
    ruma::{
        api::client::receipt::create_receipt::v3::ReceiptType,
        events::room::message::{
            MessageType, RoomMessageEventContent, RoomMessageEventContentWithoutRelation,
            TextMessageEventContent,
        },
        EventId, OwnedEventId, OwnedRoomId, OwnedTransactionId, OwnedUserId, RoomId, UInt,
    },
};
use matrix_sdk_ui::timeline::{
    default_event_filter, AttachmentConfig, AttachmentSource, EventSendState, EventTimelineItem,
    GalleryConfig, GalleryItemInfo, MsgLikeKind, RoomExt, SendTarget, Timeline, TimelineDetails,
    TimelineEventItemId, TimelineFocus, TimelineItem, TimelineItemContent, TimelineItemKind,
    VirtualTimelineItem,
};
use serde::Serialize;
use tokio::sync::broadcast::error::RecvError;

use crate::{
    content::{content_with_fallback, reply_preview, EntryContent, ReplyPreview},
    deleted_replies::{DeletedInThread, DeletedReplies},
    image_groups::{self, ImageGroup, MemberSummary, RowKey, TimelineDisplay},
    live_timeline::{self, LiveTimeline},
    persona::{persona_in, PersonaView},
    readers::Readers,
    room_admin::FORWARDED_KEY,
    server_threads::RoomThreads,
    Error, ListDiff, Result, WizardClient,
};

/// One row of a room's timeline.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(tag = "kind", rename_all = "camelCase")]
#[allow(clippy::large_enum_variant)] // short-lived view models, serialised right away
pub enum TimelineEntry {
    #[serde(rename_all = "camelCase")]
    Event {
        /// Stable across local echo -> remote event, use it as the UI key
        id: String,
        /// Identifies the event for actions (reply, edit, react, delete)
        item_key: String,
        event_id: Option<String>,
        sender: String,
        sender_name: Option<String>,
        sender_avatar: Option<String>,
        /// Per-message profile (MSC4144): show its name and avatar instead of the sender's
        persona: Option<PersonaView>,
        /// Milliseconds since the Unix epoch
        timestamp: u64,
        is_own: bool,
        is_editable: bool,
        content: EntryContent,
        in_reply_to: Option<ReplyPreview>,
        thread_root: Option<String>,
        /// Set on messages that started a thread
        thread: Option<ThreadSummaryView>,
        /// Set on the first message of an open thread
        thread_title: Option<String>,
        edited: bool,
        /// Sent with "Forward"
        forwarded: bool,
        reactions: Vec<Reaction>,
        send_state: Option<SendState>,
        /// Percent of the media uploaded while sending
        upload: Option<u8>,
        /// Who has read up to here (their latest receipt is on this message)
        read_by: Vec<ReadReceiptView>,
        /// Intentional mentions (`m.mentions`)
        mentions: Option<MentionsView>,
        /// Why sending failed, when `sendState` is `failed`
        send_error: Option<String>,
        /// Previews the sender attached (MSC4095); empty when the sender hid them, missing when
        /// the message has none
        link_previews: Option<Vec<crate::UrlPreview>>,
        /// Set when this image starts a group of images shown as one grid
        group: Option<ImageGroup>,
        /// Continues the message above: same sender within a few minutes, so no name or avatar
        grouped: bool,
        /// Set on each of a run of membership and profile changes shown collapsed: the id of the
        /// run's first entry
        member_group: Option<String>,
        /// Set on a run's first entry: what the run is about, for its summary line
        member_summary: Option<MemberSummary>,
    },
    DateDivider {
        id: String,
        timestamp: u64,
    },
    ReadMarker {
        id: String,
    },
    TimelineStart {
        id: String,
    },
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Reaction {
    pub key: String,
    pub count: usize,
    pub mine: bool,
    /// Who reacted, in order
    pub senders: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ReadReceiptView {
    pub user_id: String,
    pub timestamp: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MentionsView {
    pub user_ids: Vec<String>,
    pub room: bool,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThreadSummaryView {
    pub replies: u32,
    pub latest_sender: Option<String>,
    pub latest_sender_name: Option<String>,
    pub latest_persona: Option<PersonaView>,
    pub latest_summary: Option<String>,
    pub latest_event_id: Option<String>,
    pub latest_timestamp: Option<u64>,
    pub latest_redacted: bool,
    pub latest_undecryptable: bool,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum SendState {
    Sending,
    Failed,
    Sent,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct TypingUser {
    pub user_id: String,
    pub display_name: Option<String>,
}

const TXN_PREFIX: &str = "txn:";

fn item_key(id: &TimelineEventItemId) -> String {
    match id {
        TimelineEventItemId::EventId(event_id) => event_id.to_string(),
        TimelineEventItemId::TransactionId(txn) => format!("{TXN_PREFIX}{txn}"),
    }
}

fn parse_item_key(key: &str) -> Result<TimelineEventItemId> {
    match key.strip_prefix(TXN_PREFIX) {
        Some(txn) => Ok(TimelineEventItemId::TransactionId(
            OwnedTransactionId::from(txn),
        )),
        None => EventId::parse(key)
            .map(TimelineEventItemId::EventId)
            .map_err(|e| Error::InvalidId(e.to_string())),
    }
}

pub(crate) fn parse_event_id(id: &str) -> Result<OwnedEventId> {
    EventId::parse(id).map_err(|e| Error::InvalidId(e.to_string()))
}

/// The per-message profile of a loaded event, for the replies and threads that show it
type PersonaLookup<'a> = &'a dyn Fn(&EventId) -> Option<PersonaView>;

fn event_persona(event: &EventTimelineItem) -> Option<PersonaView> {
    let raw: serde_json::Value = event
        .latest_json()
        .or_else(|| event.original_json())?
        .deserialize_as_unchecked()
        .ok()?;
    persona_in(raw.get("content"))
}

type OutsidePersonas = HashMap<OwnedEventId, Option<PersonaView>>;

fn persona_lookup<'a>(
    items: &'a Vector<Arc<TimelineItem>>,
    outside: &'a OutsidePersonas,
) -> impl Fn(&EventId) -> Option<PersonaView> + 'a {
    move |event_id| match items
        .iter()
        .rev()
        .filter_map(|item| item.as_event())
        .find(|event| event.event_id() == Some(event_id))
    {
        Some(event) => event_persona(event),
        None => outside.get(event_id).cloned().flatten(),
    }
}

fn referenced_events(items: &Vector<Arc<TimelineItem>>) -> Vec<OwnedEventId> {
    let loaded: HashSet<&EventId> = items
        .iter()
        .filter_map(|item| item.as_event()?.event_id())
        .collect();
    items
        .iter()
        .filter_map(|item| item.as_event()?.content().as_msglike())
        .flat_map(|msg_like| {
            let thread_latest = msg_like
                .thread_summary
                .as_ref()
                .and_then(|summary| match &summary.latest_event {
                    TimelineDetails::Ready(event) => match &event.identifier {
                        TimelineEventItemId::EventId(id) => Some(id.clone()),
                        TimelineEventItemId::TransactionId(_) => None,
                    },
                    _ => None,
                });
            let replied = msg_like.in_reply_to.as_ref().map(|d| d.event_id.clone());
            thread_latest.into_iter().chain(replied)
        })
        .filter(|id| !loaded.contains(&**id))
        .collect()
}

async fn load_outside_personas(
    room: &matrix_sdk::Room,
    items: &Vector<Arc<TimelineItem>>,
    known: &mut OutsidePersonas,
) {
    let missing: Vec<OwnedEventId> = referenced_events(items)
        .into_iter()
        .filter(|id| !known.contains_key(id))
        .collect();
    if missing.is_empty() {
        return;
    }
    let Ok((cache, _handles)) = crate::rooms::room_event_cache(room).await else {
        return;
    };
    for id in missing {
        let Ok(Some(event)) = cache.find_event(&id).await else {
            continue;
        };
        let persona = event
            .raw()
            .deserialize_as_unchecked::<serde_json::Value>()
            .ok()
            .and_then(|raw| persona_in(raw.get("content")));
        known.insert(id, persona);
    }
}

fn is_deleted(event: &EventTimelineItem) -> bool {
    matches!(event.content(), TimelineItemContent::MsgLike(m) if matches!(m.kind, MsgLikeKind::Redacted))
}

fn local_body(event: &EventTimelineItem) -> Option<&str> {
    match event.content() {
        TimelineItemContent::MsgLike(msg_like) => match &msg_like.kind {
            MsgLikeKind::Message(message) => Some(message.body()),
            MsgLikeKind::Sticker(sticker) => Some(sticker.content().body.as_str()),
            _ => None,
        },
        _ => None,
    }
}

fn event_entry(
    id: String,
    event: &EventTimelineItem,
    own_user: Option<&OwnedUserId>,
    personas: PersonaLookup<'_>,
) -> TimelineEntry {
    let (sender_name, sender_avatar) = match event.sender_profile() {
        TimelineDetails::Ready(profile) => (
            profile.display_name.clone(),
            profile.avatar_url.as_ref().map(ToString::to_string),
        ),
        _ => (None, None),
    };
    let msg_like = match event.content() {
        TimelineItemContent::MsgLike(msg_like) => Some(msg_like),
        _ => None,
    };
    let edited =
        msg_like.is_some_and(|m| matches!(&m.kind, MsgLikeKind::Message(msg) if msg.is_edited()));
    let reactions = event
        .reactions()
        .iter()
        .map(|(key, senders)| Reaction {
            key: key.clone(),
            count: senders.len(),
            mine: own_user.is_some_and(|own| senders.contains_key(own)),
            senders: senders.keys().map(ToString::to_string).collect(),
        })
        .collect();
    let raw: Option<serde_json::Value> = event
        .latest_json()
        .or_else(|| event.original_json())
        .and_then(|raw| raw.deserialize_as_unchecked().ok());
    let mentions = raw
        .as_ref()
        .and_then(|r| r.pointer("/content/m.mentions"))
        .map(|m| MentionsView {
            user_ids: m
                .get("user_ids")
                .and_then(serde_json::Value::as_array)
                .map(|ids| {
                    ids.iter()
                        .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                        .collect()
                })
                .unwrap_or_default(),
            room: m
                .get("room")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false),
        });
    let send_state = event.send_state().map(|state| match state {
        EventSendState::NotSentYet { .. } => SendState::Sending,
        EventSendState::SendingFailed { .. } => SendState::Failed,
        EventSendState::Sent { .. } => SendState::Sent,
    });
    let upload = upload_percent(event);
    let send_error = match event.send_state() {
        Some(EventSendState::SendingFailed { error, .. }) => Some(send_error_text(error)),
        _ => None,
    };
    let original: Option<serde_json::Value> = event
        .original_json()
        .and_then(|raw| raw.deserialize_as_unchecked().ok());
    let persona = match &raw {
        Some(raw) => persona_in(raw.get("content")),
        None => local_body(event).and_then(crate::personas::sent_persona),
    };
    let mut content = content_with_fallback(
        event.content(),
        own_user.map(|u| u.as_ref()),
        raw.as_ref(),
        persona.as_ref().and_then(PersonaView::fallback_name),
    );
    if raw.is_none() {
        crate::content::restore_sent_spoiler(&mut content);
    }
    let link_previews = match &content {
        EntryContent::Text { .. } | EntryContent::Notice { .. } | EntryContent::Emote { .. }
            if event.is_local_echo() =>
        {
            Some(vec![])
        }
        EntryContent::Text { body, masked, .. }
        | EntryContent::Notice { body, masked, .. }
        | EntryContent::Emote { body, masked, .. } => {
            let shown = masked.as_ref().unwrap_or(body);
            crate::link_previews::bundled(raw.as_ref(), original.as_ref(), shown)
        }
        _ => None,
    };
    TimelineEntry::Event {
        id,
        item_key: item_key(&event.identifier()),
        event_id: event.event_id().map(ToString::to_string),
        sender: event.sender().to_string(),
        sender_name,
        sender_avatar,
        persona,
        timestamp: u64::from(event.timestamp().0),
        is_own: event.is_own(),
        is_editable: event.is_editable(),
        content,
        in_reply_to: msg_like
            .and_then(|m| m.in_reply_to.as_ref())
            .map(|details| reply_preview(details, personas(&details.event_id))),
        thread_root: msg_like
            .and_then(|m| m.thread_root.as_ref())
            .map(ToString::to_string),
        thread: msg_like
            .and_then(|m| m.thread_summary.as_ref())
            .filter(|summary| summary.num_replies > 0)
            .map(|summary| {
                let latest = match &summary.latest_event {
                    TimelineDetails::Ready(event) => Some(event),
                    _ => None,
                };
                let latest_persona = latest
                    .and_then(|e| match &e.identifier {
                        TimelineEventItemId::EventId(id) => personas(id),
                        TimelineEventItemId::TransactionId(_) => None,
                    });
                ThreadSummaryView {
                    replies: summary.num_replies,
                    latest_sender: latest.map(|e| e.sender.to_string()),
                    latest_sender_name: latest_persona
                        .as_ref()
                        .and_then(|p| p.display_name.clone())
                        .or_else(|| {
                            latest.and_then(|e| match &e.sender_profile {
                                TimelineDetails::Ready(profile) => profile.display_name.clone(),
                                _ => None,
                            })
                        }),
                    latest_summary: latest.map(|e| {
                        crate::content::summary_of(
                            &e.content,
                            latest_persona.as_ref().and_then(PersonaView::fallback_name),
                        )
                    }),
                    latest_persona,
                    latest_event_id: latest.and_then(|e| match &e.identifier {
                        TimelineEventItemId::EventId(id) => Some(id.to_string()),
                        TimelineEventItemId::TransactionId(_) => None,
                    }),
                    latest_timestamp: latest.map(|e| u64::from(e.timestamp.0)),
                    latest_redacted: latest.is_some_and(|e| {
                        matches!(&e.content, TimelineItemContent::MsgLike(m) if matches!(m.kind, MsgLikeKind::Redacted))
                    }),
                    latest_undecryptable: latest.is_some_and(|e| {
                        matches!(&e.content, TimelineItemContent::MsgLike(m) if matches!(m.kind, MsgLikeKind::UnableToDecrypt(_)))
                    }),
                }
            }),
        thread_title: raw
            .as_ref()
            .and_then(|raw| {
                raw.pointer("/content/m.new_content")
                    .or_else(|| raw.get("content"))
            })
            .and_then(crate::forum::post_title),
        edited,
        forwarded: original
            .as_ref()
            .and_then(|raw| raw.pointer(&format!("/content/{FORWARDED_KEY}"))?.as_bool())
            .unwrap_or(false),
        reactions,
        send_state,
        upload,
        read_by: vec![],
        mentions,
        send_error,
        link_previews,
        group: None,
        grouped: false,
        member_group: None,
        member_summary: None,
    }
}

const UPLOAD_STEP: usize = 2;

fn upload_percent(event: &EventTimelineItem) -> Option<u8> {
    match event.send_state() {
        Some(EventSendState::NotSentYet {
            progress: Some(media),
        }) => Some(gallery_percent(
            media.index as usize,
            gallery_len(event.content()),
            media.progress.current,
            media.progress.total,
        )),
        _ => None,
    }
}

fn gallery_len(content: &TimelineItemContent) -> usize {
    match content.as_message().map(|message| message.msgtype()) {
        Some(MessageType::Gallery(gallery)) => gallery.itemtypes.len().max(1),
        _ => 1,
    }
}

/// The items of a gallery upload one after the other, each reporting its own progress
fn gallery_percent(index: usize, items: usize, current: usize, total: usize) -> u8 {
    let total = total.max(1);
    percent(
        index
            .saturating_mul(total)
            .saturating_add(current.min(total)),
        items.saturating_mul(total),
    )
}

fn percent(current: usize, total: usize) -> u8 {
    let percent = current.min(total).saturating_mul(100) / total.max(1);
    (percent - percent % UPLOAD_STEP) as u8
}

/// The SDK reports every 8 KB; redrawing the row that often is too much
fn only_repeats_progress(
    diffs: &[VectorDiff<Arc<TimelineItem>>],
    shown: &Vector<Arc<TimelineItem>>,
) -> bool {
    let progress = |item: &Arc<TimelineItem>| item.as_event().and_then(upload_percent);
    diffs.iter().all(|diff| match diff {
        VectorDiff::Set { index, value } => shown.get(*index).is_some_and(|old| {
            item_id(old) == item_id(value)
                && progress(value).is_some()
                && progress(old) == progress(value)
        }),
        _ => false,
    })
}

/// The homeserver's explanation when it has one
fn send_error_text(error: &matrix_sdk::Error) -> String {
    use matrix_sdk::ruma::api::error::{ErrorBody, StandardErrorBody};
    match error.as_client_api_error().map(|e| &e.body) {
        Some(ErrorBody::Standard(StandardErrorBody { message, .. })) if !message.is_empty() => {
            message.clone()
        }
        _ => error.to_string(),
    }
}

impl TimelineEntry {
    fn from_item(
        item: &TimelineItem,
        own_user: Option<&OwnedUserId>,
        personas: PersonaLookup<'_>,
    ) -> Self {
        let id = item.unique_id().0.clone();
        match item.kind() {
            TimelineItemKind::Event(event) => event_entry(id, event, own_user, personas),
            TimelineItemKind::Virtual(VirtualTimelineItem::DateDivider(ts)) => {
                TimelineEntry::DateDivider {
                    id,
                    timestamp: u64::from(ts.0),
                }
            }
            TimelineItemKind::Virtual(VirtualTimelineItem::ReadMarker) => {
                TimelineEntry::ReadMarker { id }
            }
            TimelineItemKind::Virtual(_) => TimelineEntry::TimelineStart { id },
        }
    }
}

fn item_id(item: &TimelineItem) -> &str {
    &item.unique_id().0
}

// SDK workaround (0.21): own messages show twice until the send response arrives when the server omits
// unsigned.transaction_id, so pair the sent message with the pending one
#[derive(Default)]
struct Echoes {
    seen: HashMap<String, u64>,
    next: u64,
    remote_to_local: HashMap<String, String>,
}

const ECHO_WINDOW_MS: u64 = 5 * 60 * 1000;

impl Echoes {
    fn entry(
        &self,
        item: &TimelineItem,
        own: Option<&OwnedUserId>,
        personas: PersonaLookup<'_>,
    ) -> TimelineEntry {
        let mut entry = TimelineEntry::from_item(item, own, personas);
        if let (Some(alias), TimelineEntry::Event { id, .. }) =
            (self.remote_to_local.get(item_id(item)), &mut entry)
        {
            *id = alias.clone();
        }
        entry
    }

    fn alias(&self, real_id: &str) -> Option<&String> {
        self.remote_to_local.get(real_id)
    }

    fn is_hidden(&self, entry: &TimelineEntry) -> bool {
        matches!(entry, TimelineEntry::Event { id, send_state: Some(_), .. }
            if self.remote_to_local.values().any(|local| local == id))
    }

    fn pair(
        &mut self,
        shown: &Vector<Arc<TimelineItem>>,
        flat: &mut [TimelineEntry],
    ) -> Vec<String> {
        for item in shown {
            if !self.seen.contains_key(item_id(item)) {
                self.seen.insert(item_id(item).to_owned(), self.next);
                self.next += 1;
            }
        }
        let mut paired = vec![];
        for local in 0..flat.len() {
            let TimelineEntry::Event {
                id: local_id,
                send_state: Some(_),
                timestamp,
                content,
                thread_root,
                in_reply_to,
                ..
            } = &flat[local]
            else {
                continue;
            };
            if self.is_hidden(&flat[local]) {
                continue;
            }
            let local_seen = self.seen[item_id(&shown[local])];
            let key = (
                serde_json::to_value(content).ok(),
                thread_root.clone(),
                in_reply_to.as_ref().map(reply_event_id),
            );
            let found = (0..flat.len()).find(|&remote| {
                let real = item_id(&shown[remote]);
                matches!(&flat[remote], TimelineEntry::Event { is_own: true, send_state: None, timestamp: ts, content, thread_root, in_reply_to, .. }
                    if self.seen[real] > local_seen
                        && !self.remote_to_local.contains_key(real)
                        && ts + ECHO_WINDOW_MS >= *timestamp
                        && (serde_json::to_value(content).ok(), thread_root.clone(), in_reply_to.as_ref().map(reply_event_id)) == key)
            });
            if let Some(remote) = found {
                let local_id = local_id.clone();
                self.remote_to_local
                    .insert(item_id(&shown[remote]).to_owned(), local_id.clone());
                if let TimelineEntry::Event { id, .. } = &mut flat[remote] {
                    *id = local_id.clone();
                }
                paired.push(local_id);
            }
        }
        paired
    }
}

fn reply_event_id(reply: &ReplyPreview) -> String {
    match reply {
        ReplyPreview::Ready { event_id, .. }
        | ReplyPreview::Unavailable { event_id }
        | ReplyPreview::Pending { event_id } => event_id.clone(),
    }
}

fn diff_values<T>(diff: &VectorDiff<T>, mut each: impl FnMut(&T)) {
    match diff {
        VectorDiff::Append { values } | VectorDiff::Reset { values } => {
            values.iter().for_each(each)
        }
        VectorDiff::PushFront { value }
        | VectorDiff::PushBack { value }
        | VectorDiff::Insert { value, .. }
        | VectorDiff::Set { value, .. } => each(value),
        _ => {}
    }
}

impl TimelineEntry {
    fn with_call(mut self, tile: Option<&crate::call_history::CallHistoryView>) -> Self {
        if let (TimelineEntry::Event { content, .. }, Some(tile)) = (&mut self, tile) {
            *content = EntryContent::Call { call: tile.clone() };
        }
        self
    }

    fn with_thread_title(mut self, root: Option<&EventId>) -> Self {
        if let TimelineEntry::Event {
            event_id: Some(id),
            content,
            thread_title,
            ..
        } = &mut self
        {
            if root.is_some_and(|root| root == id.as_str()) {
                *thread_title = thread_title
                    .take()
                    .or_else(|| crate::thread_title::content_title(content));
            }
        }
        self
    }
}

const MIN_NEW_ITEMS: usize = 10;
const MAIN_ROUNDS: usize = 10;
const MAX_MAIN_BATCH: u16 = 200;
const THREAD_ROUNDS: usize = 40;
const THREAD_PAGE: u16 = 30;
const REFILL_TRIES: usize = 3;
const REFILL_RETRIES: u32 = 8;
const REFILL_DELAY: std::time::Duration = std::time::Duration::from_secs(5);
const PREFETCHED_ITEMS: usize = 20;
const RECEIPT_CHECK: std::time::Duration = std::time::Duration::from_millis(100);
const RECEIPT_CHECKS: usize = 50;

/// A live timeline of one room. Keep it alive as long as the room is shown.
pub struct RoomTimeline {
    timeline: Arc<LiveTimeline>,
    focused: Arc<tokio::sync::watch::Sender<Option<Arc<Timeline>>>>,
    paginating: Arc<tokio::sync::Mutex<()>>,
    own_user: Option<OwnedUserId>,
    thread_root: Option<OwnedEventId>,
    threads: Arc<RoomThreads>,
    groupable: bool,
    display: Arc<tokio::sync::watch::Sender<TimelineDisplay>>,
    unread: Option<UnreadSince>,
    /// Shows the messages around one event, not the live timeline
    around_event: bool,
    start: LoadedStart,
}

/// Whether everything up to the start was loaded once, so nobody asks for older messages again
#[derive(Default)]
struct LoadedStart {
    reached: std::sync::atomic::AtomicBool,
    outdated: tokio::sync::Notify,
}

impl LoadedStart {
    fn is_reached(&self) -> bool {
        self.reached.load(std::sync::atomic::Ordering::Relaxed)
    }

    fn reach(&self) {
        if !self
            .reached
            .swap(true, std::sync::atomic::Ordering::Relaxed)
        {
            self.outdated.notify_one();
        }
    }

    fn check(&self) {
        if self.is_reached() {
            self.outdated.notify_one();
        }
    }
}

#[derive(Clone)]
struct UnreadSince {
    marker: OwnedEventId,
    start: UnreadStart,
}

enum Wakeup<T> {
    Items(T),
    Display,
    Corrections,
}

/// Where the unread messages started when the room was opened
#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UnreadStart {
    /// The first unread message; missing if it couldn't be loaded yet
    pub event_id: Option<String>,
    pub timestamp: Option<u64>,
    /// How many messages from others are unread
    pub count: u64,
    /// There may be more than `count`, as not all of them are loaded
    pub more: bool,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ShownUpdate {
    pub diffs: Vec<ListDiff<TimelineEntry>>,
    /// False while it shows the messages around the read marker
    pub live: bool,
    /// In the first update: the first unread entry to open at; without it, open at the bottom
    pub open_at: Option<String>,
}

const STAY_AT_BOTTOM_UNREAD: usize = 6;

const CACHED_ROOMS: usize = 8;
const CACHED_THREADS: usize = 8;
/// Rooms scrolled back further open anew, as showing all of that again would be slow
const MAX_CACHED_ITEMS: usize = 300;
const PREFETCHING_THREADS: usize = 3;
const VISIBLE: usize = 30;

type SharedTimeline = (Arc<LiveTimeline>, Arc<tokio::sync::Mutex<()>>);

struct CachedTimeline {
    room_id: OwnedRoomId,
    root: Option<OwnedEventId>,
    timeline: SharedTimeline,
}

/// The SDK drops what was loaded of a room once nothing holds its timeline.
pub(crate) struct RecentTimelines {
    rooms: std::sync::Mutex<VecDeque<CachedTimeline>>,
    threads: std::sync::Mutex<VecDeque<CachedTimeline>>,
    prefetching: tokio::sync::Semaphore,
}

impl Default for RecentTimelines {
    fn default() -> Self {
        Self {
            rooms: Default::default(),
            threads: Default::default(),
            prefetching: tokio::sync::Semaphore::new(PREFETCHING_THREADS),
        }
    }
}

impl RecentTimelines {
    fn recent(
        &self,
        root: Option<&EventId>,
    ) -> std::sync::MutexGuard<'_, VecDeque<CachedTimeline>> {
        match root {
            Some(_) => self.threads.lock().unwrap(),
            None => self.rooms.lock().unwrap(),
        }
    }

    fn take(&self, room_id: &RoomId, root: Option<&EventId>) -> Option<CachedTimeline> {
        let mut recent = self.recent(root);
        let index = recent
            .iter()
            .position(|cached| cached.room_id == room_id && cached.root.as_deref() == root)?;
        recent.remove(index)
    }

    fn get(&self, room_id: &RoomId, root: Option<&EventId>) -> Option<SharedTimeline> {
        let cached = self.take(room_id, root)?;
        let found = cached.timeline.clone();
        self.recent(root).push_front(cached);
        Some(found)
    }

    pub(crate) async fn people_in(&self, room_id: &RoomId) -> Vec<OwnedUserId> {
        let Some((timeline, _)) = self.get(room_id, None) else {
            return Vec::new();
        };
        let items = timeline.get().await.items().await;
        let mut people = Vec::new();
        for event in items
            .iter()
            .rev()
            .filter_map(|i| i.as_event())
            .take(VISIBLE)
        {
            people.push(event.sender().to_owned());
            people.extend(event.read_receipts().keys().cloned());
            let mentions = event.content().as_message().and_then(|m| m.mentions());
            people.extend(mentions.iter().flat_map(|m| m.user_ids.iter().cloned()));
        }
        let mut seen = HashSet::new();
        people.retain(|user_id| seen.insert(user_id.clone()));
        people
    }

    fn insert(
        &self,
        room_id: &RoomId,
        root: Option<&EventId>,
        timeline: Timeline,
    ) -> SharedTimeline {
        if let Some(found) = self.get(room_id, root) {
            return found;
        }
        let timeline = (Arc::new(LiveTimeline::new(timeline)), Arc::default());
        let mut recent = self.recent(root);
        recent.push_front(CachedTimeline {
            room_id: room_id.to_owned(),
            root: root.map(ToOwned::to_owned),
            timeline: timeline.clone(),
        });
        recent.truncate(match root {
            Some(_) => CACHED_THREADS,
            None => CACHED_ROOMS,
        });
        timeline
    }
}

/// Which part of a room a timeline shows
#[derive(Clone, Debug)]
pub enum TimelineKind {
    /// The main timeline, without thread replies
    Main,
    Thread {
        root_event_id: String,
    },
    Pinned,
    /// Around one event (jump to a message), loading both ways from there
    Event {
        event_id: String,
    },
    /// The main timeline, opened at the first unread message
    Unread,
}

impl WizardClient {
    pub async fn timeline(&self, room_id: &str) -> Result<RoomTimeline> {
        self.timeline_of(room_id, TimelineKind::Main).await
    }

    pub async fn timeline_of(&self, room_id: &str, kind: TimelineKind) -> Result<RoomTimeline> {
        let room = self.room(room_id)?;
        let _opening = self.opening.start();
        // An open room gets its full state (pinned events, ...) instead of the room list's subset
        if matches!(kind, TimelineKind::Main | TimelineKind::Unread) {
            if let Ok(sync) = self.sync_service() {
                sync.room_list_service()
                    .set_room_subscriptions(&[room.room_id()])
                    .await;
            }
        }
        let focus = match kind {
            TimelineKind::Main => return self.main_timeline(&room).await,
            TimelineKind::Thread { root_event_id } => {
                return self.thread_timeline(&room, &root_event_id).await;
            }
            TimelineKind::Pinned => TimelineFocus::PinnedEvents,
            TimelineKind::Event { event_id } => {
                event_focus(parse_event_id(&event_id)?, EVENT_CONTEXT)
            }
            TimelineKind::Unread => {
                let mut timeline = self.main_timeline(&room).await?;
                let marker = match read_up_to(&room).await {
                    Ok(Some(marker)) if unread_after(&room, &marker).await => Some(marker),
                    _ => None,
                };
                if let Some(marker) = marker {
                    let live = timeline.timeline.get().await;
                    let reached = reached_or_checked(&live, &marker).await;
                    let start = if matches!(reached, Ok(true)) {
                        unread_start(&live, &marker).await
                    } else {
                        let found = match reached {
                            Ok(_) => first_unread(&room, &marker).await,
                            Err(error) => Err(error),
                        };
                        let (mut start, more) = match found {
                            Ok(Some((focused, start))) => {
                                let more = !same_end(&focused, &live).await;
                                timeline.focused.send_replace(Some(Arc::new(focused)));
                                (Some(start), more)
                            }
                            Ok(None) => (None, false),
                            Err(_) => (Some(UnreadStart::default()), true),
                        };
                        if let Some(start) = start.as_mut().filter(|_| more) {
                            start.more = true;
                            start.count = start
                                .count
                                .max(room.num_unread_messages())
                                .max(room.unread_notification_counts().notification_count);
                        }
                        start
                    };
                    drop(live);
                    timeline.unread = start.map(|start| UnreadSince { marker, start });
                }
                return Ok(timeline);
            }
        };
        let groupable = !matches!(focus, TimelineFocus::PinnedEvents);
        let around_event = matches!(focus, TimelineFocus::Event { .. });
        Ok(RoomTimeline {
            around_event,
            ..self.room_timeline(
                (
                    Arc::new(LiveTimeline::new(build_timeline(&room, focus).await?)),
                    Arc::default(),
                ),
                groupable,
            )
        })
    }

    async fn main_timeline(&self, room: &matrix_sdk::Room) -> Result<RoomTimeline> {
        let recent = &self.recent_timelines;
        let found = match recent.get(room.room_id(), None) {
            Some(found) if found.0.get().await.subscribe().await.0.len() > MAX_CACHED_ITEMS => {
                recent.take(room.room_id(), None);
                None
            }
            found => found,
        };
        let timeline = match found {
            Some(found) => found,
            None => {
                let focus = TimelineFocus::Live {
                    hide_threaded_events: true,
                };
                recent.insert(room.room_id(), None, build_timeline(room, focus).await?)
            }
        };
        Ok(self.room_timeline(timeline, true))
    }

    fn room_timeline(
        &self,
        (timeline, paginating): SharedTimeline,
        groupable: bool,
    ) -> RoomTimeline {
        let threads = self.server_threads.of(timeline.room().room_id());
        RoomTimeline {
            timeline,
            focused: Arc::new(tokio::sync::watch::Sender::new(None)),
            paginating,
            own_user: self.sdk().user_id().map(ToOwned::to_owned),
            thread_root: None,
            threads,
            groupable,
            display: Arc::default(),
            unread: None,
            around_event: false,
            start: LoadedStart::default(),
        }
    }

    async fn thread_timeline(
        &self,
        room: &matrix_sdk::Room,
        root_event_id: &str,
    ) -> Result<RoomTimeline> {
        let root = parse_event_id(root_event_id)?;
        let (timeline, paginating) = match self.recent_timelines.get(room.room_id(), Some(&root)) {
            Some(found) => found,
            None => {
                seed_thread_info(room, &root).await;
                let focus = TimelineFocus::Thread {
                    thread_id: root.clone(),
                };
                let timeline = build_timeline(room, focus).await?;
                self.recent_timelines
                    .insert(room.room_id(), Some(&root), timeline)
            }
        };
        Ok(RoomTimeline {
            timeline,
            focused: Arc::new(tokio::sync::watch::Sender::new(None)),
            paginating,
            own_user: self.sdk().user_id().map(ToOwned::to_owned),
            thread_root: Some(root),
            threads: self.server_threads.of(room.room_id()),
            groupable: false,
            display: Arc::default(),
            unread: None,
            around_event: false,
            start: LoadedStart::default(),
        })
    }

    pub async fn prefetch_thread(&self, room_id: &str, root_event_id: &str) -> Result<()> {
        let _permit = self.recent_timelines.prefetching.acquire().await;
        let timeline = self
            .timeline_of(
                room_id,
                TimelineKind::Thread {
                    root_event_id: root_event_id.to_owned(),
                },
            )
            .await?;
        if timeline.shown_count().await < PREFETCHED_ITEMS {
            timeline.paginate_back(THREAD_PAGE).await?;
        }
        Ok(())
    }

    /// "Mark as read": the room and all its threads, up to the latest message (a private
    /// receipt isn't shown to others). Opening a room only reads its main timeline.
    pub async fn mark_room_as_read(&self, room_id: &str, private: bool) -> Result<()> {
        let room = self.room(room_id)?;
        mark_room_read(&room, private).await?;
        let latest = match crate::rooms::room_event_cache(&room).await {
            Ok((cache, _drop)) => cache
                .rfind_map_event_in_memory_by(|event| receiptable(event.raw(), true))
                .await
                .ok()
                .flatten(),
            Err(_) => None,
        };
        if let Some(event_id) = latest {
            let receipt_type = if private {
                ReceiptType::ReadPrivate
            } else {
                ReceiptType::Read
            };
            room.send_single_receipt(
                receipt_type,
                matrix_sdk::ruma::events::receipt::ReceiptThread::Unthreaded,
                event_id,
            )
            .await?;
        }
        Ok(())
    }

    /// Joins the room that replaced an upgraded one, through the server of whoever upgraded it.
    pub async fn join_upgraded_room(&self, room_id: &str) -> Result<String> {
        use matrix_sdk::ruma::{events::StateEventType, OwnedRoomOrAliasId, OwnedServerName};
        let room = self.room(room_id)?;
        let raw = room
            .get_state_event(StateEventType::RoomTombstone, "")
            .await?
            .ok_or_else(|| Error::InvalidId("the room wasn't upgraded".into()))?;
        let json: serde_json::Value = match raw {
            matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState::Sync(raw) => {
                raw.deserialize_as_unchecked()
            }
            matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState::Stripped(raw) => {
                raw.deserialize_as_unchecked()
            }
        }
        .map_err(|e| Error::Sdk(e.to_string()))?;
        let replacement = json
            .pointer("/content/replacement_room")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| Error::InvalidId("the room wasn't upgraded".into()))?;
        let target = OwnedRoomOrAliasId::try_from(replacement)
            .map_err(|e| Error::InvalidId(e.to_string()))?;
        let via: Vec<OwnedServerName> = json
            .get("sender")
            .and_then(serde_json::Value::as_str)
            .and_then(|sender| OwnedUserId::try_from(sender).ok())
            .map(|sender| sender.server_name().to_owned())
            .into_iter()
            .collect();
        let joined = self.sdk().join_room_by_id_or_alias(&target, &via).await?;
        self.remember_join(joined.room_id(), Default::default())
            .await;
        self.joined_replacement(&room, joined.room_id()).await;
        Ok(joined.room_id().to_string())
    }
}

const UNREAD_CONTEXT: u16 = 60;
const EVENT_CONTEXT: u16 = 40;
const CONTEXT_BEFORE_REPLY: u32 = 100;

fn event_focus(target: OwnedEventId, num_context_events: u16) -> TimelineFocus {
    TimelineFocus::Event {
        target,
        num_context_events,
        thread_mode: matrix_sdk_ui::timeline::TimelineEventFocusThreadMode::Automatic {
            hide_threaded_events: true,
        },
    }
}

async fn read_up_to(room: &matrix_sdk::Room) -> Result<Option<OwnedEventId>> {
    use matrix_sdk::ruma::events::{
        fully_read::FullyReadEventContent,
        receipt::{ReceiptThread, ReceiptType as StoredReceiptType},
    };
    let fully_read = room
        .account_data_static::<FullyReadEventContent>()
        .await?
        .and_then(|raw| raw.deserialize().ok())
        .map(|event| event.content.event_id);
    if fully_read.is_some() {
        return Ok(fully_read);
    }
    let mut latest: Option<(OwnedEventId, u64)> = None;
    for receipt_type in [StoredReceiptType::Read, StoredReceiptType::ReadPrivate] {
        for thread in [ReceiptThread::Main, ReceiptThread::Unthreaded] {
            let Some((event_id, receipt)) = room
                .load_user_receipt(receipt_type.clone(), &thread, room.own_user_id())
                .await?
            else {
                continue;
            };
            let ts = receipt.ts.map_or(0, |ts| u64::from(ts.0));
            if latest.as_ref().is_none_or(|(_, newest)| ts > *newest) {
                latest = Some((event_id, ts));
            }
        }
    }
    Ok(latest.map(|(event_id, _)| event_id))
}

pub(crate) async fn event_count(timeline: &Timeline) -> usize {
    timeline
        .items()
        .await
        .iter()
        .filter(|item| item.as_event().is_some())
        .count()
}

async fn has_event(timeline: &Timeline, event_id: &EventId) -> bool {
    timeline
        .items()
        .await
        .iter()
        .any(|item| item.as_event().and_then(EventTimelineItem::event_id) == Some(event_id))
}

/// Whether the event is loaded. A live timeline shows only the newest of its items at first, so
/// this makes it show them up to the event.
async fn reveal(timeline: &Timeline, event_id: &EventId) -> Result<bool> {
    let items = timeline.items().await;
    let Some(at) = items
        .iter()
        .position(|item| item.as_event().and_then(EventTimelineItem::event_id) == Some(event_id))
    else {
        return Ok(false);
    };
    let hidden = items
        .len()
        .saturating_sub(timeline.subscribe().await.0.len());
    if at < hidden {
        let revealed = hidden - at.saturating_sub(MIN_NEW_ITEMS);
        timeline
            .paginate_backwards(revealed.try_into().unwrap_or(u16::MAX))
            .await?;
    }
    Ok(true)
}

/// Whether the live timeline has the event. Opening a room also syncs its newest messages, which
/// often brings it, so this waits for it while checking that the messages around it can be loaded.
async fn reached_or_checked(live: &Timeline, event_id: &EventId) -> Result<bool> {
    use futures_util::future::{select, Either};
    if has_event(live, event_id).await {
        return Ok(true);
    }
    let synced = std::pin::pin!(async {
        let (_, changes) = live.subscribe().await;
        pin_mut!(changes);
        while changes.next().await.is_some() {
            if has_event(live, event_id).await {
                return;
            }
        }
        std::future::pending().await
    });
    let check = std::pin::pin!(check_context(live.room(), event_id));
    match select(synced, check).await {
        Either::Left(_) => Ok(true),
        Either::Right((checked, _)) => checked.map(|()| false),
    }
}

async fn same_end(focused: &Timeline, live: &Timeline) -> bool {
    let items = live.items().await;
    let latest = items
        .iter()
        .rev()
        .find_map(|item| item.as_event().and_then(EventTimelineItem::event_id));
    match latest {
        Some(latest) => has_event(focused, latest).await,
        None => false,
    }
}

/// The messages around the read marker, loaded up to the first unread one, or `None` if nothing
/// is unread. Needs [`check_context`] first.
async fn first_unread(
    room: &matrix_sdk::Room,
    marker: &EventId,
) -> Result<Option<(Timeline, UnreadStart)>> {
    let mut marker = marker.to_owned();
    let mut focused = build_unchecked(room, event_focus(marker.clone(), UNREAD_CONTEXT)).await?;
    if focused.is_threaded() {
        // Other apps also put the marker on thread replies, and around those there's only the thread
        let context = room
            .event_with_context(&marker, true, CONTEXT_BEFORE_REPLY.into(), None)
            .await?;
        let Some(before) = context
            .events_before
            .iter()
            .find_map(|event| receiptable(event.raw(), false))
        else {
            return Ok(None);
        };
        marker = before;
        focused = build_timeline(room, event_focus(marker.clone(), UNREAD_CONTEXT)).await?;
    }
    for _ in 0..MAIN_ROUNDS {
        if let Some(start) = unread_start(&focused, &marker).await {
            return Ok(Some((focused, start)));
        }
        if focused.paginate_forwards(MAX_MAIN_BATCH).await? {
            break;
        }
    }
    let start = unread_start(&focused, &marker).await;
    Ok(start.map(|start| (focused, start)))
}

/// The unread messages after `marker`, or `None` if it isn't loaded or nothing follows it
async fn unread_start(timeline: &Timeline, marker: &EventId) -> Option<UnreadStart> {
    let own = timeline.room().own_user_id().to_owned();
    let items = timeline.items().await;
    let at = items
        .iter()
        .position(|item| item.as_event().and_then(EventTimelineItem::event_id) == Some(marker))
        .or_else(|| {
            items.iter().position(|item| {
                matches!(
                    item.kind(),
                    TimelineItemKind::Virtual(VirtualTimelineItem::ReadMarker)
                )
            })
        })?;
    let mut unread = items
        .iter()
        .skip(at + 1)
        .filter_map(|item| item.as_event())
        .filter(|event| event.sender() != own)
        .filter_map(|event| Some((receiptable(event.original_json()?, false)?, event)));
    let (mut event_id, mut first) = unread.next()?;
    let count = 1 + unread.count() as u64;
    // A ring is hidden, its call shows on another item
    if let Some((id, tile)) = crate::call_history::tile_of(&items, &event_id)
        .and_then(|tile| Some((tile.event_id()?.to_owned(), tile)))
    {
        (event_id, first) = (id, tile);
    }
    Some(UnreadStart {
        event_id: Some(event_id.to_string()),
        timestamp: Some(first.timestamp().0.into()),
        count,
        more: false,
    })
}

fn open_at(diffs: &[ListDiff<TimelineEntry>], first_unread: Option<&str>) -> Option<String> {
    let rows = diffs.iter().find_map(|diff| match diff {
        ListDiff::Reset { values } => Some(values),
        _ => None,
    })?;
    let start = rows
        .iter()
        .position(|row| matches!(row, TimelineEntry::Event { event_id: Some(id), .. } if Some(id.as_str()) == first_unread))
        .or_else(|| {
            rows.iter()
                .position(|row| matches!(row, TimelineEntry::ReadMarker { .. }))
        })?;
    let mut unread = rows[start..].iter().filter_map(|row| match row {
        TimelineEntry::Event { id, .. } => Some(id),
        _ => None,
    });
    let first = unread.next()?;
    (unread.count() >= STAY_AT_BOTTOM_UNREAD).then(|| first.clone())
}

async fn unread_after(room: &matrix_sdk::Room, marker: &EventId) -> bool {
    let Ok((cache, _drop)) = crate::rooms::room_event_cache(room).await else {
        return true;
    };
    let own = room.own_user_id().to_owned();
    cache
        .rfind_map_event_in_memory_by(|event| {
            if event.event_id() == Some(marker) {
                return Some(false);
            }
            let from_other = event
                .raw()
                .get_field::<OwnedUserId>("sender")
                .ok()
                .flatten()
                .is_some_and(|sender| sender != own);
            (from_other && receiptable(event.raw(), false).is_some()).then_some(true)
        })
        .await
        .ok()
        .flatten()
        .unwrap_or(true)
}

pub(crate) async fn build_timeline(
    room: &matrix_sdk::Room,
    focus: TimelineFocus,
) -> Result<Timeline> {
    if let TimelineFocus::Event { target, .. } = &focus {
        check_context(room, target).await?;
    }
    build_unchecked(room, focus).await
}

// SDK workaround (0.21): if loading around an event fails, every later try for it fails too
async fn check_context(room: &matrix_sdk::Room, event_id: &EventId) -> Result<()> {
    room.event_with_context(event_id, true, 0u32.into(), None)
        .await?;
    Ok(())
}

async fn build_unchecked(room: &matrix_sdk::Room, focus: TimelineFocus) -> Result<Timeline> {
    let prefix = matches!(focus, TimelineFocus::Event { .. }).then(|| "focused-".to_owned());
    let builder = room.timeline_builder().with_focus(focus);
    let builder = match prefix {
        Some(prefix) => builder.with_internal_id_prefix(prefix),
        None => builder,
    };
    Ok(builder
        .track_read_marker_and_receipts(
            matrix_sdk_ui::timeline::TimelineReadReceiptTracking::AllEvents,
        )
        .event_filter(|event, rules| default_event_filter(event, rules) || shown_too(event))
        .build()
        .await?)
}

// SDK workaround (0.21): at the start of a room or thread, the SDK loads it all again and mixes up the
// order when a second gap is left and a page only has own messages
async fn is_fully_loaded(room: &matrix_sdk::Room, thread_root: Option<&EventId>) -> bool {
    use matrix_sdk::{
        cross_process_lock::MappedCrossProcessLockState::{Clean, Dirty},
        linked_chunk::{ChunkContent, LinkedChunkId},
    };
    let is_first = |event: &matrix_sdk::deserialized_responses::TimelineEvent| match thread_root {
        Some(root) => event.event_id() == Some(root),
        None => event
            .raw()
            .get_field::<String>("type")
            .is_ok_and(|kind| kind.as_deref() == Some("m.room.create")),
    };
    let loaded = match thread_root {
        Some(root) => crate::deleted_replies::stored_events(room, root).await.ok(),
        None => match crate::rooms::room_event_cache(room).await {
            Ok((cache, _handles)) => cache.events().await.ok(),
            Err(_) => None,
        },
    };
    if !loaded.is_some_and(|events| events.first().is_some_and(is_first)) {
        return false;
    }
    let client = room.client();
    let Ok(Clean(store) | Dirty(store)) = client.event_cache_store().lock().await else {
        return false;
    };
    let id = match thread_root {
        Some(root) => LinkedChunkId::Thread(room.room_id(), root),
        None => LinkedChunkId::Room(room.room_id()),
    };
    let Ok(chunks) = store.load_all_chunks(id).await else {
        return false;
    };
    // An order mixed up earlier has messages before the first one; loading on repairs it
    let mut chunk = chunks.iter().find(|chunk| chunk.previous.is_none());
    while let Some(current) = chunk {
        if let ChunkContent::Items(events) = &current.content {
            if let Some(event) = events.first() {
                return is_first(event);
            }
        }
        chunk = chunks
            .iter()
            .find(|chunk| chunk.previous == Some(current.identifier));
    }
    false
}

async fn seed_thread_info(room: &matrix_sdk::Room, root: &EventId) {
    use matrix_sdk::cross_process_lock::MappedCrossProcessLockState::{Clean, Dirty};
    let client = room.client();
    let store = client.event_cache_store();
    let Ok(Clean(guard) | Dirty(guard)) = store.lock().await else {
        return;
    };
    let has_replies = guard
        .load_thread_info(room.room_id(), root, false)
        .await
        .ok()
        .flatten()
        .is_some_and(|info| info.number_of_replies > 0);
    drop(guard);
    if has_replies {
        return;
    }
    let Some(summary) = room
        .event(root, None)
        .await
        .ok()
        .and_then(|event| event.thread_summary())
        .filter(|summary| summary.num_replies > 0)
    else {
        return;
    };
    let Ok(Clean(guard) | Dirty(guard)) = store.lock().await else {
        return;
    };
    let Ok(Some(mut info)) = guard.load_thread_info(room.room_id(), root, true).await else {
        return;
    };
    if info.number_of_replies > 0 {
        return;
    }
    info.number_of_replies = summary.num_replies;
    info.latest_event = summary.latest_reply;
    if let Err(error) = guard.update_thread_info(room.room_id(), root, &info).await {
        tracing::warn!("couldn't seed the thread summary: {error}");
    }
}

/// What the SDK hides by default but should be shown: custom msgtypes and stable polls
fn shown_too(event: &AnySyncTimelineEvent) -> bool {
    let AnySyncTimelineEvent::MessageLike(message) = event else {
        return false;
    };
    match message.original_content() {
        Some(AnyMessageLikeEventContent::RoomMessage(content)) => {
            !matches!(content.relates_to, Some(Relation::Replacement(_)))
        }
        Some(AnyMessageLikeEventContent::PollStart(_)) => true,
        _ => false,
    }
}

/// Call rings notify and count as unread too, so reading the room must be able to pass them
const RECEIPTABLE_TYPES: [&str; 7] = [
    "m.room.message",
    "m.sticker",
    "m.room.encrypted",
    "m.poll.start",
    "org.matrix.msc3381.poll.start",
    "m.rtc.notification",
    "org.matrix.msc4075.rtc.notification",
];

/// The event, when read receipts may point at it: messages and call rings, not joins, call state
/// or edits (the server rejects a main receipt on an edit of a thread reply)
fn receiptable(raw: &Raw<AnySyncTimelineEvent>, in_threads: bool) -> Option<OwnedEventId> {
    let json: serde_json::Value = raw.deserialize_as_unchecked().ok()?;
    let event_type = json.get("type")?.as_str()?;
    if !RECEIPTABLE_TYPES.contains(&event_type)
        || json.pointer("/unsigned/redacted_because").is_some()
    {
        return None;
    }
    let rel_type = json
        .pointer("/content/m.relates_to/rel_type")
        .and_then(serde_json::Value::as_str);
    if rel_type == Some("m.replace") || (rel_type == Some("m.thread") && !in_threads) {
        return None;
    }
    OwnedEventId::try_from(json.get("event_id")?.as_str()?).ok()
}

async fn mark_room_read(room: &matrix_sdk::Room, private: bool) -> Result<()> {
    use matrix_sdk::{
        room::Receipts,
        ruma::events::{
            fully_read::FullyReadEventContent,
            receipt::{ReceiptThread, ReceiptType as StoredReceiptType},
        },
    };
    let latest = match crate::rooms::room_event_cache(room).await {
        Ok((cache, _drop)) => {
            let message = cache
                .rfind_map_event_in_memory_by(|event| receiptable(event.raw(), false))
                .await
                .ok()
                .flatten();
            match message {
                Some(id) => Some(id),
                // Only state changes loaded so far: the room should still end up read
                None => cache
                    .rfind_map_event_in_memory_by(|event| event.event_id().map(ToOwned::to_owned))
                    .await
                    .ok()
                    .flatten(),
            }
        }
        Err(_) => None,
    };
    let Some(event_id) = latest else {
        room.set_unread_flag(false).await?;
        return Ok(());
    };
    let stored_type = if private {
        StoredReceiptType::ReadPrivate
    } else {
        StoredReceiptType::Read
    };
    let receipt = room
        .load_user_receipt(stored_type, &ReceiptThread::Main, room.own_user_id())
        .await?
        .map(|(id, _)| id);
    let fully_read = room
        .account_data_static::<FullyReadEventContent>()
        .await?
        .and_then(|raw| raw.deserialize().ok())
        .map(|event| event.content.event_id);
    if receipt.as_ref() == Some(&event_id) && fully_read.as_ref() == Some(&event_id) {
        room.set_unread_flag(false).await?;
        return Ok(());
    }
    // A main-timeline receipt, so reading the room leaves its threads unread
    room.send_multiple_receipts(Receipts::new().fully_read_marker(event_id.clone()))
        .await?;
    let receipt_type = if private {
        ReceiptType::ReadPrivate
    } else {
        ReceiptType::Read
    };
    room.send_single_receipt(receipt_type, ReceiptThread::Main, event_id)
        .await?;
    room.set_unread_flag(false).await?;
    Ok(())
}

/// An attachment to upload, as the app has it in memory
#[derive(Default)]
pub struct Attachment {
    pub bytes: Vec<u8>,
    pub filename: String,
    pub mimetype: String,
    pub caption: Option<String>,
    /// Pixel size for images, so other clients can lay them out before loading
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// Blurred until clicked (MSC4193)
    pub spoiler: bool,
    pub spoiler_reason: Option<String>,
    /// A recorded voice message, with its loudness samples (0-1024)
    pub voice: bool,
    pub duration_ms: Option<u64>,
    pub waveform: Option<Vec<u16>>,
    /// A preview image for images and videos (encoded bytes, its type and size)
    pub thumbnail: Option<(Vec<u8>, String, u32, u32)>,
    pub blurhash: Option<String>,
    pub duration_ms_video: Option<u64>,
    pub is_animated: bool,
    /// Where the GIF is public, for favouriting it from an encrypted room
    pub gif_source: Option<String>,
    /// The caption as HTML (Markdown otherwise)
    pub caption_html: Option<String>,
    pub mentions: Option<MentionsInput>,
}

impl Attachment {
    /// Its info, preview and extra fields as the SDK takes them; also remembers its spoiler
    fn media_parts(
        &mut self,
        mimetype: &mime::Mime,
    ) -> (
        AttachmentInfo,
        Option<matrix_sdk::attachment::Thumbnail>,
        serde_json::Map<String, serde_json::Value>,
    ) {
        use matrix_sdk::attachment::{BaseAudioInfo, BaseFileInfo, BaseVideoInfo, Thumbnail};
        let bytes = self.bytes.len() as u64;
        crate::content::remember_spoiler(
            &self.filename,
            bytes,
            self.spoiler,
            self.spoiler_reason.as_deref(),
        );
        let size = UInt::new(bytes);
        let info = if self.voice || mimetype.type_() == mime::AUDIO {
            let audio = BaseAudioInfo {
                duration: self.duration_ms.map(std::time::Duration::from_millis),
                size,
                waveform: self
                    .waveform
                    .as_ref()
                    .map(|w| w.iter().map(|v| f32::from(*v) / 1024.0).collect()),
            };
            if self.voice {
                AttachmentInfo::Voice(audio)
            } else {
                AttachmentInfo::Audio(audio)
            }
        } else if mimetype.type_() == mime::VIDEO {
            AttachmentInfo::Video(BaseVideoInfo {
                duration: self.duration_ms_video.map(std::time::Duration::from_millis),
                width: self.width.map(UInt::from),
                height: self.height.map(UInt::from),
                size,
                blurhash: self.blurhash.clone(),
            })
        } else if mimetype.type_() == mime::IMAGE {
            AttachmentInfo::Image(BaseImageInfo {
                width: self.width.map(UInt::from),
                height: self.height.map(UInt::from),
                size,
                is_animated: Some(self.is_animated),
                blurhash: self.blurhash.clone(),
            })
        } else {
            AttachmentInfo::File(BaseFileInfo { size })
        };
        let mut extra = serde_json::Map::new();
        if self.spoiler {
            extra.extend(spoiler_fields(self.spoiler_reason.as_deref()));
        }
        if let Some(source) = self.gif_source.take() {
            extra.insert(crate::content::GIF_SOURCE_KEY.into(), source.into());
        }
        let thumbnail = self
            .thumbnail
            .take()
            .map(|(data, content_type, width, height)| Thumbnail {
                size: UInt::new(data.len() as u64).unwrap_or_default(),
                data,
                content_type: content_type.parse().unwrap_or(mime::IMAGE_JPEG),
                width: UInt::from(width),
                height: UInt::from(height),
            });
        (info, thumbnail, extra)
    }
}

/// Marks media as a spoiler (MSC4193)
fn spoiler_fields(reason: Option<&str>) -> serde_json::Map<String, serde_json::Value> {
    let mut fields = serde_json::Map::new();
    fields.insert("m.spoiler".into(), true.into());
    fields.insert(
        "page.codeberg.everypizza.msc4193.spoiler".into(),
        true.into(),
    );
    if let Some(reason) = reason.filter(|r| !r.trim().is_empty()) {
        fields.insert("m.spoiler.reason".into(), reason.into());
        fields.insert(
            "page.codeberg.everypizza.msc4193.spoiler.reason".into(),
            reason.into(),
        );
    }
    fields
}

/// What a gallery says as a whole
#[derive(Default)]
pub struct GalleryCaption {
    pub text: Option<String>,
    /// The text as HTML (Markdown otherwise)
    pub html: Option<String>,
    pub mentions: Option<MentionsInput>,
}

fn gallery_json(
    items: Vec<UploadedAttachment>,
    caption: Option<&TextMessageEventContent>,
    mentions: Option<MentionsInput>,
) -> Result<serde_json::Map<String, serde_json::Value>> {
    use serde_json::{json, Value};
    let items: Vec<Value> = items
        .into_iter()
        .map(|item| {
            let mut item = item.content();
            if let Some(map) = item.as_object_mut() {
                if let Some(kind) = map.remove("msgtype") {
                    map.insert("itemtype".into(), kind);
                }
            }
            item
        })
        .collect();
    let mut content = match caption.map(serde_json::to_value) {
        Some(Ok(Value::Object(map))) => map,
        Some(Err(e)) => return Err(Error::Sdk(e.to_string())),
        _ => serde_json::Map::from_iter([("body".to_owned(), json!(""))]),
    };
    content.insert("msgtype".into(), json!("dm.filament.gallery"));
    content.insert("itemtypes".into(), Value::Array(items));
    if let Some(mentions) = mentions {
        let mentions =
            serde_json::to_value(mentions_of(mentions)).map_err(|e| Error::Sdk(e.to_string()))?;
        content.insert("m.mentions".into(), mentions);
    }
    Ok(content)
}

/// A file uploaded ahead of sending (while the message is composed)
#[derive(Default)]
pub struct UploadedAttachment {
    /// `{ url }` or, in encrypted rooms, `{ file }`, as `uploadFile` returned it
    pub source: serde_json::Value,
    pub size: u64,
    pub filename: String,
    pub mimetype: String,
    pub caption: Option<String>,
    pub caption_html: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u64>,
    pub spoiler: bool,
    pub spoiler_reason: Option<String>,
    pub voice: bool,
    pub waveform: Option<Vec<u16>>,
    pub is_animated: bool,
    /// The uploaded preview: its source, type, size in pixels and bytes
    pub thumbnail: Option<(serde_json::Value, String, u32, u32, u64)>,
    pub blurhash: Option<String>,
    pub mentions: Option<MentionsInput>,
}

impl UploadedAttachment {
    fn remember_spoiler(&self) {
        crate::content::remember_spoiler(
            &self.filename,
            self.size,
            self.spoiler,
            self.spoiler_reason.as_deref(),
        );
    }

    fn content(self) -> serde_json::Value {
        use serde_json::{json, Map, Value};
        let mime: mime::Mime = self
            .mimetype
            .parse()
            .unwrap_or(mime::APPLICATION_OCTET_STREAM);
        let msgtype = match mime.type_() {
            mime::IMAGE if mime.subtype() != mime::SVG => "m.image",
            mime::VIDEO => "m.video",
            mime::AUDIO => "m.audio",
            _ => "m.file",
        };
        let mut info = Map::new();
        info.insert("mimetype".into(), json!(self.mimetype));
        info.insert("size".into(), json!(self.size));
        if matches!(msgtype, "m.image" | "m.video") {
            if let Some(w) = self.width {
                info.insert("w".into(), json!(w));
            }
            if let Some(h) = self.height {
                info.insert("h".into(), json!(h));
            }
        }
        if let Some(duration) = self.duration_ms.filter(|_| msgtype != "m.image") {
            info.insert("duration".into(), json!(duration));
        }
        if msgtype == "m.image" {
            info.insert("is_animated".into(), json!(self.is_animated));
        }
        if let Some(blurhash) = self
            .blurhash
            .filter(|_| matches!(msgtype, "m.image" | "m.video"))
        {
            info.insert("xyz.amorgan.blurhash".into(), json!(blurhash));
        }
        if let Some((source, mimetype, w, h, size)) = self.thumbnail {
            info.insert(
                "thumbnail_info".into(),
                json!({ "mimetype": mimetype, "w": w, "h": h, "size": size }),
            );
            if let Some(url) = source.get("url") {
                info.insert("thumbnail_url".into(), url.clone());
            } else if let Some(file) = source.get("file") {
                info.insert("thumbnail_file".into(), file.clone());
            }
        }
        let caption = self.caption.filter(|c| !c.trim().is_empty());
        let mut content = Map::new();
        content.insert("msgtype".into(), json!(msgtype));
        content.insert(
            "body".into(),
            json!(caption.clone().unwrap_or_else(|| self.filename.clone())),
        );
        content.insert("filename".into(), json!(self.filename));
        if let Some(caption) = &caption {
            let html = self
                .caption_html
                .filter(|h| !h.trim().is_empty())
                .or_else(|| {
                    matrix_sdk::ruma::events::room::message::FormattedBody::markdown(caption)
                        .map(|f| f.body)
                });
            if let Some(html) = html {
                content.insert("format".into(), json!("org.matrix.custom.html"));
                content.insert("formatted_body".into(), json!(html));
            }
        }
        content.insert("info".into(), Value::Object(info));
        if let Some(file) = self.source.get("file") {
            content.insert("file".into(), file.clone());
        } else if let Some(url) = self.source.get("url") {
            content.insert("url".into(), url.clone());
        }
        if self.spoiler && matches!(msgtype, "m.image" | "m.video") {
            content.extend(spoiler_fields(self.spoiler_reason.as_deref()));
        }
        if self.voice {
            let duration = self.duration_ms.unwrap_or_default();
            let mut file = Map::new();
            match (self.source.get("file"), self.source.get("url")) {
                (Some(encrypted), _) => file.insert("file".into(), encrypted.clone()),
                (_, Some(url)) => file.insert("url".into(), url.clone()),
                _ => None,
            };
            file.insert("name".into(), content["filename"].clone());
            file.insert("mimetype".into(), json!(self.mimetype));
            file.insert("size".into(), json!(self.size));
            content.insert("org.matrix.msc1767.text".into(), content["body"].clone());
            content.insert("org.matrix.msc1767.file".into(), Value::Object(file));
            content.insert(
                "org.matrix.msc1767.audio".into(),
                json!({ "duration": duration, "waveform": self.waveform.unwrap_or_default() }),
            );
            content.insert("org.matrix.msc3245.voice".into(), json!({}));
        }
        if let Some(mentions) = self.mentions {
            let mut m = Map::new();
            if !mentions.user_ids.is_empty() {
                m.insert("user_ids".into(), json!(mentions.user_ids));
            }
            if mentions.room {
                m.insert("room".into(), json!(true));
            }
            content.insert("m.mentions".into(), Value::Object(m));
        }
        Value::Object(content)
    }
}

/// How far an upload got, in bytes
#[derive(Clone, Copy, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UploadProgress {
    pub current: u64,
    pub total: u64,
}

pub(crate) async fn with_progress<F: std::future::Future>(
    upload: F,
    progress: impl futures_util::Stream<Item = matrix_sdk::TransmissionProgress>,
    on_progress: &mut impl FnMut(UploadProgress),
) -> F::Output {
    use futures_util::future::{select, Either};
    let mut upload = std::pin::pin!(upload);
    let mut progress = Box::pin(progress);
    loop {
        match select(upload.as_mut(), progress.next()).await {
            Either::Left((done, _)) => return done,
            Either::Right((Some(p), _)) if p.total > 0 => on_progress(UploadProgress {
                current: p.current as u64,
                total: p.total as u64,
            }),
            Either::Right((Some(_), _)) => {}
            Either::Right((None, _)) => return upload.await,
        }
    }
}

/// What kind of text message to send
#[derive(Clone, Copy, Debug, Default, serde::Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum MessageKind {
    #[default]
    Text,
    Emote,
    Notice,
}

/// Who a message mentions on purpose (`m.mentions`)
#[derive(Clone, Debug, Default, serde::Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(feature = "typegen", serde(rename = "Mentions"))]
pub struct MentionsInput {
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub user_ids: Vec<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub room: bool,
}

impl RoomTimeline {
    /// Streams the timeline as diffs, starting with a `Reset` of the current items.
    pub async fn watch(&self, mut on_update: impl FnMut(Vec<ListDiff<TimelineEntry>>)) {
        self.watch_shown(|update| on_update(update.diffs)).await;
    }

    pub async fn watch_shown(&self, on_update: impl FnMut(ShownUpdate)) {
        use futures_util::future::select;
        let showing = std::pin::pin!(self.show(on_update));
        let staying_loaded = std::pin::pin!(self.stay_loaded());
        let showing = select(showing, staying_loaded);
        match &self.thread_root {
            Some(root) => {
                let keeping_up = std::pin::pin!(self.timeline.keep_up(root, &self.paginating));
                select(showing, keeping_up).await;
            }
            None if self.groupable => {
                let keeping_up = std::pin::pin!(self.threads.keep_up(self.timeline.room()));
                select(showing, keeping_up).await;
            }
            None => {
                showing.await;
            }
        }
    }

    // SDK workaround (0.21): after a gap in the sync, the SDK only keeps the newest messages
    async fn stay_loaded(&self) {
        loop {
            self.start.outdated.notified().await;
            let (mut stuck, mut failed) = (0, 0);
            while stuck < REFILL_TRIES && failed < REFILL_RETRIES && self.focused.borrow().is_none()
            {
                let before = event_count(&*self.timeline.get().await).await;
                match self.load_back(THREAD_PAGE).await {
                    Ok(true) => break,
                    Ok(false) => {
                        let loaded = event_count(&*self.timeline.get().await).await;
                        stuck = if loaded > before { 0 } else { stuck + 1 };
                    }
                    Err(error) => {
                        tracing::warn!("couldn't load older messages again: {error}");
                        matrix_sdk::sleep::sleep(REFILL_DELAY * 2_u32.pow(failed)).await;
                        failed += 1;
                    }
                }
            }
        }
    }

    async fn show(&self, mut on_update: impl FnMut(ShownUpdate)) {
        use futures_util::future::{select, Either};
        let mut changes = self.focused.subscribe();
        let mut replaced = self.timeline.changes();
        let mut first = true;
        let first_unread = self
            .unread
            .as_ref()
            .and_then(|unread| unread.start.event_id.as_deref());
        loop {
            let focused = changes.borrow_and_update().clone();
            let live = focused.is_none();
            let timeline = match focused {
                Some(focused) => focused,
                None => live_timeline::next(&mut replaced).await,
            };
            let mut open = first;
            first = false;
            let streaming = std::pin::pin!(self.stream(&timeline, live, |diffs| {
                let open_at = if std::mem::take(&mut open) {
                    open_at(&diffs, first_unread)
                } else {
                    None
                };
                on_update(ShownUpdate {
                    diffs,
                    live,
                    open_at,
                })
            }));
            let changed = std::pin::pin!(changes.changed());
            let replaced = std::pin::pin!(replaced.changed());
            let outcome = select(streaming, select(changed, replaced)).await;
            if matches!(outcome, Either::Left(_)) {
                return;
            }
        }
    }

    async fn shown(&self) -> Arc<Timeline> {
        let focused = self.focused.borrow().clone();
        match focused {
            Some(focused) => focused,
            None => self.timeline.get().await,
        }
    }

    pub fn go_live(&self) {
        self.focused
            .send_if_modified(|focused| focused.take().is_some());
    }

    pub fn unread_start(&self) -> Option<UnreadStart> {
        self.unread.as_ref().map(|unread| unread.start.clone())
    }

    /// Shows the part of the timeline with the first message that was unread when the room was
    /// opened, and returns that message.
    pub async fn show_unread(&self) -> Result<Option<String>> {
        let Some(UnreadSince { marker, start }) = &self.unread else {
            return Ok(None);
        };
        if let Some(first) = &start.event_id {
            let first = parse_event_id(first)?;
            if reveal(&*self.shown().await, &first).await? {
                return Ok(start.event_id.clone());
            }
            if reveal(&*self.timeline.get().await, &first).await? {
                self.go_live();
                return Ok(start.event_id.clone());
            }
        }
        check_context(self.timeline.room(), marker).await?;
        let Some((focused, start)) = first_unread(self.timeline.room(), marker).await? else {
            return Ok(None);
        };
        self.focused.send_replace(Some(Arc::new(focused)));
        Ok(start.event_id)
    }

    /// `false` if the event isn't part of this timeline.
    pub async fn show_event(&self, event_id: &str) -> Result<bool> {
        let event_id = parse_event_id(event_id)?;
        if reveal(&*self.shown().await, &event_id).await? {
            return Ok(true);
        }
        if let Some(root) = &self.thread_root {
            return self.show_in_thread(root, &event_id).await;
        }
        if reveal(&*self.timeline.get().await, &event_id).await? {
            self.go_live();
            return Ok(true);
        }
        let focus = event_focus(event_id.clone(), EVENT_CONTEXT);
        let focused = build_timeline(self.timeline.room(), focus).await?;
        let found = has_event(&focused, &event_id).await;
        if found {
            self.focused.send_replace(Some(Arc::new(focused)));
        }
        Ok(found)
    }

    async fn show_in_thread(&self, root: &EventId, event_id: &EventId) -> Result<bool> {
        if event_id != root {
            let room = self.timeline.room();
            let event = room.load_or_fetch_event(event_id, None).await?;
            let event_root = matrix_sdk::serde_helpers::extract_thread_root(event.raw());
            if event_root.as_deref() != Some(root) {
                return Ok(false);
            }
        }
        loop {
            let at_start = self.paginate_back(THREAD_PAGE).await?;
            if has_event(&*self.shown().await, event_id).await {
                return Ok(true);
            }
            if at_start {
                return Err(Error::Sdk("the thread doesn't show this event".into()));
            }
        }
    }

    async fn stream(
        &self,
        timeline: &Timeline,
        live: bool,
        mut on_update: impl FnMut(Vec<ListDiff<TimelineEntry>>),
    ) {
        use futures_util::future::{select, Either};
        let own = self.own_user.as_ref();
        let room = timeline.room();
        let mut updates = room.client().subscribe_to_room_updates(room.room_id());
        let mut thread_changes = self.threads.changes();
        let mut readers = Readers::new(self.thread_root.as_deref(), live && !self.around_event);
        if live {
            self.start.check();
        }
        let mut display_changes = self.display.subscribe();
        let mut display = display_changes.borrow_and_update().clone();
        let (items, stream) = timeline.subscribe().await;
        let mut shown = items.clone();
        let mut calls = self.call_tiles(&shown).await;
        let mut echoes = Echoes::default();
        let mut outside = OutsidePersonas::new();
        load_outside_personas(timeline.room(), &items, &mut outside).await;
        let personas = persona_lookup(&items, &outside);
        let mut flat: Vec<TimelineEntry> = items
            .iter()
            .map(|item| {
                TimelineEntry::from_item(item, own, &personas)
                    .with_call(calls.get(item_id(item)))
                    .with_thread_title(self.thread_root.as_deref())
            })
            .collect();
        echoes.pair(&shown, &mut flat);
        drop(personas);
        let mut deleted_replies = DeletedReplies::default();
        if self.groupable {
            deleted_replies.update(timeline.room(), &shown).await;
            deleted_replies.hide(&mut flat);
        }
        let thread = self.thread_root.as_deref();
        let mut deleted_in_thread = DeletedInThread::default();
        if let Some(root) = thread {
            deleted_in_thread.update(timeline.room(), root, &flat).await;
        }
        self.correct(&mut readers, &shown, &mut flat).await;
        let view = deleted_in_thread.merged(&flat);
        let mut grouping = self.groupable && display.group_images;
        let mut rows = self.rows(&view, &display, grouping, &echoes);
        let mut sent: Vec<RowKey> = rows
            .iter()
            .map(|row| image_groups::key_of(&view, row))
            .collect();
        on_update(vec![ListDiff::Reset {
            values: rows
                .iter()
                .map(|row| image_groups::row_entry(&view, row))
                .collect(),
        }]);
        pin_mut!(stream);
        loop {
            let next = {
                let display = std::pin::pin!(display_changes.changed());
                let threads = std::pin::pin!(thread_changes.changed());
                let update = std::pin::pin!(updates.recv());
                match select(select(stream.next(), display), select(threads, update)).await {
                    Either::Left((Either::Left((next, _)), _)) => Wakeup::Items(next),
                    Either::Left((Either::Right((Ok(()), _)), _)) => Wakeup::Display,
                    Either::Left((Either::Right((Err(_), _)), _)) => return,
                    Either::Right((Either::Left(_), _)) => Wakeup::Corrections,
                    Either::Right((Either::Right((Ok(update), _)), _)) => {
                        if !readers.receive(&update) {
                            continue;
                        }
                        Wakeup::Corrections
                    }
                    Either::Right((Either::Right((Err(RecvError::Lagged(_)), _)), _)) => {
                        readers.forget();
                        Wakeup::Corrections
                    }
                    Either::Right((Either::Right((Err(RecvError::Closed), _)), _)) => return,
                }
            };
            let mut touched: HashSet<String> = HashSet::new();
            let mut mapped: Vec<ListDiff<TimelineEntry>> = vec![];
            let mut reset = false;
            match next {
                Wakeup::Display => {
                    display = display_changes.borrow_and_update().clone();
                    grouping = self.groupable && display.group_images;
                }
                Wakeup::Corrections => {
                    thread_changes.borrow_and_update();
                    touched.extend(self.correct(&mut readers, &shown, &mut flat).await);
                }
                Wakeup::Items(None) => return,
                Wakeup::Items(Some(diffs)) if only_repeats_progress(&diffs, &shown) => continue,
                Wakeup::Items(Some(diffs)) => {
                    for diff in &diffs {
                        reset |= matches!(diff, VectorDiff::Reset { .. } | VectorDiff::Clear);
                        diff_values(diff, |item| {
                            touched.insert(item_id(item).to_owned());
                        });
                        diff.clone().apply(&mut shown);
                    }
                    load_outside_personas(timeline.room(), &shown, &mut outside).await;
                    let personas = persona_lookup(&shown, &outside);
                    mapped = diffs
                        .into_iter()
                        .map(|diff| {
                            ListDiff::map(diff, |item: &Arc<TimelineItem>| {
                                echoes
                                    .entry(item, own, &personas)
                                    .with_thread_title(self.thread_root.as_deref())
                            })
                        })
                        .collect();
                    for diff in &mapped {
                        diff.clone().apply(&mut flat);
                    }
                    let fresh = self.call_tiles(&shown).await;
                    if !fresh.is_empty() || !calls.is_empty() {
                        for (index, item) in shown.iter().enumerate() {
                            let id = item_id(item);
                            let tile = fresh.get(id);
                            if tile != calls.get(id) || (tile.is_some() && touched.contains(id)) {
                                let value = echoes
                                    .entry(item, own, &personas)
                                    .with_call(tile)
                                    .with_thread_title(self.thread_root.as_deref());
                                flat[index] = value.clone();
                                touched.insert(id.to_owned());
                                mapped.push(ListDiff::Set { index, value });
                            }
                        }
                    }
                    calls = fresh;
                    touched.extend(echoes.pair(&shown, &mut flat));
                    if self.groupable {
                        deleted_replies.update(timeline.room(), &shown).await;
                        touched.extend(deleted_replies.hide(&mut flat));
                    }
                    if let Some(root) = thread {
                        touched
                            .extend(deleted_in_thread.update(timeline.room(), root, &flat).await);
                    }
                    touched.extend(self.correct(&mut readers, &shown, &mut flat).await);
                    let aliased: Vec<String> = touched
                        .iter()
                        .filter_map(|id| echoes.alias(id).cloned())
                        .collect();
                    touched.extend(aliased);
                }
            }
            if reset && live {
                self.start.check();
            }
            let view = deleted_in_thread.merged(&flat);
            rows = self.rows(&view, &display, grouping, &echoes);
            let update = if reset {
                vec![ListDiff::Reset {
                    values: rows
                        .iter()
                        .map(|row| image_groups::row_entry(&view, row))
                        .collect(),
                }]
            } else {
                image_groups::row_diffs(&sent, &view, &rows, &touched)
            };
            sent = rows
                .iter()
                .map(|row| image_groups::key_of(&view, row))
                .collect();
            if !update.is_empty() {
                on_update(update);
            }
        }
    }

    async fn correct(
        &self,
        readers: &mut Readers,
        items: &Vector<Arc<TimelineItem>>,
        flat: &mut [TimelineEntry],
    ) -> Vec<String> {
        if !self.groupable && self.thread_root.is_none() {
            return vec![];
        }
        let room = self.timeline.room();
        readers.update(room, items).await;
        let mut changed = readers.apply(room.own_user_id(), items, flat);
        changed.extend(self.threads.apply(room, flat).await);
        changed
    }

    fn rows(
        &self,
        flat: &[TimelineEntry],
        display: &TimelineDisplay,
        grouping: bool,
        echoes: &Echoes,
    ) -> Vec<image_groups::Row> {
        let mut rows = if grouping {
            image_groups::layout(flat, display)
        } else {
            image_groups::plain_layout(flat)
        };
        rows.retain(|row| !echoes.is_hidden(&flat[row.index]));
        for row in &mut rows {
            row.members.retain(|&i| !echoes.is_hidden(&flat[i]));
        }
        let rows = image_groups::finish(flat, rows, display);
        if grouping {
            image_groups::group_members(flat, rows)
        } else {
            rows
        }
    }

    /// What the app shows, so images are grouped to match
    pub fn set_display(&self, display: TimelineDisplay) {
        self.display.send_if_modified(|current| {
            let changed = *current != display;
            *current = display;
            changed
        });
    }

    /// The tile of every call in the loaded items, keyed by the item showing it
    async fn call_tiles(
        &self,
        items: &Vector<Arc<TimelineItem>>,
    ) -> HashMap<String, crate::call_history::CallHistoryView> {
        let calls = crate::call_history::call_items(items.iter());
        if calls.is_empty() {
            return HashMap::new();
        }
        let room = self.timeline.room();
        let client = room.client();
        let own = (
            client
                .user_id()
                .map(ToString::to_string)
                .unwrap_or_default(),
            client
                .device_id()
                .map(ToString::to_string)
                .unwrap_or_default(),
        );
        let live = crate::calls::call_members_of(room, own.clone(), false)
            .await
            .is_ok_and(|members| !members.is_empty());
        crate::call_history::call_tiles(&calls, live, &own.0)
    }

    /// Loads older events until a few more items show. Returns `true` once the start has been
    /// reached.
    pub async fn paginate_back(&self, events: u16) -> Result<bool> {
        let at_start = self.load_back(events).await?;
        if at_start && !self.around_event && self.focused.borrow().is_none() {
            self.start.reach();
        }
        Ok(at_start)
    }

    async fn load_back(&self, events: u16) -> Result<bool> {
        let _paginating = self.paginating.lock().await;
        let wanted = self.shown_count().await + MIN_NEW_ITEMS;
        let (rounds, max_batch) = if self.thread_root.is_some() {
            (THREAD_ROUNDS, events)
        } else {
            (MAIN_ROUNDS, MAX_MAIN_BATCH.max(events))
        };
        let mut batch = events.max(1);
        let live = !self.around_event && self.focused.borrow().is_none();
        let timeline = self.shown().await;
        for _ in 0..rounds {
            if live && is_fully_loaded(timeline.room(), self.thread_root.as_deref()).await {
                let loaded = timeline.items().await.len();
                let hidden = loaded.saturating_sub(timeline.subscribe().await.0.len());
                if hidden == 0 || self.thread_root.is_some() {
                    return Ok(true);
                }
                let revealed = hidden.min(batch.into()) as u16;
                timeline.paginate_backwards(revealed).await?;
                batch = batch.saturating_mul(2).min(max_batch);
                continue;
            }
            if timeline.paginate_backwards(batch).await? {
                return Ok(true);
            }
            if self.shown_count().await >= wanted {
                return Ok(false);
            }
            batch = batch.saturating_mul(2).min(max_batch);
        }
        Ok(false)
    }

    async fn shown_count(&self) -> usize {
        event_count(&*self.shown().await).await
    }

    pub async fn paginate_forward(&self, events: u16) -> Result<bool> {
        let focused = self.focused.borrow().clone();
        let focused = match focused {
            Some(focused) => focused,
            None if self.around_event => self.timeline.get().await,
            None => return Ok(true),
        };
        let _paginating = self.paginating.lock().await;
        let before = event_count(&focused).await;
        for _ in 0..MAIN_ROUNDS {
            let at_end = focused.paginate_forwards(events.max(1)).await?;
            if event_count(&focused).await > before {
                return Ok(false);
            }
            if at_end {
                self.go_live();
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Sends a text message (Markdown is rendered to HTML), optionally as a reply.
    /// Sends a text, emote or notice. Without `html` the body is read as Markdown.
    pub async fn send_message(
        &self,
        kind: MessageKind,
        body: &str,
        html: Option<&str>,
        reply_to: Option<&str>,
        mentions: Option<MentionsInput>,
        link_preview: Option<crate::LinkPreviewChoice>,
    ) -> Result<()> {
        self.go_live();
        use matrix_sdk::ruma::events::room::message::MessageType;
        let room = self.timeline.room();
        let (persona, body, html) = crate::personas::outgoing_text(room, body, html).await;
        let (body, html) = (body.as_str(), html.as_deref());
        let msgtype = match (kind, html) {
            (MessageKind::Text, Some(html)) => MessageType::text_html(body, html),
            (MessageKind::Text, None) => MessageType::text_markdown(body),
            (MessageKind::Emote, Some(html)) => MessageType::emote_html(body, html),
            (MessageKind::Emote, None) => MessageType::emote_markdown(body),
            (MessageKind::Notice, Some(html)) => MessageType::notice_html(body, html),
            (MessageKind::Notice, None) => MessageType::notice_markdown(body),
        };
        let mut extra = match link_preview {
            Some(choice) => crate::link_previews::content_for(room, choice).await,
            None => None,
        };
        let msgtype = match persona {
            Some(persona) => {
                let outgoing = crate::personas::Outgoing::new(room, &persona, true).await;
                let map = extra.get_or_insert_with(Default::default);
                crate::personas::stamped(msgtype, None, &outgoing, map)?
            }
            None => msgtype,
        };
        let mut content = RoomMessageEventContentWithoutRelation::new(msgtype);
        if let Some(input) = mentions {
            content = content.add_mentions(mentions_of(input));
        }
        let content = self.related(content, reply_to).await?;
        self.timeline
            .get()
            .await
            .send_with_extra_content(content.into(), extra)
            .await?;
        Ok(())
    }

    /// Adds the relation to the thread and the message replied to. Built here rather than with
    /// `send_reply`, which can't carry extra fields.
    async fn related(
        &self,
        content: RoomMessageEventContentWithoutRelation,
        reply_to: Option<&str>,
    ) -> Result<RoomMessageEventContent> {
        use matrix_sdk::{
            room::reply::{EnforceThread, Reply},
            ruma::events::{
                relation::Thread,
                room::message::{AddMentions, ReplyWithinThread},
            },
        };
        let Some(event_id) = self.reply_target(reply_to).await? else {
            let relation = match &self.thread_root {
                Some(root) => Some(Relation::Thread(Thread::plain(
                    root.clone(),
                    self.latest_reply().await.unwrap_or_else(|| root.clone()),
                ))),
                None => None,
            };
            return Ok(content.with_relation(relation));
        };
        let reply = Reply {
            event_id,
            enforce_thread: if self.thread_root.is_some() {
                EnforceThread::Threaded(ReplyWithinThread::Yes)
            } else {
                EnforceThread::MaybeThreaded
            },
            add_mentions: AddMentions::Yes,
        };
        let mut content = self
            .timeline
            .room()
            .make_reply_event(content, reply)
            .await
            .map_err(|e| Error::Sdk(e.to_string()))?;
        // The SDK takes the thread from the message replied to, which may just have been deleted
        if let (Some(root), Some(Relation::Thread(thread))) =
            (&self.thread_root, &mut content.relates_to)
        {
            thread.event_id = root.clone();
        }
        Ok(content)
    }

    async fn latest_reply(&self) -> Option<OwnedEventId> {
        let items = self.timeline.get().await.items().await;
        items
            .iter()
            .rev()
            .filter_map(|item| item.as_event())
            .filter(|event| !is_deleted(event))
            .find_map(|event| event.event_id().map(ToOwned::to_owned))
    }

    /// The message to reply to. In a thread, none once it is deleted: it no longer names its
    /// thread, so the SDK would start a new one under it.
    async fn reply_target(&self, reply_to: Option<&str>) -> Result<Option<OwnedEventId>> {
        let Some(id) = reply_to.map(parse_event_id).transpose()? else {
            return Ok(None);
        };
        if self.thread_root.is_none() || self.thread_root.as_ref() == Some(&id) {
            return Ok(Some(id));
        }
        let Ok(event) = self.timeline.room().load_or_fetch_event(&id, None).await else {
            return Ok(Some(id));
        };
        let deleted = event
            .raw()
            .deserialize()
            .is_ok_and(|event| event.is_redacted());
        Ok((!deleted).then_some(id))
    }

    /// Sends any message-like event content (stickers, edits, custom types) with a local echo.
    /// Relations (`m.relates_to`) in the content are kept as given.
    pub async fn send_event(&self, event_type: &str, content: serde_json::Value) -> Result<()> {
        use matrix_sdk::ruma::events::EventContentFromType;
        let mut content = content;
        let is_edit = content
            .pointer("/m.relates_to/rel_type")
            .and_then(serde_json::Value::as_str)
            == Some("m.replace");
        let room = self.timeline.room();
        if is_edit && event_type == "m.room.message" {
            let original = content
                .pointer("/m.relates_to/event_id")
                .and_then(serde_json::Value::as_str)
                .map(ToOwned::to_owned);
            if let (Some(id), Some(new_content)) = (&original, content.get_mut("m.new_content")) {
                self.keep_post_title(id, new_content).await;
            }
            if let Some(outgoing) = match original {
                Some(id) => self.kept_persona(&id).await,
                None => None,
            } {
                crate::personas::stamp_edit(&mut content, &outgoing);
            }
        } else if matches!(event_type, "m.room.message" | "m.sticker") {
            if let Some(persona) = crate::personas::outgoing_default(room).await {
                let outgoing = crate::personas::Outgoing::new(room, &persona, true).await;
                crate::personas::stamp_content(&mut content, &outgoing);
                if let Some(body) = content.get("body").and_then(serde_json::Value::as_str) {
                    crate::personas::remember_sent(body, outgoing.view());
                }
            }
        }
        let raw =
            serde_json::value::to_raw_value(&content).map_err(|e| Error::Sdk(e.to_string()))?;
        if is_edit {
            // Sent as given: typed contents drop the fallback text and stable blocks of edits
            self.timeline
                .room()
                .send_queue()
                .send_raw(Raw::from_json(raw), event_type.to_owned())
                .await
                .map_err(|e| Error::Sdk(e.to_string()))?;
            return Ok(());
        }
        self.go_live();
        let typed = AnyMessageLikeEventContent::from_parts(event_type, &raw)
            .map_err(|e| Error::Sdk(e.to_string()))?;
        let extra = match content {
            serde_json::Value::Object(map) => unshadowed(&typed, map),
            _ => None,
        };
        self.timeline
            .get()
            .await
            .send_with_extra_content(typed, extra)
            .await?;
        Ok(())
    }

    /// Tries a failed message again.
    pub async fn retry_send(&self, item_key: &str) -> Result<()> {
        self.go_live();
        let id = parse_item_key(item_key)?;
        let retried = self
            .timeline
            .get()
            .await
            .retry_send(&id, SendTarget::Event)
            .await
            .map_err(|e| Error::Sdk(e.to_string()))?;
        if !retried {
            return Err(Error::InvalidId("already sent".into()));
        }
        Ok(())
    }

    /// Shares a location (`geo:lat,long`).
    pub async fn send_location(
        &self,
        body: &str,
        geo_uri: &str,
        description: Option<&str>,
    ) -> Result<()> {
        self.go_live();
        use matrix_sdk::ruma::events::{
            location::LocationContent,
            room::message::{LocationMessageEventContent, MessageType},
        };
        use matrix_sdk::ruma::{events::location::AssetType, MilliSecondsSinceUnixEpoch};
        let mut location = LocationMessageEventContent::new(body.to_owned(), geo_uri.to_owned())
            .with_asset_type(AssetType::Self_)
            .with_ts(MilliSecondsSinceUnixEpoch::now());
        let mut details = LocationContent::new(geo_uri.to_owned());
        details.description = description.map(ToOwned::to_owned);
        location.location = Some(details);
        let content = RoomMessageEventContent::new(MessageType::Location(location));
        self.timeline.get().await.send(content.into()).await?;
        Ok(())
    }

    pub async fn send_text(&self, body: &str, reply_to: Option<&str>) -> Result<()> {
        self.send_message(MessageKind::Text, body, None, reply_to, None, None)
            .await
    }

    /// Sends a message with ready-made HTML (custom emoji). The HTML is sanitised by receivers.
    pub async fn send_html(&self, body: &str, html: &str, reply_to: Option<&str>) -> Result<()> {
        self.send_message(MessageKind::Text, body, Some(html), reply_to, None, None)
            .await
    }

    /// Sends a sticker from a pack.
    pub async fn send_sticker(&self, body: &str, url: &str) -> Result<()> {
        self.go_live();
        use matrix_sdk::ruma::events::{room::ImageInfo, sticker::StickerEventContent};
        let content = StickerEventContent::new(body.to_owned(), ImageInfo::new(), url.into());
        let room = self.timeline.room();
        let extra = match crate::personas::outgoing_default(room).await {
            Some(persona) => {
                let outgoing = crate::personas::Outgoing::new(room, &persona, false).await;
                crate::personas::remember_sent(body, outgoing.view());
                Some(outgoing.extra())
            }
            None => None,
        };
        self.timeline
            .get()
            .await
            .send_with_extra_content(content.into(), extra)
            .await?;
        Ok(())
    }

    /// Replaces the text of one of the user's own messages.
    pub async fn edit_text(
        &self,
        item_key: &str,
        body: &str,
        html: Option<&str>,
        mentions: Option<MentionsInput>,
    ) -> Result<()> {
        let edited = self.with_spoilers(item_key, body, html).await;
        let mut content = match edited.html.filter(|h| !h.trim().is_empty()) {
            Some(html) => RoomMessageEventContentWithoutRelation::text_html(edited.body, html),
            None => RoomMessageEventContentWithoutRelation::text_markdown(edited.body),
        };
        if let Some(mentions) = mentions {
            content = content.add_mentions(mentions_of(mentions));
        }
        let mut new_content =
            serde_json::to_value(&content).map_err(|e| Error::Sdk(e.to_string()))?;
        let titled = match parse_item_key(item_key)? {
            TimelineEventItemId::EventId(id)
                if self.keep_post_title(id.as_str(), &mut new_content).await =>
            {
                Some(id.to_string())
            }
            _ => None,
        };
        if let Some((event_id, _, outgoing)) = self.persona_edit(item_key).await {
            return self
                .send_raw_edit(&event_id, new_content, Some(&outgoing))
                .await;
        }
        if let Some(event_id) = titled {
            return self.send_raw_edit(&event_id, new_content, None).await;
        }
        self.shown()
            .await
            .edit(
                &parse_item_key(item_key)?,
                EditedContent::RoomMessage(content),
            )
            .await?;
        Ok(())
    }

    pub async fn edit_caption(
        &self,
        item_key: &str,
        caption: &str,
        html: Option<&str>,
        mentions: Option<MentionsInput>,
    ) -> Result<()> {
        use matrix_sdk::ruma::events::room::message::FormattedBody;
        let edited = self.with_spoilers(item_key, caption, html).await;
        let html = edited.html.as_deref();
        let caption = Some(edited.body.trim()).filter(|c| !c.is_empty());
        let formatted_caption = caption.and_then(|c| match html.filter(|h| !h.trim().is_empty()) {
            Some(html) => Some(FormattedBody::html(html)),
            None => FormattedBody::markdown(c),
        });
        if let Some((event_id, current, outgoing)) = self.persona_edit(item_key).await {
            let mut new_content = current;
            let map = new_content
                .as_object_mut()
                .ok_or_else(|| Error::InvalidId("message".into()))?;
            for key in ["m.relates_to", "m.new_content", "format", "formatted_body"] {
                map.remove(key);
            }
            let filename = map
                .get("filename")
                .or_else(|| map.get("body"))
                .cloned()
                .unwrap_or_default();
            map.insert("filename".into(), filename.clone());
            match caption {
                Some(caption) => {
                    map.insert("body".into(), serde_json::json!(caption));
                    if let Some(formatted) = formatted_caption {
                        map.insert("format".into(), serde_json::json!("org.matrix.custom.html"));
                        map.insert("formatted_body".into(), serde_json::json!(formatted.body));
                    }
                }
                None => {
                    map.insert("body".into(), filename);
                }
            }
            if let Some(mentions) = mentions {
                let mentions = serde_json::to_value(mentions_of(mentions))
                    .map_err(|e| Error::Sdk(e.to_string()))?;
                map.insert("m.mentions".into(), mentions);
            }
            return self
                .send_raw_edit(&event_id, new_content, Some(&outgoing))
                .await;
        }
        self.shown()
            .await
            .edit(
                &parse_item_key(item_key)?,
                EditedContent::MediaCaption {
                    caption: caption.map(str::to_owned),
                    formatted_caption,
                    mentions: mentions.map(mentions_of),
                },
            )
            .await?;
        Ok(())
    }

    /// Deletes (redacts) a message.
    pub async fn redact(&self, item_key: &str, reason: Option<&str>) -> Result<()> {
        self.shown()
            .await
            .redact(&parse_item_key(item_key)?, reason)
            .await?;
        Ok(())
    }

    /// Adds the reaction, or removes it if the user already reacted with it.
    pub async fn toggle_reaction(&self, item_key: &str, key: &str) -> Result<()> {
        self.shown()
            .await
            .toggle_reaction(&parse_item_key(item_key)?, key)
            .await?;
        Ok(())
    }

    /// Toggles a reaction on a group of images: removes the user's own reactions with `key` from
    /// them, or else adds it to the first image.
    pub async fn toggle_group_reaction(&self, item_keys: &[String], key: &str) -> Result<()> {
        let timeline = self.shown().await;
        let own = self.own_user.as_ref();
        let items = timeline.items().await;
        let mut ids = Vec::with_capacity(item_keys.len());
        let mut mine = Vec::with_capacity(item_keys.len());
        for item_key in item_keys {
            let id = parse_item_key(item_key)?;
            let reacted = items
                .iter()
                .filter_map(|item| item.as_event())
                .find(|event| event.identifier() == id)
                .is_some_and(|event| {
                    own.is_some_and(|own| {
                        event
                            .reactions()
                            .get(key)
                            .is_some_and(|senders| senders.contains_key(own))
                    })
                });
            ids.push(id);
            mine.push(reacted);
        }
        for index in image_groups::reaction_targets(&mine) {
            timeline.toggle_reaction(&ids[index], key).await?;
        }
        Ok(())
    }

    /// Fetches the message a reply points at when its preview is `unavailable`.
    pub async fn load_reply_details(&self, event_id: &str) -> Result<()> {
        self.shown()
            .await
            .fetch_details_for_event(&parse_event_id(event_id)?)
            .await?;
        Ok(())
    }

    async fn kept_persona(&self, event_id: &str) -> Option<crate::personas::Outgoing> {
        let item = self
            .timeline
            .get()
            .await
            .item_by_event_id(&parse_event_id(event_id).ok()?)
            .await?;
        let original: serde_json::Value = item.original_json()?.deserialize_as_unchecked().ok()?;
        let profile = crate::personas::profile_of(original.get("content")?)?;
        Some(crate::personas::Outgoing::kept(profile))
    }

    async fn with_spoilers(
        &self,
        item_key: &str,
        body: &str,
        html: Option<&str>,
    ) -> crate::spoilers::EditedText {
        let original = match parse_item_key(item_key) {
            Ok(TimelineEventItemId::EventId(id)) => self.shown().await.item_by_event_id(&id).await,
            Ok(id) => self
                .shown()
                .await
                .items()
                .await
                .iter()
                .filter_map(|item| item.as_event())
                .find(|event| event.identifier() == id)
                .cloned(),
            Err(_) => None,
        }
        .and_then(|event| serde_json::to_value(event.content().as_message()?.msgtype()).ok());
        let original = original
            .as_ref()
            .and_then(|content| content.get("formatted_body")?.as_str());
        crate::spoilers::restore(body, html, original)
    }

    async fn persona_edit(
        &self,
        item_key: &str,
    ) -> Option<(String, serde_json::Value, crate::personas::Outgoing)> {
        let TimelineEventItemId::EventId(event_id) = parse_item_key(item_key).ok()? else {
            return None;
        };
        let item = self.shown().await.item_by_event_id(&event_id).await?;
        let original: serde_json::Value = item.original_json()?.deserialize_as_unchecked().ok()?;
        let profile = crate::personas::profile_of(original.get("content")?)?;
        let latest: Option<serde_json::Value> = item
            .latest_json()
            .and_then(|raw| raw.deserialize_as_unchecked().ok());
        let current = latest
            .as_ref()
            .and_then(|l| l.pointer("/content/m.new_content"))
            .or_else(|| original.get("content"))?
            .clone();
        Some((
            event_id.to_string(),
            current,
            crate::personas::Outgoing::kept(profile),
        ))
    }

    async fn keep_post_title(&self, event_id: &str, new_content: &mut serde_json::Value) -> bool {
        let room = self.timeline.room();
        let Ok(event_id) = parse_event_id(event_id) else {
            return false;
        };
        if !crate::forum::is_forum(room) {
            return false;
        }
        let Ok(event) = room.load_or_fetch_event(&event_id, None).await else {
            return false;
        };
        let Ok(original) = event.raw().deserialize_as_unchecked::<serde_json::Value>() else {
            return false;
        };
        crate::forum::keep_title(new_content, &original["content"]);
        crate::forum::post_title(new_content).is_some()
    }

    async fn send_raw_edit(
        &self,
        event_id: &str,
        new_content: serde_json::Value,
        outgoing: Option<&crate::personas::Outgoing>,
    ) -> Result<()> {
        let mut content = serde_json::json!({
            "msgtype": new_content.get("msgtype").cloned().unwrap_or_default(),
            "m.new_content": new_content,
            "m.relates_to": { "rel_type": "m.replace", "event_id": event_id },
        });
        if let Some(format) = content.pointer("/m.new_content/format").cloned() {
            content["format"] = format;
        }
        match outgoing {
            Some(outgoing) => crate::personas::stamp_edit(&mut content, outgoing),
            None => crate::personas::edit_fallback(&mut content),
        }
        let raw =
            serde_json::value::to_raw_value(&content).map_err(|e| Error::Sdk(e.to_string()))?;
        self.timeline
            .room()
            .send_queue()
            .send_raw(Raw::from_json(raw), "m.room.message".to_owned())
            .await
            .map_err(|e| Error::Sdk(e.to_string()))?;
        Ok(())
    }

    /// Sends a file through the send queue: its local echo shows at once from the media cache
    /// while it uploads, and it is retried like text when the upload fails.
    pub async fn send_attachment(
        &self,
        mut attachment: Attachment,
        reply_to: Option<&str>,
    ) -> Result<()> {
        self.go_live();
        let mimetype: mime::Mime = attachment
            .mimetype
            .parse()
            .unwrap_or(mime::APPLICATION_OCTET_STREAM);
        if mimetype.type_() == mime::IMAGE && mimetype.subtype() == mime::SVG {
            // The send queue would make it an `m.image`; SVGs go out as plain files
            let size = attachment.bytes.len() as u64;
            let source = self
                .upload_file(attachment.bytes, &attachment.mimetype, |_| {})
                .await?;
            let uploaded = UploadedAttachment {
                source,
                size,
                filename: attachment.filename,
                mimetype: attachment.mimetype,
                caption: attachment.caption,
                caption_html: attachment.caption_html,
                spoiler: attachment.spoiler,
                spoiler_reason: attachment.spoiler_reason,
                mentions: attachment.mentions,
                ..Default::default()
            };
            return self.send_uploaded(uploaded, reply_to).await;
        }
        let (info, thumbnail, mut extra) = attachment.media_parts(&mimetype);
        let caption = self
            .outgoing_caption(
                &attachment.filename,
                attachment.caption,
                attachment.caption_html,
                &mut extra,
            )
            .await?;
        let config = AttachmentConfig {
            info: Some(info),
            thumbnail,
            caption,
            mentions: attachment.mentions.map(mentions_of),
            in_reply_to: self.reply_target(reply_to).await?,
            extra_content: (!extra.is_empty()).then_some(extra),
            ..Default::default()
        };
        let source = AttachmentSource::Data {
            bytes: attachment.bytes,
            filename: attachment.filename,
        };
        self.timeline
            .get()
            .await
            .send_attachment(source, mimetype, config)
            .use_send_queue()
            .await?;
        Ok(())
    }

    /// Sends images and videos as one gallery message (MSC4274) through the send queue.
    pub async fn send_gallery(
        &self,
        items: Vec<Attachment>,
        caption: GalleryCaption,
        reply_to: Option<&str>,
    ) -> Result<()> {
        self.go_live();
        let mut extra = serde_json::Map::new();
        let text = self
            .outgoing_caption("", caption.text, caption.html, &mut extra)
            .await?;
        let mut gallery = GalleryConfig::new()
            .caption(text)
            .mentions(caption.mentions.map(mentions_of))
            .in_reply_to(self.reply_target(reply_to).await?)
            .extra_content((!extra.is_empty()).then_some(extra));
        for mut item in items {
            let content_type: mime::Mime = item
                .mimetype
                .parse()
                .unwrap_or(mime::APPLICATION_OCTET_STREAM);
            let (attachment_info, thumbnail, extra) = item.media_parts(&content_type);
            gallery = gallery.add_item(GalleryItemInfo {
                source: AttachmentSource::Data {
                    bytes: item.bytes,
                    filename: item.filename,
                },
                content_type,
                attachment_info,
                caption: None,
                thumbnail,
                extra_content: (!extra.is_empty()).then_some(extra),
            });
        }
        self.timeline.get().await.send_gallery(gallery).await?;
        Ok(())
    }

    /// Sends files uploaded with `upload_file` as one gallery message (MSC4274).
    pub async fn send_uploaded_gallery(
        &self,
        items: Vec<UploadedAttachment>,
        caption: GalleryCaption,
        reply_to: Option<&str>,
    ) -> Result<()> {
        self.go_live();
        let mut content = serde_json::Map::new();
        let text = self
            .outgoing_caption("", caption.text, caption.html, &mut content)
            .await?;
        for item in &items {
            item.remember_spoiler();
        }
        content.extend(gallery_json(items, text.as_ref(), caption.mentions)?);
        self.send_json(content, reply_to).await
    }

    /// The caption to send with the current persona, whose profile goes into `extra`. `body` is
    /// what the message says without a caption.
    async fn outgoing_caption(
        &self,
        body: &str,
        caption: Option<String>,
        html: Option<String>,
        extra: &mut serde_json::Map<String, serde_json::Value>,
    ) -> Result<Option<TextMessageEventContent>> {
        let room = self.timeline.room();
        let Some(caption) = caption.filter(|c| !c.trim().is_empty()) else {
            if let Some(persona) = crate::personas::outgoing_default(room).await {
                let outgoing = crate::personas::Outgoing::new(room, &persona, false).await;
                crate::personas::remember_sent(body, outgoing.view());
                extra.extend(outgoing.extra());
            }
            return Ok(None);
        };
        let (persona, caption, html) =
            crate::personas::outgoing_text(room, &caption, html.as_deref()).await;
        let text = match html.filter(|h| !h.trim().is_empty()) {
            Some(html) => TextMessageEventContent::html(caption, html),
            None => TextMessageEventContent::markdown(caption),
        };
        let Some(persona) = persona else {
            return Ok(Some(text));
        };
        let outgoing = crate::personas::Outgoing::new(room, &persona, true).await;
        crate::personas::stamped(text, Some("m.text"), &outgoing, extra).map(Some)
    }

    /// Sends a favourite GIF by its `mxc://` address, uploading it again only for encrypted rooms.
    pub async fn send_gif_favourite(
        &self,
        gif: crate::GifFavourite,
        reply_to: Option<&str>,
    ) -> Result<()> {
        let room = self.timeline.room();
        let filename = "GIF.gif".to_owned();
        let mimetype = gif.mimetype.unwrap_or_else(|| "image/gif".into());
        if !room.latest_encryption_state().await?.is_encrypted() {
            let uploaded = UploadedAttachment {
                source: serde_json::json!({ "url": gif.url }),
                size: gif.size.unwrap_or_default(),
                filename,
                mimetype,
                width: gif.width,
                height: gif.height,
                is_animated: true,
                ..Default::default()
            };
            return self.send_uploaded(uploaded, reply_to).await;
        }
        let request = matrix_sdk::media::MediaRequestParameters {
            source: matrix_sdk::ruma::events::room::MediaSource::Plain(gif.url.as_str().into()),
            format: matrix_sdk::media::MediaFormat::File,
        };
        let bytes = room
            .client()
            .media()
            .get_media_content(&request, true)
            .await?;
        let attachment = Attachment {
            bytes,
            filename,
            mimetype,
            width: gif.width,
            height: gif.height,
            is_animated: true,
            gif_source: Some(gif.url),
            ..Default::default()
        };
        self.send_attachment(attachment, reply_to).await
    }

    /// Uploads a file for this room (encrypted when the room is), reporting progress where
    /// the platform can; returns its source (`{ url }` or `{ file }`) for `send_uploaded`.
    pub async fn upload_file(
        &self,
        data: Vec<u8>,
        mimetype: &str,
        mut on_progress: impl FnMut(UploadProgress),
    ) -> Result<serde_json::Value> {
        let room = self.timeline.room();
        let client = room.client();
        let total = data.len() as u64;
        let encrypted = room.latest_encryption_state().await?.is_encrypted();
        on_progress(UploadProgress { current: 0, total });
        let source = if encrypted {
            let mut reader = std::io::Cursor::new(data);
            let mut upload = client.upload_encrypted_file(&mut reader);
            let progress = upload.subscribe_to_send_progress();
            let file = with_progress(upload.into_future(), progress, &mut on_progress)
                .await
                .map_err(|e| Error::Sdk(e.to_string()))?;
            serde_json::json!({ "file": file })
        } else {
            let mime: mime::Mime = mimetype.parse().unwrap_or(mime::APPLICATION_OCTET_STREAM);
            let mut upload = client.media().upload(&mime, data, None);
            let progress = upload.subscribe_to_send_progress();
            let response = with_progress(upload.into_future(), progress, &mut on_progress).await?;
            serde_json::json!({ "url": response.content_uri })
        };
        on_progress(UploadProgress {
            current: total,
            total,
        });
        Ok(source)
    }

    /// Sends a file uploaded with `upload_file`, optionally as a reply (threads are kept).
    pub async fn send_uploaded(
        &self,
        attachment: UploadedAttachment,
        reply_to: Option<&str>,
    ) -> Result<()> {
        self.go_live();
        let mut attachment = attachment;
        let room = self.timeline.room();
        let caption = attachment.caption.clone().filter(|c| !c.trim().is_empty());
        let persona = match caption {
            Some(caption) => {
                let (persona, caption, html) = crate::personas::outgoing_text(
                    room,
                    &caption,
                    attachment.caption_html.as_deref(),
                )
                .await;
                attachment.caption = Some(caption);
                attachment.caption_html = html;
                persona
            }
            None => crate::personas::outgoing_default(room).await,
        };
        attachment.remember_spoiler();
        let mut json = attachment.content();
        if let Some(persona) = persona {
            let outgoing = crate::personas::Outgoing::new(room, &persona, true).await;
            crate::personas::stamp_content(&mut json, &outgoing);
            if let Some(body) = json.get("body").and_then(serde_json::Value::as_str) {
                crate::personas::remember_sent(body, outgoing.view());
            }
        }
        let serde_json::Value::Object(json) = json else {
            return Err(Error::InvalidId("message".into()));
        };
        self.send_json(json, reply_to).await
    }

    /// Sends a message given as JSON, keeping the fields its typed content doesn't have.
    async fn send_json(
        &self,
        json: serde_json::Map<String, serde_json::Value>,
        reply_to: Option<&str>,
    ) -> Result<()> {
        let typed: RoomMessageEventContentWithoutRelation =
            serde_json::from_value(serde_json::Value::Object(json.clone()))
                .map_err(|e| Error::Sdk(e.to_string()))?;
        let content = self.related(typed, reply_to).await?;
        let extra = unshadowed(&content, json);
        self.timeline
            .get()
            .await
            .send_with_extra_content(content.into(), extra)
            .await?;
        Ok(())
    }

    /// Starts a poll. `max_selections` 1 is a single-choice poll; undisclosed polls show
    /// results only once ended.
    pub async fn send_poll(
        &self,
        question: &str,
        answers: &[String],
        max_selections: u64,
        undisclosed: bool,
    ) -> Result<()> {
        self.go_live();
        use matrix_sdk::ruma::events::poll::{
            start::PollKind,
            unstable_start::{
                NewUnstablePollStartEventContent, UnstablePollAnswer, UnstablePollAnswers,
                UnstablePollStartContentBlock, UnstablePollStartEventContent,
            },
        };
        let answers: Vec<UnstablePollAnswer> = answers
            .iter()
            .filter(|a| !a.trim().is_empty())
            .enumerate()
            .map(|(i, text)| UnstablePollAnswer::new(format!("a{i}"), text.trim()))
            .collect();
        let answers =
            UnstablePollAnswers::try_from(answers).map_err(|e| Error::InvalidId(e.to_string()))?;
        let mut block = UnstablePollStartContentBlock::new(question.trim(), answers);
        block.kind = if undisclosed {
            PollKind::Undisclosed
        } else {
            PollKind::Disclosed
        };
        block.max_selections = UInt::new(max_selections.max(1)).unwrap_or(UInt::MIN);
        let content =
            UnstablePollStartEventContent::New(NewUnstablePollStartEventContent::new(block));
        self.timeline.get().await.send(content.into()).await?;
        Ok(())
    }

    /// Votes in a poll (replacing earlier votes); an empty list withdraws the vote.
    pub async fn vote(&self, poll_event_id: &str, answer_ids: &[String]) -> Result<()> {
        use matrix_sdk::ruma::events::poll::unstable_response::UnstablePollResponseEventContent;
        let content = UnstablePollResponseEventContent::new(
            answer_ids.to_vec(),
            parse_event_id(poll_event_id)?,
        );
        self.timeline.get().await.send(content.into()).await?;
        Ok(())
    }

    pub async fn end_poll(&self, poll_event_id: &str) -> Result<()> {
        use matrix_sdk::ruma::events::poll::unstable_end::UnstablePollEndEventContent;
        let content =
            UnstablePollEndEventContent::new("The poll has ended", parse_event_id(poll_event_id)?);
        self.timeline.get().await.send(content.into()).await?;
        Ok(())
    }

    pub async fn pin(&self, event_id: &str) -> Result<()> {
        self.timeline
            .room()
            .pin_event(&parse_event_id(event_id)?)
            .await?;
        Ok(())
    }

    pub async fn unpin(&self, event_id: &str) -> Result<()> {
        self.timeline
            .room()
            .unpin_event(&parse_event_id(event_id)?)
            .await?;
        Ok(())
    }

    /// Marks the room read up to its latest message (receipt and fully-read marker); in a
    /// thread, sends only a receipt for that thread, so the main timeline stays unread.
    pub async fn mark_as_read(&self, private: bool) -> Result<()> {
        if self.focused.borrow().is_some() {
            return Ok(());
        }
        let room = self.timeline.room();
        let Some(root) = &self.thread_root else {
            return mark_room_read(room, private).await;
        };
        use matrix_sdk::ruma::events::receipt::{ReceiptThread, ReceiptType as StoredReceiptType};
        if self.misses_reply(root).await {
            self.timeline.catch_up(root, &self.paginating).await;
        }
        let (receipt, stored) = if private {
            (ReceiptType::ReadPrivate, StoredReceiptType::ReadPrivate)
        } else {
            (ReceiptType::Read, StoredReceiptType::Read)
        };
        let thread = ReceiptThread::Thread(root.clone());
        let mut refused = None;
        let event_id = loop {
            let Some(event_id) = self.latest_receiptable().await else {
                return Ok(());
            };
            if self.is_receipt_at(&stored, &thread, &event_id).await? {
                return Ok(());
            }
            let sent = room
                .send_single_receipt(receipt.clone(), thread.clone(), event_id.clone())
                .await;
            match sent {
                Ok(()) => break event_id,
                // The server refuses it on a reply that was deleted without us noticing
                Err(error) if error.as_client_api_error().is_some() && refused.is_none() => {
                    refused = Some(event_id);
                    self.timeline.catch_up(root, &self.paginating).await;
                    if self.latest_receiptable().await == refused {
                        return Err(error.into());
                    }
                }
                Err(error) => return Err(error.into()),
            }
        };
        // Unread counts only change once the receipt comes back with the sync
        for _ in 0..RECEIPT_CHECKS {
            if self.is_receipt_at(&stored, &thread, &event_id).await? {
                break;
            }
            matrix_sdk::sleep::sleep(RECEIPT_CHECK).await;
        }
        Ok(())
    }

    async fn latest_receiptable(&self) -> Option<OwnedEventId> {
        let items = self.timeline.get().await.items().await;
        items.iter().rev().find_map(|item| {
            item.as_event()
                .and_then(|event| event.original_json())
                .and_then(|raw| receiptable(raw, true))
        })
    }

    /// Whether the room has a newer reply than the thread, which would keep it unread
    async fn misses_reply(&self, root: &EventId) -> bool {
        use matrix_sdk::serde_helpers::extract_thread_root;
        let Ok((cache, _handles)) = crate::rooms::room_event_cache(self.timeline.room()).await
        else {
            return false;
        };
        let newest = cache
            .rfind_map_event_in_memory_by(|event| {
                extract_thread_root(event.raw())
                    .filter(|thread| thread == root)
                    .and_then(|_| receiptable(event.raw(), true))
            })
            .await;
        match newest {
            Ok(Some(newest)) => !has_event(&*self.timeline.get().await, &newest).await,
            _ => false,
        }
    }

    async fn is_receipt_at(
        &self,
        kind: &matrix_sdk::ruma::events::receipt::ReceiptType,
        thread: &matrix_sdk::ruma::events::receipt::ReceiptThread,
        event_id: &EventId,
    ) -> Result<bool> {
        let room = self.timeline.room();
        let receipt = room
            .load_user_receipt(kind.clone(), thread, room.own_user_id())
            .await?;
        Ok(receipt.is_some_and(|(id, _)| id == event_id))
    }

    /// Tells the room the user is (or stopped) typing. Does nothing in a thread, as typing
    /// notifications can't name one.
    pub async fn set_typing(&self, typing: bool) -> Result<()> {
        if self.thread_root.is_some() {
            return Ok(());
        }
        self.timeline.room().typing_notice(typing).await?;
        Ok(())
    }

    /// Reports who else is typing, on every change.
    pub async fn watch_typing(&self, mut on_change: impl FnMut(Vec<TypingUser>)) {
        let room = self.timeline.room();
        let (_guard, mut receiver) = room.subscribe_to_typing_notifications();
        loop {
            match receiver.recv().await {
                Ok(user_ids) => {
                    let mut users = Vec::with_capacity(user_ids.len());
                    for user_id in user_ids {
                        if Some(&user_id) == self.own_user.as_ref() {
                            continue;
                        }
                        let display_name = room
                            .get_member_no_sync(&user_id)
                            .await
                            .ok()
                            .flatten()
                            .and_then(|m| m.display_name().map(ToOwned::to_owned));
                        users.push(TypingUser {
                            user_id: user_id.to_string(),
                            display_name,
                        });
                    }
                    on_change(users);
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            }
        }
    }
}

pub(crate) fn mentions_of(input: MentionsInput) -> matrix_sdk::ruma::events::Mentions {
    let mut mentions = matrix_sdk::ruma::events::Mentions::with_user_ids(
        input
            .user_ids
            .iter()
            .filter_map(|id| OwnedUserId::try_from(id.as_str()).ok()),
    );
    mentions.room = input.room;
    mentions
}

fn unshadowed(
    content: &impl serde::Serialize,
    extra: serde_json::Map<String, serde_json::Value>,
) -> Option<serde_json::Map<String, serde_json::Value>> {
    let own = serde_json::to_value(content).ok()?;
    let rest = without_fields_of(&own, extra);
    (!rest.is_empty()).then_some(rest)
}

fn without_fields_of(
    own: &serde_json::Value,
    extra: serde_json::Map<String, serde_json::Value>,
) -> serde_json::Map<String, serde_json::Value> {
    extra
        .into_iter()
        .filter_map(|(key, value)| match (own.get(&key), value) {
            (None, value) => Some((key, value)),
            (Some(nested @ serde_json::Value::Object(_)), serde_json::Value::Object(map)) => {
                let rest = without_fields_of(nested, map);
                (!rest.is_empty()).then_some((key, serde_json::Value::Object(rest)))
            }
            // The items of a gallery: the SDK merges them by position, `null` adding nothing
            (Some(serde_json::Value::Array(own)), serde_json::Value::Array(items)) => {
                let rest: Vec<_> = own
                    .iter()
                    .zip(items)
                    .map(|(own, item)| match item {
                        serde_json::Value::Object(map) => {
                            let rest = without_fields_of(own, map);
                            if rest.is_empty() {
                                serde_json::Value::Null
                            } else {
                                serde_json::Value::Object(rest)
                            }
                        }
                        _ => serde_json::Value::Null,
                    })
                    .collect();
                rest.iter()
                    .any(|item| !item.is_null())
                    .then_some((key, serde_json::Value::Array(rest)))
            }
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod unshadowed_tests {
    use super::unshadowed;

    #[test]
    fn keeps_only_fields_the_content_lacks() {
        let content = serde_json::json!({
            "msgtype": "m.image",
            "body": "a.png",
            "info": { "mimetype": "image/png", "w": 10 },
        });
        let extra = serde_json::json!({
            "msgtype": "m.image",
            "body": "a.png",
            "info": { "mimetype": "image/png", "xyz.amorgan.blurhash": "LEHV6n" },
            "m.spoiler": true,
        });
        let serde_json::Value::Object(extra) = extra else {
            unreachable!()
        };
        let rest = unshadowed(&content, extra).unwrap();
        assert_eq!(
            serde_json::Value::Object(rest),
            serde_json::json!({
                "info": { "xyz.amorgan.blurhash": "LEHV6n" },
                "m.spoiler": true,
            })
        );
    }

    #[test]
    fn keeps_what_gallery_items_lack_by_position() {
        let content = serde_json::json!({ "itemtypes": [{ "body": "a" }, { "body": "b" }] });
        let serde_json::Value::Object(extra) = serde_json::json!({
            "itemtypes": [{ "body": "a" }, { "body": "b", "m.spoiler": true }],
        }) else {
            unreachable!()
        };
        let rest = unshadowed(&content, extra).unwrap();
        assert_eq!(
            serde_json::Value::Object(rest),
            serde_json::json!({ "itemtypes": [null, { "m.spoiler": true }] })
        );
    }

    #[test]
    fn nothing_left_is_none() {
        let content = serde_json::json!({ "body": "hi" });
        let serde_json::Value::Object(extra) = serde_json::json!({ "body": "hi" }) else {
            unreachable!()
        };
        assert!(unshadowed(&content, extra).is_none());
    }
}

#[cfg(test)]
mod upload_tests {
    use super::{gallery_json, gallery_percent, percent, MessageType, UploadedAttachment};

    #[test]
    fn a_gallery_counts_as_one_upload() {
        assert_eq!(gallery_percent(0, 1, 39, 1000), percent(39, 1000));
        assert_eq!(gallery_percent(0, 4, 100, 100), 24);
        assert_eq!(gallery_percent(2, 4, 50, 100), 62);
        assert_eq!(gallery_percent(3, 4, 100, 100), 100);
        assert_eq!(gallery_percent(0, 4, 0, 0), 0);
    }

    #[test]
    fn uploaded_galleries_are_typed_as_such() {
        let item = |mimetype: &str, spoiler| UploadedAttachment {
            source: serde_json::json!({ "url": "mxc://x/a" }),
            filename: "a".into(),
            mimetype: mimetype.into(),
            spoiler,
            ..Default::default()
        };
        let items = vec![item("image/png", false), item("video/mp4", true)];
        let json = serde_json::Value::Object(gallery_json(items, None, None).unwrap());
        assert_eq!(json["body"], "");
        assert_eq!(json["itemtypes"][0]["itemtype"], "m.image");
        assert_eq!(json["itemtypes"][1]["itemtype"], "m.video");
        assert_eq!(json["itemtypes"][1]["m.spoiler"], true);
        let typed: MessageType = serde_json::from_value(json).unwrap();
        assert!(matches!(typed, MessageType::Gallery(g) if g.itemtypes.len() == 2));
    }

    #[test]
    fn counts_in_steps_and_stays_in_range() {
        assert_eq!(percent(0, 0), 0);
        assert_eq!(percent(39, 1000), 2);
        assert_eq!(percent(999, 1000), 98);
        assert_eq!(percent(1000, 1000), 100);
        assert_eq!(percent(1200, 1000), 100);
    }
}
