use std::{ops::RangeInclusive, sync::Mutex};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::{
    synced_data::{as_map, count_write, writes_of},
    Error, Result, WizardClient,
};

const ACCOUNT_EVENT: &str = "org.wizardchat.settings";

#[cfg(any(target_os = "ios", target_os = "android"))]
const FORM_FACTOR_EVENT: &str = "org.wizardchat.settings.mobile";
#[cfg(not(any(target_os = "ios", target_os = "android")))]
const FORM_FACTOR_EVENT: &str = "org.wizardchat.settings.desktop";

const FORM_FACTOR_KEYS: [&str; 10] = [
    "messageLayout",
    "groupImages",
    "chatDensity",
    "chatFontSize",
    "alignOwnRight",
    "uiDensity",
    "showLastMessage",
    "streamerMode",
    "themedAppIcon",
    "spacesSidebar",
];

#[cfg(any(target_os = "ios", target_os = "android"))]
const LEGACY_FORM_FACTOR_KEYS: &[&str] = &["groupImages"];
#[cfg(not(any(target_os = "ios", target_os = "android")))]
const LEGACY_FORM_FACTOR_KEYS: &[&str] = &FORM_FACTOR_KEYS;

/// The app settings synced across the account's devices, or across the devices of one form
/// factor (layout and density). Every field is optional: unset or invalid values are left out,
/// and `updateSyncedSettings` only writes the fields that are set.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
pub struct SyncedSettings {
    /// A language code, or `system`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    /// `classic`, `modern` or `compact`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message_layout: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub typing_indicators: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub send_read_receipts: Option<bool>,
    /// `always`, `private` or `never`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_visibility: Option<String>,
    /// `always`, `screenshare` or `off`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub streamer_mode: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prettify_links: Option<bool>,
    /// `off`, `unencrypted` or `all` (rooms)
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link_previews: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub markdown: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_room_avatars: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merge_home_and_dms: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort_rooms_by_activity: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_presence_dots: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typegen", specta(type = Option<crate::rpc::types::RoleColors>))]
    pub role_colors: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_images: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub strip_photo_metadata: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compress_images: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub large_emoji: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emoticons_to_emoji: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_join_leave: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_profile_changes: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_themes: Option<Vec<Value>>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub light_theme: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dark_theme: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub themed_app_icon: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_font_size: Option<u32>,
    /// `compact`, `default` or `spacious`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_density: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub align_own_right: Option<bool>,
    /// `auto`, `12h` or `24h`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_format: Option<String>,
    /// `compact`, `default` or `spacious`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ui_density: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_last_message: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spaces_sidebar: Option<bool>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub autoplay_gifs: Option<bool>,
    /// `system`, `on` or `off`
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reduced_motion: Option<String>,
    /// The theme of versions before light and dark themes, read only
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theme: Option<String>,
    #[cfg_attr(feature = "typegen", specta(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_custom_theme: Option<String>,
}

impl SyncedSettings {
    fn from_content(content: &Map<String, Value>) -> Self {
        let bool_of = |key: &str| content.get(key).and_then(Value::as_bool);
        let string_of = |key: &str| content.get(key).and_then(Value::as_str);
        let one_of = |key: &str, allowed: &[&str]| {
            string_of(key)
                .filter(|value| allowed.contains(value))
                .map(str::to_owned)
        };
        let int_in = |key: &str, range: RangeInclusive<u64>| {
            content
                .get(key)
                .and_then(Value::as_u64)
                .filter(|value| range.contains(value))
                .and_then(|value| u32::try_from(value).ok())
        };
        let theme_slot = |key: &str| {
            string_of(key)
                .filter(|value| (1..=64).contains(&value.chars().count()))
                .map(str::to_owned)
        };
        Self {
            language: string_of("language")
                .filter(|value| !value.trim().is_empty())
                .map(str::to_owned),
            message_layout: one_of("messageLayout", &["classic", "modern", "compact"]),
            // Older versions of the iOS and Android apps called it `sendTyping`
            typing_indicators: bool_of("typingIndicators").or_else(|| bool_of("sendTyping")),
            send_read_receipts: bool_of("sendReadReceipts"),
            media_visibility: one_of("mediaVisibility", &["always", "private", "never"]),
            streamer_mode: one_of("streamerMode", &["always", "screenshare", "off"]),
            prettify_links: bool_of("prettifyLinks"),
            link_previews: one_of("linkPreviews", &["off", "unencrypted", "all"]),
            markdown: bool_of("markdown"),
            show_room_avatars: bool_of("showRoomAvatars"),
            merge_home_and_dms: bool_of("mergeHomeAndDms"),
            sort_rooms_by_activity: bool_of("sortRoomsByActivity"),
            show_presence_dots: bool_of("showPresenceDots"),
            role_colors: one_of("roleColors", &["names", "dot", "off"]),
            group_images: bool_of("groupImages"),
            strip_photo_metadata: bool_of("stripPhotoMetadata"),
            compress_images: bool_of("compressImages"),
            large_emoji: bool_of("largeEmoji"),
            emoticons_to_emoji: bool_of("emoticonsToEmoji"),
            show_join_leave: bool_of("showJoinLeave"),
            show_profile_changes: bool_of("showProfileChanges"),
            custom_themes: content
                .get("customThemes")
                .and_then(Value::as_array)
                .cloned(),
            light_theme: theme_slot("lightTheme"),
            dark_theme: theme_slot("darkTheme"),
            themed_app_icon: bool_of("themedAppIcon"),
            chat_font_size: int_in("chatFontSize", 8..=48),
            chat_density: one_of("chatDensity", &["compact", "default", "spacious"]),
            align_own_right: bool_of("alignOwnRight"),
            time_format: one_of("timeFormat", &["auto", "12h", "24h"]),
            ui_density: one_of("uiDensity", &["compact", "default", "spacious"]),
            show_last_message: bool_of("showLastMessage"),
            spaces_sidebar: bool_of("spacesSidebar"),
            autoplay_gifs: bool_of("autoplayGifs"),
            reduced_motion: one_of("reducedMotion", &["system", "on", "off"]),
            theme: string_of("theme").map(str::to_owned),
            active_custom_theme: string_of("activeCustomTheme").map(str::to_owned),
        }
    }
}

/// This device's changes count until the server sends back the write that carried them: every
/// write bumps this device's counter in `org.wizardchat.device_writes`, so an echo of an older write can't undo a
/// newer change. Writes go one at a time, and a write sends every change made so far.
#[derive(Default)]
pub(crate) struct SyncedSettingsState {
    write: futures_util::lock::Mutex<()>,
    pending: Mutex<std::collections::HashMap<&'static str, Pending>>,
}

#[derive(Default)]
struct Pending {
    changes: u64,
    writes: u64,
    keys: Map<String, Value>,
    owners: std::collections::HashMap<String, (u64, Option<u64>)>,
}

impl Pending {
    fn add(&mut self, changes: &Map<String, Value>) {
        self.changes += 1;
        for (key, value) in changes {
            self.keys.insert(key.clone(), value.clone());
            self.owners.insert(key.clone(), (self.changes, None));
        }
    }

    fn unsent(&self) -> Vec<(String, Value, u64)> {
        self.owners
            .iter()
            .filter(|(_, (_, write))| write.is_none())
            .map(|(key, (change, _))| (key.clone(), self.keys[key].clone(), *change))
            .collect()
    }

    fn sent(&mut self, unsent: &[(String, Value, u64)], write: u64) {
        self.writes = self.writes.max(write);
        for (key, _, change) in unsent {
            if let Some(owner) = self.owners.get_mut(key).filter(|o| o.0 == *change) {
                owner.1 = Some(write);
            }
        }
    }

    fn failed(&mut self, unsent: &[(String, Value, u64)]) {
        for (key, _, change) in unsent {
            if self.owners.get(key).is_some_and(|o| o.0 == *change) {
                self.owners.remove(key);
                self.keys.remove(key);
            }
        }
    }

    fn overlay(&mut self, mut content: Map<String, Value>, device: &str) -> Map<String, Value> {
        let confirmed = writes_of(&content, device);
        self.owners
            .retain(|_, (_, write)| write.is_none_or(|write| write > confirmed));
        self.keys.retain(|key, _| self.owners.contains_key(key));
        content.extend(self.keys.clone());
        content
    }
}

fn event_of(key: &str) -> &'static str {
    if FORM_FACTOR_KEYS.contains(&key) {
        FORM_FACTOR_EVENT
    } else {
        ACCOUNT_EVENT
    }
}

fn combine(
    mut account: Map<String, Value>,
    form_factor: &Map<String, Value>,
) -> Map<String, Value> {
    for key in FORM_FACTOR_KEYS {
        match form_factor.get(key) {
            Some(value) => {
                account.insert(key.into(), value.clone());
            }
            None if LEGACY_FORM_FACTOR_KEYS.contains(&key) => {}
            None => {
                account.remove(key);
            }
        }
    }
    account
}

impl WizardClient {
    fn with_pending(
        &self,
        account: Map<String, Value>,
        form_factor: Map<String, Value>,
    ) -> SyncedSettings {
        let device = self.device_key();
        let mut pending = self.synced_settings.pending.lock().unwrap();
        let account = pending
            .entry(ACCOUNT_EVENT)
            .or_default()
            .overlay(account, &device);
        let form_factor = pending
            .entry(FORM_FACTOR_EVENT)
            .or_default()
            .overlay(form_factor, &device);
        SyncedSettings::from_content(&combine(account, &form_factor))
    }

    async fn stored_account_data(&self, event_type: &str) -> Result<Option<Value>> {
        match self.cached_account_data(event_type).await? {
            Some(content) => Ok(Some(content)),
            None => self.account_data(event_type).await,
        }
    }

    pub async fn synced_settings(&self) -> Result<SyncedSettings> {
        let _write = self.synced_settings.write.lock().await;
        let account = self.stored_account_data(ACCOUNT_EVENT).await?;
        let form_factor = self.stored_account_data(FORM_FACTOR_EVENT).await?;
        Ok(self.with_pending(as_map(account), as_map(form_factor)))
    }

    async fn move_form_factor_settings(&self) -> Result<()> {
        let _write = self.synced_settings.write.lock().await;
        if self.account_data(FORM_FACTOR_EVENT).await?.is_some() {
            return Ok(());
        }
        let account = as_map(self.account_data(ACCOUNT_EVENT).await?);
        let moved: Map<String, Value> = LEGACY_FORM_FACTOR_KEYS
            .iter()
            .filter_map(|key| Some((key.to_string(), account.get(*key)?.clone())))
            .collect();
        if moved.is_empty() {
            return Ok(());
        }
        self.set_account_data(FORM_FACTOR_EVENT, Value::Object(moved))
            .await
    }

    /// Calls `on_change` with the settings now and whenever they change.
    pub async fn watch_synced_settings(&self, on_change: impl FnMut(SyncedSettings)) -> Result<()> {
        if let Err(error) = self.move_form_factor_settings().await {
            tracing::warn!("couldn't move the form factor settings: {error}");
        }
        let state = Mutex::new((None, None, on_change));
        let changed = |account: Option<Map<String, Value>>,
                       form_factor: Option<Map<String, Value>>| {
            let mut state = state.lock().unwrap();
            let (known_account, known_form_factor, on_change) = &mut *state;
            if let Some(account) = account {
                *known_account = Some(account);
            }
            if let Some(form_factor) = form_factor {
                *known_form_factor = Some(form_factor);
            }
            if let (Some(account), Some(form_factor)) = (known_account, known_form_factor) {
                on_change(self.with_pending(account.clone(), form_factor.clone()));
            }
        };
        let (account, form_factor) = futures_util::future::join(
            self.watch_account_data(ACCOUNT_EVENT, |content| {
                changed(Some(as_map(content)), None)
            }),
            self.watch_account_data(FORM_FACTOR_EVENT, |content| {
                changed(None, Some(as_map(content)))
            }),
        )
        .await;
        account.and(form_factor)
    }

    /// Writes the fields that are set and keeps the rest, including keys this version doesn't
    /// know.
    pub async fn update_synced_settings(&self, changes: SyncedSettings) -> Result<()> {
        let Value::Object(changes) =
            serde_json::to_value(changes).map_err(|e| Error::Sdk(e.to_string()))?
        else {
            return Ok(());
        };
        let mut events: Vec<&'static str> = Vec::new();
        {
            let mut by_event: std::collections::HashMap<&'static str, Map<String, Value>> =
                Default::default();
            for (key, value) in changes {
                by_event
                    .entry(event_of(&key))
                    .or_default()
                    .insert(key, value);
            }
            let mut pending = self.synced_settings.pending.lock().unwrap();
            for (event, changes) in by_event {
                pending.entry(event).or_default().add(&changes);
                events.push(event);
            }
        }
        if events.is_empty() {
            return Ok(());
        }
        let _write = self.synced_settings.write.lock().await;
        let mut result = Ok(());
        for event in events {
            if let Err(error) = self.write_pending(event).await {
                result = Err(error);
            }
        }
        result
    }

    async fn write_pending(&self, event: &'static str) -> Result<()> {
        let (unsent, written) = {
            let pending = self.synced_settings.pending.lock().unwrap();
            let Some(pending) = pending.get(event) else {
                return Ok(());
            };
            (pending.unsent(), pending.writes)
        };
        if unsent.is_empty() {
            return Ok(());
        }
        let device = self.device_key();
        let result = async {
            let mut content = as_map(self.account_data(event).await?);
            for (key, value, _) in &unsent {
                content.insert(key.clone(), value.clone());
            }
            let write = count_write(&mut content, &device, written);
            self.set_account_data(event, Value::Object(content))
                .await
                .map(|()| write)
        }
        .await;
        let mut pending = self.synced_settings.pending.lock().unwrap();
        let pending = pending.entry(event).or_default();
        match result {
            Ok(write) => {
                pending.sent(&unsent, write);
                Ok(())
            }
            Err(error) => {
                pending.failed(&unsent);
                Err(error)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::{combine, Pending, SyncedSettings, LEGACY_FORM_FACTOR_KEYS};

    fn parse(content: Value) -> SyncedSettings {
        SyncedSettings::from_content(content.as_object().unwrap())
    }

    #[test]
    fn reads_valid_values_and_drops_invalid_ones() {
        let settings = parse(json!({
            "language": "de",
            "messageLayout": "compact",
            "roleColors": "dot",
            "chatFontSize": 16,
            "reducedMotion": "sometimes",
            "timeFormat": "12h",
            "chatDensity": "huge",
            "largeEmoji": "yes",
            "lightTheme": "",
            "unknown": true,
        }));
        assert_eq!(settings.language.as_deref(), Some("de"));
        assert_eq!(settings.message_layout.as_deref(), Some("compact"));
        assert_eq!(settings.role_colors.as_deref(), Some("dot"));
        assert_eq!(settings.chat_font_size, Some(16));
        assert_eq!(settings.reduced_motion, None);
        assert_eq!(settings.time_format.as_deref(), Some("12h"));
        assert_eq!(settings.chat_density, None);
        assert_eq!(settings.large_emoji, None);
        assert_eq!(settings.light_theme, None);
    }

    #[test]
    fn typing_indicators_fall_back_to_the_old_key() {
        assert_eq!(
            parse(json!({ "sendTyping": false })).typing_indicators,
            Some(false)
        );
        assert_eq!(
            parse(json!({ "sendTyping": false, "typingIndicators": true })).typing_indicators,
            Some(true)
        );
    }

    #[test]
    fn only_set_fields_are_written() {
        let changes = SyncedSettings {
            typing_indicators: Some(false),
            ..Default::default()
        };
        assert_eq!(
            serde_json::to_value(changes).unwrap(),
            json!({ "typingIndicators": false })
        );
    }

    fn map(content: Value) -> serde_json::Map<String, Value> {
        content.as_object().unwrap().clone()
    }

    #[test]
    fn an_echo_of_an_older_write_keeps_newer_changes() {
        let mut pending = Pending::default();
        pending.add(&map(json!({ "typingIndicators": false })));
        let first = pending.unsent();
        pending.sent(&first, 1);
        pending.add(&map(json!({ "largeEmoji": false })));
        let echo = json!({ "typingIndicators": false, "largeEmoji": true, "org.wizardchat.device_writes": { "D": 1 } });
        assert_eq!(pending.overlay(map(echo), "D")["largeEmoji"], json!(false));
    }

    #[test]
    fn a_change_counts_until_its_own_write_comes_back() {
        let mut pending = Pending::default();
        pending.add(&map(json!({ "typingIndicators": true })));
        let first = pending.unsent();
        pending.sent(&first, 1);
        pending.add(&map(json!({ "typingIndicators": false })));
        let second = pending.unsent();
        pending.sent(&second, 2);
        pending.add(&map(json!({ "typingIndicators": true })));
        let third = pending.unsent();
        pending.sent(&third, 3);
        for (write, value) in [(1, true), (2, false)] {
            let echo = json!({ "typingIndicators": value, "org.wizardchat.device_writes": { "D": write } });
            assert_eq!(
                pending.overlay(map(echo), "D")["typingIndicators"],
                json!(true)
            );
        }
        let echo = json!({ "typingIndicators": true, "org.wizardchat.device_writes": { "D": 3 } });
        pending.overlay(map(echo), "D");
        let other_device = json!({ "typingIndicators": false, "org.wizardchat.device_writes": { "D": 3, "E": 1 } });
        assert_eq!(
            pending.overlay(map(other_device), "D")["typingIndicators"],
            json!(false)
        );
    }

    #[test]
    fn one_write_sends_every_change_so_far() {
        let mut pending = Pending::default();
        pending.add(&map(json!({ "typingIndicators": false })));
        pending.add(&map(
            json!({ "largeEmoji": false, "typingIndicators": true }),
        ));
        let mut unsent = pending.unsent();
        unsent.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            unsent,
            vec![
                ("largeEmoji".into(), json!(false), 2),
                ("typingIndicators".into(), json!(true), 2)
            ]
        );
        pending.sent(&unsent, 1);
        assert!(pending.unsent().is_empty());
    }

    #[test]
    fn a_failed_write_drops_only_its_own_changes() {
        let mut pending = Pending::default();
        pending.add(&map(json!({ "typingIndicators": false })));
        let first = pending.unsent();
        pending.add(&map(json!({ "typingIndicators": true })));
        pending.failed(&first);
        assert_eq!(
            pending.overlay(map(json!({})), "D")["typingIndicators"],
            json!(true)
        );
    }

    #[test]
    fn form_factor_settings_replace_the_account_copies() {
        let account =
            map(json!({ "messageLayout": "classic", "groupImages": false, "markdown": true }));
        let combined = combine(account.clone(), &map(json!({ "messageLayout": "compact" })));
        assert_eq!(combined["messageLayout"], json!("compact"));
        assert_eq!(combined["markdown"], json!(true));
        assert_eq!(combined.get("groupImages"), Some(&json!(false)));
        let without = combine(account, &map(json!({})));
        assert_eq!(
            without.contains_key("messageLayout"),
            LEGACY_FORM_FACTOR_KEYS.contains(&"messageLayout")
        );
    }
}
