//! End-to-end check of threads: who has read them, reply counts, edits, deletions, and replies
//! that arrive while the app is suspended:
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example threads

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{
    future::Future,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use wizardchat_core::{
    CreateRoomOptions, EntryContent, RoomTimeline, StoreConfig, TimelineEntry, TimelineKind,
    WizardClient,
};

use common::BoxError;

const EXAMPLE: &str = "threads";
const MISSED: usize = 25;

struct Shown {
    timeline: Arc<RoomTimeline>,
    entries: Arc<Mutex<Vec<TimelineEntry>>>,
}

struct Message {
    id: String,
    item_key: String,
    readers: Vec<String>,
    thread: Option<(u32, Option<String>)>,
}

impl Shown {
    async fn open(
        client: &WizardClient,
        room_id: &str,
        root: Option<&str>,
    ) -> Result<Self, BoxError> {
        let kind = root.map_or(TimelineKind::Main, |root| TimelineKind::Thread {
            root_event_id: root.to_owned(),
        });
        let timeline = Arc::new(client.timeline_of(room_id, kind).await?);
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

    fn find(&self, wanted: &str) -> Option<Message> {
        let entries = self.entries.lock().unwrap();
        entries.iter().find_map(|entry| match entry {
            TimelineEntry::Event {
                event_id: Some(id),
                send_state: None,
                item_key,
                content: EntryContent::Text { body, .. },
                read_by,
                thread,
                ..
            } if body == wanted => Some(Message {
                id: id.clone(),
                item_key: item_key.clone(),
                readers: read_by.iter().map(|r| r.user_id.clone()).collect(),
                thread: thread
                    .as_ref()
                    .map(|t| (t.replies, t.latest_summary.clone())),
            }),
            _ => None,
        })
    }

    fn is_read_by(&self, body: &str, user: &str) -> bool {
        self.find(body)
            .is_some_and(|message| message.readers.iter().any(|reader| reader == user))
    }

    fn badge_is(&self, body: &str, replies: u32, latest: &str) -> bool {
        self.find(body).and_then(|message| message.thread)
            == Some((replies, Some(latest.to_owned())))
    }

    async fn send(&self, body: &str) -> Result<Message, BoxError> {
        self.timeline
            .send_message(Default::default(), body, None, None, None, None)
            .await?;
        wait_for(&format!("sent {body:?}"), || async {
            self.find(body).is_some()
        })
        .await?;
        self.find(body).ok_or_else(|| "lost a message".into())
    }
}

async fn wait_for<F: Future<Output = bool>>(
    what: &str,
    done: impl Fn() -> F,
) -> Result<(), BoxError> {
    let started = Instant::now();
    while !done().await {
        if started.elapsed() > Duration::from_secs(20) {
            return Err(format!("timed out waiting for: {what}").into());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    println!("{what} ({} ms)", started.elapsed().as_millis());
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let app_store = StoreConfig {
        process_name: Some("main".into()),
        ..common::store(EXAMPLE, "a")
    };
    let (alice, _, _) = common::register_in(EXAMPLE, "a", app_store).await?;
    let (bob, bob_session, _) = common::register(EXAMPLE, "b").await?;
    let bob_id = &bob_session.user_id;
    alice.start_sync().await?;
    bob.start_sync().await?;
    let room_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Threads test".into(),
            invite: vec![bob_id.clone()],
            ..Default::default()
        })
        .await?;
    tokio::time::sleep(Duration::from_secs(1)).await;
    bob.join(&room_id, &[]).await?;

    let main = Shown::open(&alice, &room_id, None).await?;
    let root = main.send("first").await?;
    let thread = Shown::open(&alice, &room_id, Some(&root.id)).await?;
    thread.send("one").await?;
    let bobs = Shown::open(&bob, &room_id, Some(&root.id)).await?;
    wait_for("the reply reaches Bob", || async {
        bobs.find("one").is_some()
    })
    .await?;
    bobs.send("two").await?;
    thread.send("three").await?;
    wait_for("the badge counts three replies", || async {
        main.badge_is("first", 3, "three")
    })
    .await?;

    let bobs_one = bobs.find("one").ok_or("Bob lost a message")?;
    bobs.timeline
        .toggle_reaction(&bobs_one.item_key, "👍")
        .await?;
    bob.mark_room_as_read(&room_id, false).await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    if !thread.is_read_by("two", bob_id) || thread.is_read_by("three", bob_id) {
        return Err("a reaction or reading the room counted as reading the thread".into());
    }
    println!("a reaction and reading the room don't count as reading the thread");
    bobs.timeline.mark_as_read(false).await?;
    wait_for("reading the thread does", || async {
        thread.is_read_by("three", bob_id)
    })
    .await?;

    let three = thread.find("three").ok_or("lost a message")?;
    thread
        .timeline
        .edit_text(&three.item_key, "three edited", None, None)
        .await?;
    wait_for("the badge follows an edit", || async {
        main.badge_is("first", 3, "three edited")
    })
    .await?;
    let listed = alice.threads(&room_id, false, None).await?.threads;
    if listed.len() != 1 || listed[0].latest_body.as_deref() != Some("three edited") {
        return Err("the thread list shows the text from before the edit".into());
    }
    thread.timeline.redact(&three.item_key, None).await?;
    wait_for("and a deletion", || async {
        main.badge_is("first", 2, "two")
    })
    .await?;
    thread.timeline.mark_as_read(false).await?;

    alice.pause(true).await?;
    let bobs_main = Shown::open(&bob, &room_id, None).await?;
    for number in 0..MISSED {
        bobs.send(&format!("missed {number}")).await?;
    }
    for number in 0..MISSED {
        bobs_main.send(&format!("chat {number}")).await?;
    }
    alice.resume().await?;
    alice.start_sync().await?;
    let last = format!("missed {}", MISSED - 1);
    wait_for("the thread is unread after replies were missed", || async {
        alice
            .thread_unreads(&room_id)
            .await
            .is_ok_and(|unreads| unreads.len() == 1 && unreads[0].unread as usize == MISSED)
    })
    .await?;
    wait_for("the open thread is still complete", || async {
        thread.find("first").is_some()
            && thread.find("one").is_some()
            && (0..MISSED).all(|number| thread.find(&format!("missed {number}")).is_some())
    })
    .await?;
    wait_for("the open room too", || async {
        main.badge_is("first", 2 + MISSED as u32, &last)
            && (0..MISSED).all(|number| main.find(&format!("chat {number}")).is_some())
    })
    .await?;
    thread.timeline.mark_as_read(false).await?;
    wait_for("the thread is read", || async {
        alice
            .thread_unreads(&room_id)
            .await
            .is_ok_and(|unreads| unreads.is_empty())
    })
    .await?;
    println!("all good");
    Ok(())
}
