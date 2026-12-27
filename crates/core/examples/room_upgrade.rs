//! End-to-end check of upgrading a room, from the side of the person upgrading, a member who uses
//! the notice in the old room, one who accepts the invite, someone invited and someone banned.
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example room_upgrade

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use serde_json::{json, Value};
use wizardchat_core::{CreateRoomOptions, NotificationMode, RoomSummary, WizardClient};

use common::BoxError;

type Client = Arc<WizardClient>;

async fn eventually<T>(
    what: &str,
    mut check: impl AsyncFnMut() -> Option<T>,
) -> Result<T, BoxError> {
    for _ in 0..100 {
        if let Some(value) = check().await {
            return Ok(value);
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Err(format!("timed out waiting for {what}").into())
}

/// The room list as an app sees it
struct Rooms(Arc<Mutex<Vec<RoomSummary>>>);

impl Rooms {
    fn watch(client: &Client) -> Self {
        let rooms = Arc::new(Mutex::new(Vec::new()));
        let (client, shown) = (client.clone(), rooms.clone());
        tokio::spawn(async move {
            let _ = client
                .watch_rooms(100, futures_util::stream::pending(), |diffs| {
                    let mut rooms = shown.lock().unwrap();
                    for diff in diffs {
                        diff.apply(&mut rooms);
                    }
                })
                .await;
        });
        Self(rooms)
    }

    fn get(&self, id: &str) -> Option<RoomSummary> {
        self.0.lock().unwrap().iter().find(|r| r.id == id).cloned()
    }
}

async fn account(name: &str) -> Result<(Client, String), BoxError> {
    let (client, _, _) = common::register("roomupgrade", name).await?;
    client.start_sync().await?;
    let id = client.user_id().unwrap();
    Ok((Arc::new(client), id))
}

fn options(name: &str, version: &str) -> CreateRoomOptions {
    CreateRoomOptions {
        name: name.into(),
        room_version: Some(version.into()),
        ..Default::default()
    }
}

async fn children(client: &Client, space: &str) -> Vec<(String, bool)> {
    let graph = client.space_graph().await.unwrap_or_default();
    graph
        .into_iter()
        .filter(|node| node.space_id == space)
        .flat_map(|node| node.children)
        .map(|link| (link.room_id, link.suggested))
        .collect()
}

async fn is_member(client: &Client, room: &str, user: &str, state: &str) -> bool {
    client
        .members_in_state(room, state)
        .await
        .is_ok_and(|list| list.iter().any(|m| m.user_id == user))
}

async fn nickname(client: &Client, room: &str, user: &str) -> Option<String> {
    let member = client.state_event(room, "m.room.member", user).await.ok()?;
    Some(member?.get("displayname")?.as_str()?.to_owned())
}

/// What an account keeps about a room
async fn set_up(client: &Client, room: &str, other: &str) -> Result<(), BoxError> {
    client.set_room_nickname(room, "Chef").await?;
    client.set_favourite(room, true).await?;
    client
        .set_room_notification_mode(room, Some(NotificationMode::Mentions))
        .await?;
    client
        .set_home_order(vec![other.to_owned(), room.to_owned()])
        .await?;
    client
        .set_account_data(
            "im.ponies.emote_rooms",
            json!({ "rooms": { room: { "herbs": {} } } }),
        )
        .await?;
    Ok(())
}

async fn followed(
    client: &Client,
    rooms: &Rooms,
    old: &str,
    new: &str,
    other: &str,
) -> Result<(), BoxError> {
    let user = client.user_id().unwrap();
    assert_eq!(nickname(client, new, &user).await.as_deref(), Some("Chef"));
    let order = client.account_data("org.wizardchat.home_order").await?;
    assert_eq!(order.unwrap()["rooms"], json!([other, new]));
    let packs = client.account_data("im.ponies.emote_rooms").await?;
    assert_eq!(packs.unwrap(), json!({ "rooms": { new: { "herbs": {} } } }));
    eventually("the room to take the old one's place", async || {
        let room = rooms.get(new)?;
        (room.is_favourite
            && !room.is_invite
            && room.notification_mode == Some(NotificationMode::Mentions)
            && rooms.get(old).is_none())
        .then_some(())
    })
    .await
    .map_err(|error| {
        format!(
            "{error}: {:?}, old {:?}",
            rooms.get(new),
            rooms.get(old).is_some()
        )
    })?;
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let started = std::time::Instant::now();
    let step = |what: &str| println!("[{:>3}s] {what}", started.elapsed().as_secs());

    let (owner, member, accepting, invited, banned) = tokio::try_join!(
        account("owner"),
        account("member"),
        account("accepting"),
        account("invited"),
        account("banned"),
    )?;
    let (owner, owner_id) = owner;
    let (member, member_id) = member;
    let (accepting, accepting_id) = accepting;
    let (invited, invited_id) = invited;
    let (_banned, banned_id) = banned;
    step("five accounts signed in");

    let space = |name: &str| CreateRoomOptions {
        is_space: true,
        ..options(name, "11")
    };
    let top = owner.create_room_with(space("Top")).await?;
    let foreign = member.create_room_with(space("Foreign")).await?;
    let first = owner.create_room_with(options("First", "11")).await?;
    let old = owner
        .create_room_with(CreateRoomOptions {
            topic: Some("All about food".into()),
            access: Some("restricted".into()),
            parent_space_id: Some(top.clone()),
            ..options("Kitchen", "10")
        })
        .await?;
    let voice = owner
        .create_room_with(CreateRoomOptions {
            is_voice: true,
            ..options("Voice", "11")
        })
        .await?;
    for (room, order) in [(&voice, "c"), (&old, "b"), (&first, "a")] {
        owner.add_to_space(&top, room, false).await?;
        owner
            .update_space_child(&top, room, Some(*room == old), Some(Some(order.into())))
            .await?;
    }
    for user in [&member_id, &accepting_id] {
        owner.invite(&old, user).await?;
    }
    member.invite(&foreign, &owner_id).await?;
    owner.invite(&old, &invited_id).await?;
    owner.ban(&old, &banned_id, None).await?;
    for (client, room) in [(&member, &old), (&accepting, &old), (&owner, &foreign)] {
        eventually("an invite", async || client.join(room, &[]).await.ok()).await?;
    }
    member.add_to_space(&foreign, &old, false).await?;

    let extras = [
        (
            "im.ponies.room_emotes",
            "herbs",
            json!({ "images": { "basil": { "url": "mxc://localhost/basil" } } }),
        ),
        (
            "in.cinny.room.power_level_tags",
            "",
            json!({ "50": { "name": "Chef" } }),
        ),
        (
            "im.vector.modular.widgets",
            "notes",
            json!({ "type": "m.custom", "url": "https://example.org", "name": "Notes" }),
        ),
    ];
    for (kind, key, content) in &extras {
        owner
            .set_state_event(&old, kind, key, content.clone())
            .await?;
    }
    owner.set_power_level(&old, &member_id, 50).await?;
    for client in [&owner, &member, &accepting] {
        set_up(client, &old, &first).await?;
    }
    owner
        .set_account_data("m.direct", json!({ &member_id: [&old] }))
        .await?;
    eventually("the spaces to sync", async || {
        let mine = children(&owner, &top).await;
        let theirs = children(&owner, &foreign).await;
        (mine
            == [
                (first.clone(), false),
                (old.clone(), true),
                (voice.clone(), false),
            ]
            && theirs.len() == 1)
            .then_some(())
    })
    .await?;
    step("rooms, spaces and members set up");

    let lists = (
        Rooms::watch(&owner),
        Rooms::watch(&member),
        Rooms::watch(&accepting),
    );
    eventually("the room lists", async || {
        let known = |rooms: &Rooms| rooms.get(&old).is_some_and(|r| r.is_favourite);
        (known(&lists.0) && known(&lists.1) && known(&lists.2)).then_some(())
    })
    .await?;

    assert_eq!(member.room_version_info(&old).await?.upgrade_to, None);
    assert!(owner.room_version_info(&old).await?.upgrade_to.is_some());
    assert!(member.upgrade_room(&old).await.is_err());
    assert!(owner.room_settings(&old).await?.tombstone.is_none());
    step("a member can't upgrade it, and trying changes nothing");

    let before = owner.room_settings(&old).await?;
    let result = owner.upgrade_room(&old).await?;
    let new = result.room_id.clone();
    step(&format!("upgraded: {result:?}"));
    assert_eq!(result.unchanged, ["Foreign"]);
    assert_eq!(result.not_invited, 0);
    assert!(!result.settings_missing);

    let after = owner.room_settings(&new).await?;
    let target = owner.server_capabilities().await?.default_room_version;
    assert_eq!(after.room_version, target);
    assert!(!after.is_space);
    assert_eq!(after.name.as_deref(), Some("Kitchen"));
    assert_eq!(after.topic, before.topic);
    assert_eq!(after.join_rule, "restricted");
    assert_eq!(after.join_allowed_spaces, std::slice::from_ref(&top));
    assert_eq!(after.predecessor.as_deref(), Some(old.as_str()));
    assert_eq!(after.power_levels["users"][&member_id], 50);
    for kind in ["m.room.encryption", "m.room.history_visibility"] {
        let was = owner.state_event(&old, kind, "").await?;
        assert!(was.is_some());
        assert_eq!(owner.state_event(&new, kind, "").await?, was, "{kind}");
    }
    assert!(owner
        .state_event(&new, "m.space.parent", &top)
        .await?
        .is_some_and(|link: Value| link["via"].is_array()));
    for (kind, key, content) in &extras {
        let copied = owner.state_event(&new, kind, key).await?;
        assert_eq!(copied.as_ref(), Some(content), "{kind}");
    }
    assert!(is_member(&owner, &new, &banned_id, "ban").await);
    for user in [&member_id, &accepting_id, &invited_id] {
        assert!(is_member(&owner, &new, user, "invite").await);
    }
    assert!(!is_member(&owner, &old, &invited_id, "invite").await);
    step("settings, encryption, packs, roles, widgets, ban and invites are in the new room");

    let expected = [
        (first.clone(), false),
        (new.clone(), true),
        (voice.clone(), false),
    ];
    eventually("the new room in the space", async || {
        (children(&owner, &top).await == expected).then_some(())
    })
    .await?;
    followed(&owner, &lists.0, &old, &new, &first).await?;
    let direct = owner.account_data("m.direct").await?.unwrap();
    assert!(direct[&member_id].as_array().unwrap().contains(&json!(new)));
    step("the owner has it in the same place, with their own settings");

    assert_eq!(nickname(&member, &old, &member_id).await.unwrap(), "Chef");
    assert_eq!(member.join_upgraded_room(&old).await?, new);
    followed(&member, &lists.1, &old, &new, &first).await?;
    eventually("the invite to arrive", async || {
        lists.2.get(&new)?.is_invite.then_some(())
    })
    .await?;
    accepting.join(&new, &[]).await?;
    followed(&accepting, &lists.2, &old, &new, &first).await?;
    step("members' own settings follow through the notice and through the invite");

    eventually("the pending invite", async || {
        invited.join(&new, &[]).await.ok()
    })
    .await?;
    assert_eq!(owner.room_version_info(&old).await?.upgrade_to, None);
    assert_eq!(owner.room_version_info(&new).await?.upgrade_to, None);
    assert!(owner.upgrade_room(&old).await.is_err());
    assert_eq!(children(&owner, &top).await, expected);
    step("the pending invite works, and a second upgrade is refused");

    let result = owner.upgrade_room(&voice).await?;
    eventually("the voice room", async || {
        lists.0.get(&result.room_id)?.is_voice.then_some(())
    })
    .await?;
    assert!(result.unchanged.is_empty());
    step("a voice room stays one");

    let public = member
        .create_room_with(CreateRoomOptions {
            is_public: true,
            ..options("Market", "11")
        })
        .await?;
    accepting.join(&public, &[]).await?;
    let result = member.upgrade_room(&public).await?;
    assert!(!is_member(&member, &result.room_id, &accepting_id, "invite").await);
    eventually("the member to move over", async || {
        (accepting.join_upgraded_room(&public).await.ok()? == result.room_id).then_some(())
    })
    .await?;
    step("members of a public room move over without an invite");

    println!("all good, took {}s", started.elapsed().as_secs());
    std::process::exit(0);
}
