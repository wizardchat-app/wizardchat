//! End-to-end check of sending galleries (MSC4274) through the send queue and from files uploaded
//! ahead, in plain and encrypted rooms, with two accounts.
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example gallery

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use wizardchat_core::{
    Attachment, CreateRoomOptions, EntryContent, GalleryCaption, ListDiff, MentionsInput,
    MessageKind, RoomTimeline, TimelineEntry, UploadedAttachment, WizardClient,
};

use common::BoxError;

type Entries = Arc<Mutex<Vec<TimelineEntry>>>;

async fn eventually<T>(
    what: &str,
    mut check: impl AsyncFnMut() -> Option<T>,
) -> Result<T, BoxError> {
    for _ in 0..60 {
        if let Some(value) = check().await {
            return Ok(value);
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    Err(format!("timed out waiting for {what}").into())
}

async fn watch(
    client: &WizardClient,
    room: &str,
) -> Result<(Arc<RoomTimeline>, Entries), BoxError> {
    let timeline = Arc::new(client.timeline(room).await?);
    let entries: Entries = Arc::default();
    let (watched, shown) = (timeline.clone(), entries.clone());
    tokio::spawn(async move {
        watched
            .watch(|diffs: Vec<ListDiff<TimelineEntry>>| {
                let mut list = shown.lock().unwrap();
                for diff in diffs {
                    diff.apply(&mut list);
                }
            })
            .await
    });
    Ok((timeline, entries))
}

async fn received(entries: &Entries, caption: &str) -> Result<TimelineEntry, BoxError> {
    eventually(caption, async || {
        entries
            .lock()
            .unwrap()
            .iter()
            .find(|e| {
                matches!(e, TimelineEntry::Event {
                    content: EntryContent::Gallery { body, .. },
                    event_id: Some(_),
                    ..
                } if body == caption)
            })
            .cloned()
    })
    .await
}

fn check(entry: &TimelineEntry, mentioned: &str, reply: &str) -> Result<(), BoxError> {
    let TimelineEntry::Event {
        content: EntryContent::Gallery { items, html, .. },
        mentions,
        in_reply_to,
        ..
    } = entry
    else {
        return Err("not a gallery".into());
    };
    let spoilers: Vec<_> = items.iter().map(|i| i.media.spoiler).collect();
    assert_eq!(spoilers, [false, true, false]);
    assert_eq!(items[1].media.spoiler_reason.as_deref(), Some("plot"));
    assert_eq!(items[0].media.width, Some(4));
    assert_eq!(items[2].media.duration_ms, Some(1500));
    assert!(html.as_deref().is_some_and(|h| h.contains("<strong>")));
    assert!(mentions
        .as_ref()
        .is_some_and(|m| m.user_ids.iter().any(|id| id == mentioned)));
    assert!(format!("{in_reply_to:?}").contains(reply));
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let me = common::register("gallery", "me").await?.0;
    let other = common::register("gallery", "other").await?.0;
    me.start_sync().await?;
    other.start_sync().await?;
    let other_id = other.user_id().unwrap();
    let mentions = || {
        Some(MentionsInput {
            user_ids: vec![other_id.clone()],
            room: false,
        })
    };

    for encrypted in [false, true] {
        let room = me
            .create_room_with(CreateRoomOptions {
                name: "Gallery".into(),
                encrypted: Some(encrypted),
                invite: vec![other_id.clone()],
                ..Default::default()
            })
            .await?;
        eventually("the invite", async || other.accept_invite(&room).await.ok()).await?;
        let (mine, entries) = watch(&me, &room).await?;
        let (_theirs, their_entries) = watch(&other, &room).await?;
        mine.send_message(MessageKind::Text, "hello", None, None, None, None)
            .await?;
        let hello = eventually("the first message", async || {
            entries.lock().unwrap().iter().find_map(|e| match e {
                TimelineEntry::Event {
                    content: EntryContent::Text { .. },
                    event_id: Some(id),
                    ..
                } => Some(id.clone()),
                _ => None,
            })
        })
        .await?;

        let files = [
            ("a.png", "image/png"),
            ("b.png", "image/png"),
            ("c.mp4", "video/mp4"),
        ];
        let items = files
            .iter()
            .enumerate()
            .map(|(i, (name, mimetype))| Attachment {
                bytes: vec![i as u8; 64],
                filename: (*name).into(),
                mimetype: (*mimetype).into(),
                width: Some(4),
                height: Some(4),
                spoiler: i == 1,
                spoiler_reason: (i == 1).then(|| "plot".into()),
                duration_ms_video: Some(1500),
                thumbnail: (i == 0).then(|| (vec![9; 32], "image/jpeg".into(), 2, 2)),
                ..Default::default()
            })
            .collect();
        mine.send_gallery(
            items,
            GalleryCaption {
                text: Some("queued **trip**".into()),
                html: None,
                mentions: mentions(),
            },
            Some(&hello),
        )
        .await?;
        let entry = received(&their_entries, "queued **trip**").await?;
        check(&entry, &other_id, &hello)?;
        let TimelineEntry::Event {
            content: EntryContent::Gallery { items, .. },
            ..
        } = &entry
        else {
            unreachable!()
        };
        for (i, item) in items.iter().enumerate() {
            let bytes = other.media(item.media.source.clone(), None).await?;
            assert_eq!(bytes, vec![i as u8; 64]);
        }
        println!("queued gallery arrives whole (encrypted: {encrypted})");

        let mut uploaded = Vec::new();
        for (i, (name, mimetype)) in files.iter().enumerate() {
            uploaded.push(UploadedAttachment {
                source: mine
                    .upload_file(vec![i as u8; 64], mimetype, |_| {})
                    .await?,
                size: 64,
                filename: (*name).into(),
                mimetype: (*mimetype).into(),
                width: Some(4),
                height: Some(4),
                spoiler: i == 1,
                spoiler_reason: (i == 1).then(|| "plot".into()),
                duration_ms: Some(1500),
                ..Default::default()
            });
        }
        mine.send_uploaded_gallery(
            uploaded,
            GalleryCaption {
                text: Some("uploaded **trip**".into()),
                html: None,
                mentions: mentions(),
            },
            Some(&hello),
        )
        .await?;
        let entry = received(&their_entries, "uploaded **trip**").await?;
        check(&entry, &other_id, &hello)?;
        println!("uploaded gallery arrives whole (encrypted: {encrypted})");
    }
    Ok(())
}
