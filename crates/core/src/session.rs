use serde::{Deserialize, Serialize};

/// Everything needed to restore a signed-in client. Apps store it securely and hand it back to
/// [`crate::WizardClient::restore`] on the next start.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub homeserver_url: String,
    pub user_id: String,
    pub device_id: String,
    pub access_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub refresh_token: Option<String>,
    /// Set for next-generation (OAuth) sign-ins; needed to refresh tokens
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub oauth_client_id: Option<String>,
}

/// Where the client keeps its state, crypto keys and caches.
///
/// `location` is an IndexedDB database name on the web and a directory path on native platforms.
/// The passphrase encrypts the stores at rest and must stay the same for a given location.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct StoreConfig {
    pub location: String,
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub passphrase: Option<String>,
    /// Don't share keys with, or read messages from, devices their owner hasn't verified
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub exclude_insecure_devices: bool,
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub manual_encryption_setup: bool,
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub process_name: Option<String>,
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub cache_location: Option<String>,
    /// For the notification extension: load only this room and keep memory use and request
    /// times low, so a push is handled within the extension's time and memory limits
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub push_room: Option<String>,
    /// For the web: another tab already has this store open, so keep what can't be shared to
    /// this one
    #[serde(default)]
    #[cfg_attr(feature = "typegen", specta(optional))]
    pub extra_tab: bool,
}
