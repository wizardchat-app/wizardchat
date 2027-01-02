//! Reads a room's whole history from the server, for the apps to save as a file

use std::collections::{HashMap, HashSet};

use matrix_sdk::{
    room::MessagesOptions,
    ruma::{events::room::message::MessageType, uint, UserId},
    Room,
};
use serde::Serialize;
use serde_json::{json, Value};

use crate::{
    content::{fallback_text, message_content},
    forum::post_title,
    persona::persona_in,
    EntryContent, PollAnswerView, PollView, Result, WizardClient,
};

const PART_SIZE: usize = 500;

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ChatExport {
    Loading {
        events: u32,
    },
    /// The next messages, oldest first
    Messages {
        messages: Vec<ExportedMessage>,
    },
    /// The next events as sent (decrypted), oldest first
    Events {
        events: Vec<Value>,
    },
    Done,
    Failed {
        message: String,
    },
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ExportedMessage {
    pub event_id: String,
    pub sender: String,
    pub sender_name: String,
    /// Milliseconds since the Unix epoch
    pub timestamp: u64,
    /// The title of a forum post
    pub title: Option<String>,
    pub content: EntryContent,
    pub edited: bool,
    pub reply_to: Option<String>,
    pub thread_root: Option<String>,
    pub reactions: Vec<ExportedReaction>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ExportedReaction {
    /// The emoji, or the name of a custom one
    pub key: String,
    pub count: u32,
}

impl WizardClient {
    /// `since`: only what was sent from then on (milliseconds since the Unix epoch)
    pub async fn export_chat(
        &self,
        room_id: &str,
        since: Option<u64>,
        with_events: bool,
        on_update: impl Fn(ChatExport),
    ) -> Result<()> {
        let room = self.room(room_id)?;
        if room.encryption_state().is_encrypted() {
            let backups = room.client().encryption().backups();
            if let Err(error) = backups.download_room_keys_for_room(room.room_id()).await {
                tracing::warn!("couldn't fetch the room's keys for its export: {error}");
            }
        }
        let events = load_events(&room, since, |events| {
            on_update(ChatExport::Loading { events });
        })
        .await?;
        if let Err(error) = self.sync_members(&room).await {
            tracing::warn!("couldn't load the members for the export: {error}");
        }
        let names = sender_names(&room, &events).await;
        let mut messages = messages(&events, &names).into_iter();
        loop {
            let messages: Vec<_> = messages.by_ref().take(PART_SIZE).collect();
            if messages.is_empty() {
                break;
            }
            on_update(ChatExport::Messages { messages });
        }
        if with_events {
            for events in events.chunks(PART_SIZE) {
                on_update(ChatExport::Events {
                    events: events.to_vec(),
                });
            }
        }
        on_update(ChatExport::Done);
        Ok(())
    }
}

/// Oldest first
async fn load_events(
    room: &Room,
    since: Option<u64>,
    on_progress: impl Fn(u32),
) -> Result<Vec<Value>> {
    let since = since.unwrap_or_default();
    let mut events = Vec::new();
    let mut from = None;
    loop {
        let mut options = MessagesOptions::backward();
        options.from = from.clone();
        options.limit = uint!(250);
        let page = room.messages(options).await?;
        // Bridges send old dates too, so a single older event isn't the end
        let mut all_older = !page.chunk.is_empty();
        for event in &page.chunk {
            let Ok(event) = event.raw().deserialize_as_unchecked::<Value>() else {
                continue;
            };
            if sent_at(&event) >= since {
                all_older = false;
                events.push(event);
            }
        }
        on_progress(events.len() as u32);
        if all_older || page.end.is_none() || page.end == from {
            break;
        }
        from = page.end;
    }
    events.reverse();
    Ok(events)
}

async fn sender_names(room: &Room, events: &[Value]) -> HashMap<String, String> {
    let ids: HashSet<&str> = events
        .iter()
        .flat_map(|event| [text(event, "/sender"), text(event, "/state_key")])
        .flatten()
        .collect();
    let mut names = HashMap::new();
    for id in ids {
        let Ok(user) = <&UserId>::try_from(id) else {
            continue;
        };
        if let Ok(Some(member)) = room.get_member_no_sync(user).await {
            if let Some(name) = member.display_name() {
                names.insert(id.to_owned(), name.to_owned());
            }
        }
    }
    names
}

fn text<'a>(event: &'a Value, pointer: &str) -> Option<&'a str> {
    event.pointer(pointer).and_then(Value::as_str)
}

fn sent_at(event: &Value) -> u64 {
    event
        .get("origin_server_ts")
        .and_then(Value::as_u64)
        .unwrap_or_default()
}

/// What changes other messages: edits, reactions and poll votes
#[derive(Default)]
struct Changes<'a> {
    edits: HashMap<(&'a str, &'a str), (u64, &'a Value)>,
    reactions: HashMap<&'a str, Vec<(String, HashSet<&'a str>)>>,
    votes: HashMap<&'a str, Vec<&'a Value>>,
    poll_ends: HashMap<(&'a str, &'a str), u64>,
}

impl<'a> Changes<'a> {
    /// Whether the event is one of these changes rather than a message
    fn note(&mut self, event: &'a Value) -> bool {
        let kind = text(event, "/type").unwrap_or_default();
        let (Some(content), Some(sender)) = (event.get("content"), text(event, "/sender")) else {
            return false;
        };
        let target = text(content, "/m.relates_to/event_id");
        match kind {
            "m.reaction" => {
                if let (Some(target), Some(key)) = (target, reaction_key(content)) {
                    let reactions = self.reactions.entry(target).or_default();
                    match reactions.iter_mut().find(|(known, _)| *known == key) {
                        Some((_, senders)) => {
                            senders.insert(sender);
                        }
                        None => reactions.push((key, HashSet::from([sender]))),
                    }
                }
                true
            }
            "m.poll.response" | "org.matrix.msc3381.poll.response" => {
                if let Some(target) = target {
                    self.votes.entry(target).or_default().push(event);
                }
                true
            }
            "m.poll.end" | "org.matrix.msc3381.poll.end" => {
                if let Some(target) = target {
                    self.poll_ends
                        .entry((target, sender))
                        .or_insert(sent_at(event));
                }
                true
            }
            _ if text(content, "/m.relates_to/rel_type") == Some("m.replace") => {
                if let (Some(target), Some(new)) = (target, content.get("m.new_content")) {
                    let edit = self.edits.entry((target, sender)).or_insert((0, new));
                    if sent_at(event) >= edit.0 {
                        *edit = (sent_at(event), new);
                    }
                }
                true
            }
            _ => false,
        }
    }

    fn reactions_to(&self, event_id: &str) -> Vec<ExportedReaction> {
        self.reactions
            .get(event_id)
            .into_iter()
            .flatten()
            .map(|(key, senders)| ExportedReaction {
                key: key.clone(),
                count: senders.len() as u32,
            })
            .collect()
    }

    fn poll(&self, event_id: &str, sender: &str, content: &Value) -> Option<PollView> {
        let poll = content
            .get("org.matrix.msc3381.poll.start")
            .or_else(|| content.get("m.poll"))?;
        let ended = self.poll_ends.get(&(event_id, sender)).copied();
        let mut votes: HashMap<&str, HashSet<&str>> = HashMap::new();
        let max = poll
            .get("max_selections")
            .and_then(Value::as_u64)
            .unwrap_or(1);
        for response in self.votes.get(event_id).into_iter().flatten() {
            if ended.is_some_and(|end| sent_at(response) > end) {
                continue;
            }
            let answers = [
                "/content/org.matrix.msc3381.poll.response/answers",
                "/content/m.selections",
            ]
            .iter()
            .find_map(|path| response.pointer(path)?.as_array());
            if let Some(voter) = text(response, "/sender") {
                let chosen = answers
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .take(max as usize)
                    .collect();
                votes.insert(voter, chosen);
            }
        }
        let answers = poll
            .get("answers")?
            .as_array()?
            .iter()
            .filter_map(|answer| {
                let id = text(answer, "/id").or_else(|| text(answer, "/m.id"))?;
                Some(PollAnswerView {
                    id: id.to_owned(),
                    text: fallback_text(Some(answer))?,
                    votes: votes.values().filter(|chosen| chosen.contains(id)).count(),
                })
            })
            .collect();
        Some(PollView {
            question: fallback_text(poll.get("question"))?,
            undisclosed: text(poll, "/kind").is_some_and(|kind| kind.ends_with("undisclosed")),
            max_selections: max,
            answers,
            my_votes: Vec::new(),
            total_votes: votes.values().filter(|chosen| !chosen.is_empty()).count(),
            ended: ended.is_some(),
        })
    }
}

fn reaction_key(content: &Value) -> Option<String> {
    let key = text(content, "/m.relates_to/key")?;
    if !key.starts_with("mxc://") {
        return Some(key.to_owned());
    }
    let name =
        text(content, "/shortcode").or_else(|| text(content, "/com.beeper.reaction.shortcode"))?;
    Some(format!(":{}:", name.trim_matches(':')))
}

fn messages(events: &[Value], names: &HashMap<String, String>) -> Vec<ExportedMessage> {
    let mut changes = Changes::default();
    let shown: Vec<&Value> = events.iter().filter(|event| !changes.note(event)).collect();
    shown
        .into_iter()
        .filter_map(|event| message(event, &changes, names))
        .collect()
}

fn message(
    event: &Value,
    changes: &Changes<'_>,
    names: &HashMap<String, String>,
) -> Option<ExportedMessage> {
    let event_id = text(event, "/event_id")?;
    let sender = text(event, "/sender")?;
    let original = event.get("content")?;
    let edit = changes.edits.get(&(event_id, sender)).map(|edit| edit.1);
    let content = edit.unwrap_or(original);
    let persona = persona_in(Some(content)).or_else(|| persona_in(Some(original)));
    let name = persona
        .as_ref()
        .and_then(|persona| persona.display_name.clone())
        .or_else(|| names.get(sender).cloned())
        .unwrap_or_else(|| sender.to_owned());
    let fallback = persona.as_ref().and_then(|persona| persona.fallback_name());
    let relation = original.get("m.relates_to");
    let in_thread = relation.and_then(|relation| text(relation, "/rel_type")) == Some("m.thread");
    let quoted = relation
        .filter(|relation| {
            !in_thread || relation.get("is_falling_back").and_then(Value::as_bool) != Some(true)
        })
        .and_then(|relation| text(relation, "/m.in_reply_to/event_id"));
    let shown = match text(event, "/type")? {
        "m.room.member" => membership(event, names)?,
        "m.room.message" | "m.room.encrypted" | "m.sticker"
            if event.pointer("/unsigned/redacted_because").is_some() =>
        {
            EntryContent::Redacted {
                by: text(event, "/unsigned/redacted_because/sender").map(ToOwned::to_owned),
            }
        }
        "m.room.encrypted" => EntryContent::UnableToDecrypt {
            reason: "unknown".to_owned(),
        },
        "m.room.message" => shown_message(content, fallback)?,
        "m.sticker" => sticker(content)?,
        "m.poll.start" | "org.matrix.msc3381.poll.start" => EntryContent::Poll {
            poll: changes.poll(event_id, sender, content)?,
        },
        _ => return None,
    };
    Some(ExportedMessage {
        event_id: event_id.to_owned(),
        sender: sender.to_owned(),
        sender_name: name,
        timestamp: sent_at(event),
        title: post_title(content).or_else(|| post_title(original)),
        content: shown,
        edited: edit.is_some(),
        reply_to: quoted.map(ToOwned::to_owned),
        thread_root: relation
            .filter(|_| in_thread)
            .and_then(|relation| text(relation, "/event_id"))
            .map(ToOwned::to_owned),
        reactions: changes.reactions_to(event_id),
    })
}

fn shown_message(content: &Value, fallback: Option<&str>) -> Option<EntryContent> {
    use matrix_sdk::ruma::events::room::message::sanitize::remove_plain_reply_fallback;
    let msgtype: MessageType = serde_json::from_value(content.clone()).ok()?;
    let body = text(content, "/body").unwrap_or_default();
    let body = if content.pointer("/m.relates_to/m.in_reply_to").is_some() {
        remove_plain_reply_fallback(body)
    } else {
        body
    };
    match message_content(&msgtype, body, Some(content), fallback) {
        EntryContent::Other | EntryContent::VerificationRequest { .. } => None,
        content => Some(content),
    }
}

fn sticker(content: &Value) -> Option<EntryContent> {
    let mut image = content.clone();
    image
        .as_object_mut()?
        .insert("msgtype".into(), json!("m.image"));
    match shown_message(&image, None)? {
        EntryContent::Image { media } | EntryContent::File { media } => {
            Some(EntryContent::Sticker {
                body: text(content, "/body").unwrap_or_default().to_owned(),
                media,
            })
        }
        _ => None,
    }
}

fn membership(event: &Value, names: &HashMap<String, String>) -> Option<EntryContent> {
    let user = text(event, "/state_key")?;
    let before = text(event, "/unsigned/prev_content/membership")
        .or_else(|| text(event, "/prev_content/membership"));
    let change = match text(event, "/content/membership")? {
        "join" if before != Some("join") => "Joined",
        "leave" if before == Some("join") && text(event, "/sender") == Some(user) => "Left",
        "leave" if before == Some("join") => "Kicked",
        "ban" => "KickedAndBanned",
        _ => return None,
    };
    let name = text(event, "/content/displayname")
        .or_else(|| text(event, "/unsigned/prev_content/displayname"))
        .map(ToOwned::to_owned)
        .or_else(|| names.get(user).cloned());
    Some(EntryContent::Membership {
        user_id: user.to_owned(),
        display_name: name,
        avatar_url: None,
        change: Some(change.to_owned()),
        reason: text(event, "/content/reason").map(ToOwned::to_owned),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(id: &str, sender: &str, ts: u64, kind: &str, content: Value) -> Value {
        json!({ "event_id": id, "sender": sender, "origin_server_ts": ts, "type": kind, "content": content })
    }

    fn message(id: &str, sender: &str, ts: u64, content: Value) -> Value {
        event(id, sender, ts, "m.room.message", content)
    }

    fn body(message: &ExportedMessage) -> &str {
        match &message.content {
            EntryContent::Text { body, .. } => body,
            other => panic!("not a text: {other:?}"),
        }
    }

    #[test]
    fn folds_edits_and_reactions_into_their_message() {
        let react = |id: &str, sender: &str| {
            let relation = json!({ "rel_type": "m.annotation", "event_id": "$a", "key": "👍" });
            event(
                id,
                sender,
                5,
                "m.reaction",
                json!({ "m.relates_to": relation }),
            )
        };
        let edit = |id: &str, sender: &str, ts: u64, body: &str| {
            let new = json!({ "msgtype": "m.text", "body": body });
            let relation = json!({ "rel_type": "m.replace", "event_id": "$a" });
            message(
                id,
                sender,
                ts,
                json!({ "msgtype": "m.text", "body": format!("* {body}"), "m.new_content": new, "m.relates_to": relation }),
            )
        };
        let events = [
            message(
                "$a",
                "@bo:test",
                1,
                json!({ "msgtype": "m.text", "body": "one" }),
            ),
            edit("$e2", "@bo:test", 4, "three"),
            edit("$e1", "@bo:test", 3, "two"),
            edit("$e3", "@eve:test", 9, "not mine to edit"),
            react("$r1", "@bo:test"),
            react("$r2", "@bo:test"),
            react("$r3", "@eve:test"),
        ];
        let names = HashMap::from([("@bo:test".to_owned(), "Bo".to_owned())]);
        let messages = messages(&events, &names);
        assert_eq!(messages.len(), 1);
        assert_eq!(body(&messages[0]), "three");
        assert!(messages[0].edited);
        assert_eq!(messages[0].sender_name, "Bo");
        let thumbs = ExportedReaction {
            key: "👍".to_owned(),
            count: 2,
        };
        assert_eq!(messages[0].reactions, [thumbs]);
    }

    #[test]
    fn tells_replies_from_thread_messages() {
        let reply = |id: &str, body: &str, relation: Value| {
            message(
                id,
                "@bo:test",
                2,
                json!({ "msgtype": "m.text", "body": body, "m.relates_to": relation }),
            )
        };
        let quote = json!({ "event_id": "$a" });
        let events = [
            reply(
                "$b",
                "> <@eve:test> hi\n\nhello",
                json!({ "m.in_reply_to": quote }),
            ),
            reply(
                "$c",
                "in the thread",
                json!({ "rel_type": "m.thread", "event_id": "$a", "is_falling_back": true, "m.in_reply_to": quote }),
            ),
            reply(
                "$d",
                "a reply in it",
                json!({ "rel_type": "m.thread", "event_id": "$a", "is_falling_back": false, "m.in_reply_to": { "event_id": "$c" } }),
            ),
        ];
        let messages = messages(&events, &HashMap::new());
        assert_eq!(body(&messages[0]), "hello");
        let related: Vec<_> = messages
            .iter()
            .map(|m| (m.reply_to.as_deref(), m.thread_root.as_deref()))
            .collect();
        assert_eq!(
            related,
            [
                (Some("$a"), None),
                (None, Some("$a")),
                (Some("$c"), Some("$a"))
            ]
        );
    }

    #[test]
    fn counts_each_voters_last_votes_until_the_poll_ends() {
        let poll = json!({ "org.matrix.msc3381.poll.start": {
            "kind": "org.matrix.msc3381.poll.undisclosed",
            "max_selections": 1,
            "question": { "org.matrix.msc1767.text": "Snack?" },
            "answers": [
                { "id": "1", "org.matrix.msc1767.text": "Chips" },
                { "id": "2", "org.matrix.msc1767.text": "Fruit" },
            ],
        }});
        let relation = json!({ "rel_type": "m.reference", "event_id": "$p" });
        let vote = |id: &str, sender: &str, ts: u64, answer: &str| {
            let response = json!({ "answers": [answer] });
            event(
                id,
                sender,
                ts,
                "org.matrix.msc3381.poll.response",
                json!({ "m.relates_to": relation, "org.matrix.msc3381.poll.response": response }),
            )
        };
        let end = json!({ "m.relates_to": relation });
        let events = [
            event("$p", "@bo:test", 1, "org.matrix.msc3381.poll.start", poll),
            vote("$1", "@bo:test", 2, "1"),
            vote("$2", "@bo:test", 3, "2"),
            vote("$3", "@eve:test", 4, "2"),
            event("$4", "@bo:test", 5, "org.matrix.msc3381.poll.end", end),
            vote("$5", "@eve:test", 6, "1"),
        ];
        let messages = messages(&events, &HashMap::new());
        let EntryContent::Poll { poll } = &messages[0].content else {
            panic!("not a poll");
        };
        assert_eq!(poll.question, "Snack?");
        assert!(poll.ended && poll.undisclosed);
        assert_eq!(poll.total_votes, 2);
        let votes: Vec<_> = poll.answers.iter().map(|answer| answer.votes).collect();
        assert_eq!(votes, [0, 2]);
    }
}
