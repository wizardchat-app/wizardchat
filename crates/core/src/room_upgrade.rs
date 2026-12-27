use std::{
    collections::{HashMap, HashSet},
    future::Future,
    time::Duration,
};

use futures_util::{stream, StreamExt};
use matrix_sdk::{
    config::RequestConfig,
    ruma::{
        api::{
            client::{
                membership::{
                    ban_user,
                    invite_user::v3::{
                        InvitationRecipient, InviteUserId, Request as InviteRequest,
                    },
                    kick_user,
                },
                room::upgrade_room,
                state::send_state_event,
            },
            error::{ErrorKind, RetryAfter},
        },
        room::{JoinRule, JoinRuleSummary, Restricted},
        serde::Raw,
        OwnedRoomId, OwnedUserId, RoomId, RoomVersionId,
    },
    sleep::sleep,
    HttpError, Room, RoomState,
};
use serde::Serialize;
use serde_json::{json, Map, Value};

use crate::{
    rooms::parse_room_id,
    spaces::{child_links, compare_links},
    Error, Result, SpaceLink, WizardClient,
};

const UPGRADE_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
const SYNC_WAIT: Duration = Duration::from_secs(20);
const SYNC_POLL: Duration = Duration::from_millis(100);
const CONCURRENT: usize = 4;
const MAX_TRIES: u32 = 12;
const MAX_WAIT: Duration = Duration::from_secs(2 * 60);

const COPIED_STATE: [&str; 15] = [
    "m.room.name",
    "m.room.topic",
    "m.room.avatar",
    "m.room.join_rules",
    "m.room.encryption",
    "m.room.history_visibility",
    "m.room.guest_access",
    "m.room.server_acl",
    "m.space.parent",
    "im.ponies.room_emotes",
    "m.room.image_pack",
    "moe.crafty.room_soundboard",
    crate::role_tags::ROLE_TAGS_EVENT,
    crate::widgets::WIDGET_EVENT,
    SPACE_CHILD,
];
const SPACE_CHILD: &str = "m.space.child";
const SPACE_PARENT: &str = "m.space.parent";
const JOIN_RULES: &str = "m.room.join_rules";
const TOMBSTONE: &str = "m.room.tombstone";
const MEMBER: &str = "m.room.member";

/// Global account data that lists rooms as the keys of `rooms`
const ROOM_KEYED_EVENTS: [&str; 3] = [
    "im.ponies.emote_rooms",
    "m.image_pack.rooms",
    "moe.crafty.soundboard_rooms",
];

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoomVersionInfo {
    pub current: String,
    /// The version the user can upgrade it to; none when it is up to date, was upgraded already
    /// or the user isn't allowed to
    pub upgrade_to: Option<String>,
}

/// A finished room or space upgrade and what it couldn't carry over
#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoomUpgrade {
    pub room_id: String,
    /// Names of the rooms and spaces that still refer to the old one
    pub unchanged: Vec<String>,
    /// How many members couldn't be invited to the new one
    pub not_invited: u32,
    /// Some of the settings, or of a space's rooms, couldn't be copied
    pub settings_missing: bool,
}

/// Which of the joined spaces an upgraded one was replaced by
#[derive(Default)]
pub(crate) struct Replacements {
    /// Old spaces whose replacement is joined too, with the newest one
    pub replaced: HashMap<OwnedRoomId, OwnedRoomId>,
    /// Replacements that aren't joined yet, with the joined old space
    pub waiting: HashMap<OwnedRoomId, OwnedRoomId>,
}

struct Upgraded {
    id: OwnedRoomId,
    successor: Option<OwnedRoomId>,
    predecessor: Option<OwnedRoomId>,
}

fn replacements(spaces: &[Upgraded]) -> Replacements {
    let by_id: HashMap<&RoomId, &Upgraded> = spaces.iter().map(|s| (&*s.id, s)).collect();
    // A tombstone can name any room, so it only counts when the new space names the old one too
    let next = |space: &Upgraded| {
        by_id
            .get(space.successor.as_deref()?)
            .copied()
            .filter(|new| new.id != space.id && new.predecessor.as_ref() == Some(&space.id))
    };
    let mut result = Replacements::default();
    for space in spaces {
        let mut newest = space;
        let mut seen = HashSet::from([&*space.id]);
        let circular = loop {
            let Some(new) = next(newest) else {
                break false;
            };
            if !seen.insert(&new.id) {
                break true;
            }
            newest = new;
        };
        if circular {
            continue;
        }
        if newest.id != space.id {
            result.replaced.insert(space.id.clone(), newest.id.clone());
        }
        if let Some(successor) = &space.successor {
            if !by_id.contains_key(&**successor) {
                result.waiting.insert(successor.clone(), space.id.clone());
            }
        }
    }
    result
}

impl Replacements {
    /// The id a joined space goes by: links to an upgraded one lead to the space the user has
    fn shown(&self, id: &str) -> Option<&OwnedRoomId> {
        let id = <&RoomId>::try_from(id).ok()?;
        self.replaced.get(id).or_else(|| {
            let old = self.waiting.get(id)?;
            Some(self.replaced.get(old).unwrap_or(old))
        })
    }

    pub(crate) fn shown_links(&self, links: Vec<SpaceLink>) -> Vec<SpaceLink> {
        let named: HashSet<String> = links.iter().map(|l| l.room_id.clone()).collect();
        let mut seen = HashSet::new();
        links
            .into_iter()
            .filter_map(|mut link| {
                if let Some(shown) = self.shown(&link.room_id) {
                    if named.contains(shown.as_str()) {
                        return None;
                    }
                    link.room_id = shown.to_string();
                }
                seen.insert(link.room_id.clone()).then_some(link)
            })
            .collect()
    }

    pub(crate) fn is_shown_as(&self, linked: &str, shown: &str) -> bool {
        self.shown(linked).is_some_and(|id| id == shown)
    }

    pub(crate) fn newest(&self, id: &str) -> Option<String> {
        let id = <&RoomId>::try_from(id).ok()?;
        self.replaced.get(id).map(ToString::to_string)
    }

    /// The old spaces a joined one replaced
    pub(crate) fn replaced_by(&self, id: &RoomId) -> Vec<OwnedRoomId> {
        let mut old: Vec<_> = self
            .replaced
            .iter()
            .filter(|(_, new)| *new == id)
            .map(|(old, _)| old.clone())
            .collect();
        old.sort();
        old
    }
}

fn text<'a>(event: &'a Value, key: &str) -> Option<&'a str> {
    event.get(key)?.as_str()
}

fn state_map(state: &[Value]) -> HashMap<(String, String), &Value> {
    state
        .iter()
        .filter_map(|event| {
            let key = (
                text(event, "type")?.to_owned(),
                text(event, "state_key")?.to_owned(),
            );
            Some((key, event.get("content")?))
        })
        .collect()
}

fn is_empty(content: &Value) -> bool {
    content.as_object().is_none_or(Map::is_empty)
}

fn links_in(state: &[Value]) -> Vec<SpaceLink> {
    let mut links: Vec<_> = state
        .iter()
        .filter(|event| text(event, "type") == Some(SPACE_CHILD))
        .filter_map(crate::spaces::space_link)
        .collect();
    links.sort_by(compare_links);
    links
}

const ORDER_LETTERS: u32 = 26;

fn counted_order(prefix: &str, index: usize, width: u32) -> String {
    let digits = (0..width).rev().map(|digit| {
        let letter = index as u32 / ORDER_LETTERS.pow(digit) % ORDER_LETTERS;
        char::from(b'a' + letter as u8)
    });
    prefix.chars().chain(digits).collect()
}

/// `order`s that keep the rooms as they were. Rooms without one are sorted by when they were
/// added, which the upgrade doesn't preserve.
fn kept_orders(old: &[SpaceLink], new: &[SpaceLink]) -> HashMap<String, String> {
    let known: HashSet<&str> = old.iter().map(|l| l.room_id.as_str()).collect();
    let after: Vec<&str> = new
        .iter()
        .map(|l| l.room_id.as_str())
        .filter(|id| known.contains(id))
        .collect();
    if old.iter().map(|l| l.room_id.as_str()).eq(after) {
        return HashMap::new();
    }
    let mut width = 1;
    while ORDER_LETTERS.pow(width) < old.len() as u32 {
        width += 1;
    }
    let last = old
        .iter()
        .filter_map(|l| l.order.as_deref())
        .next_back()
        .unwrap_or_default();
    let fits = last.len() + width as usize <= crate::spaces::ORDER_MAX_LENGTH;
    let prefix = if fits { last } else { "" };
    old.iter()
        .filter(|l| !fits || l.order.is_none())
        .enumerate()
        .map(|(index, l)| (l.room_id.clone(), counted_order(prefix, index, width)))
        .collect()
}

/// The state to send to the new room so that it has everything the old one had
fn missing_state(before: &[Value], after: &[Value]) -> Vec<(String, String, Value)> {
    let new = state_map(after);
    let orders = kept_orders(&links_in(before), &links_in(after));
    let mut missing: Vec<_> = state_map(before)
        .into_iter()
        .filter(|((kind, _), content)| COPIED_STATE.contains(&kind.as_str()) && !is_empty(content))
        .filter_map(|((kind, key), content)| {
            let sent = new
                .get(&(kind.clone(), key.clone()))
                .filter(|content| !is_empty(content));
            let order = orders.get(&key).filter(|_| kind == SPACE_CHILD);
            if sent.is_some() && order.is_none() {
                return None;
            }
            let mut content = content.clone();
            if let Some(order) = order {
                content["order"] = json!(order);
            }
            Some((kind, key, content))
        })
        .collect();
    missing.sort_by(|a, b| (&a.0, &a.1).cmp(&(&b.0, &b.1)));
    missing
}

fn members_in(state: &[Value], membership: &[&str]) -> HashSet<OwnedUserId> {
    state
        .iter()
        .filter(|event| text(event, "type") == Some(MEMBER))
        .filter(|event| {
            event
                .pointer("/content/membership")
                .and_then(Value::as_str)
                .is_some_and(|m| membership.contains(&m))
        })
        .filter_map(|event| OwnedUserId::try_from(text(event, "state_key")?).ok())
        .collect()
}

/// The join rule with members of the new space let in instead of the old one's
fn moved_join_rule(rule: &Value, old: &str, new: &str) -> Option<Value> {
    let mut rule = rule.clone();
    let allow = rule.get_mut("allow")?.as_array_mut()?;
    let is = |entry: &Value, id: &str| text(entry, "room_id") == Some(id);
    if !allow.iter().any(|entry| is(entry, old)) {
        return None;
    }
    if allow.iter().any(|entry| is(entry, new)) {
        allow.retain(|entry| !is(entry, old));
    } else {
        for entry in allow.iter_mut().filter(|entry| is(entry, old)) {
            entry["room_id"] = json!(new);
        }
    }
    Some(rule)
}

/// Moves what account data has for the old space to the new one
fn moved_room_key(content: &Value, old: &str, new: &str) -> Option<Value> {
    let mut content = content.clone();
    let rooms = content.get_mut("rooms")?.as_object_mut()?;
    let moved = rooms.remove(old)?;
    match (rooms.get_mut(new).and_then(Value::as_object_mut), moved) {
        (Some(existing), Value::Object(moved)) => {
            for (key, value) in moved {
                existing.entry(key).or_insert(value);
            }
        }
        (Some(_), _) => {}
        (None, moved) => {
            rooms.insert(new.to_owned(), moved);
        }
    }
    Some(content)
}

fn version_number(version: &str) -> Option<u32> {
    version.parse().ok()
}

fn is_newer(target: &str, current: &str) -> bool {
    match (version_number(target), version_number(current)) {
        (Some(target), Some(current)) => target > current,
        _ => target != current,
    }
}

fn once() -> RequestConfig {
    RequestConfig::new()
        .disable_retry()
        .timeout(REQUEST_TIMEOUT)
}

/// Sends a request again while the server asks to slow down. The SDK doesn't do that on the web.
async fn patiently<T, F>(send: impl Fn() -> F) -> std::result::Result<T, HttpError>
where
    F: Future<Output = std::result::Result<T, HttpError>>,
{
    let mut tries = 1;
    loop {
        let error = match send().await {
            Ok(value) => return Ok(value),
            Err(error) => error,
        };
        let wait = match error.client_api_error_kind() {
            Some(ErrorKind::LimitExceeded(limit)) => match limit.retry_after {
                Some(RetryAfter::Delay(delay)) => delay,
                _ => Duration::from_secs(5),
            },
            None if matches!(error, HttpError::Reqwest(_)) && tries < 4 => Duration::from_secs(2),
            _ => return Err(error),
        };
        if tries >= MAX_TRIES {
            return Err(error);
        }
        tries += 1;
        sleep(wait.clamp(Duration::from_millis(100), MAX_WAIT)).await;
    }
}

impl WizardClient {
    pub(crate) fn space_replacements(&self) -> Replacements {
        let spaces: Vec<_> = self
            .sdk()
            .joined_space_rooms()
            .into_iter()
            .map(|room| Upgraded {
                id: room.room_id().to_owned(),
                successor: room.successor_room().map(|r| r.room_id),
                predecessor: room.predecessor_room().map(|r| r.room_id),
            })
            .collect();
        replacements(&spaces)
    }

    /// The joined spaces, without upgraded ones whose replacement is joined
    pub(crate) fn current_spaces(&self) -> (Vec<Room>, Replacements) {
        let replacements = self.space_replacements();
        let mut spaces = self.sdk().joined_space_rooms();
        spaces.retain(|room| !replacements.replaced.contains_key(room.room_id()));
        (spaces, replacements)
    }

    /// The version of a room or space, and the one the user can upgrade it to.
    pub async fn room_version_info(&self, room_id: &str) -> Result<RoomVersionInfo> {
        let room = self.room(room_id)?;
        let current = room
            .create_content()
            .map(|create| create.room_version.to_string())
            .ok_or_else(|| Error::UnknownRoom(room_id.to_owned()))?;
        let mut upgrade_to = None;
        if !room.is_tombstoned() && self.can_send_state(room_id, TOMBSTONE).await? {
            let target = self.server_capabilities().await?.default_room_version;
            upgrade_to = Some(target).filter(|target| is_newer(target, &current));
        }
        Ok(RoomVersionInfo {
            current,
            upgrade_to,
        })
    }

    async fn put_state(
        &self,
        room_id: &RoomId,
        kind: &str,
        key: &str,
        content: &Value,
    ) -> Result<()> {
        let body = Raw::new(content)
            .map_err(|e| Error::Sdk(e.to_string()))?
            .cast_unchecked();
        let request = send_state_event::v3::Request::new_raw(
            room_id.to_owned(),
            kind.into(),
            key.to_owned(),
            body,
        );
        patiently(|| async {
            self.sdk()
                .send(request.clone())
                .with_request_config(once())
                .await
        })
        .await?;
        Ok(())
    }

    /// Replaces the room on the server. When the answer gets lost, the tombstone tells whether
    /// it worked, so that the rest isn't left undone.
    async fn replacement_for(&self, room_id: &RoomId, before: &[Value]) -> Result<OwnedRoomId> {
        let replacement = |content: &Value| {
            text(content, "replacement_room").and_then(|id| OwnedRoomId::try_from(id).ok())
        };
        let tombstone = (TOMBSTONE.to_owned(), String::new());
        if state_map(before)
            .get(&tombstone)
            .is_some_and(|content| !is_empty(content))
        {
            return Err(Error::InvalidId("it was already upgraded".into()));
        }
        let version = self.server_capabilities().await?.default_room_version;
        let version = RoomVersionId::try_from(version.as_str())
            .map_err(|e| Error::InvalidId(e.to_string()))?;
        let config = RequestConfig::new()
            .disable_retry()
            .timeout(UPGRADE_TIMEOUT);
        let request = upgrade_room::v3::Request::new(room_id.to_owned(), version);
        let sent = patiently(|| async {
            self.sdk()
                .send(request.clone())
                .with_request_config(config)
                .await
        })
        .await;
        match sent {
            Ok(response) => Ok(response.replacement_room),
            Err(error) => {
                let tombstone = self.state_event(room_id.as_str(), TOMBSTONE, "").await;
                tombstone
                    .ok()
                    .flatten()
                    .and_then(|content| replacement(&content))
                    .ok_or_else(|| error.into())
            }
        }
    }

    /// Replaces a room or space with one in the server's default version and moves everything
    /// over: its settings, packs and roles, its place in spaces, the rooms only its members can
    /// join, and its members, who are invited unless anyone can join.
    pub async fn upgrade_room(&self, room_id: &str) -> Result<RoomUpgrade> {
        let old = parse_room_id(room_id)?.to_owned();
        let is_space = self.room(room_id)?.is_space();
        let before = self.room_state(room_id).await?;
        let new = self.replacement_for(&old, &before).await?;
        let after = self.room_state(new.as_str()).await?;

        let settings_missing = self.copy_state(&new, &before, &after).await;
        let mut unchanged = self.move_in_parents(&old, &new).await;
        unchanged.extend(self.move_in_rooms(&old, &new, is_space).await);
        unchanged.sort();
        unchanged.dedup();
        self.keep_nickname(&new, &before).await;
        let not_invited = self.move_members(&old, &new, &before, &after).await;
        self.wait_for_room(&new, is_space).await;
        if !is_space {
            self.carry_over_room(&old, &new).await;
        }
        Ok(RoomUpgrade {
            room_id: new.to_string(),
            unchanged,
            not_invited,
            settings_missing,
        })
    }

    async fn copy_state(&self, new: &RoomId, before: &[Value], after: &[Value]) -> bool {
        let mut sent = stream::iter(missing_state(before, after))
            .map(|(kind, key, content)| async move {
                let result = self.put_state(new, &kind, &key, &content).await;
                if let Err(error) = &result {
                    tracing::warn!("couldn't copy {kind} to the upgraded room: {error}");
                }
                result.is_err()
            })
            .buffer_unordered(CONCURRENT);
        let mut failed = false;
        while let Some(this) = sent.next().await {
            failed |= this;
        }
        failed
    }

    /// Puts the new room or space in the old one's place in the spaces around it. Returns the names of
    /// those that still list the old one.
    async fn move_in_parents(&self, old: &RoomId, new: &RoomId) -> Vec<String> {
        let mut unchanged = Vec::new();
        for parent in self.sdk().joined_space_rooms() {
            let id = parent.room_id();
            if id == old || id == new || parent.is_tombstoned() {
                continue;
            }
            if !child_links(&parent).await.iter().any(|l| l.room_id == *old) {
                continue;
            }
            let moved = async {
                let link = self
                    .state_event(id.as_str(), SPACE_CHILD, old.as_str())
                    .await?;
                if let Some(link) = link {
                    self.put_state(id, SPACE_CHILD, new.as_str(), &link).await?;
                    self.put_state(id, SPACE_CHILD, old.as_str(), &json!({}))
                        .await?;
                }
                Ok::<_, Error>(())
            }
            .await;
            if let Err(error) = moved {
                tracing::warn!("couldn't replace the upgraded room in {id}: {error}");
                unchanged.push(crate::rooms::room_name(&parent).unwrap_or_else(|| id.to_string()));
            }
        }
        unchanged
    }

    /// Lets the new room's members into the rooms the old one's could join, and makes a new space
    /// the parent of its rooms. Returns the names of the rooms that still only let the old one's in.
    async fn move_in_rooms(&self, old: &RoomId, new: &RoomId, is_space: bool) -> Vec<String> {
        let rooms: Vec<Room> = self
            .sdk()
            .joined_rooms()
            .into_iter()
            .filter(|room| room.room_id() != old && room.room_id() != new && !room.is_tombstoned())
            .collect();
        let known: HashSet<OwnedRoomId> = rooms.iter().map(|r| r.room_id().to_owned()).collect();
        let mut moved = stream::iter(rooms)
            .map(|room| async move {
                if is_space {
                    self.move_parent(&room, old, new).await;
                }
                match self.move_access(&room, old, new).await {
                    Ok(()) => None,
                    Err(error) => {
                        let id = room.room_id();
                        tracing::warn!(
                            "couldn't let the upgraded room's members into {id}: {error}"
                        );
                        Some(crate::rooms::room_name(&room).unwrap_or_else(|| id.to_string()))
                    }
                }
            })
            .buffer_unordered(CONCURRENT);
        let mut unchanged = Vec::new();
        while let Some(name) = moved.next().await {
            unchanged.extend(name);
        }
        if !is_space {
            return unchanged;
        }
        if let Ok((chunks, _)) = self.hierarchy_chunks(new, 1, |_| false).await {
            for summary in chunks.into_iter().map(|chunk| chunk.summary) {
                let allowed = match &summary.join_rule {
                    JoinRuleSummary::Restricted(r) | JoinRuleSummary::KnockRestricted(r) => {
                        r.allowed_room_ids.iter().any(|id| id == old)
                    }
                    _ => false,
                };
                if allowed && !known.contains(&summary.room_id) {
                    unchanged.push(summary.name.unwrap_or_else(|| summary.room_id.to_string()));
                }
            }
        }
        unchanged
    }

    async fn move_access(&self, room: &Room, old: &RoomId, new: &RoomId) -> Result<()> {
        let lets_in = |rule: &Restricted| {
            serde_json::to_value(rule)
                .is_ok_and(|rule| moved_join_rule(&rule, old.as_str(), new.as_str()).is_some())
        };
        let allowed = match room.join_rule() {
            Some(JoinRule::Restricted(rule) | JoinRule::KnockRestricted(rule)) => lets_in(&rule),
            _ => false,
        };
        if !allowed {
            return Ok(());
        }
        let id = room.room_id();
        let rule = self.state_event(id.as_str(), JOIN_RULES, "").await?;
        match rule.and_then(|rule| moved_join_rule(&rule, old.as_str(), new.as_str())) {
            Some(rule) => self.put_state(id, JOIN_RULES, "", &rule).await,
            None => Ok(()),
        }
    }

    async fn move_parent(&self, room: &Room, old: &RoomId, new: &RoomId) {
        let id = room.room_id();
        let parents = self.state_events_of_type(id.as_str(), SPACE_PARENT).await;
        let Some((_, link)) = parents
            .unwrap_or_default()
            .into_iter()
            .find(|(parent, _)| parent == old)
        else {
            return;
        };
        let moved = async {
            self.put_state(id, SPACE_PARENT, new.as_str(), &link)
                .await?;
            self.put_state(id, SPACE_PARENT, old.as_str(), &json!({}))
                .await
        }
        .await;
        if let Err(error) = moved {
            tracing::warn!("couldn't make the upgraded space the parent of {id}: {error}");
        }
    }

    /// Invites the old room's members unless they can join on their own, and moves open
    /// invites and bans. Returns how many people couldn't be invited.
    async fn move_members(
        &self,
        old: &RoomId,
        new: &RoomId,
        before: &[Value],
        after: &[Value],
    ) -> u32 {
        let here = members_in(after, &["join", "invite", "ban"]);
        let missing = |membership: &str| {
            let mut people = members_in(before, &[membership]);
            people.retain(|user| !here.contains(user));
            people
        };
        for banned in missing("ban") {
            let request = ban_user::v3::Request::new(new.to_owned(), banned);
            let sent = patiently(|| async {
                self.sdk()
                    .send(request.clone())
                    .with_request_config(once())
                    .await
            })
            .await;
            if let Err(error) = sent {
                tracing::warn!("couldn't keep a ban in the upgraded room: {error}");
            }
        }

        let rule = state_map(after)
            .get(&(JOIN_RULES.to_owned(), String::new()))
            .and_then(|rule| text(rule, "join_rule").map(ToOwned::to_owned));
        let mut people: Vec<_> = missing("invite").into_iter().map(|u| (u, true)).collect();
        if rule.as_deref() != Some("public") {
            people.extend(missing("join").into_iter().map(|u| (u, false)));
        }
        let own = self.user_id();
        people.retain(|(user, _)| own.as_deref() != Some(user.as_str()));
        let mut invites = stream::iter(people)
            .map(|(user, was_pending)| async move {
                let recipient = InvitationRecipient::UserId(InviteUserId::new(user.clone()));
                let request = InviteRequest::new(new.to_owned(), recipient);
                let sent = patiently(|| async {
                    self.sdk()
                        .send(request.clone())
                        .with_request_config(once())
                        .await
                })
                .await;
                if let Err(error) = sent {
                    tracing::warn!("couldn't invite someone to the upgraded room: {error}");
                    return true;
                }
                if was_pending {
                    let request = kick_user::v3::Request::new(old.to_owned(), user);
                    let _ = patiently(|| async {
                        self.sdk()
                            .send(request.clone())
                            .with_request_config(once())
                            .await
                    })
                    .await;
                }
                false
            })
            .buffer_unordered(CONCURRENT);
        let mut failed = 0;
        while let Some(this) = invites.next().await {
            failed += u32::from(this);
        }
        failed
    }

    /// Our own name in the room, which a new membership doesn't have
    async fn keep_nickname(&self, new: &RoomId, before: &[Value]) {
        let Some(own) = self.user_id() else {
            return;
        };
        let name = state_map(before)
            .get(&(MEMBER.to_owned(), own.clone()))
            .and_then(|member| text(member, "displayname").map(ToOwned::to_owned));
        let global = self.sdk().account().get_display_name().await.ok().flatten();
        let Some(name) = name.filter(|name| global.as_ref() != Some(name)) else {
            return;
        };
        let member = match self.state_event(new.as_str(), MEMBER, &own).await {
            Ok(Some(mut member)) => {
                member["displayname"] = json!(name);
                member
            }
            _ => return,
        };
        if let Err(error) = self.put_state(new, MEMBER, &own, &member).await {
            tracing::warn!("couldn't keep the name in the upgraded room: {error}");
        }
    }

    async fn wait_for_room(&self, room_id: &RoomId, is_space: bool) {
        let arrived = async {
            while !self.sdk().get_room(room_id).is_some_and(|room| {
                room.state() == RoomState::Joined && room.is_space() == is_space
            }) {
                sleep(SYNC_POLL).await;
            }
        };
        let _ = matrix_sdk::timeout::timeout(arrived, SYNC_WAIT).await;
    }

    /// The joined room this one is the upgrade of
    pub(crate) fn upgraded_to(&self, new: &RoomId) -> Option<Room> {
        let old = self.sdk().get_room(new)?.predecessor_room()?.room_id;
        let old = self.sdk().get_room(&old)?;
        let successor = old.successor_room()?.room_id;
        (old.state() == RoomState::Joined && successor == new).then_some(old)
    }

    /// What's left after joining the replacement of a room or space
    pub(crate) async fn joined_replacement(&self, old: &Room, new: &RoomId) {
        let own = old.own_user_id().as_str();
        if let Ok(Some(member)) = self.state_event(old.room_id().as_str(), MEMBER, own).await {
            let event = json!({ "type": MEMBER, "state_key": own, "content": member });
            self.keep_nickname(new, &[event]).await;
        }
        self.wait_for_room(new, old.is_space()).await;
        if !old.is_space() {
            self.carry_over_room(old.room_id(), new).await;
        }
    }

    /// Moves what the user's account has for an upgraded room to the new one. The server does it
    /// for its sections and direct message mark.
    async fn carry_over_room(&self, old: &RoomId, new: &RoomId) {
        let (old, new) = (old.as_str(), new.as_str());
        let moved = async {
            self.move_home_order(old, new).await?;
            self.move_room_keys(old, new).await?;
            // Synapse only copies one of the rules for mentions
            if let Some(mode) = self.room_notification_mode(old).await? {
                self.set_room_notification_mode(new, Some(mode)).await?;
                self.room(new)?.user_defined_notification_mode().await;
            }
            Ok::<_, Error>(())
        }
        .await;
        if let Err(error) = moved {
            tracing::warn!("couldn't move account data to the upgraded room: {error}");
        }
    }

    async fn move_room_keys(&self, old: &str, new: &str) -> Result<()> {
        for kind in ROOM_KEYED_EVENTS {
            let listed = |content: Option<Value>| {
                content.and_then(|content| moved_room_key(&content, old, new))
            };
            if listed(self.cached_account_data(kind).await?).is_none() {
                continue;
            }
            if let Some(content) = listed(self.account_data(kind).await?) {
                self.set_account_data(kind, content).await?;
            }
        }
        Ok(())
    }

    /// Moves what the user's account has for an upgraded space to the new one: its place in the
    /// space bar, its room list sections and its favourite emoji and sound packs.
    pub(crate) async fn carry_over_space(&self, old: OwnedRoomId, new: OwnedRoomId) {
        let (old, new) = (old.as_str(), new.as_str());
        let moved = async {
            self.move_space_order(old, new).await?;
            self.move_sections(old, new).await?;
            self.move_room_keys(old, new).await?;
            Ok::<_, Error>(())
        }
        .await;
        if let Err(error) = moved {
            tracing::warn!("couldn't move account data to the upgraded space: {error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(name: &str) -> OwnedRoomId {
        OwnedRoomId::try_from(format!("!{name}:hs")).unwrap()
    }

    fn space(name: &str, successor: Option<&str>, predecessor: Option<&str>) -> Upgraded {
        Upgraded {
            id: id(name),
            successor: successor.map(id),
            predecessor: predecessor.map(id),
        }
    }

    fn link(name: &str) -> SpaceLink {
        ordered(name, None, 0)
    }

    fn ordered(name: &str, order: Option<&str>, timestamp: u64) -> SpaceLink {
        SpaceLink {
            room_id: id(name).to_string(),
            order: order.map(Into::into),
            suggested: false,
            timestamp,
            via: vec!["hs".into()],
        }
    }

    fn names(links: &[SpaceLink]) -> Vec<&str> {
        links
            .iter()
            .map(|l| &l.room_id[1..l.room_id.len() - 3])
            .collect()
    }

    #[test]
    fn an_upgraded_space_is_replaced_once_the_new_one_is_joined() {
        let before = replacements(&[space("old", Some("new"), None)]);
        assert!(before.replaced.is_empty());
        assert_eq!(before.waiting[&id("new")], id("old"));

        let joined = replacements(&[
            space("old", Some("new"), None),
            space("new", None, Some("old")),
        ]);
        assert_eq!(joined.replaced[&id("old")], id("new"));
        assert!(joined.waiting.is_empty());
        assert_eq!(joined.replaced_by(&id("new")), [id("old")]);
    }

    #[test]
    fn repeated_upgrades_lead_to_the_newest_joined_space() {
        let result = replacements(&[
            space("a", Some("b"), None),
            space("b", Some("c"), Some("a")),
            space("c", Some("d"), Some("b")),
        ]);
        assert_eq!(result.replaced[&id("a")], id("c"));
        assert_eq!(result.replaced[&id("b")], id("c"));
        assert!(!result.replaced.contains_key(&id("c")));
        assert_eq!(names(&result.shown_links(vec![link("d")])), ["c"]);
        assert_eq!(names(&result.shown_links(vec![link("a")])), ["c"]);
    }

    #[test]
    fn a_tombstone_naming_an_unrelated_space_hides_nothing() {
        let unrelated = replacements(&[
            space("old", Some("other"), None),
            space("other", None, None),
        ]);
        assert!(unrelated.replaced.is_empty() && unrelated.waiting.is_empty());
        let circular = replacements(&[
            space("a", Some("b"), Some("b")),
            space("b", Some("a"), Some("a")),
        ]);
        assert!(circular.replaced.is_empty());
        let itself = replacements(&[space("a", Some("a"), Some("a"))]);
        assert!(itself.replaced.is_empty());
    }

    #[test]
    fn a_nested_space_keeps_its_place_whichever_id_the_link_has() {
        let waiting = replacements(&[space("old", Some("new"), None)]);
        let links = vec![link("room"), link("new"), link("last")];
        assert_eq!(names(&waiting.shown_links(links)), ["room", "old", "last"]);

        let joined = replacements(&[
            space("old", Some("new"), None),
            space("new", None, Some("old")),
        ]);
        assert_eq!(
            names(&joined.shown_links(vec![link("old"), link("room")])),
            ["new", "room"]
        );
        assert_eq!(
            names(&joined.shown_links(vec![link("old"), link("room"), link("new")])),
            ["room", "new"]
        );
        assert!(joined.is_shown_as(id("old").as_str(), id("new").as_str()));
        assert!(!joined.is_shown_as(id("room").as_str(), id("new").as_str()));
    }

    #[test]
    fn rooms_without_an_order_keep_their_place() {
        let mut old = vec![
            ordered("d", None, 4),
            ordered("b", None, 2),
            ordered("first", Some("m"), 9),
            ordered("c", None, 3),
        ];
        old.sort_by(compare_links);
        assert_eq!(names(&old), ["first", "b", "c", "d"]);
        let mut new = vec![
            ordered("d", None, 1),
            ordered("b", None, 2),
            ordered("first", Some("m"), 3),
            ordered("c", None, 1),
        ];
        new.sort_by(compare_links);
        let orders = kept_orders(&old, &new);
        assert_eq!(orders.len(), 3);
        for link in &mut new {
            if let Some(order) = orders.get(&link.room_id) {
                link.order = Some(order.clone());
            }
        }
        new.sort_by(compare_links);
        assert_eq!(names(&new), names(&old));
        assert!(kept_orders(&old, &old).is_empty());
    }

    #[test]
    fn many_rooms_and_long_orders_get_valid_orders() {
        for first in ["", "~", &"x".repeat(50)] {
            let mut old: Vec<_> = (0..700)
                .map(|i| ordered(&format!("r{i}"), None, i))
                .collect();
            if !first.is_empty() {
                old.push(ordered("first", Some(first), 0));
            }
            old.sort_by(compare_links);
            let mut new: Vec<_> = old.iter().rev().cloned().collect();
            let orders = kept_orders(&old, &new);
            for link in &mut new {
                if let Some(order) = orders.get(&link.room_id) {
                    assert!((1..=50).contains(&order.len()), "{order}");
                    link.order = Some(order.clone());
                }
            }
            new.sort_by(compare_links);
            assert_eq!(names(&new), names(&old));
        }
    }

    fn state(kind: &str, key: &str, content: Value) -> Value {
        json!({ "type": kind, "state_key": key, "content": content, "origin_server_ts": 1 })
    }

    #[test]
    fn copies_only_what_the_new_space_lacks() {
        let before = [
            state("m.room.name", "", json!({ "name": "Cooking" })),
            state("im.ponies.room_emotes", "p", json!({ "images": {} })),
            state("im.ponies.room_emotes", "gone", json!({})),
            state("m.room.power_levels", "", json!({ "users": {} })),
            state("m.room.member", "@a:hs", json!({ "membership": "join" })),
            state(SPACE_CHILD, "!r:hs", json!({ "via": ["hs"] })),
            state(SPACE_CHILD, "!removed:hs", json!({})),
        ];
        let after = [
            state("m.room.name", "", json!({ "name": "Cooking" })),
            state(SPACE_CHILD, "!r:hs", json!({ "via": ["hs"] })),
        ];
        let missing = missing_state(&before, &after);
        assert_eq!(missing.len(), 1);
        assert_eq!(missing[0].0, "im.ponies.room_emotes");
        assert_eq!(missing[0].1, "p");
        assert_eq!(missing_state(&before, &[]).len(), 3);
    }

    #[test]
    fn join_rules_swap_the_space_and_keep_the_rest() {
        let rule = json!({
            "join_rule": "knock_restricted",
            "extra": 1,
            "allow": [
                { "type": "m.room_membership", "room_id": "!other:hs" },
                { "type": "m.room_membership", "room_id": "!old:hs" },
            ],
        });
        let moved = moved_join_rule(&rule, "!old:hs", "!new:hs").unwrap();
        assert_eq!(moved["join_rule"], "knock_restricted");
        assert_eq!(moved["extra"], 1);
        assert_eq!(moved["allow"][0]["room_id"], "!other:hs");
        assert_eq!(moved["allow"][1]["room_id"], "!new:hs");
        assert!(moved_join_rule(&moved, "!old:hs", "!new:hs").is_none());
        assert!(moved_join_rule(&json!({ "join_rule": "public" }), "!old:hs", "!n:hs").is_none());
    }

    #[test]
    fn favourite_packs_follow_the_space() {
        let content = json!({ "rooms": { "!old:hs": { "a": {} }, "!x:hs": { "b": {} } } });
        let moved = moved_room_key(&content, "!old:hs", "!new:hs").unwrap();
        assert_eq!(
            moved,
            json!({ "rooms": { "!new:hs": { "a": {} }, "!x:hs": { "b": {} } } })
        );
        assert!(moved_room_key(&moved, "!old:hs", "!new:hs").is_none());
        let both = json!({ "rooms": { "!old:hs": { "a": {} }, "!new:hs": { "b": {} } } });
        assert_eq!(
            moved_room_key(&both, "!old:hs", "!new:hs").unwrap(),
            json!({ "rooms": { "!new:hs": { "a": {}, "b": {} } } })
        );
    }

    #[test]
    fn only_newer_versions_are_offered() {
        assert!(is_newer("12", "9"));
        assert!(!is_newer("12", "12"));
        assert!(!is_newer("10", "12"));
        assert!(is_newer("12", "org.matrix.msc3757.10"));
    }
}
