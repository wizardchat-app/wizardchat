//! End-to-end check that rooms joined and left on another device of the account show up in and
//! vanish from the room list, with the app open and after a restart. Some servers, such as
//! Continuwuity, leave these changes out of the sync:
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example elsewhere

#[path = "common/mod.rs"]
mod common;

use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use wizardchat_core::{RoomSummary, Session, WizardClient};

use common::BoxError;

/// The account's other device: only makes requests, so the app has to learn of it from the server
fn elsewhere(session: &Session, path: &str, body: Value) -> Result<Value, BoxError> {
    let path = path.replace('!', "%21").replace(':', "%3A");
    let output = std::process::Command::new("curl")
        .args(["-sSf", "-X", "POST", "-H"])
        .arg(format!("Authorization: Bearer {}", session.access_token))
        .args(["-H", "Content-Type: application/json", "-d"])
        .arg(body.to_string())
        .arg(format!("{}/_matrix/client/v3/{path}", common::server()))
        .output()?;
    if !output.status.success() {
        return Err(format!("{path}: {}", String::from_utf8_lossy(&output.stderr)).into());
    }
    Ok(serde_json::from_slice(&output.stdout)?)
}

fn create(session: &Session, name: &str) -> Result<String, BoxError> {
    let room = elsewhere(
        session,
        "createRoom",
        json!({ "name": name, "preset": "public_chat" }),
    )?;
    Ok(room["room_id"].as_str().unwrap().to_owned())
}

struct App {
    client: Arc<WizardClient>,
    rooms: Arc<Mutex<Vec<RoomSummary>>>,
    watch: tokio::task::JoinHandle<()>,
}

impl App {
    async fn open(client: WizardClient) -> Result<Self, BoxError> {
        let client = Arc::new(client);
        client.start_sync().await?;
        let rooms = Arc::new(Mutex::new(Vec::new()));
        let (watched, shown) = (client.clone(), rooms.clone());
        let watch = tokio::spawn(async move {
            let _ = watched
                .watch_rooms(500, futures_util::stream::pending(), |diffs| {
                    let mut rooms = shown.lock().unwrap();
                    for diff in diffs {
                        diff.apply(&mut rooms);
                    }
                })
                .await;
        });
        Ok(Self {
            client,
            rooms,
            watch,
        })
    }

    async fn close(self) {
        self.client.stop_sync().await;
        self.watch.abort();
        let _ = self.watch.await;
    }

    async fn expect(
        &self,
        what: &str,
        failed: &mut Vec<String>,
        done: impl Fn(&[RoomSummary]) -> bool,
    ) {
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(40) {
            if done(&self.rooms.lock().unwrap()) {
                println!("ok    {what} ({} ms)", started.elapsed().as_millis());
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        println!("FAIL  {what}");
        failed.push(what.to_owned());
    }
}

fn joined(rooms: &[RoomSummary], id: &str) -> bool {
    rooms
        .iter()
        .any(|r| r.id == id && !r.is_invite && r.name.is_some())
}

fn gone(rooms: &[RoomSummary], id: &str) -> bool {
    rooms.iter().all(|r| r.id != id)
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let (client, session, _) = common::register("elsewhere", "app").await?;
    let (_friend, friend, _) = common::register("elsewhere", "friend").await?;
    let me = client.user_id().unwrap();
    let mut failed = Vec::new();
    let app = App::open(client).await?;

    let own = create(&session, "Own")?;
    app.expect("a new room shows", &mut failed, |r| joined(r, &own))
        .await;
    let theirs = create(&friend, "Theirs")?;
    elsewhere(&session, &format!("join/{theirs}"), json!({}))?;
    app.expect("a joined room shows", &mut failed, |r| joined(r, &theirs))
        .await;
    elsewhere(&session, &format!("rooms/{theirs}/leave"), json!({}))?;
    app.expect("a left room vanishes", &mut failed, |r| gone(r, &theirs))
        .await;
    elsewhere(&session, &format!("join/{theirs}"), json!({}))?;
    app.expect("a rejoined room shows", &mut failed, |r| joined(r, &theirs))
        .await;
    app.client.leave(&theirs).await?;
    app.expect("a room left here vanishes", &mut failed, |r| {
        gone(r, &theirs)
    })
    .await;
    elsewhere(&session, &format!("join/{theirs}"), json!({}))?;
    app.expect(
        "a room left here and rejoined elsewhere shows",
        &mut failed,
        |r| joined(r, &theirs),
    )
    .await;

    let invites = [create(&friend, "Accepted")?, create(&friend, "Declined")?];
    for room in &invites {
        elsewhere(
            &friend,
            &format!("rooms/{room}/invite"),
            json!({ "user_id": me }),
        )?;
    }
    let [accepted, declined] = &invites;
    app.expect("invites show", &mut failed, |rooms| {
        invites
            .iter()
            .all(|id| rooms.iter().any(|r| r.id == *id && r.is_invite))
    })
    .await;
    elsewhere(&session, &format!("join/{accepted}"), json!({}))?;
    app.expect("an accepted invite is a joined room", &mut failed, |r| {
        joined(r, accepted)
    })
    .await;
    elsewhere(&session, &format!("rooms/{declined}/leave"), json!({}))?;
    app.expect("a declined invite vanishes", &mut failed, |r| {
        gone(r, declined)
    })
    .await;

    elsewhere(
        &friend,
        &format!("rooms/{accepted}/kick"),
        json!({ "user_id": me }),
    )?;
    app.expect(
        "a room the user was removed from vanishes",
        &mut failed,
        |r| gone(r, accepted),
    )
    .await;

    app.close().await;
    elsewhere(&session, &format!("rooms/{own}/leave"), json!({}))?;
    elsewhere(&session, &format!("join/{accepted}"), json!({}))?;
    let later = create(&session, "Later")?;
    let client = WizardClient::restore(session.clone(), common::store("elsewhere", "app")).await?;
    let app = App::open(client).await?;
    app.expect("a room left while closed vanishes", &mut failed, |r| {
        gone(r, &own) && joined(r, &later)
    })
    .await;
    app.expect("a room rejoined while closed shows", &mut failed, |r| {
        joined(r, accepted)
    })
    .await;
    app.close().await;

    if failed.is_empty() {
        println!("all good");
        Ok(())
    } else {
        Err(format!("{} of the checks failed", failed.len()).into())
    }
}
