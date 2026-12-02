//! Room widgets: web apps pinned to a room. Written as Element's `im.vector.modular.widgets`, which
//! other clients read too; `m.widget` and this app's older `m.room.widget` are read as well.

use matrix_sdk::ruma::{
    api::client::state::{get_state_event_for_key, get_state_events},
    events::{AnySyncStateEvent, StateEventType},
    serde::Raw,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

use crate::{Error, Result, WizardClient};

pub(crate) const WIDGET_EVENT: &str = "im.vector.modular.widgets";
const WIDGET_EVENT_STABLE: &str = "m.widget";
const WIDGET_EVENT_OLD: &str = "m.room.widget";
const WIDGET_EVENTS: [&str; 3] = [WIDGET_EVENT, WIDGET_EVENT_STABLE, WIDGET_EVENT_OLD];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Widget {
    pub id: String,
    /// `m.custom`, `m.jitsi`, `m.etherpad`, ...
    pub kind: String,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub name: Option<String>,
    /// The URL as stored, with `$placeholders`
    pub url: String,
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub creator: Option<String>,
    pub data: Value,
}

fn parse_widget(event: &Value) -> Option<Widget> {
    let content = event.get("content")?;
    // A widget without a type isn't one
    let kind = content
        .get("type")
        .and_then(Value::as_str)
        .filter(|k| !k.is_empty())?;
    let url = content.get("url")?.as_str()?;
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return None;
    }
    Some(Widget {
        id: event.get("state_key")?.as_str()?.to_owned(),
        kind: kind.to_owned(),
        name: content
            .get("name")
            .and_then(Value::as_str)
            .filter(|n| !n.is_empty())
            .map(ToOwned::to_owned),
        url: url.to_owned(),
        creator: content
            .get("creatorUserId")
            .and_then(Value::as_str)
            .or_else(|| event.get("sender")?.as_str())
            .map(ToOwned::to_owned),
        data: content.get("data").cloned().unwrap_or_else(|| json!({})),
    })
}

/// Fills in the widget URL's `$placeholders` (from the spec and from the widget's data).
pub(crate) fn fill_url(widget: &Widget, values: &[(&str, &str)]) -> String {
    let mut url = widget.url.clone();
    let mut pairs: Vec<(String, String)> = values
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect();
    if let Some(data) = widget.data.as_object() {
        for (key, value) in data {
            if let Some(value) = value.as_str() {
                pairs.push((key.clone(), value.to_owned()));
            }
        }
    }
    // Longest first, so `$matrix_room_id` isn't eaten by a shorter key
    pairs.sort_by_key(|(k, _)| std::cmp::Reverse(k.len()));
    for (key, value) in pairs {
        let encoded: String = url::form_urlencoded::byte_serialize(value.as_bytes()).collect();
        url = url.replace(&format!("${key}"), &encoded);
    }
    url
}

/// A widget offered in the "Add widget" gallery. Apps show their own name and icon per `id`.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct WidgetTemplate {
    pub id: String,
    pub kind: String,
    /// The user pastes a link; otherwise the widget is created fresh
    pub needs_link: bool,
}

const TEMPLATES: [(&str, &str, bool); 8] = [
    ("whiteboard", "m.custom", false),
    ("spotify", "spotify", true),
    ("googleCalendar", "googlecalendar", true),
    ("googleDocs", "googledocs", true),
    ("etherpad", "m.etherpad", true),
    ("openStreetMap", "m.custom", true),
    ("tradingView", "tradingview", true),
    ("custom", "m.custom", true),
];

pub fn widget_templates() -> Vec<WidgetTemplate> {
    TEMPLATES
        .iter()
        .map(|(id, kind, needs_link)| WidgetTemplate {
            id: (*id).to_owned(),
            kind: (*kind).to_owned(),
            needs_link: *needs_link,
        })
        .collect()
}

fn web_url(link: &str) -> Option<Url> {
    let link = link.trim();
    let url = Url::parse(link)
        .or_else(|_| Url::parse(&format!("https://{link}")))
        .ok()?;
    (matches!(url.scheme(), "https" | "http") && url.host_str().is_some()).then_some(url)
}

fn segments(url: &Url) -> Vec<&str> {
    url.path_segments()
        .map(|s| s.filter(|p| !p.is_empty()).collect())
        .unwrap_or_default()
}

fn query(url: &Url, key: &str) -> Option<String> {
    url.query_pairs()
        .find(|(k, v)| k == key && !v.is_empty())
        .map(|(_, v)| v.into_owned())
}

fn token(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn spotify_url(link: &str) -> Option<String> {
    let url = web_url(link)?;
    if url.host_str() != Some("open.spotify.com") {
        return None;
    }
    let parts: Vec<&str> = segments(&url)
        .into_iter()
        .filter(|p| *p != "embed" && !p.starts_with("intl-"))
        .collect();
    match parts.as_slice() {
        [kind @ ("track" | "album" | "playlist" | "episode" | "show" | "artist"), id, ..]
            if token(id) =>
        {
            Some(format!("https://open.spotify.com/embed/{kind}/{id}"))
        }
        _ => None,
    }
}

fn calendar_embed(calendar: &str) -> String {
    let mut url = Url::parse("https://calendar.google.com/calendar/embed").expect("valid URL");
    url.query_pairs_mut().append_pair("src", calendar);
    url.into()
}

fn google_calendar_url(link: &str) -> Option<String> {
    let link = link.trim();
    if !link.contains('/') && link.contains('@') && !link.contains(char::is_whitespace) {
        return Some(calendar_embed(link));
    }
    let url = web_url(link)?;
    if url.host_str() != Some("calendar.google.com") {
        return None;
    }
    if segments(&url).ends_with(&["embed"]) && query(&url, "src").is_some() {
        return Some(url.into());
    }
    if let Some(src) = query(&url, "src") {
        return Some(calendar_embed(&src));
    }
    use base64::Engine;
    let cid = query(&url, "cid")?;
    let decoded = base64::engine::general_purpose::STANDARD_NO_PAD
        .decode(cid.trim_end_matches('='))
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .filter(|id| id.contains('@'))
        .unwrap_or(cid);
    Some(calendar_embed(&decoded))
}

fn google_docs_url(link: &str) -> Option<String> {
    let url = web_url(link)?;
    if url.host_str() != Some("docs.google.com") {
        return None;
    }
    match segments(&url).as_slice() {
        [kind @ ("document" | "spreadsheets" | "presentation" | "forms" | "drawings"), "d", id, ..]
            if token(id) =>
        {
            Some(format!("https://docs.google.com/{kind}/d/{id}/edit"))
        }
        _ => None,
    }
}

fn coordinates(text: &str) -> Option<(f64, f64)> {
    let (lat, lon) = text.split_once(',')?;
    let lat: f64 = lat.trim().parse().ok()?;
    let lon: f64 = lon.trim().parse().ok()?;
    ((-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon)).then_some((lat, lon))
}

fn map_embed(lat: f64, lon: f64, zoom: f64, marker: bool) -> String {
    let span_lon = 360.0 / 2f64.powf(zoom.clamp(1.0, 19.0));
    let span_lat = span_lon * lat.to_radians().cos() / 2.0;
    let mut url = Url::parse("https://www.openstreetmap.org/export/embed.html").expect("valid URL");
    url.query_pairs_mut()
        .append_pair(
            "bbox",
            &format!(
                "{:.5},{:.5},{:.5},{:.5}",
                (lon - span_lon).max(-180.0),
                (lat - span_lat).max(-90.0),
                (lon + span_lon).min(180.0),
                (lat + span_lat).min(90.0)
            ),
        )
        .append_pair("layer", "mapnik");
    if marker {
        url.query_pairs_mut()
            .append_pair("marker", &format!("{lat:.5},{lon:.5}"));
    }
    url.into()
}

/// An OpenStreetMap link (`#map=zoom/lat/lon`, optionally `mlat`/`mlon`), an embed link,
/// `geo:` URI or plain `lat, lon` coordinates.
fn open_street_map_url(link: &str) -> Option<String> {
    let link = link.trim();
    if let Some((lat, lon)) = coordinates(link.strip_prefix("geo:").unwrap_or(link)) {
        return Some(map_embed(lat, lon, 16.0, true));
    }
    let url = web_url(link)?;
    if !matches!(
        url.host_str(),
        Some("openstreetmap.org" | "www.openstreetmap.org" | "osm.org")
    ) {
        return None;
    }
    if segments(&url) == ["export", "embed.html"] && query(&url, "bbox").is_some() {
        return Some(url.into());
    }
    let marker = query(&url, "mlat")
        .zip(query(&url, "mlon"))
        .and_then(|(lat, lon)| coordinates(&format!("{lat},{lon}")));
    let view = url
        .fragment()
        .and_then(|f| f.split('&').find_map(|p| p.strip_prefix("map=")))
        .and_then(|m| {
            let mut parts = m.split('/');
            let zoom: f64 = parts.next()?.parse().ok()?;
            let (lat, lon) = coordinates(&format!("{},{}", parts.next()?, parts.next()?))?;
            Some((zoom, lat, lon))
        });
    match (view, marker) {
        (Some((zoom, _, _)), Some((lat, lon))) => Some(map_embed(lat, lon, zoom, true)),
        (Some((zoom, lat, lon)), None) => Some(map_embed(lat, lon, zoom, false)),
        (None, Some((lat, lon))) => Some(map_embed(lat, lon, 16.0, true)),
        (None, None) => None,
    }
}

fn ticker(symbol: &str) -> Option<String> {
    let symbol = symbol.trim().to_ascii_uppercase();
    let valid = !symbol.is_empty()
        && symbol.len() <= 40
        && symbol
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '.' | '_' | '!' | '-'));
    valid.then_some(symbol)
}

/// A TradingView chart for a symbol like `BTCUSD` or `NASDAQ:AAPL`, or a TradingView link to one.
/// Theme and language follow the app's.
fn trading_view_url(link: &str) -> Option<String> {
    let link = link.trim();
    let symbol = if link.contains('/') {
        let url = web_url(link)?;
        let host = url.host_str()?;
        if host != "tradingview.com" && !host.ends_with(".tradingview.com") {
            return None;
        }
        match segments(&url).as_slice() {
            ["symbols", symbol, ..] => ticker(&symbol.replacen('-', ":", 1)),
            _ => query(&url, "symbol").and_then(|s| ticker(&s)),
        }
    } else {
        ticker(link)
    }?;
    let symbol: String = url::form_urlencoded::byte_serialize(symbol.as_bytes()).collect();
    Some(format!(
        "https://s.tradingview.com/widgetembed/?symbol={symbol}&interval=D&style=1&theme=$org.matrix.msc2873.client_theme&locale=$org.matrix.msc2873.client_language"
    ))
}

fn whiteboard_url() -> Result<String> {
    let mut room = [0u8; 10];
    let mut key = [0u8; 16];
    getrandom::fill(&mut room)
        .and_then(|()| getrandom::fill(&mut key))
        .map_err(|e| Error::Sdk(e.to_string()))?;
    use base64::Engine;
    let room: String = room.iter().map(|b| format!("{b:02x}")).collect();
    let key = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(key);
    Ok(format!("https://excalidraw.com/#room={room},{key}"))
}

/// The widget URL for a gallery entry, from the link the user pasted.
pub(crate) fn template_url(template: &str, link: Option<&str>) -> Result<String> {
    let link = link.unwrap_or_default();
    let url = match template {
        "whiteboard" => return whiteboard_url(),
        "spotify" => spotify_url(link),
        "googleCalendar" => google_calendar_url(link),
        "googleDocs" => google_docs_url(link),
        "openStreetMap" => open_street_map_url(link),
        "tradingView" => trading_view_url(link),
        "etherpad" | "custom" => web_url(link).map(Into::into),
        other => return Err(Error::InvalidId(format!("unknown widget template {other}"))),
    };
    url.ok_or(Error::InvalidWidgetLink)
}

impl WizardClient {
    /// Read from the server: sliding sync doesn't send widget state.
    pub async fn widgets(&self, room_id: &str) -> Result<Vec<Widget>> {
        let room = self.room(room_id)?;
        let response = self
            .sdk()
            .send(get_state_events::v3::Request::new(
                room.room_id().to_owned(),
            ))
            .await?;
        let mut events: Vec<(usize, Value)> = response
            .room_state
            .into_iter()
            .filter_map(|raw| raw.deserialize_as_unchecked::<Value>().ok())
            .filter_map(|event| {
                let kind = event.get("type").and_then(Value::as_str)?;
                let rank = WIDGET_EVENTS.iter().position(|t| *t == kind)?;
                Some((rank, event))
            })
            .collect();
        events.sort_by_key(|(rank, _)| *rank);
        let mut widgets: Vec<Widget> = Vec::new();
        for (_, event) in events {
            if let Some(widget) = parse_widget(&event) {
                if !widgets.iter().any(|w| w.id == widget.id) {
                    widgets.push(widget);
                }
            }
        }
        widgets.sort_by(|a, b| a.name.cmp(&b.name).then(a.id.cmp(&b.id)));
        Ok(widgets)
    }

    /// Calls `on_widgets` with the room's widgets now and whenever they change.
    pub async fn watch_widgets(
        &self,
        room_id: &str,
        mut on_widgets: impl FnMut(Vec<Widget>),
    ) -> Result<()> {
        let room = self.room(room_id)?;
        let (sender, mut receiver) = futures_channel::mpsc::unbounded::<()>();
        let handle = self.sdk().add_room_event_handler(
            room.room_id(),
            move |raw: Raw<AnySyncStateEvent>| {
                let sender = sender.clone();
                async move {
                    let kind = raw
                        .get_field::<String>("type")
                        .ok()
                        .flatten()
                        .unwrap_or_default();
                    if WIDGET_EVENTS.contains(&kind.as_str()) {
                        let _ = sender.unbounded_send(());
                    }
                }
            },
        );
        let _guard = self.sdk().event_handler_drop_guard(handle);
        loop {
            on_widgets(self.widgets(room_id).await?);
            if futures_util::StreamExt::next(&mut receiver).await.is_none() {
                return Ok(());
            }
        }
    }

    /// Adds a widget from the gallery; returns its id.
    pub async fn add_widget(
        &self,
        room_id: &str,
        template: &str,
        name: &str,
        link: Option<&str>,
    ) -> Result<String> {
        let kind = TEMPLATES
            .iter()
            .find(|(id, ..)| *id == template)
            .map(|(_, kind, _)| *kind)
            .ok_or_else(|| Error::InvalidId(format!("unknown widget template {template}")))?;
        let url = template_url(template, link)?;
        let id = format!("wizardchat_{}", matrix_sdk::ruma::TransactionId::new());
        let content = json!({
            "type": kind,
            "url": url,
            "name": name.trim(),
            "data": {},
            "creatorUserId": self.sdk().user_id().map(ToString::to_string),
            "id": id,
            "waitForIframeLoad": true,
        });
        self.room(room_id)?
            .send_state_event_raw(WIDGET_EVENT, &id, content)
            .await?;
        Ok(id)
    }

    /// Renames a widget and changes its URL, keeping the rest of it. A widget stored under another
    /// type moves to Element's, so other clients see it.
    pub async fn edit_widget(&self, room_id: &str, id: &str, name: &str, url: &str) -> Result<()> {
        let url = web_url(url).ok_or(Error::InvalidWidgetLink)?;
        let room = self.room(room_id)?;
        for event_type in WIDGET_EVENTS {
            let Some(mut content) = self.widget_content(room_id, event_type, id).await else {
                continue;
            };
            content["name"] = json!(name.trim());
            content["url"] = json!(url.as_str());
            room.send_state_event_raw(WIDGET_EVENT, id, content).await?;
            if event_type != WIDGET_EVENT {
                room.send_state_event_raw(event_type, id, json!({})).await?;
            }
            return Ok(());
        }
        Err(Error::InvalidId(format!("unknown widget {id}")))
    }

    async fn widget_content(&self, room_id: &str, event_type: &str, id: &str) -> Option<Value> {
        let room = self.room(room_id).ok()?;
        let request = get_state_event_for_key::v3::Request::new(
            room.room_id().to_owned(),
            StateEventType::from(event_type),
            id.to_owned(),
        );
        let response = self.sdk().send(request).await.ok()?;
        serde_json::from_str::<Value>(response.event_or_content.get())
            .ok()
            .filter(|c| c.as_object().is_some_and(|o| !o.is_empty()))
    }

    pub async fn remove_widget(&self, room_id: &str, id: &str) -> Result<()> {
        let room = self.room(room_id)?;
        for event_type in WIDGET_EVENTS {
            if self.widget_content(room_id, event_type, id).await.is_some() {
                room.send_state_event_raw(event_type, id, json!({})).await?;
            }
        }
        Ok(())
    }

    /// The URL to load for a widget, with this user's and room's details filled in.
    pub async fn widget_url(
        &self,
        room_id: &str,
        widget: &Widget,
        theme: &str,
        language: &str,
    ) -> Result<String> {
        let user_id = self
            .sdk()
            .user_id()
            .map(ToString::to_string)
            .unwrap_or_default();
        let profile = self.own_profile().await.ok();
        let display_name = profile
            .as_ref()
            .and_then(|p| p.display_name.clone())
            .unwrap_or_default();
        let avatar_url = profile.and_then(|p| p.avatar_url).unwrap_or_default();
        Ok(fill_url(
            widget,
            &[
                ("matrix_user_id", &user_id),
                ("matrix_room_id", room_id),
                ("matrix_display_name", &display_name),
                ("matrix_avatar_url", &avatar_url),
                ("matrix_widget_id", &widget.id),
                ("org.matrix.msc2873.client_id", "org.wizardchat"),
                ("org.matrix.msc2873.client_theme", theme),
                ("org.matrix.msc2873.client_language", language),
            ],
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_fills_widgets() {
        let event = json!({
            "state_key": "w1", "sender": "@a:x",
            "content": { "type": "m.custom", "url": "https://w.example/?room=$matrix_room_id&u=$matrix_user_id&pad=$padName", "name": "Pad", "data": { "padName": "notes 1" } },
        });
        let widget = parse_widget(&event).unwrap();
        assert_eq!(widget.creator.as_deref(), Some("@a:x"));
        assert_eq!(
            fill_url(
                &widget,
                &[("matrix_room_id", "!r:x"), ("matrix_user_id", "@a:x")]
            ),
            "https://w.example/?room=%21r%3Ax&u=%40a%3Ax&pad=notes+1"
        );
        let script = json!({ "state_key": "w2", "content": { "url": "javascript:alert(1)" } });
        assert!(parse_widget(&script).is_none());
        assert!(parse_widget(&json!({ "state_key": "w3", "content": {} })).is_none());
        let untyped = json!({ "state_key": "w4", "content": { "url": "https://w.example/" } });
        assert!(parse_widget(&untyped).is_none());
    }

    #[test]
    fn turns_links_into_widget_urls() {
        let url = |t: &str, l: &str| template_url(t, Some(l)).ok();
        assert_eq!(
            url(
                "spotify",
                "https://open.spotify.com/intl-de/album/4aawyAB9vmqN3uQ7FjRGTy?si=1"
            ),
            Some("https://open.spotify.com/embed/album/4aawyAB9vmqN3uQ7FjRGTy".to_owned())
        );
        assert_eq!(url("spotify", "https://open.spotify.com/user/x"), None);
        let holidays = Some(
            "https://calendar.google.com/calendar/embed?src=en.german%23holiday%40group.v.calendar.google.com"
                .to_owned(),
        );
        assert_eq!(
            url(
                "googleCalendar",
                "en.german#holiday@group.v.calendar.google.com"
            ),
            holidays
        );
        assert_eq!(
            url("googleCalendar", "https://calendar.google.com/calendar/u/0?cid=ZW4uZ2VybWFuI2hvbGlkYXlAZ3JvdXAudi5jYWxlbmRhci5nb29nbGUuY29t"),
            holidays
        );
        assert_eq!(
            url(
                "googleDocs",
                "https://docs.google.com/spreadsheets/d/abc-DEF_1/edit#gid=0"
            ),
            Some("https://docs.google.com/spreadsheets/d/abc-DEF_1/edit".to_owned())
        );
        let map = url(
            "openStreetMap",
            "https://www.openstreetmap.org/#map=15/52.52000/13.40500",
        )
        .unwrap();
        assert!(map.starts_with("https://www.openstreetmap.org/export/embed.html?bbox=13.39"));
        assert!(!map.contains("marker"));
        let pinned = url(
            "openStreetMap",
            "https://www.openstreetmap.org/?mlat=52.52&mlon=13.405#map=17/52.52/13.405",
        )
        .unwrap();
        assert!(pinned.ends_with("&marker=52.52000%2C13.40500"));
        assert!(url("openStreetMap", "52.52, 13.405")
            .unwrap()
            .contains("marker="));
        assert!(url("openStreetMap", "geo:52.52,13.405").is_some());
        assert_eq!(url("openStreetMap", "91, 0"), None);
        assert_eq!(
            url("openStreetMap", "https://www.openstreetmap.org/node/1"),
            None
        );
        let aapl = Some("https://s.tradingview.com/widgetembed/?symbol=NASDAQ%3AAAPL&interval=D&style=1&theme=$org.matrix.msc2873.client_theme&locale=$org.matrix.msc2873.client_language".to_owned());
        assert_eq!(url("tradingView", "nasdaq:aapl"), aapl);
        assert_eq!(
            url(
                "tradingView",
                "https://www.tradingview.com/symbols/NASDAQ-AAPL/"
            ),
            aapl
        );
        assert_eq!(
            url(
                "tradingView",
                "https://de.tradingview.com/chart/abc/?symbol=NASDAQ%3AAAPL"
            ),
            aapl
        );
        assert!(url("tradingView", "BTCUSD")
            .unwrap()
            .contains("symbol=BTCUSD&"));
        assert_eq!(url("tradingView", "<script>"), None);
        assert_eq!(url("custom", "javascript:alert(1)"), None);
        assert_eq!(
            url("custom", "pad.example.org/p/x"),
            Some("https://pad.example.org/p/x".to_owned())
        );
        let board = template_url("whiteboard", None).unwrap();
        assert!(board.starts_with("https://excalidraw.com/#room="));
        assert_eq!(
            board.len(),
            "https://excalidraw.com/#room=".len() + 20 + 1 + 22
        );
    }
}
