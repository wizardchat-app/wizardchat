//! End-to-end check that rooms return when only the room store is lost, that encrypted messages
//! stay readable, and that a normal restart or the notification extension don't start over:
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example lost_rooms

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{
    io,
    sync::{Arc, Mutex},
    time::Duration,
};

use futures_channel::oneshot;
use serde_json::json;
use wizardchat_core::{CreateRoomOptions, RoomSummary, Session, StoreConfig, WizardClient};

use common::BoxError;

const EXAMPLE: &str = "lost-rooms";
const TEXT: &str = "still readable";

/// Watches the room list until `done` holds for it
async fn room_list_until(
    client: &WizardClient,
    what: &str,
    done: impl Fn(&[RoomSummary]) -> bool,
) -> Result<Vec<RoomSummary>, BoxError> {
    let (tx, rx) = oneshot::channel();
    let mut tx = Some(tx);
    let mut rooms: Vec<RoomSummary> = Vec::new();
    let watch = client.watch_rooms(500, futures_util::stream::pending(), |diffs| {
        for diff in diffs {
            diff.apply(&mut rooms);
        }
        if done(&rooms) {
            if let Some(tx) = tx.take() {
                let _ = tx.send(rooms.clone());
            }
        }
    });
    tokio::select! {
        rooms = rx => Ok(rooms?),
        _ = watch => Err(format!("room list ended before {what}").into()),
        _ = tokio::time::sleep(Duration::from_secs(20)) => Err(format!("timed out waiting for {what}").into()),
    }
}

/// Counts how often the SDK drops its sync position
#[derive(Clone, Default)]
struct Resets(Arc<Mutex<Vec<u8>>>);

impl io::Write for Resets {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Resets {
    fn take(&self) -> usize {
        let log = std::mem::take(&mut *self.0.lock().unwrap());
        String::from_utf8_lossy(&log)
            .matches("Session expired; resetting `pos`")
            .count()
    }
}

async fn start(session: &Session, store: &StoreConfig) -> Result<WizardClient, BoxError> {
    let client = WizardClient::restore(session.clone(), store.clone()).await?;
    client.start_sync().await?;
    Ok(client)
}

async fn close(client: WizardClient) {
    client.stop_sync().await;
    drop(client);
    tokio::time::sleep(Duration::from_secs(1)).await;
}

fn complete(rooms: &[RoomSummary]) -> bool {
    rooms.len() == 3
        && rooms
            .iter()
            .any(|r| r.last_message.as_ref().is_some_and(|m| m.body == TEXT))
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let resets = Resets::default();
    let writer = resets.clone();
    tracing_subscriber::fmt()
        .with_env_filter("matrix_sdk::sliding_sync=info")
        .with_writer(move || writer.clone())
        .init();

    let store = common::store(EXAMPLE, "me");
    let (me, session, _) = common::register_in(EXAMPLE, "me", store.clone()).await?;
    me.start_sync().await?;
    let mut room = String::new();
    for i in 0..3 {
        room = me
            .create_room_with(CreateRoomOptions {
                name: format!("Room {i}"),
                encrypted: Some(true),
                ..Default::default()
            })
            .await?;
    }
    room_list_until(&me, "the rooms", |rooms| rooms.len() == 3).await?;
    me.send_event(
        &room,
        "m.room.message",
        json!({ "msgtype": "m.text", "body": TEXT }),
    )
    .await?;
    room_list_until(&me, "the message", complete).await?;
    close(me).await;
    resets.take();

    let again = start(&session, &store).await?;
    room_list_until(&again, "the rooms after a restart", complete).await?;
    assert_eq!(resets.take(), 0);
    close(again).await;
    println!("a normal restart continues where it stopped");

    let push = StoreConfig {
        push_room: Some("!unknown:localhost".into()),
        ..store.clone()
    };
    close(start(&session, &push).await?).await;
    assert_eq!(resets.take(), 0);
    println!("a client for a single room leaves the position alone");

    for file in std::fs::read_dir(&store.location)? {
        let file = file?;
        if file
            .file_name()
            .to_string_lossy()
            .starts_with("matrix-sdk-state")
        {
            std::fs::remove_file(file.path())?;
        }
    }
    let lost = start(&session, &store).await?;
    room_list_until(&lost, "the rooms after losing them", complete).await?;
    assert!(resets.take() > 0);
    close(lost).await;
    println!("lost rooms return, with their encrypted messages");

    let healed = start(&session, &store).await?;
    room_list_until(&healed, "the rooms after another restart", complete).await?;
    assert_eq!(resets.take(), 0);
    close(healed).await;
    println!("the next restart is a normal one again");

    println!("All checks passed");
    Ok(())
}
