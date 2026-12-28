use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::{
    content::{EntryContent, MediaInfo},
    timeline::{Reaction, ReadReceiptView, SendState},
    ListDiff, TimelineEntry,
};

const GAP_MS: u64 = 5 * 60 * 1000;

const MEMBER_RUN: usize = 3;

const JOIN_LEAVE_CHANGES: [&str; 5] = [
    "Joined",
    "InvitationAccepted",
    "Left",
    "Kicked",
    "KickedAndBanned",
];

/// What the app shows in a room's timeline, so the core can group images the same way on every
/// platform: hidden events don't split a group.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
pub struct TimelineDisplay {
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub group_images: bool,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub show_join_leave: bool,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub show_profile_changes: bool,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub show_state_events: bool,
}

impl Default for TimelineDisplay {
    fn default() -> Self {
        Self {
            group_images: true,
            show_join_leave: true,
            show_profile_changes: false,
            show_state_events: false,
        }
    }
}

/// Consecutive images from one sender, shown as one grid. The entry carrying it is the first
/// image.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ImageGroup {
    pub images: Vec<GroupedImage>,
    /// Every image's reactions together
    pub reactions: Vec<Reaction>,
    /// Every image's read receipts together
    pub read_by: Vec<ReadReceiptView>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct GroupedImage {
    pub id: String,
    pub item_key: String,
    pub event_id: Option<String>,
    pub timestamp: u64,
    pub media: MediaInfo,
    pub send_state: Option<SendState>,
    pub upload: Option<u8>,
    pub send_error: Option<String>,
    pub edited: bool,
    pub is_editable: bool,
    pub reactions: Vec<Reaction>,
    pub read_by: Vec<ReadReceiptView>,
}

/// A run of membership and profile changes shown as one line
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MemberSummary {
    /// People with the same changes together, in the order they first appear
    pub parts: Vec<MemberSummaryPart>,
    /// How many events the run has
    pub count: u32,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MemberSummaryPart {
    pub users: Vec<MemberRef>,
    /// In order, repeats of one change counted together
    pub changes: Vec<MemberChange>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MemberRef {
    pub user_id: String,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MemberChange {
    pub kind: MemberChangeKind,
    pub count: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum MemberChangeKind {
    Joined,
    Left,
    Kicked,
    Banned,
    ChangedName,
    ChangedAvatar,
}

/// One row to show: the entry at `index`, with `members` (indices) when it is an image group
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Row {
    pub index: usize,
    pub members: Vec<usize>,
    /// Continues the message above: same sender, within a few minutes
    pub grouped: bool,
    /// Entries not shown on their own whose read receipts this row shows
    pub receipts: Vec<usize>,
    /// The first entry of the run of membership changes this row is in
    pub member_group: Option<usize>,
    /// On a run's first row: every entry of the run
    pub summary: Vec<usize>,
}

/// What a sent row was, to tell what changed
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RowKey {
    pub id: String,
    pub members: Vec<String>,
    pub grouped: bool,
    pub receipts: Vec<String>,
    pub member_group: Option<String>,
    pub summary: Vec<String>,
}

fn is_hidden(entry: &TimelineEntry, display: &TimelineDisplay) -> bool {
    let TimelineEntry::Event { content, .. } = entry else {
        return false;
    };
    match content {
        EntryContent::Membership { change, .. } => {
            !display.show_join_leave
                || !change
                    .as_deref()
                    .is_some_and(|c| JOIN_LEAVE_CHANGES.contains(&c))
        }
        EntryContent::ProfileChange { .. } => !display.show_profile_changes,
        EntryContent::State { .. } => !display.show_state_events,
        EntryContent::CallPart | EntryContent::Other => true,
        _ => false,
    }
}

fn can_start(entry: &TimelineEntry) -> bool {
    let TimelineEntry::Event {
        content: EntryContent::Image { media },
        send_state,
        thread,
        thread_root,
        ..
    } = entry
    else {
        return false;
    };
    !matches!(send_state, Some(SendState::Failed))
        && thread.is_none()
        && thread_root.is_none()
        && !media.is_animated
        && media.caption.as_deref().is_none_or(|c| c.trim().is_empty())
}

fn can_join(previous: &TimelineEntry, next: &TimelineEntry) -> bool {
    let (
        TimelineEntry::Event {
            sender,
            timestamp,
            persona,
            ..
        },
        TimelineEntry::Event {
            sender: next_sender,
            timestamp: next_timestamp,
            persona: next_persona,
            in_reply_to,
            ..
        },
    ) = (previous, next)
    else {
        return false;
    };
    can_start(next)
        && in_reply_to.is_none()
        && sender == next_sender
        && persona.as_ref().map(|p| &p.key) == next_persona.as_ref().map(|p| &p.key)
        && next_timestamp.abs_diff(*timestamp) < GAP_MS
}

/// The rows to show. Hidden events and the read marker between two images of a group don't split
/// it: the read marker moves before the group, hidden events after it.
pub(crate) fn layout(entries: &[TimelineEntry], display: &TimelineDisplay) -> Vec<Row> {
    let mut rows = Vec::with_capacity(entries.len());
    let mut index = 0;
    while index < entries.len() {
        let start = index;
        index += 1;
        if !display.group_images || !can_start(&entries[start]) {
            rows.push(Row {
                index: start,
                ..Row::default()
            });
            continue;
        }
        let mut members = vec![start];
        let mut before = vec![];
        let mut after = vec![];
        let mut pending = vec![];
        let mut next = index;
        while next < entries.len() {
            let entry = &entries[next];
            if matches!(entry, TimelineEntry::ReadMarker { .. }) || is_hidden(entry, display) {
                pending.push(next);
                next += 1;
                continue;
            }
            let last = members[members.len() - 1];
            if !can_join(&entries[last], entry) {
                break;
            }
            for skipped in pending.drain(..) {
                if matches!(entries[skipped], TimelineEntry::ReadMarker { .. }) {
                    before.push(skipped);
                } else {
                    after.push(skipped);
                }
            }
            members.push(next);
            next += 1;
            index = next;
        }
        let plain = |index| Row {
            index,
            ..Row::default()
        };
        rows.extend(before.into_iter().map(plain));
        if members.len() >= 2 {
            rows.push(Row {
                index: start,
                members,
                ..Row::default()
            });
        } else {
            rows.push(plain(start));
        }
        rows.extend(after.into_iter().map(plain));
    }
    rows
}

pub(crate) fn plain_layout(entries: &[TimelineEntry]) -> Vec<Row> {
    (0..entries.len())
        .map(|index| Row {
            index,
            ..Row::default()
        })
        .collect()
}

fn id_of(entry: &TimelineEntry) -> &str {
    match entry {
        TimelineEntry::Event { id, .. }
        | TimelineEntry::DateDivider { id, .. }
        | TimelineEntry::ReadMarker { id }
        | TimelineEntry::TimelineStart { id } => id,
    }
}

pub(crate) fn key_of(entries: &[TimelineEntry], row: &Row) -> RowKey {
    let ids = |indices: &[usize]| {
        indices
            .iter()
            .map(|&i| id_of(&entries[i]).to_owned())
            .collect()
    };
    RowKey {
        id: id_of(&entries[row.index]).to_owned(),
        members: ids(&row.members),
        grouped: row.grouped,
        receipts: ids(&row.receipts),
        member_group: row.member_group.map(|i| id_of(&entries[i]).to_owned()),
        summary: ids(&row.summary),
    }
}

fn is_content(entry: &TimelineEntry) -> bool {
    matches!(entry, TimelineEntry::Event { content, .. } if !matches!(
        content,
        EntryContent::Membership { .. }
            | EntryContent::ProfileChange { .. }
            | EntryContent::State { .. }
            | EntryContent::Call { .. }
            | EntryContent::CallPart
            | EntryContent::Other
    ))
}

fn last_timestamp(entries: &[TimelineEntry], row: &Row) -> Option<u64> {
    match &entries[*row.members.last().unwrap_or(&row.index)] {
        TimelineEntry::Event { timestamp, .. } => Some(*timestamp),
        _ => None,
    }
}

fn continues(entries: &[TimelineEntry], previous: &Row, row: &Row) -> bool {
    let (
        prev @ TimelineEntry::Event {
            sender: prev_sender,
            persona: prev_persona,
            ..
        },
        next @ TimelineEntry::Event {
            sender,
            persona,
            timestamp,
            in_reply_to,
            ..
        },
    ) = (&entries[previous.index], &entries[row.index])
    else {
        return false;
    };
    is_content(prev)
        && is_content(next)
        && in_reply_to.is_none()
        && sender == prev_sender
        && persona.as_ref().map(|p| &p.key) == prev_persona.as_ref().map(|p| &p.key)
        && last_timestamp(entries, previous)
            .is_some_and(|last| timestamp.saturating_sub(last) < GAP_MS)
}

/// The rows as every app shows them: hidden events left out with their read receipts moved to the
/// message above, the read marker right before the first message from someone else, no empty
/// date dividers, and messages marked that continue the one above.
pub(crate) fn finish(
    entries: &[TimelineEntry],
    rows: Vec<Row>,
    display: &TimelineDisplay,
) -> Vec<Row> {
    let mut shown: Vec<Row> = Vec::with_capacity(rows.len());
    let mut anchor: Option<usize> = None;
    let mut marker: Option<Row> = None;
    for row in rows {
        let entry = &entries[row.index];
        let hidden = is_hidden(entry, display);
        let has_receipts =
            matches!(entry, TimelineEntry::Event { read_by, .. } if !read_by.is_empty());
        if matches!(entry, TimelineEntry::Event { .. }) && !is_content(entry) && has_receipts {
            if let Some(anchor) = anchor {
                shown[anchor].receipts.push(row.index);
            }
        }
        if hidden {
            continue;
        }
        match entry {
            TimelineEntry::ReadMarker { .. } => {
                marker = Some(row);
                continue;
            }
            TimelineEntry::Event { is_own, .. } if is_content(entry) && !is_own => {
                if let Some(marker) = marker.take() {
                    shown.push(marker);
                }
            }
            _ => {}
        }
        if is_content(entry) {
            anchor = Some(shown.len());
        }
        shown.push(row);
    }
    let mut keep = vec![true; shown.len()];
    let mut message_after = false;
    for (index, row) in shown.iter().enumerate().rev() {
        match entries[row.index] {
            TimelineEntry::DateDivider { .. } => {
                keep[index] = message_after;
                message_after = false;
            }
            TimelineEntry::Event { .. } => message_after = true,
            _ => {}
        }
    }
    let mut keep = keep.into_iter();
    shown.retain(|_| keep.next().unwrap_or(true));
    let mut previous: Option<usize> = None;
    for index in 0..shown.len() {
        if matches!(
            entries[shown[index].index],
            TimelineEntry::ReadMarker { .. }
        ) {
            continue;
        }
        shown[index].grouped =
            previous.is_some_and(|previous| continues(entries, &shown[previous], &shown[index]));
        previous = Some(index);
    }
    shown
}

fn is_member_change(entry: &TimelineEntry) -> bool {
    matches!(
        entry,
        TimelineEntry::Event {
            content: EntryContent::Membership { .. } | EntryContent::ProfileChange { .. },
            ..
        }
    )
}

/// Marks runs of at least three membership and profile changes in a row, which the apps show as
/// one summary line
pub(crate) fn group_members(entries: &[TimelineEntry], mut rows: Vec<Row>) -> Vec<Row> {
    let mut start = 0;
    while start < rows.len() {
        let mut end = start;
        while end < rows.len() && is_member_change(&entries[rows[end].index]) {
            end += 1;
        }
        if end - start >= MEMBER_RUN {
            let first = rows[start].index;
            rows[start].summary = rows[start..end].iter().map(|row| row.index).collect();
            for row in &mut rows[start..end] {
                row.member_group = Some(first);
            }
        }
        start = end.max(start + 1);
    }
    rows
}

fn member_changes(content: &EntryContent) -> Option<(MemberRef, Vec<MemberChangeKind>)> {
    match content {
        EntryContent::Membership {
            user_id,
            display_name,
            avatar_url,
            change,
            ..
        } => {
            let kind = match change.as_deref()? {
                "Joined" | "InvitationAccepted" => MemberChangeKind::Joined,
                "Left" => MemberChangeKind::Left,
                "Kicked" => MemberChangeKind::Kicked,
                "KickedAndBanned" => MemberChangeKind::Banned,
                _ => return None,
            };
            let who = MemberRef {
                user_id: user_id.clone(),
                name: display_name.clone(),
                avatar_url: avatar_url.clone(),
            };
            Some((who, vec![kind]))
        }
        EntryContent::ProfileChange {
            user_id,
            name_changed,
            new_name,
            avatar_changed,
            display_name,
            avatar_url,
            ..
        } => {
            let kinds = [
                (*name_changed, MemberChangeKind::ChangedName),
                (*avatar_changed, MemberChangeKind::ChangedAvatar),
            ]
            .into_iter()
            .filter_map(|(changed, kind)| changed.then_some(kind))
            .collect();
            let who = MemberRef {
                user_id: user_id.clone(),
                name: new_name.clone().or_else(|| display_name.clone()),
                avatar_url: avatar_url.clone(),
            };
            Some((who, kinds))
        }
        _ => None,
    }
}

fn summarize(entries: &[TimelineEntry], run: &[usize]) -> MemberSummary {
    let mut people: Vec<(MemberRef, Vec<MemberChange>)> = vec![];
    for &index in run {
        let TimelineEntry::Event { content, .. } = &entries[index] else {
            continue;
        };
        let Some((who, kinds)) = member_changes(content) else {
            continue;
        };
        let person = match people.iter().position(|(p, _)| p.user_id == who.user_id) {
            Some(found) => found,
            None => {
                people.push((
                    MemberRef {
                        user_id: who.user_id.clone(),
                        name: None,
                        avatar_url: None,
                    },
                    vec![],
                ));
                people.len() - 1
            }
        };
        let (known, changes) = &mut people[person];
        if who.name.is_some() {
            known.name = who.name;
        }
        if who.avatar_url.is_some() {
            known.avatar_url = who.avatar_url;
        }
        for kind in kinds {
            match changes.last_mut() {
                Some(last) if last.kind == kind => last.count += 1,
                _ => changes.push(MemberChange { kind, count: 1 }),
            }
        }
    }
    let mut parts: Vec<MemberSummaryPart> = vec![];
    for (who, changes) in people {
        if changes.is_empty() {
            continue;
        }
        match parts.iter_mut().find(|part| part.changes == changes) {
            Some(part) => part.users.push(who),
            None => parts.push(MemberSummaryPart {
                users: vec![who],
                changes,
            }),
        }
    }
    MemberSummary {
        parts,
        count: u32::try_from(run.len()).unwrap_or(u32::MAX),
    }
}

fn merged_reactions<'a>(all: impl Iterator<Item = &'a Reaction>) -> Vec<Reaction> {
    let mut merged: Vec<Reaction> = vec![];
    for reaction in all {
        let target = match merged.iter_mut().position(|r| r.key == reaction.key) {
            Some(found) => &mut merged[found],
            None => {
                merged.push(Reaction {
                    key: reaction.key.clone(),
                    count: 0,
                    mine: false,
                    senders: vec![],
                });
                merged.last_mut().expect("just pushed")
            }
        };
        target.mine |= reaction.mine;
        for sender in &reaction.senders {
            if !target.senders.contains(sender) {
                target.senders.push(sender.clone());
            }
        }
        target.count = target.senders.len();
    }
    merged.retain(|r| r.count > 0);
    merged
}

fn merged_receipts<'a>(all: impl Iterator<Item = &'a ReadReceiptView>) -> Vec<ReadReceiptView> {
    let mut merged: Vec<ReadReceiptView> = vec![];
    for receipt in all {
        merged.retain(|r| r.user_id != receipt.user_id);
        merged.push(receipt.clone());
    }
    merged
}

/// The entry a row shows
pub(crate) fn row_entry(entries: &[TimelineEntry], row: &Row) -> TimelineEntry {
    let mut entry = entries[row.index].clone();
    let content = is_content(&entry);
    let moved: Vec<ReadReceiptView> = row
        .receipts
        .iter()
        .flat_map(|&i| match &entries[i] {
            TimelineEntry::Event { read_by, .. } => read_by.as_slice(),
            _ => &[],
        })
        .cloned()
        .collect();
    if let TimelineEntry::Event {
        grouped,
        read_by,
        member_group,
        member_summary,
        ..
    } = &mut entry
    {
        *grouped = row.grouped;
        *member_group = row.member_group.map(|i| id_of(&entries[i]).to_owned());
        *member_summary = (!row.summary.is_empty()).then(|| summarize(entries, &row.summary));
        if !content {
            read_by.clear();
        }
        *read_by = merged_receipts(read_by.iter().chain(&moved));
    }
    if row.members.len() < 2 {
        return entry;
    }
    let images: Vec<GroupedImage> = row
        .members
        .iter()
        .filter_map(|&i| match &entries[i] {
            TimelineEntry::Event {
                id,
                item_key,
                event_id,
                timestamp,
                content: EntryContent::Image { media },
                send_state,
                upload,
                send_error,
                edited,
                is_editable,
                reactions,
                read_by,
                ..
            } => Some(GroupedImage {
                id: id.clone(),
                item_key: item_key.clone(),
                event_id: event_id.clone(),
                timestamp: *timestamp,
                media: media.clone(),
                send_state: *send_state,
                upload: *upload,
                send_error: send_error.clone(),
                edited: *edited,
                is_editable: *is_editable,
                reactions: reactions.clone(),
                read_by: read_by.clone(),
            }),
            _ => None,
        })
        .collect();
    if let TimelineEntry::Event { group, .. } = &mut entry {
        *group = Some(ImageGroup {
            reactions: merged_reactions(images.iter().flat_map(|i| i.reactions.iter())),
            read_by: merged_receipts(images.iter().flat_map(|i| i.read_by.iter()).chain(&moved)),
            images,
        });
    }
    entry
}

/// The changes that turn the rows sent before (`old`) into `rows`. Rows kept in place are sent
/// again when one of their entries is in `touched`.
pub(crate) fn row_diffs(
    old: &[RowKey],
    entries: &[TimelineEntry],
    rows: &[Row],
    touched: &HashSet<String>,
) -> Vec<ListDiff<TimelineEntry>> {
    let new: Vec<RowKey> = rows.iter().map(|row| key_of(entries, row)).collect();
    let prefix = old
        .iter()
        .zip(&new)
        .take_while(|(a, b)| a.id == b.id)
        .count();
    let suffix = old[prefix..]
        .iter()
        .rev()
        .zip(new[prefix..].iter().rev())
        .take_while(|(a, b)| a.id == b.id)
        .count();
    if prefix == 0 && suffix == 0 {
        return vec![ListDiff::Reset {
            values: rows.iter().map(|row| row_entry(entries, row)).collect(),
        }];
    }
    let mut diffs = vec![];
    for _ in prefix..old.len() - suffix {
        diffs.push(ListDiff::Remove { index: prefix });
    }
    for (index, row) in rows
        .iter()
        .enumerate()
        .take(new.len() - suffix)
        .skip(prefix)
    {
        diffs.push(ListDiff::Insert {
            index,
            value: row_entry(entries, row),
        });
    }
    let kept = (0..prefix).chain(new.len() - suffix..new.len());
    for index in kept {
        let before = if index < prefix {
            &old[index]
        } else {
            &old[old.len() - (new.len() - index)]
        };
        let now = &new[index];
        let changed = before != now
            || touched.contains(&now.id)
            || now.members.iter().any(|id| touched.contains(id))
            || now.receipts.iter().any(|id| touched.contains(id))
            || now.summary.iter().any(|id| touched.contains(id));
        if changed {
            diffs.push(ListDiff::Set {
                index,
                value: row_entry(entries, &rows[index]),
            });
        }
    }
    diffs
}

/// Which images a group reaction toggles: the user's own reactions with that key, or else the
/// first image
pub(crate) fn reaction_targets(mine: &[bool]) -> Vec<usize> {
    let own: Vec<usize> = (0..mine.len()).filter(|&i| mine[i]).collect();
    if own.is_empty() && !mine.is_empty() {
        vec![0]
    } else {
        own
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::{content::ReplyPreview, persona::PersonaView, timeline::ThreadSummaryView};

    const MIN: u64 = 60 * 1000;
    const DAY: u64 = 24 * 60 * MIN;

    fn media(caption: Option<&str>) -> MediaInfo {
        MediaInfo {
            source: serde_json::json!({ "url": "mxc://x/y" }),
            thumbnail_source: None,
            filename: "a.jpg".into(),
            caption: caption.map(ToOwned::to_owned),
            mimetype: Some("image/jpeg".into()),
            size: None,
            width: None,
            height: None,
            duration_ms: None,
            spoiler: false,
            spoiler_reason: None,
            voice: false,
            waveform: None,
            blurhash: None,
            is_animated: false,
            caption_html: None,
            caption_rich: None,
            caption_masked: None,
            caption_editable: None,
            gif: None,
        }
    }

    pub(crate) fn event(id: &str, sender: &str, ts: u64, content: EntryContent) -> TimelineEntry {
        TimelineEntry::Event {
            id: id.into(),
            item_key: format!("$${id}"),
            event_id: Some(format!("${id}")),
            sender: sender.into(),
            sender_name: None,
            sender_avatar: None,
            timestamp: ts,
            is_own: false,
            is_editable: false,
            content,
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
            persona: None,
            group: None,
            grouped: false,
            member_group: None,
            member_summary: None,
        }
    }

    fn image(id: &str, sender: &str, ts: u64) -> TimelineEntry {
        event(id, sender, ts, EntryContent::Image { media: media(None) })
    }

    fn text(id: &str, sender: &str, ts: u64) -> TimelineEntry {
        event(
            id,
            sender,
            ts,
            EntryContent::Text {
                body: "hi".into(),
                html: None,
                rich: None,
                masked: None,
                editable: None,
            },
        )
    }

    fn join(id: &str, ts: u64) -> TimelineEntry {
        event(
            id,
            "@c:x",
            ts,
            EntryContent::Membership {
                user_id: "@c:x".into(),
                display_name: None,
                avatar_url: None,
                change: Some("Joined".into()),
                reason: None,
            },
        )
    }

    fn with(mut entry: TimelineEntry, change: impl FnOnce(&mut TimelineEntry)) -> TimelineEntry {
        change(&mut entry);
        entry
    }

    fn set_send_state(state: SendState) -> impl FnOnce(&mut TimelineEntry) {
        move |e| {
            if let TimelineEntry::Event { send_state, .. } = e {
                *send_state = Some(state);
            }
        }
    }

    fn as_reply(e: &mut TimelineEntry) {
        if let TimelineEntry::Event { in_reply_to, .. } = e {
            *in_reply_to = Some(ReplyPreview::Unavailable {
                event_id: "$r".into(),
            });
        }
    }

    fn shown(entries: &[TimelineEntry], display: &TimelineDisplay) -> Vec<Vec<String>> {
        layout(entries, display)
            .iter()
            .map(|row| {
                let key = key_of(entries, row);
                if key.members.is_empty() {
                    vec![key.id]
                } else {
                    key.members
                }
            })
            .collect()
    }

    fn ids(rows: &[&[&str]]) -> Vec<Vec<String>> {
        rows.iter()
            .map(|r| r.iter().map(|s| s.to_string()).collect())
            .collect()
    }

    fn on() -> TimelineDisplay {
        TimelineDisplay::default()
    }

    #[test]
    fn groups_two_images_but_not_one() {
        let entries = [image("a", "@a:x", 0), image("b", "@a:x", MIN)];
        assert_eq!(shown(&entries, &on()), ids(&[&["a", "b"]]));
        assert_eq!(shown(&entries[..1], &on()), ids(&[&["a"]]));
    }

    #[test]
    fn another_sender_splits() {
        let entries = [image("a", "@a:x", 0), image("b", "@b:x", MIN)];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["b"]]));
    }

    #[test]
    fn another_persona_splits() {
        let mut b = image("b", "@a:x", MIN);
        if let TimelineEntry::Event { persona, .. } = &mut b {
            *persona = Some(PersonaView {
                id: Some("p".into()),
                display_name: Some("P".into()),
                avatar_url: None,
                clears_avatar: false,
                key: "p".into(),
                has_fallback: false,
            });
        }
        let entries = [image("a", "@a:x", 0), b, image("c", "@a:x", 2 * MIN)];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["b"], &["c"]]));
    }

    #[test]
    fn five_minutes_apart_splits() {
        let entries = [
            image("a", "@a:x", 0),
            image("b", "@a:x", 5 * MIN - 1),
            image("c", "@a:x", 10 * MIN - 1),
        ];
        assert_eq!(shown(&entries, &on()), ids(&[&["a", "b"], &["c"]]));
    }

    #[test]
    fn date_divider_splits() {
        let entries = [
            image("a", "@a:x", 0),
            TimelineEntry::DateDivider {
                id: "d".into(),
                timestamp: MIN,
            },
            image("b", "@a:x", MIN),
        ];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["d"], &["b"]]));
    }

    #[test]
    fn svg_is_a_file_and_splits() {
        let svg = event("s", "@a:x", MIN, EntryContent::File { media: media(None) });
        let entries = [image("a", "@a:x", 0), svg, image("b", "@a:x", 2 * MIN)];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["s"], &["b"]]));
    }

    fn gif(id: &str, sender: &str, ts: u64) -> TimelineEntry {
        let media = MediaInfo {
            is_animated: true,
            ..media(None)
        };
        event(id, sender, ts, EntryContent::Image { media })
    }

    #[test]
    fn gifs_stay_out_of_groups() {
        let entries = [
            image("1", "@a:x", 0),
            image("2", "@a:x", 1),
            gif("3", "@a:x", 2),
            gif("4", "@a:x", 3),
            image("5", "@a:x", 4),
        ];
        assert_eq!(
            shown(&entries, &on()),
            ids(&[&["1", "2"], &["3"], &["4"], &["5"]])
        );
    }

    #[test]
    fn failed_send_splits_but_sending_joins() {
        let entries = [
            image("a", "@a:x", 0),
            with(image("b", "@a:x", MIN), set_send_state(SendState::Sending)),
            with(
                image("c", "@a:x", 2 * MIN),
                set_send_state(SendState::Failed),
            ),
            image("d", "@a:x", 3 * MIN),
        ];
        assert_eq!(shown(&entries, &on()), ids(&[&["a", "b"], &["c"], &["d"]]));
    }

    #[test]
    fn deleted_image_splits() {
        let deleted = event("r", "@a:x", MIN, EntryContent::Redacted { by: None });
        let entries = [image("a", "@a:x", 0), deleted, image("b", "@a:x", 2 * MIN)];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["r"], &["b"]]));
    }

    #[test]
    fn captioned_image_never_starts_or_joins() {
        let captioned = |id: &str, ts| {
            event(
                id,
                "@a:x",
                ts,
                EntryContent::Image {
                    media: media(Some("look")),
                },
            )
        };
        let entries = [
            captioned("a", 0),
            image("b", "@a:x", MIN),
            image("c", "@a:x", 2 * MIN),
            captioned("d", 3 * MIN),
        ];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["b", "c"], &["d"]]));
    }

    #[test]
    fn reply_starts_but_does_not_join() {
        let entries = [
            with(image("a", "@a:x", 0), as_reply),
            image("b", "@a:x", MIN),
            with(image("c", "@a:x", 2 * MIN), as_reply),
        ];
        assert_eq!(shown(&entries, &on()), ids(&[&["a", "b"], &["c"]]));
    }

    #[test]
    fn image_with_a_thread_is_left_alone() {
        let threaded = with(image("b", "@a:x", MIN), |e| {
            if let TimelineEntry::Event { thread, .. } = e {
                *thread = Some(ThreadSummaryView {
                    replies: 1,
                    latest_sender: None,
                    latest_sender_name: None,
                    latest_summary: None,
                    latest_event_id: None,
                    latest_timestamp: None,
                    latest_redacted: false,
                    latest_undecryptable: false,
                    latest_persona: None,
                });
            }
        });
        let entries = [image("a", "@a:x", 0), threaded, image("c", "@a:x", 2 * MIN)];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["b"], &["c"]]));
    }

    #[test]
    fn hidden_events_move_after_the_group() {
        let display = TimelineDisplay {
            show_join_leave: false,
            ..on()
        };
        let profile = event(
            "p",
            "@c:x",
            MIN,
            EntryContent::ProfileChange {
                user_id: "@c:x".into(),
                name_changed: true,
                old_name: None,
                new_name: None,
                avatar_changed: false,
                display_name: None,
                avatar_url: None,
            },
        );
        let entries = [
            image("a", "@a:x", 0),
            join("j", MIN),
            profile,
            image("b", "@a:x", 2 * MIN),
            text("t", "@a:x", 3 * MIN),
        ];
        assert_eq!(
            shown(&entries, &display),
            ids(&[&["a", "b"], &["j"], &["p"], &["t"]])
        );
    }

    #[test]
    fn shown_join_splits() {
        let entries = [
            image("a", "@a:x", 0),
            join("j", MIN),
            image("b", "@a:x", 2 * MIN),
        ];
        assert_eq!(shown(&entries, &on()), ids(&[&["a"], &["j"], &["b"]]));
    }

    #[test]
    fn hidden_events_after_the_last_image_stay_put() {
        let display = TimelineDisplay {
            show_join_leave: false,
            ..on()
        };
        let entries = [
            image("a", "@a:x", 0),
            image("b", "@a:x", MIN),
            join("j", MIN),
            text("t", "@b:x", 2 * MIN),
        ];
        assert_eq!(
            shown(&entries, &display),
            ids(&[&["a", "b"], &["j"], &["t"]])
        );
    }

    #[test]
    fn read_marker_moves_before_the_group() {
        let entries = [
            image("a", "@a:x", 0),
            TimelineEntry::ReadMarker { id: "m".into() },
            image("b", "@a:x", MIN),
        ];
        assert_eq!(shown(&entries, &on()), ids(&[&["m"], &["a", "b"]]));
    }

    #[test]
    fn grouping_off_keeps_every_entry() {
        let display = TimelineDisplay {
            group_images: false,
            ..on()
        };
        let entries = [image("a", "@a:x", 0), image("b", "@a:x", MIN)];
        assert_eq!(shown(&entries, &display), ids(&[&["a"], &["b"]]));
    }

    #[test]
    fn group_merges_reactions_and_receipts() {
        let reacted = |id: &str, ts, senders: &[&str], mine, reader: &str| {
            with(image(id, "@a:x", ts), |e| {
                if let TimelineEntry::Event {
                    reactions, read_by, ..
                } = e
                {
                    *reactions = vec![Reaction {
                        key: "👍".into(),
                        count: senders.len(),
                        mine,
                        senders: senders.iter().map(|s| s.to_string()).collect(),
                    }];
                    *read_by = vec![ReadReceiptView {
                        user_id: reader.into(),
                        timestamp: Some(ts),
                    }];
                }
            })
        };
        let entries = [
            reacted("a", 0, &["@b:x", "@me:x"], true, "@b:x"),
            reacted("b", MIN, &["@c:x", "@b:x"], false, "@c:x"),
        ];
        let rows = layout(&entries, &on());
        let TimelineEntry::Event {
            id,
            group: Some(group),
            ..
        } = row_entry(&entries, &rows[0])
        else {
            panic!("no group");
        };
        assert_eq!(id, "a");
        assert_eq!(group.images.len(), 2);
        assert_eq!(group.reactions.len(), 1);
        assert_eq!(group.reactions[0].senders, ["@b:x", "@me:x", "@c:x"]);
        assert_eq!(group.reactions[0].count, 3);
        assert!(group.reactions[0].mine);
        let readers: Vec<&str> = group.read_by.iter().map(|r| r.user_id.as_str()).collect();
        assert_eq!(readers, ["@b:x", "@c:x"]);
    }

    fn replay(before: &[TimelineEntry], after: &[TimelineEntry], touched: &[&str]) {
        let display = on();
        let old_rows = layout(before, &display);
        let old_keys: Vec<RowKey> = old_rows.iter().map(|r| key_of(before, r)).collect();
        let mut sent: Vec<TimelineEntry> = old_rows.iter().map(|r| row_entry(before, r)).collect();
        let rows = layout(after, &display);
        let touched = touched.iter().map(|s| s.to_string()).collect();
        for diff in row_diffs(&old_keys, after, &rows, &touched) {
            diff.apply(&mut sent);
        }
        let expected: Vec<TimelineEntry> = rows.iter().map(|r| row_entry(after, r)).collect();
        assert_eq!(format!("{sent:?}"), format!("{expected:?}"));
    }

    #[test]
    fn diffs_when_older_images_extend_a_group() {
        let before = [
            image("b", "@a:x", MIN),
            image("c", "@a:x", 2 * MIN),
            text("t", "@b:x", 3 * MIN),
        ];
        let after = [
            TimelineEntry::TimelineStart { id: "s".into() },
            image("a", "@a:x", 0),
            image("b", "@a:x", MIN),
            image("c", "@a:x", 2 * MIN),
            text("t", "@b:x", 3 * MIN),
        ];
        replay(&before, &after, &["s", "a"]);
    }

    #[test]
    fn diffs_when_a_new_image_joins() {
        let before = [
            text("t", "@b:x", 0),
            image("a", "@a:x", MIN),
            image("b", "@a:x", 2 * MIN),
        ];
        let mut after = before.to_vec();
        after.push(image("c", "@a:x", 3 * MIN));
        replay(&before, &after, &["c"]);
    }

    #[test]
    fn diffs_when_a_caption_splits_a_group() {
        let before = [
            image("a", "@a:x", 0),
            image("b", "@a:x", MIN),
            image("c", "@a:x", 2 * MIN),
            text("t", "@b:x", 3 * MIN),
        ];
        let mut after = before.to_vec();
        after[1] = event(
            "b",
            "@a:x",
            MIN,
            EntryContent::Image {
                media: media(Some("now with caption")),
            },
        );
        replay(&before, &after, &["b"]);
    }

    #[test]
    fn diffs_when_a_local_echo_is_sent() {
        let echo = with(image("b", "@a:x", MIN), set_send_state(SendState::Sending));
        let before = [image("a", "@a:x", 0), echo];
        let after = [
            image("a", "@a:x", 0),
            with(image("b", "@a:x", MIN), set_send_state(SendState::Sent)),
        ];
        replay(&before, &after, &["b"]);
    }

    #[test]
    fn diffs_when_a_group_shrinks_to_one() {
        let before = [
            image("a", "@a:x", 0),
            image("b", "@a:x", MIN),
            text("t", "@b:x", 2 * MIN),
        ];
        let after = [image("a", "@a:x", 0), text("t", "@b:x", 2 * MIN)];
        replay(&before, &after, &[]);
    }

    #[test]
    fn diffs_when_reactions_change_on_a_member() {
        let before = [image("a", "@a:x", 0), image("b", "@a:x", MIN)];
        let mut after = before.to_vec();
        if let TimelineEntry::Event { reactions, .. } = &mut after[1] {
            reactions.push(Reaction {
                key: "🎉".into(),
                count: 1,
                mine: true,
                senders: vec!["@me:x".into()],
            });
        }
        replay(&before, &after, &["b"]);
    }

    #[test]
    fn diffs_when_a_hidden_event_arrives_inside_a_group() {
        let before = [image("a", "@a:x", 0), image("b", "@a:x", 2 * MIN)];
        let call = event("c", "@b:x", MIN, EntryContent::CallPart);
        let after = [image("a", "@a:x", 0), call, image("b", "@a:x", 2 * MIN)];
        replay(&before, &after, &["c"]);
    }

    #[test]
    fn diffs_when_grouping_turns_off() {
        let entries = [
            text("t", "@b:x", 0),
            image("a", "@a:x", MIN),
            image("b", "@a:x", 2 * MIN),
        ];
        let grouped = layout(&entries, &on());
        let keys: Vec<RowKey> = grouped.iter().map(|r| key_of(&entries, r)).collect();
        let mut sent: Vec<TimelineEntry> = grouped.iter().map(|r| row_entry(&entries, r)).collect();
        let plain = plain_layout(&entries);
        for diff in row_diffs(&keys, &entries, &plain, &HashSet::new()) {
            diff.apply(&mut sent);
        }
        assert_eq!(format!("{sent:?}"), format!("{entries:?}"));
    }

    #[test]
    fn reaction_targets_own_reactions_or_the_first_image() {
        assert_eq!(reaction_targets(&[false, true, true]), [1, 2]);
        assert_eq!(reaction_targets(&[false, false]), [0]);
        assert!(reaction_targets(&[]).is_empty());
    }

    fn finished(entries: &[TimelineEntry]) -> Vec<(String, bool)> {
        finish(entries, layout(entries, &on()), &on())
            .iter()
            .map(|row| (id_of(&entries[row.index]).to_owned(), row.grouped))
            .collect()
    }

    fn divider(id: &str, ts: u64) -> TimelineEntry {
        TimelineEntry::DateDivider {
            id: id.into(),
            timestamp: ts,
        }
    }

    fn marker() -> TimelineEntry {
        TimelineEntry::ReadMarker { id: "m".into() }
    }

    fn state(id: &str, ts: u64) -> TimelineEntry {
        event(
            id,
            "@c:x",
            ts,
            EntryContent::State {
                event_type: "m.room.topic".into(),
                state_key: String::new(),
                content: serde_json::Value::Null,
                prev_content: None,
            },
        )
    }

    fn own(e: &mut TimelineEntry) {
        if let TimelineEntry::Event { is_own, .. } = e {
            *is_own = true;
        }
    }

    fn read_by<'a>(users: &'a [&'a str]) -> impl FnOnce(&mut TimelineEntry) + 'a {
        move |e| {
            if let TimelineEntry::Event { read_by, .. } = e {
                *read_by = users
                    .iter()
                    .map(|u| ReadReceiptView {
                        user_id: (*u).into(),
                        timestamp: None,
                    })
                    .collect();
            }
        }
    }

    fn as_persona(key: &str) -> impl FnOnce(&mut TimelineEntry) + '_ {
        move |e| {
            if let TimelineEntry::Event { persona, .. } = e {
                *persona = Some(PersonaView {
                    id: Some(key.into()),
                    display_name: Some(key.into()),
                    avatar_url: None,
                    clears_avatar: false,
                    key: key.into(),
                    has_fallback: false,
                });
            }
        }
    }

    fn row(id: &str, grouped: bool) -> (String, bool) {
        (id.into(), grouped)
    }

    #[test]
    fn groups_one_sender_within_five_minutes() {
        let entries = [
            text("a", "@a:x", 0),
            text("b", "@a:x", MIN),
            text("c", "@a:x", 7 * MIN),
            text("d", "@b:x", 8 * MIN),
        ];
        assert_eq!(
            finished(&entries),
            [
                row("a", false),
                row("b", true),
                row("c", false),
                row("d", false)
            ]
        );
    }

    #[test]
    fn another_persona_starts_a_new_group() {
        let entries = [
            text("a", "@a:x", 0),
            with(text("b", "@a:x", MIN), as_persona("pirate")),
            with(text("c", "@a:x", 2 * MIN), as_persona("pirate")),
        ];
        assert_eq!(
            finished(&entries),
            [row("a", false), row("b", false), row("c", true)]
        );
    }

    #[test]
    fn a_reply_starts_a_new_group() {
        let entries = [text("a", "@a:x", 0), with(text("b", "@a:x", MIN), as_reply)];
        assert_eq!(finished(&entries), [row("a", false), row("b", false)]);
    }

    #[test]
    fn a_date_divider_or_shown_join_breaks_a_group_but_a_hidden_event_does_not() {
        let entries = [
            text("a", "@a:x", 0),
            divider("d", MIN),
            text("b", "@a:x", MIN),
            join("j", 2 * MIN),
            text("c", "@a:x", 2 * MIN),
            state("s", 3 * MIN),
            text("e", "@a:x", 3 * MIN),
        ];
        assert_eq!(
            finished(&entries),
            [
                row("a", false),
                row("d", false),
                row("b", false),
                row("j", false),
                row("c", false),
                row("e", true),
            ]
        );
    }

    #[test]
    fn a_message_after_a_group_of_images_continues_it() {
        let entries = [
            image("a", "@a:x", 0),
            image("b", "@a:x", 4 * MIN),
            text("c", "@a:x", 8 * MIN),
        ];
        assert_eq!(finished(&entries), [row("a", false), row("c", true)]);
    }

    #[test]
    fn drops_date_dividers_left_without_messages() {
        let entries = [
            divider("d1", 0),
            state("s", 0),
            divider("d2", MIN),
            text("a", "@a:x", MIN),
            divider("d3", 2 * MIN),
        ];
        assert_eq!(finished(&entries), [row("d2", false), row("a", false)]);
    }

    #[test]
    fn the_read_marker_skips_own_messages_and_joins() {
        let entries = [
            text("a", "@b:x", 0),
            marker(),
            with(text("o", "@a:x", MIN), own),
            join("j", 2 * MIN),
            text("b", "@b:x", 3 * MIN),
        ];
        assert_eq!(
            finished(&entries),
            [
                row("a", false),
                row("o", false),
                row("j", false),
                row("m", false),
                row("b", false),
            ]
        );
    }

    #[test]
    fn the_read_marker_goes_when_only_own_messages_follow() {
        let entries = [
            text("a", "@b:x", 0),
            marker(),
            with(text("o", "@a:x", MIN), own),
        ];
        assert_eq!(finished(&entries), [row("a", false), row("o", false)]);
    }

    #[test]
    fn receipts_on_joins_and_hidden_events_move_to_the_message_above() {
        let entries = [
            with(text("a", "@a:x", 0), read_by(&["@x:x"])),
            with(join("j", MIN), read_by(&["@y:x"])),
            with(state("s", 2 * MIN), read_by(&["@z:x"])),
        ];
        let rows = finish(&entries, layout(&entries, &on()), &on());
        let readers = |row: &Row| match row_entry(&entries, row) {
            TimelineEntry::Event { read_by, .. } => {
                read_by.into_iter().map(|r| r.user_id).collect::<Vec<_>>()
            }
            _ => vec![],
        };
        assert_eq!(rows.len(), 2);
        assert_eq!(readers(&rows[0]), ["@x:x", "@y:x", "@z:x"]);
        assert!(readers(&rows[1]).is_empty());
    }

    #[test]
    fn a_receipt_moving_resends_the_row_it_lands_on() {
        let before = [text("a", "@a:x", 0), state("s", MIN)];
        let after = [
            text("a", "@a:x", 0),
            with(state("s", MIN), read_by(&["@x:x"])),
        ];
        let old: Vec<RowKey> = finish(&before, layout(&before, &on()), &on())
            .iter()
            .map(|r| key_of(&before, r))
            .collect();
        let rows = finish(&after, layout(&after, &on()), &on());
        let touched = HashSet::from(["s".to_owned()]);
        let diffs = row_diffs(&old, &after, &rows, &touched);
        assert!(matches!(diffs.as_slice(), [ListDiff::Set { index: 0, .. }]));
    }

    fn member(id: &str, user: &str, change: &str) -> TimelineEntry {
        event(
            id,
            user,
            0,
            EntryContent::Membership {
                user_id: user.into(),
                display_name: Some(user.trim_start_matches('@').into()),
                avatar_url: None,
                change: Some(change.into()),
                reason: None,
            },
        )
    }

    fn avatar(id: &str, user: &str) -> TimelineEntry {
        event(
            id,
            user,
            0,
            EntryContent::ProfileChange {
                user_id: user.into(),
                name_changed: false,
                old_name: None,
                new_name: None,
                avatar_changed: true,
                display_name: None,
                avatar_url: Some(format!("mxc://x/{id}")),
            },
        )
    }

    fn with_profiles() -> TimelineDisplay {
        TimelineDisplay {
            show_profile_changes: true,
            ..on()
        }
    }

    fn member_rows(entries: &[TimelineEntry], display: &TimelineDisplay) -> Vec<Row> {
        group_members(entries, finish(entries, layout(entries, display), display))
    }

    fn groups(
        entries: &[TimelineEntry],
        display: &TimelineDisplay,
    ) -> Vec<(String, Option<String>)> {
        member_rows(entries, display)
            .iter()
            .map(|row| {
                let key = key_of(entries, row);
                (key.id, key.member_group)
            })
            .collect()
    }

    fn summary_of(entries: &[TimelineEntry], display: &TimelineDisplay) -> MemberSummary {
        member_rows(entries, display)
            .iter()
            .find_map(|row| match row_entry(entries, row) {
                TimelineEntry::Event { member_summary, .. } => member_summary,
                _ => None,
            })
            .expect("a summary")
    }

    type SummaryPart<'a> = (Vec<&'a str>, Vec<(MemberChangeKind, u32)>);

    fn g(id: &str, group: Option<&str>) -> (String, Option<String>) {
        (id.into(), group.map(Into::into))
    }

    #[test]
    fn three_member_changes_in_a_row_group() {
        let entries = [
            text("t", "@a:x", 0),
            member("1", "@b:x", "Joined"),
            member("2", "@c:x", "Joined"),
            member("3", "@d:x", "Left"),
            text("u", "@a:x", MIN),
        ];
        assert_eq!(
            groups(&entries, &on()),
            [
                g("t", None),
                g("1", Some("1")),
                g("2", Some("1")),
                g("3", Some("1")),
                g("u", None),
            ]
        );
    }

    #[test]
    fn two_member_changes_stay_apart() {
        let entries = [
            member("1", "@b:x", "Joined"),
            member("2", "@c:x", "Joined"),
            text("t", "@a:x", 0),
            member("3", "@d:x", "Joined"),
        ];
        assert!(groups(&entries, &on())
            .iter()
            .all(|(_, group)| group.is_none()));
    }

    #[test]
    fn dividers_split_a_run_and_the_read_marker_moves_past_it() {
        let entries = [
            member("1", "@b:x", "Joined"),
            member("2", "@c:x", "Joined"),
            divider("d", DAY),
            member("3", "@d:x", "Joined"),
            member("4", "@e:x", "Joined"),
            marker(),
            member("5", "@f:x", "Joined"),
            text("t", "@a:x", DAY),
        ];
        assert_eq!(
            groups(&entries, &on()),
            [
                g("1", None),
                g("2", None),
                g("d", None),
                g("3", Some("3")),
                g("4", Some("3")),
                g("5", Some("3")),
                g("m", None),
                g("t", None),
            ]
        );
    }

    #[test]
    fn hidden_events_neither_count_nor_split() {
        let entries = [
            member("1", "@b:x", "Joined"),
            avatar("p", "@b:x"),
            member("2", "@c:x", "Joined"),
            state("s", 0),
            member("3", "@d:x", "Joined"),
        ];
        assert_eq!(
            groups(&entries, &on()),
            [g("1", Some("1")), g("2", Some("1")), g("3", Some("1"))]
        );
        let profiles_off_joins_off = TimelineDisplay {
            show_join_leave: false,
            ..on()
        };
        assert!(groups(&entries, &profiles_off_joins_off).is_empty());
    }

    #[test]
    fn summary_puts_people_with_the_same_changes_together() {
        let entries = [
            member("1", "@b:x", "Joined"),
            member("2", "@c:x", "Joined"),
            member("3", "@d:x", "Joined"),
            member("4", "@d:x", "Left"),
            avatar("5", "@e:x"),
            avatar("6", "@e:x"),
            member("7", "@f:x", "KickedAndBanned"),
        ];
        let summary = summary_of(&entries, &with_profiles());
        assert_eq!(summary.count, 7);
        let parts: Vec<SummaryPart> = summary
            .parts
            .iter()
            .map(|part| {
                (
                    part.users.iter().map(|u| u.user_id.as_str()).collect(),
                    part.changes.iter().map(|c| (c.kind, c.count)).collect(),
                )
            })
            .collect();
        assert_eq!(
            parts,
            [
                (vec!["@b:x", "@c:x"], vec![(MemberChangeKind::Joined, 1)]),
                (
                    vec!["@d:x"],
                    vec![(MemberChangeKind::Joined, 1), (MemberChangeKind::Left, 1)]
                ),
                (vec!["@e:x"], vec![(MemberChangeKind::ChangedAvatar, 2)]),
                (vec!["@f:x"], vec![(MemberChangeKind::Banned, 1)]),
            ]
        );
        assert_eq!(
            summary.parts[2].users[0].avatar_url.as_deref(),
            Some("mxc://x/6")
        );
    }

    #[test]
    fn only_the_first_row_carries_the_summary() {
        let entries = [
            member("1", "@b:x", "Joined"),
            member("2", "@c:x", "Joined"),
            member("3", "@d:x", "Joined"),
        ];
        let summaries: Vec<bool> = member_rows(&entries, &on())
            .iter()
            .map(|row| {
                matches!(
                    row_entry(&entries, row),
                    TimelineEntry::Event {
                        member_summary: Some(_),
                        ..
                    }
                )
            })
            .collect();
        assert_eq!(summaries, [true, false, false]);
    }

    #[test]
    fn a_member_joining_a_run_resends_its_rows() {
        let before = [member("1", "@b:x", "Joined"), member("2", "@c:x", "Joined")];
        let after = [
            member("1", "@b:x", "Joined"),
            member("2", "@c:x", "Joined"),
            member("3", "@d:x", "Joined"),
        ];
        let old: Vec<RowKey> = member_rows(&before, &on())
            .iter()
            .map(|r| key_of(&before, r))
            .collect();
        let rows = member_rows(&after, &on());
        let diffs = row_diffs(&old, &after, &rows, &HashSet::new());
        let sets = diffs
            .iter()
            .filter(|d| matches!(d, ListDiff::Set { .. }))
            .count();
        let inserts = diffs
            .iter()
            .filter(|d| matches!(d, ListDiff::Insert { .. }))
            .count();
        assert_eq!((sets, inserts), (2, 1));
    }
}
