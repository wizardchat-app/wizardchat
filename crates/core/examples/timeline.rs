//! End-to-end check of timeline behaviour: read markers, sanitising, hidden event types, polls,
//! locations, pre-uploaded files, image groups, deleted thread replies, reports and joining an upgraded room.
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example timeline

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::time::Duration;

use serde_json::{json, Value};
use tokio::sync::oneshot;
use wizardchat_core::{
    CreateRoomOptions, EntryContent, RoomTimeline, TimelineDisplay, TimelineEntry, TimelineKind,
    UploadedAttachment,
};

use common::BoxError;

/// Watches the timeline until `check` finds what it's looking for, failing after 30 seconds.
async fn wait_for<T>(
    timeline: &RoomTimeline,
    what: &str,
    mut check: impl FnMut(&[TimelineEntry]) -> Option<T>,
) -> Result<T, BoxError> {
    let (tx, rx) = oneshot::channel();
    let mut tx = Some(tx);
    let mut entries: Vec<TimelineEntry> = Vec::new();
    let watch = timeline.watch(|diffs| {
        for diff in diffs {
            diff.apply(&mut entries);
        }
        if let Some(found) = check(&entries) {
            if let Some(tx) = tx.take() {
                let _ = tx.send(found);
            }
        }
    });
    tokio::select! {
        found = rx => Ok(found?),
        _ = watch => Err(format!("stream ended before {what}").into()),
        _ = tokio::time::sleep(Duration::from_secs(30)) => Err(format!("timed out waiting for {what}").into()),
    }
}

/// The filenames of each shown image group, and of each image shown alone
fn image_rows(entries: &[TimelineEntry]) -> Vec<Vec<String>> {
    entries
        .iter()
        .filter_map(|e| match e {
            TimelineEntry::Event {
                group: Some(group), ..
            } => Some(
                group
                    .images
                    .iter()
                    .map(|i| i.media.filename.clone())
                    .collect(),
            ),
            TimelineEntry::Event {
                content: EntryContent::Image { media },
                ..
            } => Some(vec![media.filename.clone()]),
            _ => None,
        })
        .collect()
}

fn rows(expected: &[&[&str]]) -> Vec<Vec<String>> {
    expected
        .iter()
        .map(|row| row.iter().map(|s| s.to_string()).collect())
        .collect()
}

fn text_of(entry: &TimelineEntry) -> Option<(&str, &str, &str)> {
    match entry {
        TimelineEntry::Event {
            event_id: Some(id),
            item_key,
            content: EntryContent::Text { body, .. },
            send_state: None,
            ..
        } => Some((id, item_key, body)),
        _ => None,
    }
}

fn deleted(entries: &[TimelineEntry]) -> usize {
    let is_deleted = |e: &&TimelineEntry| {
        matches!(
            e,
            TimelineEntry::Event {
                content: EntryContent::Redacted { .. },
                ..
            }
        )
    };
    entries.iter().filter(is_deleted).count()
}

fn labels(entries: &[TimelineEntry]) -> Vec<&str> {
    entries
        .iter()
        .filter_map(|entry| match entry {
            TimelineEntry::Event {
                content: EntryContent::Redacted { .. },
                ..
            } => Some("deleted"),
            _ => text_of(entry).map(|(_, _, body)| body),
        })
        .collect()
}

async fn check_showing_events_in_threads(
    alice: &wizardchat_core::WizardClient,
    bob: &wizardchat_core::WizardClient,
) -> Result<(), BoxError> {
    let room_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Jumping in threads".into(),
            is_public: true,
            ..Default::default()
        })
        .await?;
    let main = alice.timeline(&room_id).await?;
    let mut ids = Vec::new();
    for text in ["outside", "root"] {
        main.send_text(text, None).await?;
        let id = wait_for(&main, text, |entries| {
            let mut texts = entries.iter().filter_map(text_of);
            texts.find(|(_, _, b)| *b == text).map(|t| t.0.to_owned())
        })
        .await?;
        ids.push(id);
    }
    let [outside, root] = &ids[..] else {
        unreachable!()
    };
    let kind = TimelineKind::Thread {
        root_event_id: root.clone(),
    };
    let thread = alice.timeline_of(&room_id, kind.clone()).await?;
    let mut first = None;
    for number in 0..80 {
        let text = format!("reply {number}");
        thread.send_text(&text, None).await?;
        let id = wait_for(&thread, &text, |entries| {
            let mut texts = entries.iter().filter_map(text_of);
            texts.find(|(_, _, b)| *b == text).map(|t| t.0.to_owned())
        })
        .await?;
        first.get_or_insert(id);
    }
    let first = first.ok_or("no reply was sent")?;

    bob.join(&room_id, &[]).await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let thread = bob.timeline_of(&room_id, kind).await?;
    thread.paginate_back(10).await?;
    let is_loaded = |entries: &[TimelineEntry], id: &str| {
        let mut texts = entries.iter().filter_map(text_of);
        texts.any(|(event_id, _, _)| event_id == id)
    };
    let loaded = wait_for(&thread, "the newest replies", |entries| {
        (!entries.is_empty()).then(|| is_loaded(entries, &first))
    })
    .await?;
    assert!(!loaded, "the whole thread was loaded at once");
    assert!(!thread.show_event(outside).await?);
    assert!(thread.show_event("$missing").await.is_err());
    for id in [&first, root] {
        assert!(thread.show_event(id).await?);
        wait_for(&thread, "the event", |entries| {
            is_loaded(entries, id).then_some(())
        })
        .await?;
    }
    println!("threads load up to a reply or their root, and tell which events are elsewhere");
    Ok(())
}

/// Loads everything, failing if the messages "<prefix><number>" are ever shown out of order
async fn load_in_order(
    timeline: &RoomTimeline,
    prefix: &str,
    count: usize,
) -> Result<(), BoxError> {
    let mut entries: Vec<TimelineEntry> = Vec::new();
    let mut shown: Vec<usize> = Vec::new();
    let watch = timeline.watch(|diffs| {
        for diff in diffs {
            diff.apply(&mut entries);
        }
        shown = entries
            .iter()
            .filter_map(text_of)
            .filter_map(|(_, _, body)| body.strip_prefix(prefix)?.parse().ok())
            .collect();
        assert!(
            shown.windows(2).all(|pair| pair[0] + 1 == pair[1]),
            "there are gaps: {shown:?}"
        );
    });
    let load = async {
        while !timeline.paginate_back(30).await? {}
        tokio::time::sleep(Duration::from_millis(500)).await;
        Ok::<_, BoxError>(())
    };
    tokio::select! {
        _ = watch => return Err("stream ended while loading".into()),
        loaded = load => loaded?,
    }
    assert_eq!(shown, (0..count).collect::<Vec<_>>());
    Ok(())
}

async fn send_numbered(
    timeline: &RoomTimeline,
    prefix: &str,
    count: usize,
) -> Result<(), BoxError> {
    for number in 0..count {
        let text = format!("{prefix}{number}");
        timeline.send_text(&text, None).await?;
        wait_for(timeline, &text, |entries| {
            let mut texts = entries.iter().filter_map(text_of);
            texts.any(|(_, _, b)| b == text).then_some(())
        })
        .await?;
    }
    Ok(())
}

/// Messages only from oneself, on a device whose sync brought the newest ones twice
async fn check_loading_order() -> Result<(), BoxError> {
    let (first, _, account) = common::register("timeline", "c").await?;
    first.start_sync().await?;
    let mut rooms = Vec::new();
    for name in ["Long room", "Long thread"] {
        let room_id = first
            .create_room_with(CreateRoomOptions {
                name: name.into(),
                encrypted: Some(false),
                ..Default::default()
            })
            .await?;
        rooms.push(room_id);
    }
    let [long_room, threaded] = &rooms[..] else {
        unreachable!()
    };
    send_numbered(&first.timeline(long_room).await?, "message ", 60).await?;
    let main = first.timeline(threaded).await?;
    main.send_text("root", None).await?;
    let root_event_id = wait_for(&main, "root", |entries| {
        let mut texts = entries.iter().filter_map(text_of);
        texts.find(|(_, _, b)| *b == "root").map(|t| t.0.to_owned())
    })
    .await?;
    let kind = TimelineKind::Thread { root_event_id };
    let thread = first.timeline_of(threaded, kind.clone()).await?;
    send_numbered(&thread, "reply ", 60).await?;

    let (second, _) = common::sign_in("timeline", "d", &account).await?;
    second.start_sync().await?;
    tokio::time::sleep(Duration::from_secs(3)).await;
    let room = second.timeline(long_room).await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    load_in_order(&room, "message ", 60).await?;
    // Opened again, everything is loaded but only the newest items are shown
    load_in_order(&second.timeline(long_room).await?, "message ", 60).await?;

    let _main = second.timeline(threaded).await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    load_in_order(&second.timeline_of(threaded, kind).await?, "reply ", 60).await?;
    println!("rooms and threads of only own messages stay in order while loading");
    Ok(())
}

/// A deleted reply loses its relation, so only the local store knows it was in a thread
async fn check_deleted_thread_replies(
    alice: &wizardchat_core::WizardClient,
) -> Result<(), BoxError> {
    let room_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Deleted replies".into(),
            encrypted: Some(false),
            ..Default::default()
        })
        .await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    for (root, repost) in [("with a repost", true), ("with nothing left", false)] {
        let main = alice.timeline(&room_id).await?;
        main.send_text(root, None).await?;
        let root_id = wait_for(&main, "the root", |entries| {
            let mut texts = entries.iter().filter_map(text_of);
            texts.find(|(_, _, b)| *b == root).map(|t| t.0.to_owned())
        })
        .await?;
        drop(main);
        let kind = TimelineKind::Thread {
            root_event_id: root_id.clone(),
        };
        let thread = alice.timeline_of(&room_id, kind).await?;
        thread.send_text("first try", None).await?;
        let key = wait_for(&thread, "the reply", |entries| {
            let mut texts = entries.iter().filter_map(text_of);
            texts
                .find(|(_, _, b)| *b == "first try")
                .map(|t| t.1.to_owned())
        })
        .await?;
        thread.redact(&key, None).await?;
        wait_for(&thread, "the deleted reply in its thread", |entries| {
            (deleted(entries) == 1).then_some(())
        })
        .await?;
        // Until the server's redaction arrives, the store still has the deleted reply's relation
        tokio::time::sleep(Duration::from_secs(1)).await;
        if repost {
            thread.send_text("second try", Some(&key)).await?;
            let sent = wait_for(&thread, "the repost in the thread", |entries| {
                let mut texts = entries.iter().filter_map(text_of);
                texts
                    .find(|(_, _, b)| *b == "second try")
                    .map(|t| t.0.to_owned())
            })
            .await?;
            let source = alice.event_source(&room_id, &sent).await?;
            let relation = &source.original["content"]["m.relates_to"];
            assert_eq!(relation["event_id"], json!(root_id), "{relation}");
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
        thread.paginate_back(20).await?;
        let mut expected = vec![root, "deleted"];
        expected.extend(repost.then_some("second try"));
        wait_for(&thread, "the deleted reply kept in order", |entries| {
            (labels(entries) == expected).then_some(())
        })
        .await?;
        let main = alice.timeline(&room_id).await?;
        let outside = wait_for(&main, "the main timeline", |entries| {
            let mut texts = entries.iter().filter_map(text_of);
            texts.any(|(_, _, b)| b == root).then(|| deleted(entries))
        })
        .await?;
        println!("{root}: {outside} deleted replies outside the thread");
        assert_eq!(outside, 0);
    }
    let main = alice.timeline(&room_id).await?;
    main.send_text("not in a thread", None).await?;
    for text in ["not in a thread", "with a repost"] {
        let key = wait_for(&main, "the message", |entries| {
            let mut texts = entries.iter().filter_map(text_of);
            texts.find(|(_, _, b)| *b == text).map(|t| t.1.to_owned())
        })
        .await?;
        main.redact(&key, None).await?;
    }
    tokio::time::sleep(Duration::from_secs(1)).await;
    let main = alice.timeline(&room_id).await?;
    wait_for(
        &main,
        "both deleted messages in the main timeline",
        |entries| (deleted(entries) == 2).then_some(()),
    )
    .await?;
    println!("deleted replies stay in their thread, other deleted messages stay visible");
    Ok(())
}

async fn check_image_groups(
    alice: &wizardchat_core::WizardClient,
    bob: &wizardchat_core::WizardClient,
    bob_id: &str,
) -> Result<(), BoxError> {
    let room_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Image groups".into(),
            encrypted: Some(false),
            invite: vec![bob_id.to_owned()],
            ..Default::default()
        })
        .await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    bob.join(&room_id, &[]).await?;
    let a = alice.timeline(&room_id).await?;
    for name in ["g1.jpg", "g2.jpg", "g3.jpg"] {
        a.send_event(
            "m.room.message",
            json!({
                "msgtype": "m.image",
                "body": name,
                "url": "mxc://localhost/groupimage",
                "info": { "mimetype": "image/jpeg", "w": 10, "h": 10 }
            }),
        )
        .await?;
    }
    a.send_text("after the images", None).await?;
    let b = bob.timeline(&room_id).await?;
    let grouped = rows(&[&["g1.jpg", "g2.jpg", "g3.jpg"]]);
    wait_for(&b, "three images in one group", |e| {
        (image_rows(e) == grouped).then_some(())
    })
    .await?;
    println!("three images from one sender show as one group");

    let keys = wait_for(&b, "the group's item keys", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                group: Some(group), ..
            } => Some(
                group
                    .images
                    .iter()
                    .map(|i| i.item_key.clone())
                    .collect::<Vec<_>>(),
            ),
            _ => None,
        })
    })
    .await?;
    b.toggle_group_reaction(&keys, "👍").await?;
    wait_for(&b, "the reaction on the group", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                group: Some(group), ..
            } if group
                .reactions
                .iter()
                .any(|r| r.key == "👍" && r.mine && r.count == 1)
                && group.images[0].reactions.len() == 1 =>
            {
                Some(())
            }
            _ => None,
        })
    })
    .await?;
    b.toggle_group_reaction(&keys, "👍").await?;
    wait_for(&b, "the reaction removed", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                group: Some(group), ..
            } if group.reactions.is_empty() => Some(()),
            _ => None,
        })
    })
    .await?;
    println!("a group reaction goes on the first image and comes off again");

    let middle = wait_for(&a, "alice's group", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                group: Some(group), ..
            } => group.images.get(1).map(|i| i.item_key.clone()),
            _ => None,
        })
    })
    .await?;
    a.edit_caption(&middle, "now with a caption", None, None)
        .await?;
    let split = rows(&[&["g1.jpg"], &["g2.jpg"], &["g3.jpg"]]);
    wait_for(&b, "the captioned image leaving the group", |e| {
        (image_rows(e) == split).then_some(())
    })
    .await?;
    println!("adding a caption takes an image out of its group");

    b.set_display(TimelineDisplay {
        group_images: false,
        ..Default::default()
    });
    wait_for(&b, "images without groups", |e| {
        (image_rows(e) == split).then_some(())
    })
    .await?;

    let fresh = bob.timeline(&room_id).await?;
    fresh.paginate_back(50).await?;
    wait_for(
        &fresh,
        "the split group after loading older messages",
        |e| (image_rows(e) == split).then_some(()),
    )
    .await?;
    for name in ["g4.jpg", "g5.jpg"] {
        a.send_event(
            "m.room.message",
            json!({
                "msgtype": "m.image",
                "body": name,
                "url": "mxc://localhost/groupimage",
                "info": { "mimetype": "image/jpeg" }
            }),
        )
        .await?;
    }
    let live = rows(&[&["g1.jpg"], &["g2.jpg"], &["g3.jpg"], &["g4.jpg", "g5.jpg"]]);
    wait_for(&fresh, "new images grouping live", |e| {
        (image_rows(e) == live).then_some(())
    })
    .await?;
    println!("images arriving live group, after a text in between");
    Ok(())
}

fn event_id_of(entries: &[TimelineEntry], body: &str) -> Option<String> {
    entries.iter().find_map(|e| match e {
        TimelineEntry::Event {
            content: EntryContent::Text { body: b, .. },
            event_id: Some(id),
            ..
        } if b == body => Some(id.clone()),
        _ => None,
    })
}

async fn fully_read(session: &wizardchat_core::Session, room_id: &str) -> Result<Value, BoxError> {
    let url = format!(
        "{}/_matrix/client/v3/user/{}/rooms/{}/account_data/m.fully_read",
        common::server(),
        urlencode(&session.user_id),
        urlencode(room_id)
    );
    Ok(reqwest::Client::new()
        .get(url)
        .bearer_auth(&session.access_token)
        .send()
        .await?
        .json()
        .await?)
}

fn urlencode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let (alice, _, _) = common::register("timeline", "a").await?;
    let (bob, bob_session, _) = common::register("timeline", "b").await?;
    alice.start_sync().await?;
    bob.start_sync().await?;
    let bob_id = bob_session.user_id.clone();

    let room_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Timeline test".into(),
            encrypted: Some(false),
            invite: vec![bob_id.clone()],
            ..Default::default()
        })
        .await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    bob.join(&room_id, &[]).await?;
    println!("room {room_id} with both users");

    let a = alice.timeline(&room_id).await?;
    a.send_text("first", None).await?;
    a.send_text("latest message", None).await?;
    let latest = wait_for(&a, "the latest message", |e| {
        event_id_of(e, "latest message")
    })
    .await?;
    alice
        .set_room_topic(&room_id, "a state event after the message")
        .await?;
    tokio::time::sleep(Duration::from_secs(2)).await;

    let b = bob.timeline(&room_id).await?;
    wait_for(&b, "bob seeing the message", |e| {
        event_id_of(e, "latest message")
    })
    .await?;
    bob.mark_room_as_read(&room_id, false).await?;
    let marker = fully_read(&bob_session, &room_id).await?;
    assert_eq!(marker["event_id"], json!(latest), "fully read: {marker}");
    println!("\"Mark as read\" sets m.fully_read on the latest message, not the topic change");
    wait_for(&a, "bob's read receipt on the message", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                event_id: Some(id),
                read_by,
                ..
            } if *id == latest && read_by.iter().any(|r| r.user_id == bob_id) => Some(()),
            _ => None,
        })
    })
    .await?;
    println!("bob's unthreaded receipt shows on the message");

    a.send_message(
        wizardchat_core::MessageKind::Text,
        "emoji",
        Some(r#"<img data-mx-emoticon src="mxc://localhost/abc" alt=":e:"> <a href="matrix:r/room:localhost">room</a>"#),
        None,
        None,
        None,
    )
    .await?;
    let html = wait_for(&b, "the formatted message", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                content:
                    EntryContent::Text {
                        body,
                        html: Some(html),
                        ..
                    },
                ..
            } if body == "emoji" => Some(html.clone()),
            _ => None,
        })
    })
    .await?;
    assert!(html.contains("data-mx-emoticon"), "{html}");
    assert!(html.contains("matrix:r/room:localhost"), "{html}");
    println!("custom emoji and matrix: links survive sanitising");

    a.send_event(
        "m.room.message",
        json!({ "msgtype": "com.example.custom", "body": "custom body" }),
    )
    .await?;
    a.send_event(
        "m.poll.start",
        json!({
            "m.text": [{ "body": "stable poll fallback" }],
            "m.poll": {
                "question": { "m.text": [{ "body": "Stable?" }] },
                "answers": [
                    { "m.id": "a", "m.text": [{ "body": "yes" }] },
                    { "m.id": "b", "m.text": [{ "body": "no" }] }
                ],
                "kind": "m.disclosed",
                "max_selections": 1
            }
        }),
    )
    .await?;
    wait_for(&b, "the custom msgtype", |e| event_id_of(e, "custom body")).await?;
    wait_for(&b, "the stable poll", |e| {
        event_id_of(e, "stable poll fallback")
    })
    .await?;
    println!("custom msgtypes and stable polls show their text");

    a.send_poll("Question?", &["one".into(), "two".into()], 1, false)
        .await?;
    let poll_id = wait_for(&a, "the poll", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                content: EntryContent::Poll { poll },
                event_id: Some(id),
                ..
            } if poll.question == "Question?" => Some(id.clone()),
            _ => None,
        })
    })
    .await?;
    let block = json!({
        "question": { "m.text": "Edited?", "org.matrix.msc1767.text": "Edited?", "body": "Edited?", "msgtype": "m.text" },
        "kind": "org.matrix.msc3381.poll.disclosed",
        "m.poll.disclosed": "m.poll.disclosed",
        "max_selections": 1,
        "answers": [
            { "id": "a0", "m.text": "one", "org.matrix.msc1767.text": "one", "body": "one" },
            { "id": "a1", "m.text": "three", "org.matrix.msc1767.text": "three", "body": "three" }
        ]
    });
    a.send_event(
        "org.matrix.msc3381.poll.start",
        json!({
            "m.new_content": {
                "org.matrix.msc3381.poll.start": block,
                "m.poll.start": block,
                "org.matrix.msc1767.text": "Edited?\n1. one\n2. three",
                "body": "Edited?\n1. one\n2. three",
                "msgtype": "m.text"
            },
            "m.relates_to": { "rel_type": "m.replace", "event_id": poll_id },
            "body": "* Edited?\n1. one\n2. three",
            "msgtype": "m.text"
        }),
    )
    .await?;
    wait_for(&b, "the edited poll", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                content: EntryContent::Poll { poll },
                ..
            } if poll.question == "Edited?" && poll.answers.iter().any(|x| x.text == "three") => {
                Some(())
            }
            _ => None,
        })
    })
    .await?;
    println!("poll edits apply");

    a.send_location("Here", "geo:52.5,13.4", Some("Here"))
        .await?;
    let location_id = wait_for(&a, "the location", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                content: EntryContent::Location { .. },
                event_id: Some(id),
                ..
            } => Some(id.clone()),
            _ => None,
        })
    })
    .await?;
    let source = alice.event_source(&room_id, &location_id).await?;
    let content = &source.original["content"];
    assert_eq!(content["org.matrix.msc3488.asset"]["type"], json!("m.self"));
    assert!(content["org.matrix.msc3488.ts"].is_u64(), "{content}");
    println!("locations carry asset and ts");

    let mut progress = Vec::new();
    let uploaded = a
        .upload_file(vec![7u8; 4096], "audio/ogg", |p| progress.push(p))
        .await?;
    assert!(progress.last().is_some_and(|p| p.current == p.total));
    a.send_uploaded(
        UploadedAttachment {
            source: uploaded,
            size: 4096,
            filename: "Voice message.ogg".into(),
            mimetype: "audio/ogg".into(),
            caption: Some("Voice message".into()),
            voice: true,
            duration_ms: Some(1200),
            waveform: Some(vec![0, 512, 1024]),
            ..Default::default()
        },
        Some(&latest),
    )
    .await?;
    let voice_id = wait_for(&b, "the voice message", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                content: EntryContent::Audio { media },
                event_id: Some(id),
                in_reply_to: Some(_),
                ..
            } if media.voice && media.waveform.is_some() => Some(id.clone()),
            _ => None,
        })
    })
    .await?;
    let source = bob.event_source(&room_id, &voice_id).await?;
    let content = &source.original["content"];
    assert_eq!(content["body"], json!("Voice message"));
    assert_eq!(content["filename"], json!("Voice message.ogg"));
    assert!(
        content["org.matrix.msc1767.file"]["url"].is_string(),
        "{content}"
    );
    assert_eq!(content["org.matrix.msc1767.text"], json!("Voice message"));
    println!("pre-uploaded voice message (reply) with msc1767 blocks");

    let secret_id = alice.create_room("Encrypted upload").await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let secret = alice.timeline(&secret_id).await?;
    let blurhash = wizardchat_core::encode_blurhash(&[200u8; 4 * 8 * 6], 8, 6)?;
    assert_eq!(
        wizardchat_core::decode_blurhash(&blurhash, 4, 4)?.len(),
        4 * 4 * 4
    );
    let uploaded = secret
        .upload_file(vec![1u8; 2048], "image/png", |_| {})
        .await?;
    assert!(uploaded.get("file").is_some(), "{uploaded}");
    secret
        .send_uploaded(
            UploadedAttachment {
                source: uploaded,
                size: 2048,
                filename: "pic.png".into(),
                mimetype: "image/png".into(),
                caption: Some("**look**".into()),
                width: Some(10),
                height: Some(10),
                spoiler: true,
                blurhash: Some(blurhash.clone()),
                ..Default::default()
            },
            None,
        )
        .await?;
    let image = wait_for(&secret, "the encrypted image", |entries| {
        entries.iter().find_map(|e| match e {
            TimelineEntry::Event {
                content: EntryContent::Image { media },
                send_state: None,
                ..
            } => Some(media.clone()),
            _ => None,
        })
    })
    .await?;
    assert!(image.source.get("file").is_some(), "{:?}", image.source);
    assert!(image.spoiler, "{image:?}");
    assert_eq!(image.blurhash.as_ref(), Some(&blurhash));
    assert_eq!(image.caption_html.as_deref(), Some("<strong>look</strong>"));
    println!("pre-uploaded encrypted image with caption, spoiler and blurhash");

    check_deleted_thread_replies(&alice).await?;
    check_image_groups(&alice, &bob, &bob_id).await?;
    check_showing_events_in_threads(&alice, &bob).await?;
    check_loading_order().await?;

    bob.report_event(&room_id, &latest, Some("test")).await?;
    println!("report with score accepted");

    let public_id = alice
        .create_room_with(CreateRoomOptions {
            name: "Upgrade test".into(),
            is_public: true,
            ..Default::default()
        })
        .await?;
    bob.join(&public_id, &[]).await?;
    let replacement = alice.upgrade_room(&public_id).await?.room_id;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let joined = bob.join_upgraded_room(&public_id).await?;
    assert_eq!(joined, replacement);
    println!("joined the upgraded room through the upgrader's server");

    alice.stop_sync().await;
    bob.stop_sync().await;
    Ok(())
}
