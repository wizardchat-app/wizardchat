//! End-to-end check of closing the stores while the app is suspended: messages sent right before,
//! an upload that gets interrupted, messages that arrive meanwhile, quick switching and pausing
//! in the middle of a busy sync:
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example pause

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use wizardchat_core::{
    Attachment, CreateRoomOptions, EntryContent, RoomFilter, RoomSummary, StoreConfig,
    TimelineEntry, WizardClient,
};

use common::BoxError;

const EXAMPLE: &str = "pause";

type Entries = Arc<Mutex<Vec<TimelineEntry>>>;

async fn watch(client: Arc<WizardClient>, room_id: &str) -> Result<Entries, BoxError> {
    let entries = Entries::default();
    let timeline = client.timeline(room_id).await?;
    let seen = entries.clone();
    tokio::spawn(async move {
        timeline
            .watch(move |diffs| {
                let mut entries = seen.lock().unwrap();
                for diff in diffs {
                    diff.apply(&mut entries);
                }
            })
            .await
    });
    Ok(entries)
}

fn count(entries: &Entries, wanted: &str) -> usize {
    entries
        .lock()
        .unwrap()
        .iter()
        .filter(|entry| match entry {
            TimelineEntry::Event {
                event_id: Some(_),
                content: EntryContent::Text { body, .. },
                ..
            } => body == wanted,
            TimelineEntry::Event {
                event_id: Some(_),
                content,
                ..
            } => serde_json::to_string(content).is_ok_and(|json| json.contains(wanted)),
            _ => false,
        })
        .count()
}

async fn wait_for(what: &str, done: impl Fn() -> bool) -> Result<(), BoxError> {
    let started = Instant::now();
    while !done() {
        if started.elapsed() > Duration::from_secs(20) {
            return Err(format!("timed out waiting for {what}").into());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    println!("{what} ({} ms)", started.elapsed().as_millis());
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    if std::env::var("RUST_LOG").is_ok() {
        tracing_subscriber::fmt()
            .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
            .init();
    }
    let app_store = StoreConfig {
        process_name: Some("main".into()),
        ..common::store(EXAMPLE, "a")
    };
    let (alice, _, _) = common::register_in(EXAMPLE, "a", app_store).await?;
    let (bob, bob_session, _) = common::register(EXAMPLE, "b").await?;
    let (alice, bob) = (Arc::new(alice), Arc::new(bob));
    alice.start_sync().await?;
    bob.start_sync().await?;
    let room_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Pause test".into(),
            encrypted: Some(true),
            invite: vec![bob_session.user_id.clone()],
            ..Default::default()
        })
        .await?;
    tokio::time::sleep(Duration::from_secs(1)).await;
    bob.join(&room_id, &[]).await?;

    let rooms = Arc::new(Mutex::new(Vec::<RoomSummary>::new()));
    tokio::spawn({
        let (alice, rooms) = (alice.clone(), rooms.clone());
        async move {
            let filters = futures_util::stream::pending::<RoomFilter>();
            let _ = alice
                .watch_rooms(50, filters, move |diffs| {
                    let mut rooms = rooms.lock().unwrap();
                    for diff in diffs {
                        diff.apply(&mut rooms);
                    }
                })
                .await;
        }
    });
    let preview = || {
        let rooms = rooms.lock().unwrap();
        let room = rooms.iter().find(|room| room.id == room_id);
        room.and_then(|room| room.last_message.as_ref().map(|last| last.body.clone()))
    };
    let on_alice = watch(alice.clone(), &room_id).await?;
    let on_bob = watch(bob.clone(), &room_id).await?;
    let from_alice = alice.timeline(&room_id).await?;
    let from_bob = bob.timeline(&room_id).await?;
    from_alice.send_text("hello", None).await?;
    wait_for("the first message arrives", || count(&on_bob, "hello") == 1).await?;

    from_alice.send_text("right before", None).await?;
    let started = Instant::now();
    alice.pause(true).await?;
    println!("paused in {} ms", started.elapsed().as_millis());
    wait_for("a message sent right before pausing arrives", || {
        count(&on_bob, "right before") == 1
    })
    .await?;
    from_bob.send_text("while away", None).await?;
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(count(&on_alice, "while away"), 0);
    assert!(alice.cached_account_data("m.push_rules").await.is_err());

    alice.resume().await?;
    alice.start_sync().await?;
    wait_for("a message sent meanwhile shows after resuming", || {
        count(&on_alice, "while away") == 1
    })
    .await?;
    wait_for("the room list shows it too", || {
        preview().as_deref() == Some("while away")
    })
    .await?;

    from_alice
        .send_attachment(
            Attachment {
                bytes: vec![7; 20 << 20],
                filename: "big.bin".into(),
                mimetype: "application/octet-stream".into(),
                caption: None,
                width: None,
                height: None,
                spoiler: false,
                spoiler_reason: None,
                voice: false,
                duration_ms: None,
                waveform: None,
                thumbnail: None,
                blurhash: None,
                duration_ms_video: None,
                is_animated: false,
                gif_source: None,
                caption_html: None,
                mentions: None,
            },
            None,
        )
        .await?;
    from_alice.send_text("after the file", None).await?;
    alice.pause(false).await?;
    tokio::time::sleep(Duration::from_secs(1)).await;
    println!("arrived while paused: {}", count(&on_bob, "big.bin"));
    alice.resume().await?;
    alice.start_sync().await?;
    wait_for("an interrupted upload finishes after resuming", || {
        count(&on_bob, "big.bin") == 1 && count(&on_bob, "after the file") == 1
    })
    .await?;

    for i in 0..30 {
        from_bob.send_text(&format!("busy {i}"), None).await?;
    }
    for i in 0..15_u64 {
        let late = tokio::spawn({
            let alice = alice.clone();
            async move { alice.pause(i % 3 == 0).await }
        });
        tokio::time::sleep(Duration::from_millis(i * 7)).await;
        alice.resume().await?;
        late.await??;
        alice.resume().await?;
        alice.start_sync().await?;
        tokio::time::sleep(Duration::from_millis(60)).await;
        assert!(alice.cached_account_data("m.push_rules").await.is_ok());
    }
    from_alice.send_text("still here", None).await?;
    wait_for("both sides are complete after quick switching", || {
        (0..30).all(|i| count(&on_alice, &format!("busy {i}")) == 1)
            && count(&on_bob, "still here") == 1
    })
    .await?;
    wait_for("the room list is current", || {
        preview().as_deref() == Some("still here")
    })
    .await?;
    for body in ["right before", "after the file", "big.bin"] {
        assert_eq!(count(&on_bob, body), 1, "{body} arrived once");
    }

    alice.logout().await?;
    bob.logout().await?;
    println!("all good");
    Ok(())
}
