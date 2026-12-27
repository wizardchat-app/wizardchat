use std::{
    cmp::Ordering,
    collections::{HashMap, HashSet},
};

use matrix_sdk::{ruma::RoomId, RoomState};
use serde::Serialize;

use crate::{spaces::child_links, Result, SpaceLink, WizardClient};

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SpaceSections {
    pub space_id: String,
    pub sections: Vec<SpaceSection>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SpaceSection {
    pub space_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub avatar_url: Option<String>,
    pub depth: u32,
    pub room_ids: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ChildKind {
    Space,
    Room,
    Hidden,
}

#[derive(Debug, PartialEq)]
pub(crate) struct Section {
    pub space_id: String,
    pub parent_id: Option<String>,
    pub depth: u32,
    pub room_ids: Vec<String>,
}

const ORDER_MAX_LENGTH: usize = 50;

fn valid_order(order: Option<&str>) -> Option<&str> {
    order.filter(|o| {
        !o.is_empty()
            && o.len() <= ORDER_MAX_LENGTH
            && o.bytes().all(|c| (0x20..=0x7e).contains(&c))
    })
}

fn compare_links(a: &SpaceLink, b: &SpaceLink) -> Ordering {
    match (
        valid_order(a.order.as_deref()),
        valid_order(b.order.as_deref()),
    ) {
        (Some(x), Some(y)) if x != y => x.cmp(y),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        _ => a
            .timestamp
            .cmp(&b.timestamp)
            .then_with(|| a.room_id.cmp(&b.room_id)),
    }
}

struct Subtree {
    rooms: Vec<String>,
    spaces: Vec<(String, Subtree)>,
    active: bool,
}

pub(crate) fn build(
    root: &str,
    links: &HashMap<String, Vec<SpaceLink>>,
    kind: impl Fn(&str) -> ChildKind,
) -> Vec<Section> {
    let is_space = |id: &str| links.contains_key(id) || kind(id) == ChildKind::Space;
    let mut claimed = HashSet::new();
    let mut visited = HashSet::new();

    fn walk(
        node: &str,
        ancestors_joined: bool,
        links: &HashMap<String, Vec<SpaceLink>>,
        is_space: &dyn Fn(&str) -> bool,
        kind: &dyn Fn(&str) -> ChildKind,
        claimed: &mut HashSet<String>,
        visited: &mut HashSet<String>,
    ) -> Subtree {
        visited.insert(node.to_owned());
        let mut children: Vec<&SpaceLink> = links
            .get(node)
            .map(|l| l.iter().filter(|c| c.room_id != node).collect())
            .unwrap_or_default();
        children.sort_by(|a, b| compare_links(a, b));
        let active = ancestors_joined && links.contains_key(node);

        let mut spaces = Vec::new();
        for child in &children {
            let id = child.room_id.as_str();
            if !is_space(id) || visited.contains(id) {
                continue;
            }
            let sub = walk(id, active, links, is_space, kind, claimed, visited);
            if sub.active && (!sub.rooms.is_empty() || !sub.spaces.is_empty()) {
                spaces.push((id.to_owned(), sub));
            }
        }

        let mut rooms = Vec::new();
        if active {
            for child in &children {
                let id = child.room_id.as_str();
                if is_space(id) || kind(id) != ChildKind::Room || claimed.contains(id) {
                    continue;
                }
                claimed.insert(id.to_owned());
                rooms.push(id.to_owned());
            }
        }
        Subtree {
            rooms,
            spaces,
            active,
        }
    }

    fn emit(parent: &str, depth: u32, spaces: Vec<(String, Subtree)>, out: &mut Vec<Section>) {
        for (id, sub) in spaces {
            out.push(Section {
                space_id: id.clone(),
                parent_id: Some(parent.to_owned()),
                depth,
                room_ids: sub.rooms,
            });
            emit(&id, depth + 1, sub.spaces, out);
        }
    }

    let tree = walk(
        root,
        true,
        links,
        &is_space,
        &kind,
        &mut claimed,
        &mut visited,
    );
    let mut out = vec![Section {
        space_id: root.to_owned(),
        parent_id: None,
        depth: 0,
        room_ids: tree.rooms,
    }];
    emit(root, 1, tree.spaces, &mut out);
    out
}

impl WizardClient {
    pub async fn space_sections(&self, space_ids: Vec<String>) -> Result<Vec<SpaceSections>> {
        let mut links = HashMap::new();
        let mut spaces = HashMap::new();
        let (joined, replacements) = self.current_spaces();
        for room in joined {
            let id = room.room_id().to_string();
            let children = replacements.shown_links(child_links(&room).await);
            links.insert(id.clone(), children);
            let avatar_url = crate::rooms::room_avatar(&room).await;
            spaces.insert(id, (room, avatar_url));
        }
        let sdk = self.sdk();
        let kind = |id: &str| {
            let Some(room) = RoomId::parse(id).ok().and_then(|id| sdk.get_room(&id)) else {
                return ChildKind::Hidden;
            };
            if room.is_space() {
                ChildKind::Space
            } else if room.state() == RoomState::Joined
                && !room.is_tombstoned()
                && room.direct_targets().is_empty()
            {
                ChildKind::Room
            } else {
                ChildKind::Hidden
            }
        };
        Ok(space_ids
            .into_iter()
            .map(|space_id| {
                let sections = build(&space_id, &links, kind)
                    .into_iter()
                    .map(|section| {
                        let room = spaces.get(&section.space_id);
                        SpaceSection {
                            name: room
                                .and_then(|(room, _)| crate::rooms::room_name(room))
                                .unwrap_or_else(|| section.space_id.clone()),
                            avatar_url: room.and_then(|(_, avatar_url)| avatar_url.clone()),
                            space_id: section.space_id,
                            parent_id: section.parent_id,
                            depth: section.depth,
                            room_ids: section.room_ids,
                        }
                    })
                    .collect();
                SpaceSections { space_id, sections }
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(id: &str, order: Option<&str>, ts: u64) -> SpaceLink {
        SpaceLink {
            room_id: id.into(),
            order: order.map(Into::into),
            suggested: false,
            timestamp: ts,
            via: vec!["hs".into()],
        }
    }

    fn graph(spaces: &[(&str, Vec<SpaceLink>)]) -> HashMap<String, Vec<SpaceLink>> {
        spaces
            .iter()
            .map(|(id, l)| ((*id).to_owned(), l.clone()))
            .collect()
    }

    fn rooms_only(id: &str) -> ChildKind {
        if id.starts_with('!') {
            ChildKind::Room
        } else {
            ChildKind::Hidden
        }
    }

    fn summary(sections: &[Section]) -> Vec<(String, Option<String>, u32, Vec<String>)> {
        sections
            .iter()
            .map(|s| {
                (
                    s.space_id.clone(),
                    s.parent_id.clone(),
                    s.depth,
                    s.room_ids.clone(),
                )
            })
            .collect()
    }

    fn s(
        id: &str,
        parent: Option<&str>,
        depth: u32,
        rooms: &[&str],
    ) -> (String, Option<String>, u32, Vec<String>) {
        (
            id.into(),
            parent.map(Into::into),
            depth,
            rooms.iter().map(|r| (*r).to_owned()).collect(),
        )
    }

    #[test]
    fn splits_rooms_by_subspace_depth_first() {
        let links = graph(&[
            (
                "root",
                vec![
                    link("!a", None, 1),
                    link("sub1", None, 2),
                    link("sub2", None, 3),
                ],
            ),
            ("sub1", vec![link("!b", None, 1), link("deep", None, 2)]),
            ("deep", vec![link("!c", None, 1)]),
            ("sub2", vec![link("!d", None, 1)]),
        ]);
        assert_eq!(
            summary(&build("root", &links, rooms_only)),
            vec![
                s("root", None, 0, &["!a"]),
                s("sub1", Some("root"), 1, &["!b"]),
                s("deep", Some("sub1"), 2, &["!c"]),
                s("sub2", Some("root"), 1, &["!d"]),
            ]
        );
    }

    #[test]
    fn orders_by_valid_order_then_timestamp_then_id() {
        let links = graph(&[(
            "root",
            vec![
                link("!late", None, 5),
                link("!b", Some("b"), 9),
                link("!a", Some("a"), 9),
                link("!bad", Some("\u{7f}"), 1),
                link("!z", None, 2),
                link("!y", None, 2),
            ],
        )]);
        assert_eq!(
            build("root", &links, rooms_only)[0].room_ids,
            vec!["!a", "!b", "!bad", "!y", "!z", "!late"]
        );
    }

    #[test]
    fn shared_room_shows_once_in_the_subspace() {
        let links = graph(&[
            (
                "root",
                vec![
                    link("!shared", None, 1),
                    link("sub1", None, 2),
                    link("sub2", None, 3),
                ],
            ),
            ("sub1", vec![link("!shared", None, 1)]),
            (
                "sub2",
                vec![link("!shared", None, 1), link("!own", None, 2)],
            ),
        ]);
        assert_eq!(
            summary(&build("root", &links, rooms_only)),
            vec![
                s("root", None, 0, &[]),
                s("sub1", Some("root"), 1, &["!shared"]),
                s("sub2", Some("root"), 1, &["!own"]),
            ]
        );
    }

    #[test]
    fn hides_empty_and_unjoined_subspaces() {
        let links = graph(&[
            (
                "root",
                vec![
                    link("!a", None, 1),
                    link("empty", None, 2),
                    link("left", None, 3),
                    link("outer", None, 4),
                ],
            ),
            ("empty", vec![link("!gone", None, 1)]),
            ("outer", vec![link("inner", None, 1)]),
            ("inner", vec![link("!b", None, 1)]),
        ]);
        let kind = |id: &str| match id {
            "left" => ChildKind::Space,
            "!gone" => ChildKind::Hidden,
            _ => rooms_only(id),
        };
        assert_eq!(
            summary(&build("root", &links, kind)),
            vec![
                s("root", None, 0, &["!a"]),
                s("outer", Some("root"), 1, &[]),
                s("inner", Some("outer"), 2, &["!b"]),
            ]
        );
    }

    #[test]
    fn joined_subspace_under_an_unjoined_one_stays_hidden() {
        let links = graph(&[
            ("root", vec![link("!a", None, 1)]),
            ("orphan", vec![link("!b", None, 1)]),
        ]);
        let mut with_left = links.clone();
        with_left
            .get_mut("root")
            .unwrap()
            .push(link("left", None, 2));
        let kind = |id: &str| {
            if id == "left" {
                ChildKind::Space
            } else {
                rooms_only(id)
            }
        };
        assert_eq!(
            summary(&build("root", &with_left, kind)),
            vec![s("root", None, 0, &["!a"])]
        );
    }

    #[test]
    fn skips_dms_invites_and_upgraded_rooms() {
        let links = graph(&[(
            "root",
            vec![
                link("!a", None, 1),
                link("!dm", None, 2),
                link("!old", None, 3),
            ],
        )]);
        let kind = |id: &str| {
            if id == "!a" {
                ChildKind::Room
            } else {
                ChildKind::Hidden
            }
        };
        assert_eq!(build("root", &links, kind)[0].room_ids, vec!["!a"]);
    }

    #[test]
    fn survives_loops() {
        let links = graph(&[
            ("root", vec![link("sub", None, 1)]),
            (
                "sub",
                vec![
                    link("root", None, 1),
                    link("sub", None, 2),
                    link("!a", None, 3),
                ],
            ),
        ]);
        assert_eq!(
            summary(&build("root", &links, rooms_only)),
            vec![s("root", None, 0, &[]), s("sub", Some("root"), 1, &["!a"])]
        );
    }

    #[test]
    fn unjoined_root_is_empty() {
        let links = graph(&[("other", vec![link("!a", None, 1)])]);
        assert_eq!(
            summary(&build("root", &links, rooms_only)),
            vec![s("root", None, 0, &[])]
        );
    }
}
