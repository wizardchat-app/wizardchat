use std::{
    cmp::Ordering,
    collections::{HashMap, HashSet},
    pin::pin,
    sync::Arc,
};

use futures_util::{
    future::{select, Either},
    stream::FuturesUnordered,
    StreamExt,
};
use matrix_sdk::{
    ruma::{
        api::{
            client::space::{get_hierarchy, SpaceHierarchyRoomsChunk},
            error::{DeserializationError, IntoHttpError},
            path_builder::PathBuilder,
            IncomingResponse, Metadata, OutgoingRequest,
        },
        events::StateEventType,
        exports::http,
        room::RoomType,
        OwnedRoomId, RoomId, UInt,
    },
    Room, RoomState,
};
use matrix_sdk_ui::spaces::SpaceService;
use serde::Serialize;

use crate::{room_upgrade::Replacements, Error, ListDiff, Result, WizardClient};

/// A space the user has joined, for the space rail
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SpaceSummary {
    pub id: String,
    pub name: String,
    pub avatar_url: Option<String>,
    pub children_count: u64,
    pub member_count: u64,
    pub topic: Option<String>,
    /// The space it was upgraded to, which the user still has to join
    pub replaced_by: Option<String>,
    /// Upgraded spaces this one took the place of
    pub replaces: Vec<String>,
}

/// A room or subspace inside a space, joined or not
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SpaceChild {
    pub id: String,
    pub name: String,
    pub topic: Option<String>,
    pub avatar_url: Option<String>,
    pub canonical_alias: Option<String>,
    pub member_count: u64,
    pub is_space: bool,
    pub joined: bool,
    pub invited: bool,
    /// Asked to join and waiting for an answer
    pub knocked: bool,
    /// Servers to join through
    pub via: Vec<String>,
    pub suggested: bool,
    /// `public`, `invite`, `knock`, `restricted`, ...
    pub join_rule: Option<String>,
    pub world_readable: bool,
    pub children_count: u64,
}

/// A space's rooms from the server, as far as they could be loaded
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SpaceHierarchy {
    /// The space itself, as the server describes it
    pub space: Option<SpaceChild>,
    /// Its direct children (rooms and subspaces)
    pub children: Vec<SpaceChild>,
    /// False when a page failed and the list is partial
    pub complete: bool,
}

const HIERARCHY_PAGE_LIMIT: u32 = 100;
const HIERARCHY_MAX_PAGES: usize = 50;

// SDK workaround (0.21): Synapse omits `num_joined_members` for just-created rooms, which fails ruma's whole response
#[derive(Clone, Debug)]
struct HierarchyRequest(get_hierarchy::v1::Request);

#[derive(Debug)]
struct HierarchyResponse(get_hierarchy::v1::Response);

impl Metadata for HierarchyRequest {
    const METHOD: http::Method = get_hierarchy::v1::Request::METHOD;
    const RATE_LIMITED: bool = get_hierarchy::v1::Request::RATE_LIMITED;
    type Authentication = <get_hierarchy::v1::Request as Metadata>::Authentication;
    type PathBuilder = <get_hierarchy::v1::Request as Metadata>::PathBuilder;
    const PATH_BUILDER: Self::PathBuilder = get_hierarchy::v1::Request::PATH_BUILDER;
}

impl OutgoingRequest for HierarchyRequest {
    type Body = <get_hierarchy::v1::Request as OutgoingRequest>::Body;
    type EndpointError = <get_hierarchy::v1::Request as OutgoingRequest>::EndpointError;
    type IncomingResponse = HierarchyResponse;

    fn try_into_http_request_inner(
        self,
        base_url: &str,
        path_builder_input: <Self::PathBuilder as PathBuilder>::Input<'_>,
    ) -> Result<http::Request<Self::Body>, IntoHttpError> {
        self.0
            .try_into_http_request_inner(base_url, path_builder_input)
    }
}

impl IncomingResponse for HierarchyResponse {
    type EndpointError = <get_hierarchy::v1::Request as OutgoingRequest>::EndpointError;

    fn try_from_http_response_inner(
        response: http::Response<&[u8]>,
    ) -> Result<Self, DeserializationError> {
        let (parts, body) = response.into_parts();
        let mut body: serde_json::Value = serde_json::from_slice(body)?;
        let rooms = body.get_mut("rooms").and_then(|r| r.as_array_mut());
        for room in rooms.into_iter().flatten() {
            if let Some(room) = room.as_object_mut() {
                room.entry("num_joined_members").or_insert(0.into());
            }
        }
        let body = serde_json::to_vec(&body)?;
        get_hierarchy::v1::Response::try_from_http_response_inner(http::Response::from_parts(
            parts, &body,
        ))
        .map(Self)
    }
}

fn parse_room_id(id: &str) -> Result<OwnedRoomId> {
    RoomId::parse(id).map_err(|e| Error::InvalidId(e.to_string()))
}

fn is_refused(error: &Error) -> bool {
    matches!(error, Error::Matrix { errcode, .. } if errcode != "M_LIMIT_EXCEEDED")
}

fn linked_ids(chunk: &SpaceHierarchyRoomsChunk) -> Vec<OwnedRoomId> {
    chunk
        .children_state
        .iter()
        .filter_map(|raw| raw.get_field::<OwnedRoomId>("state_key").ok().flatten())
        .collect()
}

fn level_is_loaded(space_id: &RoomId, chunks: &[SpaceHierarchyRoomsChunk]) -> bool {
    let loaded: HashSet<&RoomId> = chunks.iter().map(|c| &*c.summary.room_id).collect();
    chunks
        .iter()
        .find(|c| c.summary.room_id == space_id)
        .is_some_and(|space| linked_ids(space).iter().all(|id| loaded.contains(&**id)))
}

fn nested_level(
    space_id: &RoomId,
    chunks: Vec<SpaceHierarchyRoomsChunk>,
) -> Option<Vec<SpaceHierarchyRoomsChunk>> {
    let mut by_id: HashMap<OwnedRoomId, SpaceHierarchyRoomsChunk> = chunks
        .into_iter()
        .map(|c| (c.summary.room_id.clone(), c))
        .collect();
    let space = by_id.remove(space_id)?;
    let children: Vec<_> = linked_ids(&space)
        .iter()
        .filter_map(|id| by_id.remove(id))
        .collect();
    Some(std::iter::once(space).chain(children).collect())
}

impl WizardClient {
    pub(crate) async fn space_service(&self) -> Arc<SpaceService> {
        if let Some(service) = self.spaces.lock().unwrap().clone() {
            return service;
        }
        let service = Arc::new(SpaceService::new(self.sdk().clone()).await);
        self.spaces.lock().unwrap().get_or_insert(service).clone()
    }

    /// Room IDs that belong to a joined space, at any depth
    pub(crate) async fn space_descendants(&self, space_id: &str) -> Vec<OwnedRoomId> {
        self.space_service()
            .await
            .space_filters()
            .await
            .into_iter()
            .find(|filter| filter.space_room.room_id == space_id)
            .map(|filter| filter.descendants)
            .unwrap_or_default()
    }

    /// Every joined space with the rooms it lists as children (`m.space.child` with servers).
    /// Upgraded spaces are left out once their replacement is joined.
    async fn joined_spaces(&self) -> (Vec<(Room, Vec<String>)>, Replacements) {
        let (rooms, replacements) = self.current_spaces();
        let mut spaces = Vec::new();
        for room in rooms {
            let children = replacements
                .shown_links(child_links(&room).await)
                .into_iter()
                .map(|link| link.room_id)
                .collect();
            spaces.push((room, children));
        }
        (spaces, replacements)
    }

    /// Joined spaces as the space rail shows them, in the order the user put them in
    /// (`org.matrix.msc3230.space_order`, spaces without one after the rest); with `top_level_only`, those that no other
    /// joined space lists as a child.
    async fn space_summaries(&self, top_level_only: bool) -> Vec<SpaceSummary> {
        let (spaces, replacements) = self.joined_spaces().await;
        let joined: HashSet<String> = spaces
            .iter()
            .map(|(r, _)| r.room_id().to_string())
            .collect();
        let nested: HashSet<&String> = spaces
            .iter()
            .flat_map(|(_, children)| children.iter())
            .filter(|id| joined.contains(*id))
            .collect();
        let mut spaces: Vec<_> = spaces
            .iter()
            .filter(|(room, _)| !top_level_only || !nested.contains(&room.room_id().to_string()))
            .collect();
        if top_level_only {
            let mut orders = HashMap::new();
            for (room, _) in &spaces {
                if let Some(order) = space_order(room).await {
                    orders.insert(room.room_id().to_owned(), order);
                }
            }
            spaces.sort_by_key(|(room, _)| match orders.get(room.room_id()) {
                Some(order) => (false, order.clone()),
                None => (true, String::new()),
            });
        }
        let mut summaries = Vec::with_capacity(spaces.len());
        for (room, children) in spaces {
            summaries.push(SpaceSummary {
                id: room.room_id().to_string(),
                name: crate::rooms::room_name(room).unwrap_or_else(|| room.room_id().to_string()),
                avatar_url: crate::rooms::room_avatar(room).await,
                children_count: children.len() as u64,
                member_count: room.joined_members_count(),
                topic: room.topic(),
                replaced_by: room.successor_room().map(|r| r.room_id.to_string()),
                replaces: replacements
                    .replaced_by(room.room_id())
                    .into_iter()
                    .map(|id| id.to_string())
                    .collect(),
            });
        }
        summaries
    }

    async fn watch_space_summaries(
        &self,
        top_level_only: bool,
        mut on_update: impl FnMut(Vec<ListDiff<SpaceSummary>>),
    ) {
        let mut updates = self.sdk().subscribe_to_all_room_updates();
        let mut joins = pin!(self.joined_here_changes());
        let mut current = self.space_summaries(top_level_only).await;
        on_update(vec![ListDiff::Reset {
            values: current.clone(),
        }]);
        let mut carried = HashSet::new();
        let mut carrying = FuturesUnordered::new();
        loop {
            if top_level_only {
                for (old, new) in self.space_replacements().replaced {
                    if carried.insert(old.clone()) {
                        carrying.push(self.carry_over_space(old, new));
                    }
                }
            }
            let received = {
                let update = pin!(async {
                    match select(pin!(updates.recv()), joins.next()).await {
                        Either::Left((update, _)) => Some(update),
                        Either::Right(_) => None,
                    }
                });
                let carried_over = pin!(async {
                    while carrying.next().await.is_some() {}
                    std::future::pending::<()>().await
                });
                match select(update, carried_over).await {
                    Either::Left((update, _)) => update,
                    Either::Right(((), _)) => continue,
                }
            };
            match received {
                None => {}
                Some(Ok(update)) => {
                    let touches_space = update
                        .iter_all_room_ids()
                        .any(|id| self.sdk().get_room(id).is_none_or(|room| room.is_space()));
                    if !touches_space {
                        continue;
                    }
                }
                Some(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => {}
                Some(Err(tokio::sync::broadcast::error::RecvError::Closed)) => break,
            }
            let next = self.space_summaries(top_level_only).await;
            if next != current {
                current = next;
                on_update(vec![ListDiff::Reset {
                    values: current.clone(),
                }]);
            }
        }
    }

    /// Moves a top-level space to `index` in the space rail and saves the new order as
    /// `space_order` room account data, the same way dragging it on the web does.
    pub async fn move_space(&self, space_id: &str, index: usize) -> Result<()> {
        let mut ids: Vec<String> = self
            .space_summaries(true)
            .await
            .into_iter()
            .map(|space| space.id)
            .collect();
        let Some(from) = ids.iter().position(|id| id == space_id) else {
            return Err(Error::UnknownRoom(space_id.to_owned()));
        };
        let moved = ids.remove(from);
        ids.insert(index.min(ids.len()), moved);
        self.reorder_spaces(&ids, space_id).await.map(|_| ())
    }

    pub async fn reorder_spaces(
        &self,
        ordered: &[String],
        moved: &str,
    ) -> Result<Vec<(String, String)>> {
        let mut current = HashMap::new();
        for id in ordered {
            current.insert(id.clone(), space_order(&self.room(id)?).await);
        }
        let updates = plan_space_reorder(ordered, &current, moved);
        for (id, order) in &updates {
            self.set_room_account_data(
                id,
                SPACE_ORDER_EVENT,
                serde_json::json!({ "order": order }),
            )
            .await?;
        }
        Ok(updates)
    }

    /// Streams the top-level joined spaces (those no other joined space lists as a child) as
    /// diffs, starting with the current list.
    pub async fn watch_spaces(&self, on_update: impl FnMut(Vec<ListDiff<SpaceSummary>>)) {
        self.watch_space_summaries(true, on_update).await;
    }

    /// Streams every joined space, subspaces included, as diffs.
    pub async fn watch_all_spaces(&self, on_update: impl FnMut(Vec<ListDiff<SpaceSummary>>)) {
        self.watch_space_summaries(false, on_update).await;
    }

    /// The rooms and subspaces in a space (from the server's hierarchy), joined or not.
    pub async fn space_children(&self, space_id: &str) -> Result<Vec<SpaceChild>> {
        Ok(self.space_hierarchy(space_id).await?.children)
    }

    /// One level of a space's hierarchy, page by page. A failed page ends it with what was
    /// loaded so far; it's an error only when nothing could be loaded.
    pub async fn space_hierarchy(&self, space_id: &str) -> Result<SpaceHierarchy> {
        let space_id = parse_room_id(space_id)?;
        let (chunks, complete) = self.hierarchy_chunks(&space_id, 1, |_| false).await?;
        Ok(self.hierarchy_level(&space_id, chunks, complete))
    }

    /// Servers refuse a space none of their users has joined unless it is asked for through a
    /// space they know, so this goes up the parents until one works.
    pub async fn nested_space_hierarchy(
        &self,
        space_id: &str,
        parents: &[String],
    ) -> Result<SpaceHierarchy> {
        let refused = match self.space_hierarchy(space_id).await {
            Err(error) if is_refused(&error) => error,
            result => return result,
        };
        let space_id = parse_room_id(space_id)?;
        for (parent, depth) in parents.iter().rev().zip(2u32..) {
            let Ok(parent) = parse_room_id(parent) else {
                continue;
            };
            let loaded = self
                .hierarchy_chunks(&parent, depth, |chunks| level_is_loaded(&space_id, chunks))
                .await;
            let Ok((chunks, complete)) = loaded else {
                continue;
            };
            let complete = complete || level_is_loaded(&space_id, &chunks);
            if let Some(level) = nested_level(&space_id, chunks) {
                return Ok(self.hierarchy_level(&space_id, level, complete));
            }
        }
        Err(refused)
    }

    pub(crate) async fn hierarchy_chunks(
        &self,
        space_id: &RoomId,
        max_depth: u32,
        done: impl Fn(&[SpaceHierarchyRoomsChunk]) -> bool,
    ) -> Result<(Vec<SpaceHierarchyRoomsChunk>, bool)> {
        let mut chunks = Vec::new();
        let mut from = None;
        for _ in 0..HIERARCHY_MAX_PAGES {
            let mut request = get_hierarchy::v1::Request::new(space_id.to_owned());
            request.limit = Some(UInt::from(HIERARCHY_PAGE_LIMIT));
            request.max_depth = Some(UInt::from(max_depth));
            request.from = from.take();
            match self.sdk().send(HierarchyRequest(request)).await {
                Ok(HierarchyResponse(response)) => {
                    chunks.extend(response.rooms);
                    match response.next_batch {
                        Some(next) if !done(&chunks) => from = Some(next),
                        _ => break,
                    }
                }
                Err(error) if chunks.is_empty() => return Err(error.into()),
                Err(error) => {
                    tracing::warn!("space hierarchy truncated: {error}");
                    return Ok((chunks, false));
                }
            }
        }
        Ok((chunks, true))
    }

    fn hierarchy_level(
        &self,
        space_id: &RoomId,
        chunks: Vec<SpaceHierarchyRoomsChunk>,
        complete: bool,
    ) -> SpaceHierarchy {
        let mut links: HashMap<String, (Vec<String>, bool)> = HashMap::new();
        for chunk in &chunks {
            for raw in &chunk.children_state {
                let Ok(event) = raw.deserialize_as_unchecked::<serde_json::Value>() else {
                    continue;
                };
                let Some(child) = event.get("state_key").and_then(serde_json::Value::as_str) else {
                    continue;
                };
                let via: Vec<String> = event
                    .pointer("/content/via")
                    .and_then(serde_json::Value::as_array)
                    .map(|v| {
                        v.iter()
                            .filter_map(|s| s.as_str().map(ToOwned::to_owned))
                            .collect()
                    })
                    .unwrap_or_default();
                let suggested = event
                    .pointer("/content/suggested")
                    .and_then(serde_json::Value::as_bool)
                    == Some(true);
                let entry = links.entry(child.to_owned()).or_default();
                if !via.is_empty() {
                    entry.0 = via;
                }
                entry.1 |= suggested;
            }
        }
        let mut space = None;
        let mut children = Vec::new();
        let mut seen = HashSet::new();
        let replaced = self.space_replacements().replaced;
        for chunk in chunks {
            let summary = chunk.summary;
            let id = replaced
                .get(&summary.room_id)
                .filter(|_| summary.room_id != space_id)
                .unwrap_or(&summary.room_id);
            if !seen.insert(id.clone()) {
                continue;
            }
            let local = self.sdk().get_room(id);
            let state = local.as_ref().map(|r| r.state());
            let (via, suggested) = links
                .get(summary.room_id.as_str())
                .cloned()
                .unwrap_or_default();
            let child = SpaceChild {
                id: id.to_string(),
                name: summary
                    .name
                    .clone()
                    .filter(|n| !n.is_empty())
                    .or_else(|| local.as_ref().and_then(crate::rooms::room_name))
                    .unwrap_or_default(),
                topic: summary
                    .topic
                    .clone()
                    .or_else(|| local.as_ref().and_then(|r| r.topic())),
                avatar_url: summary
                    .avatar_url
                    .clone()
                    .or_else(|| local.as_ref().and_then(|r| r.avatar_url()))
                    .map(|url| url.to_string()),
                canonical_alias: summary.canonical_alias.as_ref().map(ToString::to_string),
                member_count: match summary.num_joined_members.into() {
                    0 => local.as_ref().map_or(0, |r| r.joined_members_count()),
                    count => count,
                },
                is_space: summary.room_type == Some(RoomType::Space)
                    || local.as_ref().is_some_and(|r| r.is_space()),
                joined: state == Some(RoomState::Joined),
                invited: state == Some(RoomState::Invited),
                knocked: state == Some(RoomState::Knocked),
                via,
                suggested,
                join_rule: Some(summary.join_rule.as_str().to_owned()),
                world_readable: summary.world_readable,
                children_count: chunk.children_state.len() as u64,
            };
            if summary.room_id == space_id {
                space = Some(child);
            } else {
                children.push(child);
            }
        }
        SpaceHierarchy {
            space,
            children,
            complete,
        }
    }
}

impl WizardClient {
    /// Adds a room or sub-space to a space (and links it back as its parent when allowed).
    pub async fn add_to_space(
        &self,
        space_id: &str,
        child_id: &str,
        suggested: bool,
    ) -> Result<()> {
        let server = self
            .sdk()
            .user_id()
            .map(|u| u.server_name().to_string())
            .unwrap_or_default();
        let mut content = serde_json::json!({ "via": [server.clone()] });
        if suggested {
            content["suggested"] = serde_json::json!(true);
        }
        self.set_state_event(space_id, "m.space.child", child_id, content)
            .await?;
        // Linking back needs permission in the child; the space link alone is enough to show it
        let _ = self
            .set_state_event(
                child_id,
                "m.space.parent",
                space_id,
                serde_json::json!({ "via": [server], "canonical": true }),
            )
            .await;
        Ok(())
    }

    /// The id a space's link has for a child: the lists show an upgraded child under the id the
    /// user has joined, while the link can still, or already, name the other one
    async fn linked_id(&self, space_id: &str, child_id: &str) -> String {
        let Ok(space) = self.room(space_id) else {
            return child_id.to_owned();
        };
        let links = child_links(&space).await;
        if links.iter().any(|link| link.room_id == child_id) {
            return child_id.to_owned();
        }
        let replacements = self.space_replacements();
        links
            .into_iter()
            .map(|link| link.room_id)
            .find(|id| replacements.is_shown_as(id, child_id))
            .unwrap_or_else(|| child_id.to_owned())
    }

    pub async fn remove_from_space(&self, space_id: &str, child_id: &str) -> Result<()> {
        let child_id = &self.linked_id(space_id, child_id).await;
        self.set_state_event(space_id, "m.space.child", child_id, serde_json::json!({}))
            .await?;
        let _ = self
            .set_state_event(child_id, "m.space.parent", space_id, serde_json::json!({}))
            .await;
        Ok(())
    }

    /// Changes a child's `suggested` flag or `order` (a short string sorted lexically), keeping
    /// the rest of its link.
    pub async fn update_space_child(
        &self,
        space_id: &str,
        child_id: &str,
        suggested: Option<bool>,
        order: Option<Option<String>>,
    ) -> Result<()> {
        let child_id = &self.linked_id(space_id, child_id).await;
        let mut content = self
            .state_event(space_id, "m.space.child", child_id)
            .await?
            .ok_or_else(|| Error::InvalidId("not a child of this space".into()))?;
        if let Some(suggested) = suggested {
            content["suggested"] = serde_json::json!(suggested);
        }
        match order {
            Some(Some(order)) => content["order"] = serde_json::json!(order),
            Some(None) => {
                if let Some(obj) = content.as_object_mut() {
                    obj.remove("order");
                }
            }
            None => {}
        }
        self.set_state_event(space_id, "m.space.child", child_id, content)
            .await
    }

    /// Saves the `order` fields that put `ordered` (some of the space's children, in their new
    /// order) in that order after `moved` changed place.
    pub async fn reorder_space_children(
        &self,
        space_id: &str,
        ordered: &[String],
        moved: &str,
    ) -> Result<()> {
        let mut linked = Vec::with_capacity(ordered.len());
        for id in ordered {
            linked.push(self.linked_id(space_id, id).await);
        }
        let ordered = &linked;
        let moved = &self.linked_id(space_id, moved).await;
        let mut current = HashMap::new();
        for id in ordered {
            let order = self
                .state_event(space_id, "m.space.child", id)
                .await?
                .and_then(|content| content.get("order")?.as_str().map(str::to_owned))
                .filter(|order| {
                    (1..=ORDER_MAX_LENGTH).contains(&order.len())
                        && order.bytes().all(|b| (0x20..=0x7e).contains(&b))
                });
            current.insert(id.clone(), order);
        }
        for (id, order) in plan_space_reorder(ordered, &current, moved) {
            self.update_space_child(space_id, &id, None, Some(Some(order)))
                .await?;
        }
        Ok(())
    }
}

/// A joined space and the rooms and spaces it links to (from local state)
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SpaceNode {
    pub space_id: String,
    pub children: Vec<SpaceLink>,
    /// The first parent this space names as canonical (`m.space.parent`)
    pub canonical_parent: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SpaceLink {
    pub room_id: String,
    pub order: Option<String>,
    pub suggested: bool,
    /// When the link was made, to keep equal `order`s stable
    pub timestamp: u64,
    /// Servers to join through
    pub via: Vec<String>,
}

async fn state_events_json(room: &Room, event_type: StateEventType) -> Vec<serde_json::Value> {
    use matrix_sdk::deserialized_responses::RawAnySyncOrStrippedState;
    room.get_state_events(event_type)
        .await
        .unwrap_or_default()
        .into_iter()
        .filter_map(|raw| match raw {
            RawAnySyncOrStrippedState::Sync(raw) => raw.deserialize_as_unchecked().ok(),
            RawAnySyncOrStrippedState::Stripped(_) => None,
        })
        .collect()
}

/// A space's `m.space.child` links that name servers (an empty one removes the child), in the
/// space's order
pub(crate) async fn child_links(room: &Room) -> Vec<SpaceLink> {
    let mut children: Vec<SpaceLink> = state_events_json(room, StateEventType::SpaceChild)
        .await
        .into_iter()
        .filter_map(|event| space_link(&event))
        .collect();
    children.sort_by(compare_links);
    children
}

pub(crate) fn compare_links(a: &SpaceLink, b: &SpaceLink) -> Ordering {
    match (&a.order, &b.order) {
        (Some(x), Some(y)) => x.cmp(y).then(a.timestamp.cmp(&b.timestamp)),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        _ => a
            .timestamp
            .cmp(&b.timestamp)
            .then(a.room_id.cmp(&b.room_id)),
    }
}

/// An `m.space.child` event as a link, unless it is an empty one
pub(crate) fn space_link(event: &serde_json::Value) -> Option<SpaceLink> {
    let content = event.get("content")?;
    let via: Vec<String> = content
        .get("via")?
        .as_array()
        .filter(|v| !v.is_empty())?
        .iter()
        .filter_map(|s| s.as_str().map(ToOwned::to_owned))
        .collect();
    Some(SpaceLink {
        room_id: event.get("state_key")?.as_str()?.to_owned(),
        order: content
            .get("order")
            .and_then(serde_json::Value::as_str)
            .map(ToOwned::to_owned),
        timestamp: event
            .get("origin_server_ts")
            .and_then(serde_json::Value::as_u64)
            .unwrap_or_default(),
        suggested: content
            .get("suggested")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false),
        via,
    })
}

pub(crate) async fn child_room_ids(space: &Room) -> Vec<String> {
    child_links(space)
        .await
        .into_iter()
        .map(|l| l.room_id)
        .collect()
}

impl WizardClient {
    /// Every joined space with its children, read from local state (cheap; call on changes).
    pub async fn space_graph(&self) -> Result<Vec<SpaceNode>> {
        let mut nodes = Vec::new();
        let (spaces, replacements) = self.current_spaces();
        for room in spaces {
            let canonical_parent = state_events_json(&room, StateEventType::SpaceParent)
                .await
                .into_iter()
                .find(|event| {
                    event
                        .pointer("/content/canonical")
                        .and_then(serde_json::Value::as_bool)
                        == Some(true)
                })
                .and_then(|event| event.get("state_key")?.as_str().map(ToOwned::to_owned))
                .map(|id| replacements.newest(&id).unwrap_or(id));
            nodes.push(SpaceNode {
                space_id: room.room_id().to_string(),
                children: replacements.shown_links(child_links(&room).await),
                canonical_parent,
            });
        }
        Ok(nodes)
    }
}

const SPACE_ORDER_EVENT: &str = "org.matrix.msc3230.space_order";

/// The space's `space_order`, if it is valid: 1 to 50 printable ASCII characters
async fn space_order(room: &Room) -> Option<String> {
    use matrix_sdk::ruma::events::RoomAccountDataEventType;
    let raw = room
        .account_data(RoomAccountDataEventType::from(SPACE_ORDER_EVENT))
        .await
        .ok()??;
    let event = raw.deserialize_as_unchecked::<serde_json::Value>().ok()?;
    let order = event.get("content")?.get("order")?.as_str()?;
    let valid =
        (1..=50).contains(&order.len()) && order.bytes().all(|b| (0x20..=0x7e).contains(&b));
    valid.then(|| order.to_owned())
}

const ORDER_MIN: u8 = 0x20;
const ORDER_BASE: u32 = 0x7e - 0x20 + 1;
pub(crate) const ORDER_MAX_LENGTH: usize = 50;

/// A `space_order` string sorting between `a` and `b` (either end open), if one fits in 50 characters
fn order_between(a: Option<&str>, b: Option<&str>) -> Option<String> {
    let digits = |s: &str| {
        s.bytes()
            .map(|c| u32::from(c - ORDER_MIN))
            .collect::<Vec<_>>()
    };
    let low = a.map(digits).unwrap_or_default();
    let mut high = b.map(digits);
    let mut result = Vec::new();
    for i in 0..ORDER_MAX_LENGTH {
        let lo = low.get(i).copied().unwrap_or(0);
        let hi = match &high {
            Some(high) => high.get(i).copied().unwrap_or(0),
            None => ORDER_BASE,
        };
        if hi > lo + 1 {
            result.push((lo + hi) / 2);
            return Some(
                result
                    .iter()
                    .map(|d| char::from(*d as u8 + ORDER_MIN))
                    .collect(),
            );
        }
        result.push(lo);
        if hi > lo {
            high = None;
        }
    }
    None
}

impl WizardClient {
    /// Gives a space the place in the space bar another one had, unless it has one already
    pub(crate) async fn move_space_order(&self, old: &str, new: &str) -> Result<()> {
        if space_order(&self.room(new)?).await.is_some() {
            return Ok(());
        }
        let Some(order) = space_order(&self.room(old)?).await else {
            return Ok(());
        };
        self.set_room_account_data(
            new,
            SPACE_ORDER_EVENT,
            serde_json::json!({ "order": order }),
        )
        .await
    }
}

/// The `space_order` writes that put `ordered` in that order after `moved` changed place:
/// one key between its neighbours when they have orders, otherwise fresh keys for every space.
fn plan_space_reorder(
    ordered: &[String],
    current: &HashMap<String, Option<String>>,
    moved: &str,
) -> Vec<(String, String)> {
    let order_of = |i: usize| current.get(&ordered[i]).cloned().flatten();
    let Some(index) = ordered.iter().position(|id| id == moved) else {
        return Vec::new();
    };
    let prev = (index > 0).then(|| order_of(index - 1));
    let next = (index + 1 < ordered.len()).then(|| order_of(index + 1));
    if !matches!(prev, Some(None)) && !matches!(next, Some(None)) {
        if let Some(between) = order_between(prev.flatten().as_deref(), next.flatten().as_deref()) {
            return vec![(moved.to_owned(), between)];
        }
    }
    let mut previous: Option<String> = None;
    let mut updates = Vec::new();
    for (i, id) in ordered.iter().enumerate() {
        let fresh = order_between(previous.as_deref(), None)
            .unwrap_or_else(|| format!("{}~", previous.clone().unwrap_or_default()));
        if order_of(i).as_deref() != Some(fresh.as_str()) {
            updates.push((id.clone(), fresh.clone()));
        }
        previous = Some(fresh);
    }
    updates
}

#[cfg(test)]
mod order_tests {
    use super::*;

    fn ids(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn order_between_sorts_between_neighbours() {
        let mid = order_between(Some("a"), Some("c")).unwrap();
        assert!("a" < mid.as_str() && mid.as_str() < "c");
        let first = order_between(None, Some("a")).unwrap();
        assert!(first.as_str() < "a");
        let last = order_between(Some("~"), None).unwrap();
        assert!(last.as_str() > "~");
    }

    #[test]
    fn moving_between_ordered_spaces_writes_one_key() {
        let ordered = ids(&["a", "c", "b"]);
        let current = HashMap::from([
            ("a".into(), Some("A".into())),
            ("b".into(), Some("C".into())),
            ("c".into(), Some("E".into())),
        ]);
        let updates = plan_space_reorder(&ordered, &current, "c");
        assert_eq!(updates.len(), 1);
        assert!(updates[0].1.as_str() > "A" && updates[0].1.as_str() < "C");
    }

    #[test]
    fn unordered_neighbours_get_fresh_keys_in_order() {
        let ordered = ids(&["b", "a", "c"]);
        let current = HashMap::from([("a".into(), None), ("b".into(), None), ("c".into(), None)]);
        let updates = plan_space_reorder(&ordered, &current, "b");
        let keys: Vec<_> = updates.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(keys, ["b", "a", "c"]);
        assert!(updates.windows(2).all(|w| w[0].1 < w[1].1));
    }
}

#[cfg(test)]
mod hierarchy_tests {
    use super::*;

    fn chunk(id: &str, children: &[&str]) -> SpaceHierarchyRoomsChunk {
        let links: Vec<_> = children
            .iter()
            .map(|child| {
                serde_json::json!({
                    "type": "m.space.child",
                    "state_key": child,
                    "sender": "@a:hs",
                    "origin_server_ts": 1,
                    "content": { "via": ["hs"] },
                })
            })
            .collect();
        serde_json::from_value(serde_json::json!({
            "room_id": id,
            "num_joined_members": 1,
            "guest_can_join": false,
            "world_readable": false,
            "join_rule": "public",
            "children_state": links,
        }))
        .unwrap()
    }

    fn room_ids(chunks: &[SpaceHierarchyRoomsChunk]) -> Vec<&str> {
        chunks.iter().map(|c| c.summary.room_id.as_str()).collect()
    }

    #[test]
    fn a_just_created_room_without_a_member_count_still_loads() {
        let body = serde_json::json!({
            "rooms": [{
                "room_id": "!new:hs",
                "guest_can_join": false,
                "world_readable": false,
                "join_rule": "invite",
                "children_state": [],
            }],
        })
        .to_string();
        let reply = || http::Response::new(body.as_bytes());
        assert!(get_hierarchy::v1::Response::try_from_http_response_inner(reply()).is_err());
        let HierarchyResponse(page) =
            HierarchyResponse::try_from_http_response_inner(reply()).unwrap();
        assert_eq!(room_ids(&page.rooms), ["!new:hs"]);
        assert_eq!(page.rooms[0].summary.num_joined_members, UInt::from(0u32));
    }

    #[test]
    fn nested_level_keeps_the_space_and_its_children_in_order() {
        let space = RoomId::parse("!sub:hs").unwrap();
        let chunks = vec![
            chunk("!top:hs", &["!shared:hs", "!sub:hs"]),
            chunk("!shared:hs", &[]),
            chunk("!sub:hs", &["!a:hs", "!private:hs", "!shared:hs"]),
            chunk("!a:hs", &["!deeper:hs"]),
        ];
        assert!(!level_is_loaded(&space, &chunks));
        let level = nested_level(&space, chunks).unwrap();
        assert_eq!(room_ids(&level), ["!sub:hs", "!a:hs", "!shared:hs"]);
        assert!(!level_is_loaded(&space, &level));
    }

    #[test]
    fn level_is_loaded_once_every_child_is_there() {
        let space = RoomId::parse("!sub:hs").unwrap();
        let mut chunks = vec![chunk("!sub:hs", &["!a:hs"])];
        assert!(!level_is_loaded(&space, &chunks));
        chunks.push(chunk("!a:hs", &[]));
        assert!(level_is_loaded(&space, &chunks));
        assert!(nested_level(&RoomId::parse("!other:hs").unwrap(), chunks).is_none());
    }
}
