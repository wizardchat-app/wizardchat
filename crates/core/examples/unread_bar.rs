//! End-to-end check of the "New messages" bar: when a room says it has unread messages, pressing the
//! bar has to lead to the first one. Checked with an app that stayed open, one that was closed
//! meanwhile, one that signed in afterwards and one that opened the rooms while it was offline.
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example unread_bar
//!
//! Names of situations as arguments check only those, `2/5` only the second of five parts (the server
//! limits how many rooms an account may join at once).

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{sync::Mutex, time::Duration};

use futures_util::future::{join_all, try_join_all};
use serde_json::{json, Value};
use wizardchat_core::{
    CreateRoomOptions, Session, TimelineEntry, TimelineKind, UnreadStart, WizardClient,
};

use common::BoxError;

const EXAMPLE: &str = "unread-bar";
const MESSAGE: &str = "m.room.message";
/// More than what is loaded around the read marker
const MANY: usize = 100;

const SITUATIONS: &[&str] = &[
    "few",
    "many",
    "encrypted few",
    "encrypted many",
    "nothing new",
    "only own",
    "many own",
    "marked unread",
    "read message deleted",
    "read message deleted, many",
    "first deleted",
    "many deleted",
    "many deleted, then one",
    "first edited",
    "many edits",
    "reactions",
    "many reactions",
    "many reactions, then one",
    "thread replies",
    "many thread replies",
    "many thread replies, then one",
    "state changes",
    "many state changes",
    "many state changes, then one",
    "ignored",
    "many ignored",
    "many ignored, then one",
    "marker on reaction",
    "marker on reaction, many",
    "marker on edit",
    "marker on edit, many",
    "marker on thread reply",
    "marker on thread reply, many",
    "marker on state",
    "marker on state, many",
    "newly joined",
    "rejoined, history hidden",
    "rejoined, history hidden, many",
    "upgraded",
    "call",
    "call, then one",
    "forum",
    "images",
    "read elsewhere",
];

struct People {
    me: WizardClient,
    session: Session,
    other: WizardClient,
    ignored: WizardClient,
}

struct Situation {
    name: &'static str,
    room: String,
    /// The message the bar has to lead to; without one, there may be no bar
    first: Option<String>,
}

fn text(body: impl Into<String>) -> Value {
    json!({ "msgtype": "m.text", "body": body.into() })
}

async fn say(client: &WizardClient, room: &str, count: usize) -> Result<Vec<String>, BoxError> {
    let mut ids = vec![];
    for n in 0..count {
        ids.push(
            client
                .send_event(room, MESSAGE, text(format!("message {n}")))
                .await?,
        );
    }
    Ok(ids)
}

async fn react(
    client: &WizardClient,
    room: &str,
    to: &str,
    count: usize,
) -> Result<String, BoxError> {
    let mut last = String::new();
    for n in 0..count {
        let content = json!({ "m.relates_to": { "rel_type": "m.annotation", "event_id": to, "key": format!("k{n}") } });
        last = client.send_event(room, "m.reaction", content).await?;
    }
    Ok(last)
}

async fn reply_in_thread(
    client: &WizardClient,
    room: &str,
    root: &str,
    count: usize,
) -> Result<String, BoxError> {
    let mut last = String::new();
    for n in 0..count {
        let mut content = text(format!("reply {n}"));
        content["m.relates_to"] = json!({ "rel_type": "m.thread", "event_id": root });
        last = client.send_event(room, MESSAGE, content).await?;
    }
    Ok(last)
}

async fn edit(
    client: &WizardClient,
    room: &str,
    of: &str,
    count: usize,
) -> Result<String, BoxError> {
    let mut last = String::new();
    for n in 0..count {
        let mut content = text(format!("* edit {n}"));
        content["m.new_content"] = text(format!("edit {n}"));
        content["m.relates_to"] = json!({ "rel_type": "m.replace", "event_id": of });
        last = client.send_event(room, MESSAGE, content).await?;
    }
    Ok(last)
}

async fn change_topic(client: &WizardClient, room: &str, count: usize) -> Result<(), BoxError> {
    for n in 0..count {
        let content = json!({ "topic": format!("topic {n}") });
        client
            .set_state_event(room, "m.room.topic", "", content)
            .await?;
    }
    Ok(())
}

/// Puts the fully-read marker where other apps may put it
fn mark_read_elsewhere(session: &Session, room: &str, event: &str) -> Result<(), BoxError> {
    let room = room.replace('!', "%21").replace(':', "%3A");
    let output = std::process::Command::new("curl")
        .args(["-sSf", "-X", "POST", "-H"])
        .arg(format!("Authorization: Bearer {}", session.access_token))
        .args(["-H", "Content-Type: application/json", "-d"])
        .arg(json!({ "m.fully_read": event, "m.read": event }).to_string())
        .arg(format!(
            "{}/_matrix/client/v3/rooms/{room}/read_markers",
            common::server()
        ))
        .output()?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).into())
    }
}

async fn last_event(client: &WizardClient, room: &str) -> Result<String, BoxError> {
    let timeline = client.timeline(room).await?;
    let rows = rows_of(&timeline, |rows| rows.len() > 5).await;
    rows.iter()
        .rev()
        .find_map(|row| match row {
            TimelineEntry::Event {
                event_id: Some(id), ..
            } => Some(id.clone()),
            _ => None,
        })
        .ok_or_else(|| "no event".into())
}

async fn make_room(people: &People, name: &'static str) -> Result<(String, Vec<String>), BoxError> {
    let encrypted = name.starts_with("encrypted");
    let room = people
        .other
        .create_room_with(CreateRoomOptions {
            name: name.into(),
            is_public: !encrypted,
            encrypted: Some(encrypted),
            is_forum: name == "forum",
            invite: if encrypted {
                vec![people.session.user_id.clone()]
            } else {
                vec![]
            },
            ..Default::default()
        })
        .await?;
    if name.starts_with("rejoined") {
        let hidden = json!({ "history_visibility": "joined" });
        people
            .other
            .set_state_event(&room, "m.room.history_visibility", "", hidden)
            .await?;
    }
    if name.contains("ignored") {
        people.ignored.join(&room, &[]).await?;
    }
    if name == "newly joined" {
        return Ok((room.clone(), say(&people.other, &room, MANY).await?));
    }
    people.me.join(&room, &[]).await?;
    let read = say(&people.other, &room, 30).await?;
    Ok((room, read))
}

async fn read_room(me: &WizardClient, room: &str, last: &str) -> Result<(), BoxError> {
    let timeline = me.timeline(room).await?;
    rows_of(&timeline, |rows| rows.iter().any(|row| row_has(row, last))).await;
    timeline.mark_as_read(false).await?;
    Ok(())
}

/// What happens after the room was read; returns the first unread message
async fn happen(
    people: &People,
    name: &'static str,
    room: &mut String,
    read: &[String],
) -> Result<Option<String>, BoxError> {
    let People {
        me,
        session,
        other,
        ignored,
    } = people;
    let last = read.last().unwrap().clone();
    let (what, then_one) = match name.strip_suffix(", then one") {
        Some(what) => (what, true),
        None => (name, false),
    };
    let count = if what.contains("many") { MANY } else { 3 };
    let mut first = None;
    match what {
        "few" | "many" | "encrypted few" | "encrypted many" | "forum" => {
            first = say(other, room, count).await?.first().cloned();
        }
        "nothing new" => {}
        "only own" | "many own" => {
            say(me, room, count).await?;
        }
        "marked unread" => me.set_marked_unread(room, true).await?,
        "read message deleted" | "read message deleted, many" => {
            other.redact_events(room, &[last], None).await?;
            first = say(other, room, count).await?.first().cloned();
        }
        "first deleted" => {
            let ids = say(other, room, count).await?;
            other.redact_events(room, &ids[..1], None).await?;
            first = Some(ids[1].clone());
        }
        "many deleted" => {
            let ids = say(other, room, count).await?;
            other.redact_events(room, &ids, None).await?;
        }
        "first edited" => {
            let ids = say(other, room, count).await?;
            edit(other, room, &ids[0], 1).await?;
            first = Some(ids[0].clone());
        }
        "many edits" => {
            edit(other, room, &last, count).await?;
        }
        "reactions" | "many reactions" => {
            react(other, room, &last, count).await?;
        }
        "thread replies" | "many thread replies" => {
            reply_in_thread(other, room, &read[0], count).await?;
        }
        "state changes" | "many state changes" => change_topic(other, room, count).await?,
        "ignored" | "many ignored" => {
            say(ignored, room, count).await?;
        }
        "marker on reaction" | "marker on reaction, many" => {
            let marker = react(other, room, &last, 1).await?;
            mark_read_elsewhere(session, room, &marker)?;
            first = say(other, room, count).await?.first().cloned();
        }
        "marker on edit" | "marker on edit, many" => {
            let marker = edit(other, room, &last, 1).await?;
            mark_read_elsewhere(session, room, &marker)?;
            first = say(other, room, count).await?.first().cloned();
        }
        "marker on thread reply" | "marker on thread reply, many" => {
            let marker = reply_in_thread(other, room, &read[0], 1).await?;
            mark_read_elsewhere(session, room, &marker)?;
            first = say(other, room, count).await?.first().cloned();
        }
        "marker on state" | "marker on state, many" => {
            change_topic(other, room, 1).await?;
            tokio::time::sleep(Duration::from_secs(2)).await;
            let marker = last_event(other, room).await?;
            mark_read_elsewhere(session, room, &marker)?;
            first = say(other, room, count).await?.first().cloned();
        }
        // Nothing was read yet, so there's nothing to jump back to
        "newly joined" => {
            me.join(room, &[]).await?;
            say(other, room, count).await?;
        }
        "images" => {
            for n in 0..count {
                let image = json!({ "msgtype": "m.image", "body": format!("{n}.png"), "url": "mxc://localhost/none" });
                let id = other.send_event(room, MESSAGE, image).await?;
                first = first.or(Some(id));
            }
        }
        "read elsewhere" => {
            let ids = say(other, room, count).await?;
            mark_read_elsewhere(session, room, &ids[count - 1])?;
        }
        "rejoined, history hidden" | "rejoined, history hidden, many" => {
            me.leave(room).await?;
            say(other, room, 5).await?;
            me.join(room, &[]).await?;
            first = say(other, room, count).await?.first().cloned();
        }
        "upgraded" => {
            *room = other.upgrade_room(room).await?.room_id;
            tokio::time::sleep(Duration::from_secs(2)).await;
            me.join(room, &[]).await?;
            say(other, room, count).await?;
        }
        "call" => {
            let user = other.user_id().unwrap();
            let key = format!("_{user}_DEVICE_m.call");
            let member = json!({ "application": "m.call", "call_id": "", "scope": "m.room", "device_id": "DEVICE", "expires": 14_400_000,
                "focus_active": { "type": "livekit", "focus_selection": "oldest_membership" }, "foci_preferred": [] });
            let call = "org.matrix.msc3401.call.member";
            other.set_state_event(room, call, &key, member).await?;
            tokio::time::sleep(Duration::from_secs(1)).await;
            let joined = last_event(other, room).await?;
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_millis() as u64;
            let ring = json!({ "m.mentions": { "user_ids": [], "room": true }, "notification_type": "ring", "sender_ts": now, "lifetime": 30_000,
                "m.relates_to": { "rel_type": "m.reference", "event_id": joined } });
            other
                .send_event(room, "org.matrix.msc4075.rtc.notification", ring)
                .await?;
            other.set_state_event(room, call, &key, json!({})).await?;
            first = Some(joined);
        }
        _ => return Err(format!("unknown situation {name}").into()),
    }
    if then_one {
        let one = say(other, room, 1).await?.pop();
        first = first.or(one);
    }
    Ok(first)
}

fn row_has(row: &TimelineEntry, id: &str) -> bool {
    match row {
        TimelineEntry::Event {
            event_id, group, ..
        } => {
            event_id.as_deref() == Some(id)
                || group
                    .as_ref()
                    .is_some_and(|g| g.images.iter().any(|i| i.event_id.as_deref() == Some(id)))
        }
        _ => false,
    }
}

/// The rows once `done` holds for them, or after a while
async fn rows_of(
    timeline: &wizardchat_core::RoomTimeline,
    done: impl Fn(&[TimelineEntry]) -> bool,
) -> Vec<TimelineEntry> {
    let rows = Mutex::new(Vec::new());
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let watch = timeline.watch(|diffs| {
        let mut rows = rows.lock().unwrap();
        for diff in diffs {
            diff.apply(&mut rows);
        }
        if done(&rows) {
            let _ = tx.send(());
        }
    });
    tokio::select! {
        _ = watch => {}
        _ = rx.recv() => {}
        _ = tokio::time::sleep(Duration::from_secs(2)) => {}
    }
    rows.into_inner().unwrap()
}

/// Jumps to a message like from a reply to it or the pinned ones
async fn jumps_to(client: &WizardClient, room: &str, id: &str) -> Result<bool, BoxError> {
    let timeline = client.timeline(room).await?;
    let found = timeline.show_event(id).await?;
    let rows = rows_of(&timeline, |rows| rows.iter().any(|row| row_has(row, id))).await;
    Ok(found && rows.iter().any(|row| row_has(row, id)))
}

/// Opens the room and presses the bar like the apps do
async fn press(
    client: &WizardClient,
    room: &str,
) -> Result<(Option<UnreadStart>, Result<String, String>), BoxError> {
    let timeline = client.timeline_of(room, TimelineKind::Unread).await?;
    let start = timeline.unread_start();
    if start.is_none() {
        return Ok((None, Err("no bar".into())));
    }
    let shown = match timeline.show_unread().await {
        Ok(Some(id)) => {
            let rows = rows_of(&timeline, |rows| rows.iter().any(|row| row_has(row, &id))).await;
            if rows.iter().any(|row| row_has(row, &id)) {
                Ok(id)
            } else {
                Err("the message isn't shown".into())
            }
        }
        Ok(None) => Err("no message found".into()),
        Err(error) => Err(format!("failed: {error}")),
    };
    Ok((start, shown))
}

/// Passes requests on to the server while the returned sender holds `true`
async fn connection() -> Result<(String, tokio::sync::watch::Sender<bool>), BoxError> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}", listener.local_addr()?);
    let server = common::server();
    let server = server.trim_start_matches("http://").to_owned();
    let (online, state) = tokio::sync::watch::channel(true);
    tokio::spawn(async move {
        while let Ok((mut app, _)) = listener.accept().await {
            let (server, mut state) = (server.clone(), state.clone());
            tokio::spawn(async move {
                if !*state.borrow() {
                    return;
                }
                if let Ok(mut server) = tokio::net::TcpStream::connect(server).await {
                    tokio::select! {
                        _ = tokio::io::copy_bidirectional(&mut app, &mut server) => {}
                        _ = state.wait_for(|online| !online) => {}
                    }
                }
            });
        }
    });
    Ok((url, online))
}

async fn check(
    app: &str,
    client: &WizardClient,
    situations: &[Situation],
) -> (Vec<String>, Vec<String>) {
    let mut wrong = vec![];
    let mut lines = vec![format!("\n{app}")];
    for Situation { name, room, first } in situations {
        let (start, shown) = match press(client, room).await {
            Ok(pressed) => pressed,
            Err(error) => (None, Err(format!("couldn't open: {error}"))),
        };
        let bar = match &start {
            Some(start) => format!(
                "bar {}{}{}",
                start.count,
                if start.more { "+" } else { "" },
                if start.event_id.is_none() {
                    ", first unknown"
                } else {
                    ""
                }
            ),
            None => "no bar".into(),
        };
        if let Some(first) = first {
            if !jumps_to(client, room, first).await.unwrap_or(false) {
                lines.push(format!(
                    "  WRONG {name}: jumping to the message itself doesn't show it"
                ));
                wrong.push(format!("{app}: {name}, jumping"));
            }
        }
        let right = match first {
            Some(first) => shown.as_ref() == Ok(first),
            None => start.is_none() && shown == Err("no bar".into()),
        };
        let outcome = match &shown {
            Ok(id) if Some(id) == first.as_ref() => "leads to the first unread message".into(),
            Ok(_) => "leads to another message".into(),
            Err(error) => error.clone(),
        };
        lines.push(format!(
            "  {} {name}: {bar}, {outcome}",
            if right { "ok   " } else { "WRONG" }
        ));
        if !right {
            wrong.push(format!("{app}: {name}"));
        }
    }
    (lines, wrong)
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let wanted: Vec<String> = std::env::args().skip(1).collect();
    let part: Option<(usize, usize)> = wanted.first().and_then(|arg| {
        let (part, of) = arg.split_once('/')?;
        Some((part.parse().ok()?, of.parse().ok()?))
    });
    let names = SITUATIONS
        .iter()
        .enumerate()
        .filter(|(index, name)| match part {
            Some((part, of)) => index % of == part - 1,
            None => wanted.is_empty() || wanted.iter().any(|w| w == *name),
        })
        .map(|(_, name)| name);

    let (me, session, account) = common::register(EXAMPLE, "me").await?;
    let (other, ..) = common::register(EXAMPLE, "other").await?;
    let (ignored, ignored_session, _) = common::register(EXAMPLE, "ignored").await?;
    let (closed, closed_session) = common::sign_in(EXAMPLE, "closed", &account).await?;
    for client in [&me, &other, &ignored, &closed] {
        client.start_sync().await?;
    }
    me.ignore_user(&ignored_session.user_id).await?;
    let people = People {
        me,
        session,
        other,
        ignored,
    };

    let mut rooms = try_join_all(names.map(|name| {
        let people = &people;
        async move { Ok::<_, BoxError>((*name, make_room(people, name).await?)) }
    }))
    .await?;
    tokio::time::sleep(Duration::from_secs(3)).await;
    for (name, (room, read)) in &rooms {
        if *name != "newly joined" {
            read_room(&people.me, room, read.last().unwrap()).await?;
        }
    }
    tokio::time::sleep(Duration::from_secs(5)).await;
    closed.stop_sync().await;
    drop(closed);
    println!("{} rooms read", rooms.len());

    let happened = join_all(rooms.iter_mut().map(|(name, (room, read))| {
        let people = &people;
        async move {
            let first = happen(people, name, room, read)
                .await
                .map_err(|e| format!("{name}: {e}"))?;
            Ok::<_, BoxError>(Situation {
                name,
                room: room.clone(),
                first,
            })
        }
    }))
    .await;
    let situations: Vec<Situation> = happened.into_iter().collect::<Result<_, _>>()?;
    let reopened = WizardClient::restore(closed_session, common::store(EXAMPLE, "closed")).await?;
    let (fresh, _) = common::sign_in(EXAMPLE, "fresh", &account).await?;
    let (signed_in, mut session) = common::sign_in(EXAMPLE, "offline", &account).await?;
    drop(signed_in);
    let (url, online) = connection().await?;
    session.homeserver_url = url;
    let offline = WizardClient::restore(session, common::store(EXAMPLE, "offline")).await?;
    for client in [&reopened, &fresh, &offline] {
        client.start_sync().await?;
    }
    tokio::time::sleep(Duration::from_secs(8)).await;
    online.send(false)?;
    let pressed = join_all(situations.iter().map(|s| press(&offline, &s.room))).await;
    let failed_offline = pressed
        .iter()
        .filter(|pressed| matches!(pressed, Ok((Some(_), Err(_)))))
        .count();
    println!("{failed_offline} rooms couldn't jump while offline");
    online.send(true)?;
    tokio::time::sleep(Duration::from_secs(10)).await;

    let checks = tokio::join!(
        check("app stayed open", &people.me, &situations),
        check("app was closed", &reopened, &situations),
        check("signed in afterwards", &fresh, &situations),
        check("was offline", &offline, &situations),
    );
    let mut wrong = vec![];
    for (lines, found) in [checks.0, checks.1, checks.2, checks.3] {
        println!("{}", lines.join("\n"));
        wrong.extend(found);
    }

    if wrong.is_empty() {
        println!("\nAll checks passed");
        Ok(())
    } else {
        Err(format!("{} wrong:\n{}", wrong.len(), wrong.join("\n")).into())
    }
}
