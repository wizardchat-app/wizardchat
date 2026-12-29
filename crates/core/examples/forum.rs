//! End-to-end check of forum rooms: posts with and without replies, titles, edits and deletions:
//!
//!     WZ_SERVER=http://localhost:8008 cargo run -p wizardchat-core --example forum

#![recursion_limit = "256"]

#[path = "common/mod.rs"]
mod common;

use std::{future::Future, time::Duration};

use wizardchat_core::{CreateRoomOptions, RoomTimeline, ThreadInfo, TimelineKind, WizardClient};

use common::BoxError;

const EXAMPLE: &str = "forum";
const REPLIES: usize = 105;

async fn wait_for<F: Future<Output = Result<bool, BoxError>>>(
    what: &str,
    done: impl Fn() -> F,
) -> Result<(), BoxError> {
    for _ in 0..200 {
        if done().await? {
            println!("{what}");
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Err(format!("timed out waiting for: {what}").into())
}

async fn posts(client: &WizardClient, room_id: &str) -> Result<Vec<ThreadInfo>, BoxError> {
    let mut posts: Vec<ThreadInfo> = vec![];
    let mut next = None;
    loop {
        let page = client.forum_posts(room_id, next.as_deref()).await?;
        for post in page.threads {
            if find(&posts, &post.root_event_id).is_none() {
                posts.push(post);
            }
        }
        next = page.next;
        if next.is_none() {
            return Ok(posts);
        }
    }
}

fn find<'a>(posts: &'a [ThreadInfo], id: &str) -> Option<&'a ThreadInfo> {
    posts.iter().find(|post| post.root_event_id == id)
}

async fn open(client: &WizardClient, room_id: &str, root: &str) -> Result<RoomTimeline, BoxError> {
    let kind = TimelineKind::Thread {
        root_event_id: root.to_owned(),
    };
    let timeline = client.timeline_of(room_id, kind).await?;
    while !timeline.paginate_back(30).await? {}
    Ok(timeline)
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let (alice, _, _) = common::register(EXAMPLE, "a").await?;
    let (bob, bob_session, _) = common::register(EXAMPLE, "b").await?;
    alice.start_sync().await?;
    bob.start_sync().await?;

    for encrypted in [false, true] {
        println!("encrypted: {encrypted}");
        let room_id = &alice
            .create_room_with(CreateRoomOptions {
                name: "Forum test".into(),
                invite: vec![bob_session.user_id.clone()],
                encrypted: Some(encrypted),
                is_forum: true,
                ..Default::default()
            })
            .await?;
        wait_for("bob joined", || async {
            Ok(bob.accept_invite(room_id).await.is_ok())
        })
        .await?;
        wait_for("bob sees the forum", || async {
            Ok(bob.forum_posts(room_id, None).await.is_ok())
        })
        .await?;
        tokio::time::sleep(Duration::from_secs(1)).await;

        let quiet = alice
            .send_post(room_id, " Quiet  post ", "Nobody *answered*")
            .await?;
        let busy = alice.send_post(room_id, "Busy post", "Hello").await?;
        let bare = bob.send_post(room_id, "Only a title", "").await?;
        let deleted = bob.send_post(room_id, "Deleted", "gone").await?;
        bob.redact_events(room_id, &[deleted], None).await?;
        let thread = open(&bob, room_id, &busy).await?;
        for n in 1..=REPLIES {
            thread
                .send_message(
                    Default::default(),
                    &format!("reply {n}"),
                    None,
                    None,
                    None,
                    None,
                )
                .await?;
        }
        wait_for("all replies counted", || async {
            let shown = alice.forum_posts(room_id, None).await?.threads;
            Ok(find(&shown, &busy).is_some_and(|post| post.replies == REPLIES as u64))
        })
        .await?;

        let shown = posts(&alice, room_id).await?;
        assert_eq!(shown.len(), 3, "{shown:#?}");
        let first = find(&shown, &quiet).ok_or("the post without replies is missing")?;
        assert_eq!(
            (first.title.as_str(), first.preview.as_str(), first.replies),
            ("Quiet post", "Nobody *answered*", 0)
        );
        let last = find(&shown, &bare).ok_or("the title-only post is missing")?;
        assert_eq!(
            (last.title.as_str(), last.preview.as_str()),
            ("Only a title", "")
        );
        let answered = find(&shown, &busy).ok_or("the answered post is missing")?;
        assert_eq!(
            answered.latest_title.as_deref(),
            Some(&*format!("reply {REPLIES}"))
        );
        println!("the list has the answered and unanswered posts");

        assert_eq!(alice.post_of(room_id, &quiet).await?, quiet);

        let post = open(&alice, room_id, &quiet).await?;
        post.edit_text(&quiet, "**New title**\n\nEdited", None, None)
            .await?;
        wait_for("the edit changed the title", || async {
            let shown = posts(&bob, room_id).await?;
            Ok(find(&shown, &quiet)
                .is_some_and(|p| p.title == "New title" && p.preview == "Edited"))
        })
        .await?;
    }
    println!("ok");
    Ok(())
}
