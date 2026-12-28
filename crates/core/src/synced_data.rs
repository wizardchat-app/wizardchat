//! Global account data that several devices change: GIF favourites, recent emoji, frequent
//! sounds, the Home order and the room list sections. A change is applied to the server's latest
//! copy, one write at a time, and stays applied on this device until the server sends back the
//! write that carried it (counted per device in `org.wizardchat.device_writes`).

use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use url::Url;

use crate::{Result, WizardClient};

pub(crate) const WRITES_KEY: &str = "org.wizardchat.device_writes";
const GIF_FAVOURITES_EVENT: &str = "org.wizardchat.gif_favourites";
const GIF_FAVOURITES_CAP: usize = 50;
const HOME_ORDER_EVENT: &str = "org.wizardchat.home_order";
const RECENT_EMOJI_EVENT: &str = "m.recent_emoji";
const RECENT_EMOJI_KEPT: usize = 30;

/// A recently used emoji; Element writes only `emoji` and `total`
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
pub struct RecentEmoji {
    pub emoji: String,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
pub struct GifFavourite {
    /// A Giphy link or the `mxc://` address of an unencrypted upload
    pub url: String,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mimetype: Option<String>,
}

type Change = Arc<dyn Fn(&mut Map<String, Value>) + Send + Sync>;

#[derive(Default)]
struct Changes {
    next: u64,
    writes: u64,
    list: Vec<(u64, Option<u64>, Change)>,
    listeners: Vec<futures_channel::mpsc::UnboundedSender<()>>,
}

impl Changes {
    fn notify(&mut self) {
        self.listeners
            .retain(|listener| listener.unbounded_send(()).is_ok());
    }

    fn view(&mut self, mut content: Map<String, Value>, device: &str) -> Map<String, Value> {
        let confirmed = writes_of(&content, device);
        self.list
            .retain(|(_, write, _)| write.is_none_or(|write| write > confirmed));
        for (_, _, change) in &self.list {
            change(&mut content);
        }
        content
    }
}

#[derive(Default)]
pub(crate) struct SyncedDataState {
    write: futures_util::lock::Mutex<()>,
    events: Mutex<HashMap<String, Changes>>,
}

pub(crate) fn writes_of(content: &Map<String, Value>, device: &str) -> u64 {
    content
        .get(WRITES_KEY)
        .and_then(|writes| writes.get(device))
        .and_then(Value::as_u64)
        .unwrap_or(0)
}

pub(crate) fn count_write(content: &mut Map<String, Value>, device: &str, written: u64) -> u64 {
    let write = writes_of(content, device).max(written) + 1;
    let mut writes = match content.remove(WRITES_KEY) {
        Some(Value::Object(writes)) => writes,
        _ => Map::new(),
    };
    writes.insert(device.to_owned(), write.into());
    content.insert(WRITES_KEY.into(), Value::Object(writes));
    write
}

pub(crate) fn as_map(content: Option<Value>) -> Map<String, Value> {
    match content {
        Some(Value::Object(map)) => map,
        _ => Map::new(),
    }
}

/// Search results carry the search in their path (`/media/v1.<token>/<id>/<file>`), so the same
/// GIF has many links; this is the one they share
pub(crate) fn giphy_link(url: &str) -> Option<String> {
    let url = Url::parse(url).ok()?;
    let host = url.host_str()?;
    if url.scheme() != "https" || !(host == "giphy.com" || host.ends_with(".giphy.com")) {
        return None;
    }
    let path: Vec<&str> = url.path_segments()?.collect();
    let (id, file) = match path[..] {
        ["media", id, file] | ["media", _, id, file] => (id, file),
        _ => return None,
    };
    (!id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric()) && file.contains('.'))
        .then(|| format!("https://media.giphy.com/media/{id}/{file}"))
}

fn favourite_url(url: &str) -> Option<String> {
    if url.starts_with("mxc://") {
        return Some(url.to_owned());
    }
    giphy_link(url).or_else(|| url.starts_with("https://").then(|| url.to_owned()))
}

fn gif_favourites(content: &Map<String, Value>) -> Vec<GifFavourite> {
    let entries = |key: &str| {
        content
            .get(key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
    };
    let urls: Vec<String> = entries("urls")
        .filter_map(Value::as_str)
        .filter(|url| url.starts_with("https://"))
        .filter_map(favourite_url)
        .collect();
    let gifs: Vec<GifFavourite> = entries("gifs")
        .filter_map(|gif| serde_json::from_value(gif.clone()).ok())
        .filter_map(|gif: GifFavourite| {
            Some(GifFavourite {
                url: favourite_url(&gif.url)?,
                ..gif
            })
        })
        .collect();
    // Older app versions only read and change `urls`
    let added = urls
        .iter()
        .filter(|url| !gifs.iter().any(|gif| gif.url == **url))
        .map(|url| GifFavourite {
            url: url.clone(),
            width: None,
            height: None,
            size: None,
            mimetype: None,
        });
    let kept = gifs
        .iter()
        .filter(|gif| gif.url.starts_with("mxc://") || urls.contains(&gif.url))
        .cloned();
    let mut seen = HashSet::new();
    added
        .chain(kept)
        .filter(|gif| seen.insert(gif.url.clone()))
        .take(GIF_FAVOURITES_CAP)
        .collect()
}

fn change_gif_favourites(content: &mut Map<String, Value>, changed: &[GifFavourite], add: bool) {
    let changed: Vec<GifFavourite> = changed
        .iter()
        .filter_map(|gif| {
            Some(GifFavourite {
                url: favourite_url(&gif.url)?,
                ..gif.clone()
            })
        })
        .collect();
    let mut list = gif_favourites(content);
    list.retain(|gif| !changed.iter().any(|other| other.url == gif.url));
    if add {
        list.splice(0..0, changed);
        list.truncate(GIF_FAVOURITES_CAP);
    }
    let urls: Vec<&str> = list
        .iter()
        .map(|gif| gif.url.as_str())
        .filter(|url| url.starts_with("https://"))
        .collect();
    content.insert("urls".into(), json!(urls));
    content.insert("gifs".into(), json!(list));
}

fn recent_emoji(content: &Map<String, Value>) -> Vec<RecentEmoji> {
    let mut seen = HashSet::new();
    content
        .get("recent_emoji")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|entry| serde_json::from_value(entry.clone()).ok())
        .map(with_image_url)
        .filter(|entry: &RecentEmoji| seen.insert(entry.emoji.clone()))
        .collect()
}

/// Some clients save a custom emoji as only its image address
fn with_image_url(entry: RecentEmoji) -> RecentEmoji {
    if entry.url.is_some() || !entry.emoji.starts_with("mxc://") {
        return entry;
    }
    let name = entry.emoji.rsplit('/').next().unwrap_or_default();
    RecentEmoji {
        emoji: format!(":{name}:"),
        label: Some(name.to_owned()),
        url: Some(entry.emoji),
        total: entry.total,
    }
}

fn home_order(content: &Map<String, Value>) -> Vec<String> {
    content
        .get("rooms")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect()
}

impl WizardClient {
    pub(crate) fn device_key(&self) -> String {
        self.sdk()
            .device_id()
            .map(ToString::to_string)
            .unwrap_or_default()
    }

    fn synced_view(&self, event: &str, content: Map<String, Value>) -> Map<String, Value> {
        let device = self.device_key();
        let mut events = self.synced_data.events.lock().unwrap();
        events
            .entry(event.to_owned())
            .or_default()
            .view(content, &device)
    }

    pub(crate) async fn synced_data(&self, event: &str) -> Result<Map<String, Value>> {
        let content = match self.cached_account_data(event).await? {
            Some(content) => Some(content),
            None => self.account_data(event).await?,
        };
        Ok(self.synced_view(event, as_map(content)))
    }

    pub(crate) async fn watch_synced_data(
        &self,
        event: &str,
        on_change: impl FnMut(Map<String, Value>),
    ) -> Result<()> {
        use futures_util::StreamExt;
        let (sender, mut local) = futures_channel::mpsc::unbounded();
        self.synced_data
            .events
            .lock()
            .unwrap()
            .entry(event.to_owned())
            .or_default()
            .listeners
            .push(sender);
        let latest: Mutex<Option<Map<String, Value>>> = Mutex::new(None);
        let on_change = Mutex::new(on_change);
        let emit = |content: Map<String, Value>| {
            let view = self.synced_view(event, content);
            (on_change.lock().unwrap())(view);
        };
        let synced = self.watch_account_data(event, |content| {
            let content = as_map(content);
            *latest.lock().unwrap() = Some(content.clone());
            emit(content);
        });
        let local = async {
            while local.next().await.is_some() {
                let content = latest.lock().unwrap().clone();
                if let Some(content) = content {
                    emit(content);
                }
            }
        };
        futures_util::pin_mut!(synced, local);
        match futures_util::future::select(synced, local).await {
            futures_util::future::Either::Left((result, _)) => result,
            futures_util::future::Either::Right(_) => Ok(()),
        }
    }

    pub(crate) async fn change_synced_data(
        &self,
        event: &str,
        change: impl Fn(&mut Map<String, Value>) + Send + Sync + 'static,
    ) -> Result<()> {
        {
            let mut events = self.synced_data.events.lock().unwrap();
            let changes = events.entry(event.to_owned()).or_default();
            changes.next += 1;
            let id = changes.next;
            changes.list.push((id, None, Arc::new(change)));
            changes.notify();
        }
        let _write = self.synced_data.write.lock().await;
        let (unsent, written): (Vec<(u64, Change)>, u64) = {
            let events = self.synced_data.events.lock().unwrap();
            let Some(changes) = events.get(event) else {
                return Ok(());
            };
            let unsent = changes
                .list
                .iter()
                .filter(|(_, write, _)| write.is_none())
                .map(|(id, _, change)| (*id, change.clone()))
                .collect();
            (unsent, changes.writes)
        };
        if unsent.is_empty() {
            return Ok(());
        }
        let device = self.device_key();
        let result = async {
            let mut content = as_map(self.account_data(event).await?);
            for (_, change) in &unsent {
                change(&mut content);
            }
            let write = count_write(&mut content, &device, written);
            self.set_account_data(event, Value::Object(content))
                .await
                .map(|()| write)
        }
        .await;
        let mut events = self.synced_data.events.lock().unwrap();
        let changes = events.entry(event.to_owned()).or_default();
        let sent = |id: &u64| unsent.iter().any(|(sent, _)| sent == id);
        match result {
            Ok(write) => {
                changes.writes = changes.writes.max(write);
                for (id, sent_with, _) in &mut changes.list {
                    if sent(id) {
                        *sent_with = Some(write);
                    }
                }
                Ok(())
            }
            Err(error) => {
                changes.list.retain(|(id, _, _)| !sent(id));
                changes.notify();
                Err(error)
            }
        }
    }

    pub async fn watch_recent_emoji(
        &self,
        mut on_change: impl FnMut(Vec<RecentEmoji>),
    ) -> Result<()> {
        self.watch_synced_data(RECENT_EMOJI_EVENT, |content| {
            on_change(recent_emoji(&content))
        })
        .await
    }

    pub async fn record_emoji_used(
        &self,
        emoji: String,
        label: Option<String>,
        url: Option<String>,
    ) -> Result<()> {
        self.change_synced_data(RECENT_EMOJI_EVENT, move |content| {
            let mut list = recent_emoji(content);
            let total = list
                .iter()
                .find(|entry| entry.emoji == emoji)
                .and_then(|entry| entry.total)
                .unwrap_or(0)
                + 1;
            list.retain(|entry| entry.emoji != emoji);
            list.insert(
                0,
                RecentEmoji {
                    emoji: emoji.clone(),
                    label: label.clone(),
                    url: url.clone(),
                    total: Some(total),
                },
            );
            list.truncate(RECENT_EMOJI_KEPT);
            content.insert("recent_emoji".into(), json!(list));
        })
        .await
    }

    pub async fn watch_gif_favourites(
        &self,
        mut on_change: impl FnMut(Vec<GifFavourite>),
    ) -> Result<()> {
        self.watch_synced_data(GIF_FAVOURITES_EVENT, |content| {
            on_change(gif_favourites(&content))
        })
        .await
    }

    pub async fn set_gif_favourites(&self, gifs: Vec<GifFavourite>, favourite: bool) -> Result<()> {
        self.change_synced_data(GIF_FAVOURITES_EVENT, move |content| {
            change_gif_favourites(content, &gifs, favourite);
        })
        .await
    }

    pub async fn watch_home_order(&self, mut on_change: impl FnMut(Vec<String>)) -> Result<()> {
        self.watch_synced_data(HOME_ORDER_EVENT, |content| on_change(home_order(&content)))
            .await
    }

    /// Gives a room the place in the home order another one had
    pub(crate) async fn move_home_order(&self, old: &str, new: &str) -> Result<()> {
        let listed = self.cached_account_data(HOME_ORDER_EVENT).await?;
        if !home_order(&as_map(listed)).iter().any(|id| id == old) {
            return Ok(());
        }
        let (old, new) = (old.to_owned(), new.to_owned());
        self.change_synced_data(HOME_ORDER_EVENT, move |content| {
            let order: Vec<_> = home_order(content)
                .into_iter()
                .filter(|id| *id != new)
                .map(|id| if id == old { new.clone() } else { id })
                .collect();
            content.insert("rooms".into(), json!(order));
        })
        .await
    }

    pub async fn set_home_order(&self, room_ids: Vec<String>) -> Result<()> {
        self.change_synced_data(HOME_ORDER_EVENT, move |content| {
            content.insert("rooms".into(), json!(room_ids));
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use serde_json::{json, Map, Value};

    use super::{
        change_gif_favourites, count_write, gif_favourites, giphy_link, recent_emoji, Changes,
        GifFavourite, WRITES_KEY,
    };

    fn map(content: Value) -> Map<String, Value> {
        content.as_object().unwrap().clone()
    }

    fn gif(url: &str) -> GifFavourite {
        serde_json::from_value(json!({ "url": url })).unwrap()
    }

    fn favourite_urls(content: &Map<String, Value>) -> Vec<String> {
        gif_favourites(content)
            .into_iter()
            .map(|gif| gif.url)
            .collect()
    }

    fn push(changes: &mut Changes, write: Option<u64>, url: &'static str) {
        changes.next += 1;
        let id = changes.next;
        changes.list.push((
            id,
            write,
            Arc::new(move |content: &mut Map<String, Value>| {
                change_gif_favourites(content, &[gif(url)], true);
            }),
        ));
    }

    #[test]
    fn changes_apply_on_top_of_older_echoes_until_their_write_comes_back() {
        let mut changes = Changes::default();
        push(&mut changes, Some(1), "https://a");
        push(&mut changes, None, "https://b");
        let old = changes.view(map(json!({ "urls": [] })), "D");
        assert_eq!(favourite_urls(&old), ["https://b", "https://a"]);
        let first = map(json!({ "urls": ["https://a"], WRITES_KEY: { "D": 1 } }));
        assert_eq!(
            favourite_urls(&changes.view(first, "D")),
            ["https://b", "https://a"]
        );
        assert_eq!(changes.list.len(), 1);
    }

    #[test]
    fn other_devices_changes_show_under_ours() {
        let mut changes = Changes::default();
        push(&mut changes, None, "https://mine");
        let echo = map(json!({ "urls": ["https://theirs"], WRITES_KEY: { "E": 4 } }));
        assert_eq!(
            favourite_urls(&changes.view(echo, "D")),
            ["https://mine", "https://theirs"]
        );
    }

    #[test]
    fn the_write_counter_only_goes_up() {
        let mut content = map(json!({ WRITES_KEY: { "D": 3, "E": 9 } }));
        assert_eq!(count_write(&mut content, "D", 1), 4);
        assert_eq!(count_write(&mut content, "D", 7), 8);
        assert_eq!(content[WRITES_KEY]["E"], json!(9));
    }

    #[test]
    fn gif_favourites_drop_invalid_and_duplicate_urls() {
        let content = map(json!({ "urls": ["https://a", "http://b", "https://a", 3] }));
        assert_eq!(favourite_urls(&content), ["https://a"]);
    }

    #[test]
    fn gif_favourites_follow_what_older_versions_change() {
        let mut content = Map::new();
        for url in ["https://a", "mxc://s/b", "https://c"] {
            change_gif_favourites(&mut content, &[gif(url)], true);
        }
        assert_eq!(content["urls"], json!(["https://c", "https://a"]));
        assert_eq!(
            favourite_urls(&content),
            ["https://c", "mxc://s/b", "https://a"]
        );
        content.insert("urls".into(), json!(["https://d", "https://c"]));
        assert_eq!(
            favourite_urls(&content),
            ["https://d", "https://c", "mxc://s/b"]
        );
        change_gif_favourites(&mut content, &[gif("mxc://s/b")], false);
        assert_eq!(favourite_urls(&content), ["https://d", "https://c"]);
    }

    #[test]
    fn a_giphy_gif_has_one_link_however_it_was_found() {
        let link = "https://media.giphy.com/media/abc123/giphy.gif";
        for url in [
            link,
            "https://media1.giphy.com/media/v1.Y2lk/abc123/giphy.gif?cid=x",
        ] {
            assert_eq!(giphy_link(url).as_deref(), Some(link));
        }
        for url in [
            "http://media.giphy.com/media/abc123/giphy.gif",
            "https://evilgiphy.com/media/abc123/giphy.gif",
            "https://giphy.com.evil.org/media/abc123/giphy.gif",
            "https://giphy.com@evil.org/media/abc123/giphy.gif",
            "https://media.giphy.com/media/a%2Fb/giphy.gif",
        ] {
            assert_eq!(giphy_link(url), None, "{url}");
        }
    }

    #[test]
    fn recent_emoji_read_elements_entries_too() {
        let content = map(json!({ "recent_emoji": [
            { "emoji": "👍", "total": 3 },
            { "emoji": "wave", "label": "wave", "url": "mxc://a/b", "total": 1 },
            { "total": 2 },
        ] }));
        let list = recent_emoji(&content);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].label, None);
        assert_eq!(list[1].url.as_deref(), Some("mxc://a/b"));
    }

    #[test]
    fn recent_emoji_saved_as_an_image_address_become_images() {
        let content = map(json!({ "recent_emoji": [
            { "emoji": "mxc://a/b", "total": 2 },
            { "emoji": ":b:", "label": "b", "url": "mxc://a/b", "total": 1 },
        ] }));
        let list = recent_emoji(&content);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].emoji, ":b:");
        assert_eq!(list[0].label.as_deref(), Some("b"));
        assert_eq!(list[0].url.as_deref(), Some("mxc://a/b"));
        assert_eq!(list[0].total, Some(2));
    }
}
