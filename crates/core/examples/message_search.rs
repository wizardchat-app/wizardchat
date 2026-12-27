//! End-to-end check of message search in an encrypted room: parts of words, deletions,
//! messages missed while offline and older messages on a new device.

mod common;

use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use common::BoxError;
use wizardchat_core::{CreateRoomOptions, SearchHit, TimelineKind, WizardClient};

const EXAMPLE: &str = "messagesearch";

async fn search(
    client: &WizardClient,
    term: &str,
    room: Option<&str>,
) -> Result<Vec<SearchHit>, BoxError> {
    let last = Mutex::new(None);
    client
        .watch_message_search(term, room, |found| *last.lock().unwrap() = Some(found))
        .await?;
    let last = last.into_inner()?.ok_or("no results reported")?;
    if last.searching {
        return Err("the search never finished".into());
    }
    Ok(last.hits)
}

async fn expect(
    what: &str,
    client: &WizardClient,
    term: &str,
    count: usize,
) -> Result<Vec<SearchHit>, BoxError> {
    let started = Instant::now();
    loop {
        let hits = search(client, term, None).await?;
        if hits.len() == count {
            println!("{what} ({} ms)", started.elapsed().as_millis());
            return Ok(hits);
        }
        if started.elapsed() > Duration::from_secs(45) {
            return Err(format!("{what}: {} hits for {term:?}, not {count}", hits.len()).into());
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    if std::env::var("RUST_LOG").is_ok() {
        tracing_subscriber::fmt()
            .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
            .init();
    }
    let (alice, _, account) = common::register(EXAMPLE, "a").await?;
    let (bob, bob_session, _) = common::register(EXAMPLE, "b").await?;
    let (alice, bob) = (Arc::new(alice), Arc::new(bob));
    alice.start_sync().await?;
    bob.start_sync().await?;
    let key = match alice.encryption_status().await.recovery.as_str() {
        "enabled" => alice.reset_recovery_key().await?,
        _ => alice.enable_recovery().await?,
    };
    let room_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Search test".into(),
            encrypted: Some(true),
            invite: vec![bob_session.user_id.clone()],
            ..Default::default()
        })
        .await?;
    tokio::time::sleep(Duration::from_secs(1)).await;
    bob.join(&room_id, &[]).await?;
    let timeline = alice.timeline(&room_id).await?;
    timeline.send_text("hello before", None).await?;
    expect("Bob finds a new message", &bob, "HELLO", 1).await?;

    bob.stop_sync().await;
    timeline.send_text("Stau auf der Autobahn", None).await?;
    timeline.send_text("Zug nach Köln", None).await?;
    timeline.send_text("a secret to delete", None).await?;
    for n in 0..260 {
        timeline.send_text(&format!("filler {n}"), None).await?;
    }
    expect("Alice finds the last message", &alice, "filler 259", 1).await?;
    expect("Alice finds every filler, up to 50", &alice, "filler", 50).await?;
    expect("finds part of a word", &alice, "bahn", 1).await?;
    expect("finds all words in any order", &alice, "bahn stau", 1).await?;
    expect("needs every word", &alice, "bahn zug", 0).await?;
    expect("ignores accents", &alice, "koln", 1).await?;
    let hits = search(&alice, "filler", Some(&room_id)).await?;
    if hits.len() != 50 || hits[0].body != "filler 259" {
        return Err(format!(
            "the newest messages should come first, not {:?}",
            hits[0].body
        )
        .into());
    }
    let secret = expect("finds what will be deleted", &alice, "secret", 1).await?;
    alice
        .redact_events(&room_id, &[secret[0].event_id.clone()], None)
        .await?;
    expect("a deleted message is gone", &alice, "secret", 0).await?;

    bob.start_sync().await?;
    expect("Bob gets the latest messages", &bob, "filler 259", 1).await?;
    println!(
        "  before loading older ones: {} hits for bahn",
        search(&bob, "bahn", None).await?.len()
    );

    let started = Instant::now();
    let (early, late) = tokio::join!(
        async {
            let (device, _) = common::sign_in(EXAMPLE, "early", &account).await?;
            device.start_sync().await?;
            tokio::time::sleep(Duration::from_secs(3)).await;
            device.recover(&key).await?;
            expect("a new device finds old messages", &device, "autobahn", 1).await?;
            expect("but not deleted ones", &device, "secret", 0).await?;
            Ok::<_, BoxError>(())
        },
        async {
            let (device, _) = common::sign_in(EXAMPLE, "late", &account).await?;
            device.start_sync().await?;
            tokio::time::sleep(Duration::from_secs(25)).await;
            device.recover(&key).await?;
            expect(
                "a device unlocked later finds them too",
                &device,
                "autobahn",
                1,
            )
            .await?;
            let timeline = device.timeline_of(&room_id, TimelineKind::Unread).await?;
            let id = search(&device, "autobahn", None).await?[0].event_id.clone();
            if !timeline.show_event(&id).await? {
                return Err("the chat doesn't open at an old message".into());
            }
            println!("the chat opens at an old message");
            Ok::<_, BoxError>(())
        }
    );
    expect("Bob finds what he missed", &bob, "bahn", 1).await?;
    expect("Bob doesn't find the deleted one", &bob, "secret", 0).await?;
    early?;
    late?;

    bob.stop_sync().await;
    timeline.send_text("Nachtzug verpasst", None).await?;
    for n in 0..90 {
        timeline.send_text(&format!("more {n}"), None).await?;
    }
    bob.start_sync().await?;
    expect("Bob is back online", &bob, "more 89", 1).await?;
    println!(
        "  before filling the gap: {} hits for nachtzug",
        search(&bob, "nachtzug", None).await?.len()
    );
    expect(
        "Bob finds what he missed the second time",
        &bob,
        "nachtzug",
        1,
    )
    .await?;
    println!("all done ({} s for loading)", started.elapsed().as_secs());
    Ok(())
}
