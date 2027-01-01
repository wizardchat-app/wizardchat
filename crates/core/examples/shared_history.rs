//! End-to-end check that new members can read an encrypted room's older messages exactly when the
//! room details say so:
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example shared_history

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use wizardchat_core::{
    CreateRoomOptions, EntryContent, HistoryReaders, RoomTimeline, TimelineEntry, WizardClient,
};

use common::BoxError;

const EXAMPLE: &str = "sharedhistory";
const OLD: &str = "sent before the invite";
const NEW: &str = "sent after joining";

struct Shown {
    timeline: Arc<RoomTimeline>,
    entries: Arc<Mutex<Vec<TimelineEntry>>>,
}

impl Shown {
    async fn open(client: &WizardClient, room_id: &str) -> Result<Self, BoxError> {
        let timeline = Arc::new(client.timeline(room_id).await?);
        let entries = Arc::new(Mutex::new(vec![]));
        let (watched, seen) = (timeline.clone(), entries.clone());
        tokio::spawn(async move {
            watched
                .watch(move |diffs| {
                    let mut entries = seen.lock().unwrap();
                    for diff in diffs {
                        diff.apply(&mut entries);
                    }
                })
                .await
        });
        while !timeline.paginate_back(30).await? {}
        Ok(Self { timeline, entries })
    }

    fn has(&self, wanted: &str) -> bool {
        self.entries.lock().unwrap().iter().any(|entry| {
            matches!(entry, TimelineEntry::Event {
                event_id: Some(_),
                send_state: None,
                content: EntryContent::Text { body, .. },
                ..
            } if body == wanted)
        })
    }
}

async fn wait_for(what: &str, done: impl AsyncFn() -> bool) -> Result<(), BoxError> {
    let started = Instant::now();
    while !done().await {
        if started.elapsed() > Duration::from_secs(20) {
            return Err(format!("timed out waiting for: {what}").into());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let (alice, _, _) = common::register(EXAMPLE, "a").await?;
    let (bob, bob_session, _) = common::register(EXAMPLE, "b").await?;
    alice.start_sync().await?;
    bob.start_sync().await?;
    for client in [&alice, &bob] {
        wait_for("cross-signing", async || {
            client.encryption_status().await.cross_signing_complete
        })
        .await?;
    }

    for (visibility, expected) in [
        ("shared", HistoryReaders::NewMembers),
        ("world_readable", HistoryReaders::Anyone),
        ("invited", HistoryReaders::Members),
        ("joined", HistoryReaders::Members),
    ] {
        let room_id = alice
            .create_room_with(CreateRoomOptions {
                name: format!("History {visibility}"),
                encrypted: Some(true),
                ..Default::default()
            })
            .await?;
        alice.set_history_visibility(&room_id, visibility).await?;
        wait_for("the room details", async || {
            alice
                .room_details(&room_id)
                .await
                .is_ok_and(|details| details.history_readers == expected)
        })
        .await?;
        let alices = Shown::open(&alice, &room_id).await?;
        alices.timeline.send_text(OLD, None).await?;
        wait_for("the old message", async || alices.has(OLD)).await?;

        alice.invite(&room_id, &bob_session.user_id).await?;
        wait_for("the invite", async || {
            bob.accept_invite(&room_id).await.is_ok()
        })
        .await?;
        let bobs = Shown::open(&bob, &room_id).await?;
        alices.timeline.send_text(NEW, None).await?;
        wait_for("the new message", async || bobs.has(NEW)).await?;
        if expected != HistoryReaders::Members {
            wait_for("the old message reaches Bob", async || bobs.has(OLD)).await?;
        } else {
            tokio::time::sleep(Duration::from_secs(5)).await;
            if bobs.has(OLD) {
                return Err("Bob reads what he shouldn't".into());
            }
        }
        println!(
            "{visibility}: {expected:?}, old message readable: {}",
            bobs.has(OLD)
        );
    }
    Ok(())
}
