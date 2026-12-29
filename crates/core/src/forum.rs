//! Forum rooms, in Sable's format: every message in the room is a post, its replies are a thread.

use std::collections::HashSet;

use matrix_sdk::{
    deserialized_responses::TimelineEvent,
    room::{ListThreadsOptions, MessagesOptions},
    ruma::{
        api::client::filter::RoomEventFilter,
        events::{
            room::message::{FormattedBody, RoomMessageEventContent},
            Mentions,
        },
    },
    Room,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    extras::{thread_info, thread_roots, ThreadInfo, ThreadPage},
    persona::escape_html,
    thread_title::thread_title,
    Error, Result, WizardClient,
};

pub(crate) const FORUM_ROOM_TYPE: &str = "pl.chrome.forum";
const TITLE_KEY: &str = "moe.sable.forum.title";

const POST_TYPES: &[&str] = &[
    "m.room.message",
    "m.room.encrypted",
    "m.sticker",
    "m.poll.start",
    "org.matrix.msc3381.poll.start",
];
const MESSAGES_PER_PAGE: u32 = 100;
const MAX_MESSAGE_PAGES: usize = 10;

pub(crate) fn is_forum(room: &Room) -> bool {
    room.room_type()
        .is_some_and(|t| t.to_string() == FORUM_ROOM_TYPE)
}

pub(crate) fn post_title(content: &Value) -> Option<String> {
    let title = content.get(TITLE_KEY)?.as_str()?.trim();
    (!title.is_empty()).then(|| title.to_owned())
}

/// The title and what follows it. Apps that don't know titles see it as the first line.
pub(crate) fn title_and_preview(content: Option<&Value>, body: &str) -> (String, String) {
    let (first, rest) = thread_title(body);
    match content.and_then(post_title) {
        Some(title) if title == first => (title, rest),
        Some(title) => (title, format!("{first} {rest}").trim().to_owned()),
        None => (first, rest),
    }
}

/// Keeps the title on an edited post: the new first line if it was the title, else the old title.
pub(crate) fn keep_title(new_content: &mut Value, original: &Value) {
    let Some(title) = post_title(original) else {
        return;
    };
    let first_line = |content: &Value| {
        let body = crate::persona::authored_body(&json!({ "content": content }))?;
        Some(thread_title(&body).0).filter(|line| !line.is_empty())
    };
    let title = match first_line(original) {
        Some(line) if line == title => first_line(new_content).unwrap_or(title),
        _ => title,
    };
    if let Some(map) = new_content.as_object_mut() {
        map.insert(TITLE_KEY.into(), json!(title));
    }
}

fn post_content(title: &str, body: &str, html: Option<&str>) -> Result<Value> {
    let html = match html {
        Some(html) => html.to_owned(),
        None => FormattedBody::markdown(body)
            .map(|formatted| formatted.body)
            .unwrap_or_else(|| format!("<p>{}</p>", escape_html(body).replace('\n', "<br>"))),
    };
    let heading = format!("<p><strong>{}</strong></p>", escape_html(title));
    let content = if body.is_empty() {
        RoomMessageEventContent::text_html(format!("**{title}**"), heading)
    } else {
        RoomMessageEventContent::text_html(
            format!("**{title}**\n\n{body}"),
            format!("{heading}{html}"),
        )
    };
    let mut content = serde_json::to_value(content.add_mentions(Mentions::new()))?;
    content[TITLE_KEY] = json!(title);
    Ok(content)
}

fn is_post(event: &Value) -> bool {
    event
        .get("type")
        .and_then(Value::as_str)
        .is_some_and(|kind| POST_TYPES.contains(&kind))
        && event.pointer("/unsigned/redacted_because").is_none()
        && event.pointer("/content/m.relates_to/rel_type").is_none()
}

fn sent_at(event: &TimelineEvent) -> Option<u64> {
    event.raw().get_field("origin_server_ts").ok().flatten()
}

#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
enum Next {
    #[default]
    Start,
    At(String),
    Done,
}

impl Next {
    fn after(token: Option<String>) -> Self {
        token.map_or(Self::Done, Self::At)
    }

    fn token(&self) -> Option<String> {
        match self {
            Self::At(token) => Some(token.clone()),
            _ => None,
        }
    }
}

/// The server's thread list leaves out posts without replies, so the room's messages are read
/// along with it, as far back as the threads go.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Cursor {
    threads: Next,
    messages: Next,
    messages_back_to: Option<u64>,
}

impl WizardClient {
    /// A forum room's posts, with and without replies. A later page can repeat a post.
    pub async fn forum_posts(&self, room_id: &str, from: Option<&str>) -> Result<ThreadPage> {
        let room = self.room(room_id)?;
        let own = self.user_id().unwrap_or_default();
        let mut cursor: Cursor = match from {
            Some(from) => serde_json::from_str(from)?,
            None => Cursor::default(),
        };
        let mut posts: Vec<ThreadInfo> = vec![];
        let mut threads_back_to = None;
        if cursor.threads != Next::Done {
            let page = room
                .list_threads(ListThreadsOptions {
                    from: cursor.threads.token(),
                    limit: Some(30u32.into()),
                    ..Default::default()
                })
                .await?;
            let roots = thread_roots(&room, &page.chunk).await;
            posts.extend(roots.iter().filter_map(|root| thread_info(root, &own)));
            cursor.threads = Next::after(page.prev_batch_token);
            if cursor.threads != Next::Done {
                threads_back_to = posts
                    .iter()
                    .map(|post| post.latest_timestamp.unwrap_or(post.timestamp))
                    .min();
            }
        }
        for _ in 0..MAX_MESSAGE_PAGES {
            let covered = match threads_back_to {
                Some(oldest) => cursor.messages_back_to.is_some_and(|ts| ts <= oldest),
                None => !posts.is_empty() && cursor.messages != Next::Start,
            };
            if covered || cursor.messages == Next::Done {
                break;
            }
            let mut options = MessagesOptions::backward();
            options.from = cursor.messages.token();
            options.limit = MESSAGES_PER_PAGE.into();
            options.filter = RoomEventFilter::default();
            options.filter.types = Some(POST_TYPES.iter().map(|kind| (*kind).to_owned()).collect());
            let page = room.messages(options).await?;
            if let Some(oldest) = page.chunk.last().and_then(sent_at) {
                cursor.messages_back_to = Some(oldest);
            }
            cursor.messages = Next::after(page.end);
            let messages = thread_roots(&room, &page.chunk).await;
            posts.extend(
                messages
                    .iter()
                    .filter(|event| is_post(event))
                    .filter_map(|event| thread_info(event, &own)),
            );
        }
        let mut seen = HashSet::new();
        posts.retain(|post| seen.insert(post.root_event_id.clone()));
        let done = cursor.threads == Next::Done && cursor.messages == Next::Done;
        Ok(ThreadPage {
            threads: posts,
            next: if done {
                None
            } else {
                Some(serde_json::to_string(&cursor)?)
            },
        })
    }

    /// Starts a post in a forum room; `body` is Markdown. Returns its event ID.
    pub async fn send_post(&self, room_id: &str, title: &str, body: &str) -> Result<String> {
        let room = self.room(room_id)?;
        let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
        if title.is_empty() {
            return Err(Error::InvalidId("post title".into()));
        }
        let (persona, body, html) = crate::personas::outgoing_text(&room, body.trim(), None).await;
        let mut content = post_content(&title, &body, html.as_deref())?;
        if let Some(persona) = persona {
            let outgoing = crate::personas::Outgoing::new(&room, &persona, true).await;
            crate::personas::stamp_content(&mut content, &outgoing);
        }
        let sent = room.send_raw("m.room.message", content).await?;
        Ok(sent.response.event_id.to_string())
    }

    /// The post an event belongs to: the event itself, or the start of its thread.
    pub async fn post_of(&self, room_id: &str, event_id: &str) -> Result<String> {
        let room = self.room(room_id)?;
        let id = matrix_sdk::ruma::EventId::parse(event_id)
            .map_err(|e| Error::InvalidId(e.to_string()))?;
        let event = room.load_or_fetch_event(&id, None).await?;
        let root = matrix_sdk::serde_helpers::extract_thread_root(event.raw());
        Ok(root.map_or_else(|| event_id.to_owned(), |root| root.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_the_title_into_the_field_and_the_message() {
        let content = post_content("Fish & <chips>", "Where?\n\n*Now*", None).expect("a post");
        assert_eq!(content[TITLE_KEY], "Fish & <chips>");
        assert_eq!(content["body"], "**Fish & <chips>**\n\nWhere?\n\n*Now*");
        let html = content["formatted_body"].as_str().expect("html");
        assert!(html.starts_with("<p><strong>Fish &amp; &lt;chips&gt;</strong></p><p>Where?</p>"));
        assert!(html.contains("<em>Now</em>"));
        let plain = post_content("T", "a < b", None).expect("a post");
        let html = plain["formatted_body"].as_str().expect("html");
        assert!(html.contains("a &lt; b"), "{html}");
        assert_eq!(
            title_and_preview(Some(&content), "**Fish & <chips>**\n\nWhere?"),
            ("Fish & <chips>".into(), "Where?".into())
        );
    }

    #[test]
    fn shows_the_whole_message_below_a_title_it_does_not_repeat() {
        let content = json!({ "body": "one\ntwo", TITLE_KEY: "Title" });
        assert_eq!(
            title_and_preview(Some(&content), "one\ntwo"),
            ("Title".into(), "one two".into())
        );
        assert_eq!(
            title_and_preview(None, "one\ntwo"),
            ("one".into(), "two".into())
        );
    }

    #[test]
    fn edits_keep_the_title() {
        let edited = |original: Value, body: &str| {
            let mut new_content = json!({ "msgtype": "m.text", "body": body });
            keep_title(&mut new_content, &original);
            new_content.get(TITLE_KEY).cloned()
        };
        let ours = json!({ "body": "**Old**\n\ntext", TITLE_KEY: "Old" });
        assert_eq!(edited(ours, "**New**\n\ntext"), Some(json!("New")));
        let sable = json!({ "body": "text", TITLE_KEY: "Old" });
        assert_eq!(edited(sable, "other text"), Some(json!("Old")));
        assert_eq!(edited(json!({ "body": "text" }), "other"), None);
    }

    #[test]
    fn replies_edits_and_deleted_messages_are_not_posts() {
        let event = |content: Value| json!({ "type": "m.room.message", "content": content, "unsigned": {} });
        assert!(is_post(&event(json!({ "body": "hi" }))));
        assert!(is_post(&event(
            json!({ "m.relates_to": { "m.in_reply_to": { "event_id": "$a" } } })
        )));
        for kind in ["m.thread", "m.replace"] {
            assert!(!is_post(&event(
                json!({ "m.relates_to": { "rel_type": kind, "event_id": "$a" } })
            )));
        }
        let mut deleted = event(json!({}));
        deleted["unsigned"]["redacted_because"] = json!({});
        assert!(!is_post(&deleted));
    }
}
