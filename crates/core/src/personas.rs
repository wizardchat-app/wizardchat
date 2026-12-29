use std::collections::{HashMap, VecDeque};
use std::sync::{LazyLock, Mutex};

use matrix_sdk::{
    media::{MediaFormat, MediaRequestParameters},
    ruma::{
        events::{room::MediaSource, GlobalAccountDataEventType, RoomAccountDataEventType},
        serde::Raw,
        OwnedMxcUri,
    },
    Client, Room,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::{persona::PersonaView, Error, Result, WizardClient};

pub(crate) const PROFILE_KEY: &str = "com.beeper.per_message_profile";
const CATALOG_V3: &str = "fi.mau.msc4461.per_message_profiles.v3";
const CATALOG_STABLE: &str = "m.per_message_profiles";
const CATALOG_V2: &str = "fi.mau.msc4461.per_message_profiles.v2";
const READ_ORDER: [&str; 3] = [CATALOG_V3, CATALOG_STABLE, CATALOG_V2];
const MAX_FIELD_BYTES: usize = 255;
const RECENT_SENDS: usize = 64;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PersonaTrigger {
    pub prefix: Option<String>,
    pub suffix: Option<String>,
    pub keep_trigger: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SavedPersona {
    pub id: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
    pub triggers: Vec<PersonaTrigger>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PersonaCatalog {
    pub personas: Vec<SavedPersona>,
    pub default_id: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RoomPersona {
    pub room_default: Option<String>,
    pub active: Option<SavedPersona>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct DraftPersona {
    pub persona: Option<SavedPersona>,
    pub text: String,
    pub triggered: bool,
}

static CATALOG_WRITES: LazyLock<Mutex<HashMap<String, Value>>> = LazyLock::new(Default::default);
type RoomWrites = HashMap<(String, String), Option<String>>;

static ROOM_WRITES: LazyLock<Mutex<RoomWrites>> = LazyLock::new(Default::default);
static ENCRYPTED_AVATARS: LazyLock<Mutex<HashMap<String, Value>>> = LazyLock::new(Default::default);
static RECENT: LazyLock<Mutex<VecDeque<(String, PersonaView)>>> = LazyLock::new(Default::default);

fn clean(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= MAX_FIELD_BYTES && !s.contains('\0'))
        .map(ToOwned::to_owned)
}

fn non_empty(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

fn triggers_of(profile: &Value) -> Vec<PersonaTrigger> {
    if let Some(list) = profile.get("triggers").and_then(Value::as_array) {
        return list
            .iter()
            .map(|t| PersonaTrigger {
                prefix: non_empty(t.get("prefix")),
                suffix: non_empty(t.get("suffix")),
                keep_trigger: t.get("keep_trigger").and_then(Value::as_bool) == Some(true),
            })
            .filter(|t| t.prefix.is_some() || t.suffix.is_some())
            .collect();
    }
    profile
        .pointer("/trigger/prefix")
        .and_then(Value::as_array)
        .map(|prefixes| {
            prefixes
                .iter()
                .filter_map(|p| non_empty(Some(p)))
                .map(|prefix| PersonaTrigger {
                    prefix: Some(prefix),
                    ..Default::default()
                })
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn personas_of(content: &Value) -> Vec<SavedPersona> {
    content
        .get("profiles")
        .and_then(Value::as_array)
        .map(|profiles| {
            profiles
                .iter()
                .filter_map(|p| {
                    Some(SavedPersona {
                        id: clean(p.get("id"))?,
                        display_name: clean(p.get("displayname")),
                        avatar_url: p
                            .get("avatar_url")
                            .and_then(Value::as_str)
                            .filter(|u| u.starts_with("mxc://"))
                            .map(ToOwned::to_owned),
                        triggers: triggers_of(p),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn default_of(content: Option<&Value>) -> Option<String> {
    content?
        .get("default_profile_id")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
}

fn trigger_text(persona: &SavedPersona, text: &str) -> Option<String> {
    persona.triggers.iter().find_map(|trigger| {
        let prefix = trigger.prefix.as_deref().unwrap_or_default();
        let suffix = trigger.suffix.as_deref().unwrap_or_default();
        let fits = text.len() >= prefix.len() + suffix.len()
            && text.starts_with(prefix)
            && text.ends_with(suffix);
        if !fits {
            return None;
        }
        let rest = if trigger.keep_trigger {
            text.to_owned()
        } else {
            text[prefix.len()..text.len() - suffix.len()]
                .trim()
                .to_owned()
        };
        (!rest.trim().is_empty()).then_some(rest)
    })
}

pub(crate) fn resolve(
    personas: &[SavedPersona],
    room_default: Option<&str>,
    global_default: Option<&str>,
    text: &str,
) -> DraftPersona {
    for persona in personas {
        if let Some(rest) = trigger_text(persona, text) {
            return DraftPersona {
                persona: Some(persona.clone()),
                text: rest,
                triggered: true,
            };
        }
    }
    let wanted = room_default.or(global_default).filter(|id| !id.is_empty());
    DraftPersona {
        persona: wanted.and_then(|id| personas.iter().find(|p| p.id == id).cloned()),
        text: text.to_owned(),
        triggered: false,
    }
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub(crate) fn body_with_fallback(name: &str, body: &str) -> String {
    format!("{name}: {body}")
}

pub(crate) fn html_with_fallback(name: &str, html: &str) -> String {
    let fallback = format!(
        "<strong data-mx-profile-fallback>{}: </strong>",
        escape_html(name)
    );
    match html.strip_prefix("<p>") {
        Some(rest) => format!("<p>{fallback}{rest}"),
        None => format!("{fallback}{html}"),
    }
}

fn leading_tags(html: &str) -> usize {
    let mut at = 0;
    while html[at..].starts_with('<') {
        match html[at..].find('>') {
            Some(end) => at += end + 1,
            None => break,
        }
    }
    at
}

fn trailing_tags(html: &str) -> usize {
    let mut end = html.len();
    while html[..end].ends_with('>') {
        match html[..end].rfind('<') {
            Some(start) => end = start,
            None => break,
        }
    }
    end
}

pub(crate) fn html_without_trigger(html: &str, trigger: &PersonaTrigger) -> Option<String> {
    let mut html = html.to_owned();
    if let Some(prefix) = trigger.prefix.as_deref() {
        let start = leading_tags(&html);
        let escaped = escape_html(prefix.trim_end());
        if !html[start..].starts_with(&escaped) {
            return None;
        }
        let rest = html[start + escaped.len()..].trim_start().to_owned();
        html.replace_range(start.., &rest);
    }
    if let Some(suffix) = trigger.suffix.as_deref() {
        let end = trailing_tags(&html);
        let escaped = escape_html(suffix.trim_start());
        if !html[..end].ends_with(&escaped) {
            return None;
        }
        let kept = html[..end - escaped.len()].trim_end().to_owned();
        html.replace_range(..end, &kept);
    }
    Some(html)
}

fn matched_trigger<'a>(persona: &'a SavedPersona, text: &str) -> Option<&'a PersonaTrigger> {
    persona.triggers.iter().find(|trigger| {
        trigger_text(
            &SavedPersona {
                triggers: vec![(*trigger).clone()],
                ..Default::default()
            },
            text,
        )
        .is_some()
    })
}

fn user_key(client: &Client) -> String {
    client
        .user_id()
        .map(ToString::to_string)
        .unwrap_or_default()
}

async fn cached_global(client: &Client) -> Option<Value> {
    for key in READ_ORDER {
        let raw = client
            .account()
            .account_data_raw(GlobalAccountDataEventType::from(key))
            .await
            .ok()
            .flatten();
        if let Some(content) = raw.and_then(|r| r.deserialize_as::<Value>().ok()) {
            return Some(content);
        }
    }
    None
}

async fn global_content(client: &Client) -> Option<Value> {
    let cached = cached_global(client).await;
    let user = user_key(client);
    let mut writes = CATALOG_WRITES.lock().expect("persona writes");
    match writes.get(&user) {
        Some(written) if Some(written) == cached.as_ref() => {
            let written = written.clone();
            writes.remove(&user);
            Some(written)
        }
        Some(written) => Some(written.clone()),
        None => cached,
    }
}

async fn room_content(room: &Room) -> Option<Value> {
    for key in [CATALOG_V3, CATALOG_STABLE] {
        let raw = room
            .account_data(RoomAccountDataEventType::from(key))
            .await
            .ok()
            .flatten();
        if let Some(content) = raw
            .and_then(|r| r.deserialize_as_unchecked::<Value>().ok())
            .and_then(|event| event.get("content").cloned())
        {
            return Some(content);
        }
    }
    None
}

async fn room_default(room: &Room, content: Option<&Value>) -> Option<String> {
    let cached = default_of(content);
    let key = (user_key(&room.client()), room.room_id().to_string());
    let mut writes = ROOM_WRITES.lock().expect("persona writes");
    match writes.get(&key) {
        Some(written) if *written == cached => {
            writes.remove(&key);
            cached
        }
        Some(written) => written.clone(),
        None => cached,
    }
}

struct Choice {
    personas: Vec<SavedPersona>,
    room_default: Option<String>,
    global_default: Option<String>,
}

async fn choice_for(room: &Room) -> Choice {
    let global = global_content(&room.client()).await;
    let room_data = room_content(room).await;
    let mut personas = room_data.as_ref().map(personas_of).unwrap_or_default();
    for persona in global.as_ref().map(personas_of).unwrap_or_default() {
        if !personas.iter().any(|p| p.id == persona.id) {
            personas.push(persona);
        }
    }
    Choice {
        personas,
        room_default: room_default(room, room_data.as_ref()).await,
        global_default: default_of(global.as_ref()),
    }
}

impl Choice {
    fn resolve(&self, text: &str) -> DraftPersona {
        resolve(
            &self.personas,
            self.room_default.as_deref(),
            self.global_default.as_deref(),
            text,
        )
    }
}

async fn encrypted_avatar(client: &Client, mxc: &str) -> Option<Value> {
    if let Some(file) = ENCRYPTED_AVATARS.lock().expect("avatars").get(mxc) {
        return Some(file.clone());
    }
    let store_key = format!("wizardchat.persona_avatar:{mxc}");
    let stored = client
        .state_store()
        .get_custom_value(store_key.as_bytes())
        .await
        .ok()
        .flatten()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
    let file = match stored {
        Some(file) => file,
        None => {
            let uri: OwnedMxcUri = mxc.into();
            let request = MediaRequestParameters {
                source: MediaSource::Plain(uri),
                format: MediaFormat::File,
            };
            let bytes = client
                .media()
                .get_media_content(&request, true)
                .await
                .map_err(|e| tracing::warn!("couldn't download the persona avatar: {e}"))
                .ok()?;
            let mut reader = std::io::Cursor::new(bytes);
            let uploaded = client
                .upload_encrypted_file(&mut reader)
                .await
                .map_err(|e| tracing::warn!("couldn't encrypt the persona avatar: {e}"))
                .ok()?;
            let file = serde_json::to_value(uploaded).ok()?;
            let _ = client
                .state_store()
                .set_custom_value(
                    store_key.as_bytes(),
                    serde_json::to_vec(&file).unwrap_or_default(),
                )
                .await;
            file
        }
    };
    ENCRYPTED_AVATARS
        .lock()
        .expect("avatars")
        .insert(mxc.to_owned(), file.clone());
    Some(file)
}

pub(crate) struct Outgoing {
    pub profile: Value,
    pub name: Option<String>,
}

impl Outgoing {
    pub(crate) async fn new(room: &Room, persona: &SavedPersona, fallback: bool) -> Self {
        let mut profile = Map::new();
        profile.insert("id".into(), json!(persona.id));
        let name = persona
            .display_name
            .clone()
            .filter(|n| !n.trim().is_empty());
        if let Some(name) = &name {
            profile.insert("displayname".into(), json!(name));
        }
        if let Some(mxc) = &persona.avatar_url {
            let encrypted = room
                .latest_encryption_state()
                .await
                .is_ok_and(|state| state.is_encrypted());
            match encrypted {
                true => match encrypted_avatar(&room.client(), mxc).await {
                    Some(file) => {
                        profile.insert("avatar_file".into(), file);
                    }
                    None => {
                        profile.insert("avatar_url".into(), json!(mxc));
                    }
                },
                false => {
                    profile.insert("avatar_url".into(), json!(mxc));
                }
            }
        }
        let name = name.filter(|_| fallback);
        if name.is_some() {
            profile.insert("has_fallback".into(), json!(true));
        }
        Outgoing {
            profile: Value::Object(profile),
            name,
        }
    }

    pub(crate) fn extra(&self) -> Map<String, Value> {
        let mut map = Map::new();
        map.insert(PROFILE_KEY.into(), self.profile.clone());
        map
    }

    pub(crate) fn view(&self) -> Option<PersonaView> {
        crate::persona::persona_in(Some(&json!({ PROFILE_KEY: self.profile })))
    }
}

pub(crate) async fn outgoing_text(
    room: &Room,
    body: &str,
    html: Option<&str>,
) -> (Option<SavedPersona>, String, Option<String>) {
    let choice = choice_for(room).await;
    let draft = choice.resolve(body);
    let Some(persona) = draft.persona else {
        return (None, body.to_owned(), html.map(ToOwned::to_owned));
    };
    if !draft.triggered {
        return (Some(persona), body.to_owned(), html.map(ToOwned::to_owned));
    }
    let html = match (html, matched_trigger(&persona, body)) {
        (Some(html), Some(trigger)) if !trigger.keep_trigger => html_without_trigger(html, trigger),
        (html, _) => html.map(ToOwned::to_owned),
    };
    (Some(persona), draft.text, html)
}

pub(crate) async fn outgoing_default(room: &Room) -> Option<SavedPersona> {
    choice_for(room).await.resolve("").persona
}

pub(crate) fn remember_sent(body: &str, view: Option<PersonaView>) {
    let Some(view) = view else { return };
    let mut recent = RECENT.lock().expect("recent personas");
    recent.retain(|(sent, _)| sent != body);
    recent.push_back((body.to_owned(), view));
    while recent.len() > RECENT_SENDS {
        recent.pop_front();
    }
}

pub(crate) fn sent_persona(body: &str) -> Option<PersonaView> {
    RECENT
        .lock()
        .expect("recent personas")
        .iter()
        .find(|(sent, _)| sent == body)
        .map(|(_, view)| view.clone())
}

pub(crate) fn take_profile(content: &mut Value, extra: &mut Map<String, Value>) {
    if let Some(profile) = content.as_object_mut().and_then(|m| m.remove(PROFILE_KEY)) {
        extra.insert(PROFILE_KEY.into(), profile);
    }
}

pub(crate) fn stamped<T: Serialize + serde::de::DeserializeOwned>(
    content: T,
    msgtype: Option<&str>,
    outgoing: &Outgoing,
    extra: &mut Map<String, Value>,
) -> Result<T> {
    let mut value = serde_json::to_value(&content).map_err(|e| Error::Sdk(e.to_string()))?;
    let added = match (msgtype, value.as_object_mut()) {
        (Some(kind), Some(map)) if !map.contains_key("msgtype") => {
            map.insert("msgtype".into(), json!(kind));
            true
        }
        _ => false,
    };
    stamp_content(&mut value, outgoing);
    take_profile(&mut value, extra);
    if let Some(body) = value.get("body").and_then(Value::as_str) {
        remember_sent(body, outgoing.view());
    }
    if added {
        value.as_object_mut().map(|m| m.remove("msgtype"));
    }
    serde_json::from_value(value).map_err(|e| Error::Sdk(e.to_string()))
}

pub(crate) fn profile_of(content: &Value) -> Option<&Value> {
    let content = content.get("m.new_content").unwrap_or(content);
    crate::persona::KEYS
        .iter()
        .find_map(|key| content.get(*key))
        .filter(|p| p.is_object())
}

impl Outgoing {
    pub(crate) fn kept(profile: &Value) -> Self {
        let name = profile
            .get("has_fallback")
            .and_then(Value::as_bool)
            .filter(|f| *f)
            .and_then(|_| clean(profile.get("displayname")));
        Outgoing {
            profile: profile.clone(),
            name,
        }
    }
}

pub(crate) fn stamp_edit(content: &mut Value, outgoing: &Outgoing) {
    let Some(new_content) = content.get_mut("m.new_content") else {
        return;
    };
    crate::persona::KEYS.iter().for_each(|key| {
        new_content.as_object_mut().map(|m| m.remove(*key));
    });
    stamp_content(new_content, outgoing);
    if let Some(body) = new_content.get("body").and_then(Value::as_str) {
        remember_sent(body, outgoing.view());
    }
    let profile = new_content[PROFILE_KEY].clone();
    edit_fallback(content);
    if let Some(map) = content.as_object_mut() {
        map.insert(PROFILE_KEY.into(), profile);
    }
}

/// The text of an edit for apps that don't know edits
pub(crate) fn edit_fallback(content: &mut Value) {
    let new_content = content["m.new_content"].clone();
    let Some(map) = content.as_object_mut() else {
        return;
    };
    for key in ["body", "formatted_body"] {
        match new_content.get(key).and_then(Value::as_str) {
            Some(text) => map.insert(key.into(), json!(format!("* {text}"))),
            None => map.remove(key),
        };
    }
}

pub(crate) fn register_encrypted_avatar(file: &Value) -> Option<String> {
    let url = file
        .get("url")
        .and_then(Value::as_str)
        .filter(|u| u.starts_with("mxc://"))?;
    ENCRYPTED_AVATARS
        .lock()
        .expect("avatars")
        .entry(url.to_owned())
        .or_insert_with(|| file.clone());
    Some(url.to_owned())
}

pub(crate) fn encrypted_avatar_source(mxc: &str) -> Option<MediaSource> {
    let file = ENCRYPTED_AVATARS
        .lock()
        .expect("avatars")
        .get(mxc)
        .cloned()?;
    serde_json::from_value(json!({ "file": file })).ok()
}

pub(crate) fn stamp_content(content: &mut Value, outgoing: &Outgoing) {
    let Some(map) = content.as_object_mut() else {
        return;
    };
    let texty = matches!(
        map.get("msgtype").and_then(Value::as_str),
        Some("m.text" | "m.notice" | "m.emote")
    );
    let captioned = map
        .get("filename")
        .and_then(Value::as_str)
        .is_some_and(|f| map.get("body").and_then(Value::as_str) != Some(f));
    let mut profile = outgoing.profile.clone();
    match (&outgoing.name, texty || captioned) {
        (Some(name), true) => {
            if let Some(body) = map.get("body").and_then(Value::as_str) {
                let body = body_with_fallback(name, body);
                map.insert("body".into(), json!(body));
            }
            if let Some(html) = map.get("formatted_body").and_then(Value::as_str) {
                let html = html_with_fallback(name, html);
                map.insert("formatted_body".into(), json!(html));
            }
        }
        _ => {
            if let Some(p) = profile.as_object_mut() {
                p.remove("has_fallback");
            }
        }
    }
    map.insert(PROFILE_KEY.into(), profile);
}

fn catalog_of(content: Option<&Value>) -> PersonaCatalog {
    PersonaCatalog {
        personas: content.map(personas_of).unwrap_or_default(),
        default_id: default_of(content).filter(|id| !id.is_empty()),
    }
}

fn profile_json(existing: Option<&Value>, persona: &SavedPersona) -> Value {
    let mut map = existing
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    map.remove("trigger");
    map.insert("id".into(), json!(persona.id));
    match persona
        .display_name
        .as_deref()
        .filter(|n| !n.trim().is_empty())
    {
        Some(name) => map.insert("displayname".into(), json!(name)),
        None => map.remove("displayname"),
    };
    match &persona.avatar_url {
        Some(url) => map.insert("avatar_url".into(), json!(url)),
        None => map.remove("avatar_url"),
    };
    map.insert(
        "triggers".into(),
        Value::Array(
            persona
                .triggers
                .iter()
                .filter(|t| t.prefix.is_some() || t.suffix.is_some())
                .map(|t| {
                    let mut trigger = Map::new();
                    if let Some(prefix) = &t.prefix {
                        trigger.insert("prefix".into(), json!(prefix));
                    }
                    if let Some(suffix) = &t.suffix {
                        trigger.insert("suffix".into(), json!(suffix));
                    }
                    if t.keep_trigger {
                        trigger.insert("keep_trigger".into(), json!(true));
                    }
                    Value::Object(trigger)
                })
                .collect(),
        ),
    );
    Value::Object(map)
}

fn normalized(content: Option<Value>) -> Map<String, Value> {
    let mut map = content
        .and_then(|c| c.as_object().cloned())
        .unwrap_or_default();
    let profiles: Vec<Value> = map
        .get("profiles")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|p| {
            let persona = personas_of(&json!({ "profiles": [p.clone()] })).pop()?;
            Some(profile_json(Some(&p), &persona))
        })
        .collect();
    map.insert("profiles".into(), Value::Array(profiles));
    map
}

fn validate(persona: &SavedPersona) -> Result<()> {
    let ok = |s: &str| !s.contains('\0') && s.len() <= MAX_FIELD_BYTES;
    if persona.id.trim().is_empty() || !ok(&persona.id) {
        return Err(Error::InvalidId("persona id".into()));
    }
    if persona.display_name.as_deref().is_some_and(|n| !ok(n)) {
        return Err(Error::InvalidId("persona name".into()));
    }
    if persona
        .avatar_url
        .as_deref()
        .is_some_and(|u| !u.starts_with("mxc://"))
    {
        return Err(Error::InvalidId("persona avatar".into()));
    }
    Ok(())
}

impl WizardClient {
    async fn fresh_catalog(&self) -> Result<Option<Value>> {
        for key in READ_ORDER {
            if let Some(content) = self.account_data(key).await? {
                return Ok(Some(content));
            }
        }
        Ok(None)
    }

    async fn write_catalog(&self, content: Map<String, Value>) -> Result<PersonaCatalog> {
        let content = Value::Object(content);
        let raw = Raw::new(&content)
            .map_err(|e| Error::Sdk(e.to_string()))?
            .cast_unchecked();
        self.sdk()
            .account()
            .set_account_data_raw(GlobalAccountDataEventType::from(CATALOG_V3), raw)
            .await?;
        CATALOG_WRITES
            .lock()
            .expect("persona writes")
            .insert(user_key(self.sdk()), content.clone());
        Ok(catalog_of(Some(&content)))
    }

    pub async fn persona_catalog(&self) -> Result<PersonaCatalog> {
        Ok(catalog_of(self.fresh_catalog().await?.as_ref()))
    }

    pub async fn save_persona(&self, persona: SavedPersona) -> Result<PersonaCatalog> {
        validate(&persona)?;
        let mut content = normalized(self.fresh_catalog().await?);
        let profiles = content
            .entry("profiles")
            .or_insert_with(|| Value::Array(vec![]))
            .as_array_mut()
            .expect("profiles array");
        match profiles
            .iter_mut()
            .find(|p| p.get("id").and_then(Value::as_str) == Some(persona.id.as_str()))
        {
            Some(existing) => *existing = profile_json(Some(existing), &persona),
            None => profiles.push(profile_json(None, &persona)),
        }
        self.write_catalog(content).await
    }

    pub async fn delete_persona(&self, id: &str) -> Result<PersonaCatalog> {
        let mut content = normalized(self.fresh_catalog().await?);
        if let Some(profiles) = content.get_mut("profiles").and_then(Value::as_array_mut) {
            profiles.retain(|p| p.get("id").and_then(Value::as_str) != Some(id));
        }
        if content.get("default_profile_id").and_then(Value::as_str) == Some(id) {
            content.insert("default_profile_id".into(), Value::Null);
        }
        self.write_catalog(content).await
    }

    pub async fn move_persona(&self, id: &str, index: u32) -> Result<PersonaCatalog> {
        let mut content = normalized(self.fresh_catalog().await?);
        if let Some(profiles) = content.get_mut("profiles").and_then(Value::as_array_mut) {
            if let Some(from) = profiles
                .iter()
                .position(|p| p.get("id").and_then(Value::as_str) == Some(id))
            {
                let profile = profiles.remove(from);
                let to = (index as usize).min(profiles.len());
                profiles.insert(to, profile);
            }
        }
        self.write_catalog(content).await
    }

    pub async fn set_default_persona(&self, id: Option<String>) -> Result<PersonaCatalog> {
        let mut content = normalized(self.fresh_catalog().await?);
        content.insert(
            "default_profile_id".into(),
            id.map_or(Value::Null, Value::String),
        );
        self.write_catalog(content).await
    }

    pub async fn room_persona(&self, room_id: &str) -> Result<RoomPersona> {
        let room = self.room(room_id)?;
        let choice = choice_for(&room).await;
        Ok(RoomPersona {
            room_default: choice.room_default.clone(),
            active: choice.resolve("").persona,
        })
    }

    pub async fn set_room_persona(&self, room_id: &str, id: Option<String>) -> Result<RoomPersona> {
        let room = self.room(room_id)?;
        let mut content = room_content(&room)
            .await
            .and_then(|c| c.as_object().cloned())
            .unwrap_or_default();
        match &id {
            Some(id) => content.insert("default_profile_id".into(), json!(id)),
            None => content.insert("default_profile_id".into(), Value::Null),
        };
        let raw = Raw::new(&Value::Object(content))
            .map_err(|e| Error::Sdk(e.to_string()))?
            .cast_unchecked();
        room.set_account_data_raw(RoomAccountDataEventType::from(CATALOG_V3), raw)
            .await?;
        ROOM_WRITES
            .lock()
            .expect("persona writes")
            .insert((user_key(self.sdk()), room.room_id().to_string()), id);
        self.room_persona(room_id).await
    }

    pub async fn watch_personas(&self, mut on_change: impl FnMut(PersonaCatalog)) -> Result<()> {
        let fallback = self.persona_catalog().await.unwrap_or_default();
        self.watch_account_data(CATALOG_V3, |content| {
            on_change(match content {
                Some(content) => catalog_of(Some(&content)),
                None => fallback.clone(),
            })
        })
        .await
    }

    pub async fn draft_persona(&self, room_id: &str, text: &str) -> Result<DraftPersona> {
        let room = self.room(room_id)?;
        Ok(choice_for(&room).await.resolve(text))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cat() -> SavedPersona {
        SavedPersona {
            id: "cat".into(),
            display_name: Some("Cat".into()),
            avatar_url: None,
            triggers: vec![
                PersonaTrigger {
                    prefix: Some("c: ".into()),
                    ..Default::default()
                },
                PersonaTrigger {
                    prefix: Some("meow ".into()),
                    suffix: Some(" meow".into()),
                    keep_trigger: true,
                },
            ],
        }
    }

    fn dog() -> SavedPersona {
        SavedPersona {
            id: "dog".into(),
            display_name: Some("Dog".into()),
            avatar_url: None,
            triggers: vec![PersonaTrigger {
                suffix: Some(" -d".into()),
                ..Default::default()
            }],
        }
    }

    #[test]
    fn triggers_pick_and_strip() {
        let all = [cat(), dog()];
        let draft = resolve(&all, None, None, "c: hello");
        assert_eq!(draft.persona.unwrap().id, "cat");
        assert_eq!(draft.text, "hello");
        assert!(draft.triggered);
        let draft = resolve(&all, None, None, "woof -d");
        assert_eq!(
            (draft.persona.unwrap().id, draft.text),
            ("dog".into(), "woof".into())
        );
        let draft = resolve(&all, None, None, "meow hi meow");
        assert_eq!(draft.text, "meow hi meow");
        assert!(resolve(&all, None, None, "c:hello").persona.is_none());
        assert!(resolve(&all, None, None, "c: ").persona.is_none());
    }

    #[test]
    fn defaults_follow_room_then_account() {
        let all = [cat(), dog()];
        assert_eq!(
            resolve(&all, None, Some("dog"), "hi").persona.unwrap().id,
            "dog"
        );
        assert_eq!(
            resolve(&all, Some("cat"), Some("dog"), "hi")
                .persona
                .unwrap()
                .id,
            "cat"
        );
        assert!(resolve(&all, Some(""), Some("dog"), "hi").persona.is_none());
        assert!(resolve(&all, None, Some("gone"), "hi").persona.is_none());
        assert!(!resolve(&all, None, Some("dog"), "hi").triggered);
    }

    #[test]
    fn reads_v3_and_v2_catalogs() {
        let v3 = json!({"profiles": [
            {"id": "cat", "displayname": "Cat", "avatar_url": "mxc://a/b",
             "triggers": [{"prefix": "c: "}, {"suffix": "", "keep_trigger": true}]},
            {"displayname": "no id"}
        ], "default_profile_id": "cat"});
        let personas = personas_of(&v3);
        assert_eq!(personas.len(), 1);
        assert_eq!(personas[0].triggers.len(), 1);
        assert_eq!(catalog_of(Some(&v3)).default_id.as_deref(), Some("cat"));
        let v2 = json!({"profiles": [{"id": "dog", "displayname": "Dog", "trigger": {"prefix": ["d:", ""]}}]});
        assert_eq!(
            personas_of(&v2)[0].triggers[0].prefix.as_deref(),
            Some("d:")
        );
    }

    #[test]
    fn saving_keeps_unknown_fields_and_converts_v2_triggers() {
        let existing = json!({"id": "dog", "displayname": "Dog", "trigger": {"prefix": ["d:"]},
                              "net.f0rest.biography": "hi"});
        let mut persona = personas_of(&json!({"profiles": [existing.clone()]}))
            .pop()
            .unwrap();
        persona.display_name = Some("Doggo".into());
        let saved = profile_json(Some(&existing), &persona);
        assert_eq!(saved["net.f0rest.biography"], "hi");
        assert_eq!(saved["displayname"], "Doggo");
        assert!(saved.get("trigger").is_none());
        assert_eq!(saved["triggers"][0]["prefix"], "d:");
    }

    #[test]
    fn fallbacks_and_trigger_removal_in_html() {
        assert_eq!(body_with_fallback("Cat", "hi"), "Cat: hi");
        assert_eq!(
            html_with_fallback("C<a>t", "<p>hi</p>"),
            "<p><strong data-mx-profile-fallback>C&lt;a&gt;t: </strong>hi</p>"
        );
        let prefix = PersonaTrigger {
            prefix: Some("c: ".into()),
            ..Default::default()
        };
        assert_eq!(
            html_without_trigger("<p>c: <b>hi</b></p>", &prefix).as_deref(),
            Some("<p><b>hi</b></p>")
        );
        let suffix = PersonaTrigger {
            suffix: Some(" <d>".into()),
            ..Default::default()
        };
        assert_eq!(
            html_without_trigger("<em>woof &lt;d&gt;</em>", &suffix).as_deref(),
            Some("<em>woof</em>")
        );
        assert!(html_without_trigger("<p>x c: hi</p>", &prefix).is_none());
    }

    #[test]
    fn stamping_adds_fallbacks_only_where_they_fit() {
        let outgoing = Outgoing {
            profile: json!({"id": "cat", "displayname": "Cat", "has_fallback": true}),
            name: Some("Cat".into()),
        };
        let mut text = json!({"msgtype": "m.text", "body": "hi", "format": "org.matrix.custom.html", "formatted_body": "<p>hi</p>"});
        stamp_content(&mut text, &outgoing);
        assert_eq!(text["body"], "Cat: hi");
        assert_eq!(
            text["formatted_body"],
            "<p><strong data-mx-profile-fallback>Cat: </strong>hi</p>"
        );
        assert_eq!(text[PROFILE_KEY]["has_fallback"], true);
        let mut image = json!({"msgtype": "m.image", "body": "a.png", "filename": "a.png"});
        stamp_content(&mut image, &outgoing);
        assert_eq!(image["body"], "a.png");
        assert!(image[PROFILE_KEY].get("has_fallback").is_none());
        let mut captioned = json!({"msgtype": "m.image", "body": "look", "filename": "a.png"});
        stamp_content(&mut captioned, &outgoing);
        assert_eq!(captioned["body"], "Cat: look");
    }
}
