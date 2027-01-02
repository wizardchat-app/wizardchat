//! Thread lists, account data types, key backup and own devices.

use std::time::Duration;

use matrix_sdk::{
    deserialized_responses::TimelineEvent,
    room::{IncludeRelations, ListThreadsOptions, RelationsOptions},
    ruma::{
        api::client::threads::get_threads::v1::IncludeThreads, events::relation::RelationType,
        EventId, OwnedEventId,
    },
    Room,
};
use serde::Serialize;
use serde_json::{json, Value};

use crate::forum::title_and_preview;
use crate::server_threads::{current_version, decrypt_edit};
use crate::thread_title::thread_title;
use crate::{Error, Reaction, Result, WizardClient};

/// What the homeserver found at a link (OpenGraph)
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UrlPreview {
    pub url: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub site_name: Option<String>,
    /// `mxc://`, for images that aren't encrypted
    pub image_url: Option<String>,
    /// Opaque media source for `media` (`{ url }` or `{ file }`)
    pub image_source: Option<Value>,
    pub image_width: Option<u64>,
    pub image_height: Option<u64>,
}

/// A thread in a room's thread list
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThreadInfo {
    pub root_event_id: String,
    pub sender: String,
    pub persona: Option<crate::PersonaView>,
    pub body: String,
    /// A forum post's title, or the first line of `body`, without Markdown
    pub title: String,
    /// The rest of `body` on one line
    pub preview: String,
    /// The first message was deleted
    pub deleted: bool,
    pub timestamp: u64,
    pub replies: u64,
    pub latest_sender: Option<String>,
    pub latest_persona: Option<crate::PersonaView>,
    pub latest_body: Option<String>,
    /// The first line of `latest_body`, without Markdown
    pub latest_title: Option<String>,
    pub latest_timestamp: Option<u64>,
    /// The user wrote in it or started it
    pub participated: bool,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThreadPage {
    pub threads: Vec<ThreadInfo>,
    /// Pass back to load older threads
    pub next: Option<String>,
}

const MAX_REACTION_PAGES: usize = 10;

struct SentReaction {
    event_id: OwnedEventId,
    sender: String,
    key: String,
    timestamp: u64,
}

fn sent_reaction(event: &Value) -> Option<SentReaction> {
    Some(SentReaction {
        event_id: text(event, "/event_id")?.try_into().ok()?,
        sender: text(event, "/sender")?,
        key: text(event, "/content/m.relates_to/key").filter(|key| !key.is_empty())?,
        timestamp: event
            .get("origin_server_ts")
            .and_then(Value::as_u64)
            .unwrap_or_default(),
    })
}

fn grouped_reactions(mut sent: Vec<SentReaction>, own: &str) -> Vec<Reaction> {
    sent.sort_by_key(|reaction| reaction.timestamp);
    let mut grouped: Vec<Reaction> = Vec::new();
    for SentReaction { sender, key, .. } in sent {
        let index = grouped
            .iter()
            .position(|r| r.key == key)
            .unwrap_or_else(|| {
                grouped.push(Reaction {
                    key,
                    count: 0,
                    mine: false,
                    senders: vec![],
                });
                grouped.len() - 1
            });
        let reaction = &mut grouped[index];
        if !reaction.senders.contains(&sender) {
            reaction.count += 1;
            reaction.mine |= sender == own;
            reaction.senders.push(sender);
        }
    }
    grouped.sort_by_key(|reaction| std::cmp::Reverse(reaction.count));
    grouped
}

async fn sent_reactions(room: &Room, event_id: &EventId) -> Result<Vec<SentReaction>> {
    let mut sent = Vec::new();
    let mut from = None;
    for _ in 0..MAX_REACTION_PAGES {
        let page = room
            .relations(
                event_id.to_owned(),
                RelationsOptions {
                    from,
                    limit: Some(100u32.into()),
                    include_relations: IncludeRelations::RelationsOfType(RelationType::Annotation),
                    ..Default::default()
                },
            )
            .await?;
        sent.extend(
            page.chunk
                .iter()
                .filter_map(|event| event.raw().deserialize_as_unchecked::<Value>().ok())
                .filter_map(|event| sent_reaction(&event)),
        );
        from = page.next_batch_token;
        if from.is_none() {
            break;
        }
    }
    Ok(sent)
}

fn text(value: &Value, pointer: &str) -> Option<String> {
    value
        .pointer(pointer)
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
}

pub(crate) async fn thread_roots(room: &Room, events: &[TimelineEvent]) -> Vec<Value> {
    let mut roots: Vec<Value> = events
        .iter()
        .filter_map(|event| event.raw().deserialize_as_unchecked().ok())
        .collect();
    for root in &mut roots {
        if let Some(latest) = root.pointer_mut("/unsigned/m.relations/m.thread/latest_event") {
            decrypt_edit(room, latest).await;
        }
    }
    roots
}

pub(crate) fn thread_info(root: &Value, own: &str) -> Option<ThreadInfo> {
    let summary = root.pointer("/unsigned/m.relations/m.thread");
    let latest = summary
        .and_then(|s| s.get("latest_event"))
        .map(current_version);
    let latest = latest.as_deref();
    let sender = text(root, "/sender")?;
    let shown = current_version(root);
    let body = crate::persona::authored_body(&shown).unwrap_or_default();
    let (title, preview) = title_and_preview(shown.get("content"), &body);
    let latest_body = latest.and_then(crate::persona::authored_body);
    Some(ThreadInfo {
        root_event_id: text(root, "/event_id")?,
        participated: sender == own
            || summary
                .and_then(|s| s.get("current_user_participated"))
                .and_then(Value::as_bool)
                .unwrap_or(false),
        sender,
        persona: crate::persona::persona_in(shown.get("content")),
        body,
        title,
        preview,
        deleted: root.pointer("/unsigned/redacted_because").is_some(),
        timestamp: root
            .get("origin_server_ts")
            .and_then(Value::as_u64)
            .unwrap_or_default(),
        replies: summary
            .and_then(|s| s.get("count"))
            .and_then(Value::as_u64)
            .unwrap_or_default(),
        latest_sender: latest.and_then(|l| text(l, "/sender")),
        latest_persona: latest.and_then(|l| crate::persona::persona_in(l.get("content"))),
        latest_title: latest_body
            .as_deref()
            .map(|body| thread_title(body).0)
            .filter(|title| !title.is_empty()),
        latest_body,
        latest_timestamp: latest
            .and_then(|l| l.get("origin_server_ts"))
            .and_then(Value::as_u64),
    })
}

impl WizardClient {
    /// A preview of a link, if the server can make one.
    pub async fn url_preview(&self, url: &str) -> Result<Option<UrlPreview>> {
        crate::link_previews::fetch(self.sdk(), url).await
    }

    /// A message's reactions from the server, most used first, for messages outside a timeline.
    pub async fn message_reactions(&self, room_id: &str, event_id: &str) -> Result<Vec<Reaction>> {
        let room = self.room(room_id)?;
        let event_id = EventId::parse(event_id).map_err(|e| Error::InvalidId(e.to_string()))?;
        let sent = sent_reactions(&room, &event_id).await?;
        Ok(grouped_reactions(sent, room.own_user_id().as_str()))
    }

    /// Adds or removes the user's reaction with `key`. Does nothing if it's already that way.
    pub async fn set_message_reaction(
        &self,
        room_id: &str,
        event_id: &str,
        key: &str,
        on: bool,
    ) -> Result<()> {
        let room = self.room(room_id)?;
        let event_id = EventId::parse(event_id).map_err(|e| Error::InvalidId(e.to_string()))?;
        let own: Vec<OwnedEventId> = sent_reactions(&room, &event_id)
            .await?
            .into_iter()
            .filter(|r| r.key == key && r.sender == room.own_user_id().as_str())
            .map(|r| r.event_id)
            .collect();
        if !on {
            for reaction in &own {
                room.redact(reaction, None, None)
                    .await
                    .map_err(|e| Error::Sdk(e.to_string()))?;
            }
        } else if own.is_empty() {
            let content = json!({
                "m.relates_to": { "rel_type": "m.annotation", "event_id": event_id, "key": key },
            });
            room.send_raw("m.reaction", content).await?;
        }
        Ok(())
    }

    /// The room's threads, newest activity first; `mine` only those the user took part in.
    pub async fn threads(
        &self,
        room_id: &str,
        mine: bool,
        from: Option<&str>,
    ) -> Result<ThreadPage> {
        let room = self.room(room_id)?;
        let own = self.user_id().unwrap_or_default();
        let options = ListThreadsOptions {
            include_threads: if mine {
                IncludeThreads::Participated
            } else {
                IncludeThreads::All
            },
            from: from.map(ToOwned::to_owned),
            limit: Some(30u32.into()),
        };
        let known = (!mine && from.is_none())
            .then(|| self.server_threads.of(room.room_id()).newest())
            .flatten();
        let page = match known {
            Some(page) => page,
            None => room.list_threads(options).await?.into(),
        };
        let roots = thread_roots(&room, &page.chunk).await;
        let threads = roots
            .iter()
            .filter_map(|root| thread_info(root, &own))
            .collect();
        Ok(ThreadPage {
            threads,
            next: page.prev_batch_token.clone(),
        })
    }
}

impl WizardClient {
    /// Every global account data type the account has, read from the server
    pub async fn account_data_types(&self) -> Result<Vec<String>> {
        use matrix_sdk::ruma::{
            api::client::{
                filter::FilterDefinition,
                sync::sync_events::v3::{Filter, Request},
            },
            presence::PresenceState,
        };
        let filter: FilterDefinition = serde_json::from_value(json!({
            "room": { "rooms": [] },
            "presence": { "not_types": ["*"] },
        }))?;
        let mut request = Request::new();
        request.filter = Some(Filter::FilterDefinition(filter));
        request.set_presence = PresenceState::Offline;
        request.timeout = Some(Duration::ZERO);
        let response = self.sdk().send(request).await?;
        let mut types: Vec<String> = response
            .account_data
            .events
            .iter()
            .filter_map(|raw| raw.get_field::<String>("type").ok().flatten())
            .collect();
        types.sort();
        types.dedup();
        Ok(types)
    }

    /// Whether the server has a key backup (usable or not by this device)
    pub async fn key_backup_exists_on_server(&self) -> Result<bool> {
        self.sdk()
            .encryption()
            .backups()
            .fetch_exists_on_server()
            .await
            .map_err(|e| Error::Sdk(e.to_string()))
    }

    /// Calls `on_change` when the account's own devices change (added, removed or renamed).
    pub async fn watch_own_devices(&self, mut on_change: impl FnMut()) -> Result<()> {
        use futures_util::StreamExt;
        let own_user = self.sdk().user_id().ok_or(Error::NotSignedIn)?.to_owned();
        let mut updates = std::pin::pin!(self.sdk().encryption().devices_stream().await?);
        while let Some(update) = updates.next().await {
            // Removed devices come as an update with no new or changed devices
            let removal = update.new.is_empty() && update.changed.is_empty();
            if removal
                || update.new.contains_key(&own_user)
                || update.changed.contains_key(&own_user)
            {
                on_change();
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reaction(id: &str, sender: &str, key: &str, ts: u64) -> SentReaction {
        sent_reaction(&json!({
            "event_id": id, "sender": sender, "origin_server_ts": ts,
            "content": { "m.relates_to": { "rel_type": "m.annotation", "event_id": "$m", "key": key } },
        }))
        .expect("a reaction")
    }

    #[test]
    fn groups_reactions_by_key_most_used_first() {
        let grouped = grouped_reactions(
            vec![
                reaction("$4", "@me:x", "👍", 4),
                reaction("$3", "@b:x", "👍", 3),
                reaction("$2", "@a:x", "👍", 2),
                reaction("$5", "@a:x", "👍", 5),
                reaction("$1", "@a:x", "🎉", 1),
            ],
            "@me:x",
        );
        assert_eq!(grouped.len(), 2);
        assert_eq!((grouped[0].key.as_str(), grouped[0].count), ("👍", 3));
        assert_eq!(grouped[0].senders, ["@a:x", "@b:x", "@me:x"]);
        assert!(grouped[0].mine && !grouped[1].mine);
    }

    #[test]
    fn skips_redacted_reactions() {
        let redacted = json!({ "event_id": "$1", "sender": "@a:x", "content": {} });
        assert!(sent_reaction(&redacted).is_none());
    }
}
