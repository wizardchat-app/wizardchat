//! End-to-end check of upgrading a space, from the side of the person upgrading (on two devices),
//! members (online and offline), someone invited, someone banned and people without permission.
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example space_upgrade

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use serde_json::{json, Value};
use wizardchat_core::{
    CreateRoomOptions, ListDiff, Session, SpaceNode, SpaceSummary, WizardClient,
};

use common::BoxError;

type Client = Arc<WizardClient>;
type Joined = (Client, Session, common::Account, String);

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

/// The space bar as an app sees it
struct Bar(Arc<Mutex<Vec<SpaceSummary>>>);

impl Bar {
    fn watch(client: &Client) -> Self {
        let spaces = Arc::new(Mutex::new(Vec::new()));
        let (client, shown) = (client.clone(), spaces.clone());
        tokio::spawn(async move {
            client
                .watch_spaces(|diffs| {
                    for diff in diffs {
                        if let ListDiff::Reset { values } = diff {
                            *shown.lock().unwrap() = values;
                        }
                    }
                })
                .await;
        });
        Self(spaces)
    }

    fn get(&self, id: &str) -> Option<SpaceSummary> {
        self.0.lock().unwrap().iter().find(|s| s.id == id).cloned()
    }

    fn ids(&self) -> Vec<String> {
        self.0
            .lock()
            .unwrap()
            .iter()
            .map(|s| s.id.clone())
            .collect()
    }
}

async fn node(client: &Client, id: &str) -> Option<SpaceNode> {
    let graph = client.space_graph().await.ok()?;
    graph.into_iter().find(|n| n.space_id == id)
}

async fn children(client: &Client, id: &str) -> Vec<String> {
    node(client, id)
        .await
        .map(|n| n.children.into_iter().map(|c| c.room_id).collect())
        .unwrap_or_default()
}

async fn is_member(client: &Client, room: &str, user: &str, state: &str) -> bool {
    client
        .members_in_state(room, state)
        .await
        .is_ok_and(|list| list.iter().any(|m| m.user_id == user))
}

async fn account(name: &str) -> Result<Joined, BoxError> {
    let (client, session, account) = common::register("upgrade", name).await?;
    client.start_sync().await?;
    let id = client.user_id().unwrap();
    Ok((Arc::new(client), session, account, id))
}

fn space(name: &str, version: &str) -> CreateRoomOptions {
    CreateRoomOptions {
        name: name.into(),
        is_space: true,
        room_version: Some(version.into()),
        ..Default::default()
    }
}

fn room(name: &str, access: Option<&str>, parent: Option<&str>) -> CreateRoomOptions {
    CreateRoomOptions {
        name: name.into(),
        encrypted: Some(false),
        access: access.map(Into::into),
        parent_space_id: parent.map(Into::into),
        ..Default::default()
    }
}

async fn join_everywhere(client: &Client, rooms: &[&str]) -> Result<(), BoxError> {
    for room in rooms {
        eventually("an invite", async || client.join(room, &[]).await.ok()).await?;
    }
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let started = std::time::Instant::now();
    let step = |what: &str| println!("[{:>3}s] {what}", started.elapsed().as_secs());

    let (owner, member, away, invited, banned, newcomer) = tokio::try_join!(
        account("owner"),
        account("member"),
        account("away"),
        account("invited"),
        account("banned"),
        account("newcomer"),
    )?;
    let (owner, _, owner_account, owner_id) = owner;
    let (member, _, _, member_id) = member;
    let (away, _, _, away_id) = away;
    let (invited, _, _, invited_id) = invited;
    let (banned, _, _, banned_id) = banned;
    let (newcomer, newcomer_session, _, newcomer_id) = newcomer;
    let (tablet, _) = common::sign_in("upgrade", "tablet", &owner_account).await?;
    let tablet = Arc::new(tablet);
    tablet.start_sync().await?;
    step("six accounts and a second device signed in");

    let target = owner.server_capabilities().await?.default_room_version;
    let everyone = [&member_id, &away_id];

    // Top holds the space that gets upgraded, which holds rooms and a space of its own
    let top = owner.create_room_with(space("Top", "11")).await?;
    let old = owner.create_room_with(space("Cooking", "9")).await?;
    let (nested, open, locked) = tokio::try_join!(
        owner.create_room_with(space("Baking", "11")),
        owner.create_room_with(CreateRoomOptions {
            is_public: true,
            ..room("Open", None, None)
        }),
        owner.create_room_with(room("Members only", Some("restricted"), Some(&old))),
    )?;
    for user in everyone {
        tokio::try_join!(owner.invite(&top, user), owner.invite(&old, user))?;
    }
    owner.invite(&old, &invited_id).await?;
    owner.ban(&old, &banned_id, None).await?;
    let both = [top.as_str(), old.as_str()];
    tokio::try_join!(
        join_everywhere(&member, &both),
        join_everywhere(&away, &both)
    )?;

    // Rooms the owner can't change: one they are in, one they aren't
    let foreign = member
        .create_room_with(CreateRoomOptions {
            invite: vec![owner_id.clone()],
            ..room("Foreign", None, None)
        })
        .await?;
    let hidden = member.create_room_with(room("Hidden", None, None)).await?;
    for id in [&foreign, &hidden] {
        member
            .set_join_rule(id, "restricted", std::slice::from_ref(&old))
            .await?;
    }
    owner.join(&foreign, &[]).await?;

    // Added newest first with fake rooms in between, so nothing but the time sorts them
    let mut order = Vec::new();
    for i in 0..6 {
        let fake = format!("!zz{i}{}:localhost", std::process::id());
        owner.add_to_space(&old, &fake, false).await?;
        order.push(fake);
    }
    for child in [&nested, &open, &foreign, &hidden] {
        owner.add_to_space(&old, child, false).await?;
    }
    owner
        .update_space_child(&old, &open, Some(true), Some(Some("a".into())))
        .await?;
    owner.add_to_space(&top, &old, true).await?;
    owner
        .update_space_child(&top, &old, None, Some(Some("k".into())))
        .await?;

    let packs = [
        (
            "im.ponies.room_emotes",
            "herbs",
            json!({ "images": { "basil": { "url": "mxc://localhost/basil" } } }),
        ),
        (
            "moe.crafty.room_soundboard",
            "bells",
            json!({ "sounds": {} , "name": "Bells" }),
        ),
        (
            "in.cinny.room.power_level_tags",
            "",
            json!({ "50": { "name": "Chef" } }),
        ),
    ];
    for (kind, key, content) in &packs {
        owner
            .set_state_event(&old, kind, key, content.clone())
            .await?;
    }
    owner.set_power_level(&old, &member_id, 50).await?;
    owner.set_room_topic(&old, "All about food").await?;
    let alias = format!("wz-upgrade-{}", std::process::id());
    let alias = format!("#{alias}:localhost");
    owner.add_room_alias(&old, &alias).await?;
    owner.set_canonical_alias(&old, Some(&alias), &[]).await?;

    // What each account keeps about the space
    for client in [&owner, &member, &away] {
        client.set_room_nickname(&old, "Souschef").await?;
        client
            .set_account_data(
                "im.ponies.emote_rooms",
                json!({ "rooms": { &old: { "herbs": {} } } }),
            )
            .await?;
        client
            .set_room_account_data(
                &old,
                "org.matrix.msc3230.space_order",
                json!({ "order": "m" }),
            )
            .await?;
        client.create_room_section("Favourites", &old).await?;
    }
    step("spaces, rooms, packs and members set up");

    let before = eventually("the space to sync", async || {
        let links = children(&owner, &old).await;
        (links.len() == 11).then_some(links)
    })
    .await?;
    assert_eq!(before[0], open);
    let top_before = children(&owner, &top).await;
    assert_eq!(top_before, std::slice::from_ref(&old));
    let bars = (Bar::watch(&owner), Bar::watch(&member), Bar::watch(&tablet));
    eventually("the member's spaces", async || {
        (bars.1.ids() == [top.clone()]
            && children(&member, &top).await == top_before
            && children(&member, &old).await == before)
            .then_some(())
    })
    .await?;
    eventually("the second device", async || bars.2.get(&top)).await?;
    away.stop_sync().await;

    // People without permission aren't offered it, and trying changes nothing
    assert_eq!(member.room_version_info(&old).await?.upgrade_to, None);
    assert!(member.upgrade_room(&old).await.is_err());
    assert!(owner.room_settings(&old).await?.tombstone.is_none());
    let version = owner.room_version_info(&old).await?;
    assert_eq!(version.current, "9");
    assert_eq!(version.upgrade_to.as_deref(), Some(target.as_str()));
    step("only the owner is offered the upgrade");

    let levels_before = owner.room_settings(&old).await?.power_levels;
    let result = owner.upgrade_room(&old).await?;
    let new = result.room_id.clone();
    step(&format!("upgraded: {result:?}"));
    assert_eq!(result.unchanged, ["Foreign", "Hidden"]);
    assert_eq!(result.not_invited, 0);
    assert!(!result.settings_missing);

    // The new space
    let settings = owner.room_settings(&new).await?;
    assert_eq!(settings.room_version, target);
    assert!(settings.is_space);
    assert_eq!(settings.name.as_deref(), Some("Cooking"));
    assert_eq!(settings.topic.as_deref(), Some("All about food"));
    assert_eq!(settings.join_rule, "invite");
    assert_eq!(settings.canonical_alias.as_deref(), Some(alias.as_str()));
    assert_eq!(settings.predecessor.as_deref(), Some(old.as_str()));
    assert_eq!(settings.power_levels["users"][&member_id], 50);
    assert_eq!(
        settings.power_levels["events_default"],
        levels_before["events_default"]
    );
    for (kind, key, content) in &packs {
        assert_eq!(
            owner.state_event(&new, kind, key).await?.as_ref(),
            Some(content),
            "{kind}"
        );
    }
    assert!(is_member(&owner, &new, &banned_id, "ban").await);
    for user in [&member_id, &away_id, &invited_id] {
        assert!(is_member(&owner, &new, user, "invite").await);
    }
    assert!(!is_member(&owner, &old, &invited_id, "invite").await);
    step("settings, packs, roles, ban and invites are in the new space");

    // The owner, on both devices
    for (client, bar) in [(&owner, &bars.0), (&tablet, &bars.2)] {
        eventually("the owner's spaces", async || {
            (bar.ids() == [top.clone()]
                && node(client, &old).await.is_none()
                && children(client, &new).await == before
                && children(client, &top).await == [new.clone()])
            .then_some(())
        })
        .await?;
    }
    let link = owner
        .state_event(&top, "m.space.child", &new)
        .await?
        .unwrap();
    assert_eq!(
        (&link["order"], &link["suggested"]),
        (&json!("k"), &json!(true))
    );
    assert!(owner
        .state_event(&top, "m.space.child", &old)
        .await?
        .is_none());
    let link = owner
        .state_event(&new, "m.space.child", &open)
        .await?
        .unwrap();
    assert_eq!(
        (&link["order"], &link["suggested"]),
        (&json!("a"), &json!(true))
    );
    for child in [&nested, &locked] {
        assert!(owner
            .state_event(child, "m.space.parent", &new)
            .await?
            .is_some());
        assert!(owner
            .state_event(child, "m.space.parent", &old)
            .await?
            .is_none());
    }
    assert_eq!(
        owner.room_settings(&locked).await?.join_allowed_spaces,
        std::slice::from_ref(&new)
    );
    step("the owner sees the new space in the same place, rooms in the same order");

    // A member who hasn't joined yet still has everything, with a notice
    eventually("the member's notice", async || {
        let all = member.space_graph().await.ok()?;
        (all.iter().any(|n| n.space_id == old)
            && bars.1.ids() == [top.clone()]
            && children(&member, &top).await == [old.clone()])
        .then_some(())
    })
    .await?;
    assert_eq!(children(&member, &old).await, before);
    let all = Arc::new(Mutex::new(Vec::new()));
    let (watching, seen) = (member.clone(), all.clone());
    tokio::spawn(async move {
        watching
            .watch_all_spaces(|diffs| {
                for diff in diffs {
                    if let ListDiff::Reset { values } = diff {
                        *seen.lock().unwrap() = values;
                    }
                }
            })
            .await;
    });
    eventually("the upgraded space to name its replacement", async || {
        let all = all.lock().unwrap();
        let shown = all.iter().find(|s| s.id == old)?;
        (shown.replaced_by.as_deref() == Some(new.as_str())).then_some(())
    })
    .await?;
    step("a member keeps the old space where it was until they join the new one");

    async fn kept(client: &Client, old: &str, new: &str) -> Result<(), BoxError> {
        eventually("the account data to move", async || {
            let packs = client.account_data("im.ponies.emote_rooms").await.ok()??;
            let sections = client.account_data("im.vector.web.settings").await.ok()??;
            let sections = sections["RoomList.CustomSectionData"].as_object()?.clone();
            let moved = packs["rooms"].get(new).is_some()
                && packs["rooms"].get(old).is_none()
                && sections.values().all(|s: &Value| s["spaceId"] == new);
            moved.then_some(())
        })
        .await?;
        eventually("the nickname", async || {
            (client.room_nickname(new).await.ok()?.as_deref() == Some("Souschef")).then_some(())
        })
        .await
    }
    assert_eq!(member.join_upgraded_room(&old).await?, new);
    eventually("the member's new space", async || {
        (node(&member, &old).await.is_none()
            && children(&member, &new).await == before
            && children(&member, &top).await == [new.clone()])
        .then_some(())
    })
    .await?;
    tokio::try_join!(kept(&owner, &old, &new), kept(&member, &old, &new))?;
    step("after joining, name, sections, favourite packs and order came along");

    // Someone who was offline the whole time
    away.start_sync().await?;
    let away_bar = Bar::watch(&away);
    eventually("the offline member to hear of it", async || {
        let shown = away.space_graph().await.ok()?;
        (shown.iter().any(|n| n.space_id == old) && away_bar.ids() == [top.clone()]).then_some(())
    })
    .await?;
    eventually("the offline member to join", async || {
        away.accept_invite(&new).await.ok()
    })
    .await?;
    eventually("the offline member's spaces", async || {
        (node(&away, &old).await.is_none() && children(&away, &top).await == [new.clone()])
            .then_some(())
    })
    .await?;
    step("a member who was offline can catch up through the normal invite");

    // Invited, banned and new people
    eventually("the moved invite", async || {
        invited.accept_invite(&new).await.ok()
    })
    .await?;
    assert!(banned.join(&new, &[]).await.is_err());
    assert!(newcomer.join(&new, &[]).await.is_err());
    owner.invite(&new, &newcomer_id).await?;
    eventually("the newcomer's invite", async || {
        newcomer.accept_invite(&new).await.ok()
    })
    .await?;
    newcomer.join(&locked, &[]).await?;
    assert!(newcomer.join(&foreign, &[]).await.is_err());
    step("invited and new people get in, banned ones don't; members-only rooms follow");

    // It can't be done twice, and there's nothing left to upgrade
    assert!(owner.upgrade_room(&old).await.is_err());
    assert_eq!(children(&owner, &new).await, before);
    assert_eq!(owner.room_version_info(&new).await?.upgrade_to, None);
    assert_eq!(owner.room_version_info(&old).await?.upgrade_to, None);
    step("a second try is refused and changes nothing");

    // A nested space that another app upgraded without telling the space around it
    let around = newcomer.create_room_with(space("Around", "10")).await?;
    let nested = newcomer.create_room_with(space("Nested", "10")).await?;
    newcomer.add_to_space(&around, &nested, false).await?;
    let _ = common::upgrade_elsewhere(&newcomer_session, &nested, "12");
    let nested_new = eventually("the nested space under its new id", async || {
        let shown = newcomer.space_children(&around).await.ok()?;
        let moved = shown.len() == 1 && shown[0].id != nested && shown[0].joined;
        moved.then(|| shown[0].id.clone())
    })
    .await?;
    newcomer.remove_from_space(&around, &nested_new).await?;
    assert!(newcomer.space_children(&around).await?.is_empty());
    step("a nested space upgraded by another app shows up, and can be removed, as the new one");

    // Editing the place of the space in its parent, and leaving
    owner.remove_from_space(&top, &new).await?;
    eventually("the member's top level", async || {
        (bars.1.ids().len() == 2 && bars.1.get(&new)?.replaces == [old.clone()]).then_some(())
    })
    .await?;
    member.leave(&new).await?;
    eventually("both spaces to be gone", async || {
        (bars.1.ids() == [top.clone()] && node(&member, &old).await.is_none()).then_some(())
    })
    .await?;
    step("leaving the new space doesn't bring the old one back");

    // A public space: nobody is invited, everybody can move over
    let public = newcomer
        .create_room_with(CreateRoomOptions {
            is_public: true,
            ..space("Market", "10")
        })
        .await?;
    member.join(&public, &[]).await?;
    eventually("the public space", async || {
        newcomer
            .can_send_state(&public, "m.room.tombstone")
            .await
            .ok()?
            .then_some(())
    })
    .await?;
    let result = newcomer.upgrade_room(&public).await?;
    assert!(!is_member(&newcomer, &result.room_id, &member_id, "invite").await);
    eventually("the member to move over", async || {
        (member.join_upgraded_room(&public).await.ok()? == result.room_id).then_some(())
    })
    .await?;
    eventually("the member's new public space", async || {
        bars.1.get(&result.room_id)
    })
    .await?;
    assert!(bars.1.get(&public).is_none());
    step("members of a public space move over without an invite");

    println!("all good, took {}s", started.elapsed().as_secs());
    std::process::exit(0);
}
