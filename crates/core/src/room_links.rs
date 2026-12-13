use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use matrix_sdk::ruma::{api::client::room::get_summary, OwnedServerName, RoomOrAliasId};
use tokio::sync::{OnceCell, Semaphore};

use crate::{Error, Result, WizardClient};

const MAX_LOOKUPS: usize = 3;

pub(crate) struct RoomLinkNames {
    names: Mutex<HashMap<String, Arc<OnceCell<Option<String>>>>>,
    lookups: Semaphore,
}

impl Default for RoomLinkNames {
    fn default() -> Self {
        Self {
            names: Mutex::new(HashMap::new()),
            lookups: Semaphore::new(MAX_LOOKUPS),
        }
    }
}

fn servers(target: &RoomOrAliasId, via: &[String]) -> Vec<OwnedServerName> {
    let mut servers: Vec<OwnedServerName> = Vec::new();
    for server in via
        .iter()
        .filter_map(|s| OwnedServerName::try_from(s.as_str()).ok())
    {
        if !servers.contains(&server) {
            servers.push(server);
        }
    }
    if servers.is_empty() {
        servers.extend(target.server_name().map(ToOwned::to_owned));
    }
    servers
}

fn label(name: Option<String>, alias: Option<String>) -> Option<String> {
    name.map(|n| n.trim().to_owned())
        .filter(|n| !n.is_empty())
        .or(alias)
}

impl WizardClient {
    /// The name of a room or space a link points to, from its summary (MSC3266). `None` when
    /// the server doesn't know it, won't show it, or doesn't support summaries.
    pub async fn room_link_name(&self, room_id: &str, via: &[String]) -> Result<Option<String>> {
        let target =
            <&RoomOrAliasId>::try_from(room_id).map_err(|e| Error::InvalidId(e.to_string()))?;
        let cell = self
            .room_link_names
            .names
            .lock()
            .unwrap()
            .entry(target.as_str().to_owned())
            .or_default()
            .clone();
        let name = cell
            .get_or_try_init(|| async {
                let _permit = self
                    .room_link_names
                    .lookups
                    .acquire()
                    .await
                    .map_err(|e| Error::Sdk(e.to_string()))?;
                let request =
                    get_summary::v1::Request::new(target.to_owned(), servers(target, via));
                match self.sdk().send(request).await {
                    Ok(response) => Ok(label(
                        response.summary.name,
                        response.summary.canonical_alias.map(|a| a.to_string()),
                    )),
                    // Transport failures may pass, so only answers from the server are cached
                    Err(e) if e.as_client_api_error().is_some() => Ok(None),
                    Err(e) => Err(Error::from(e)),
                }
            })
            .await?;
        Ok(name.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn via_servers_are_deduplicated_and_fall_back_to_the_room_server() {
        let target = <&RoomOrAliasId>::try_from("!a:example.org").unwrap();
        let via = [
            "x.org".to_owned(),
            "x.org".to_owned(),
            "bad server".to_owned(),
        ];
        assert_eq!(servers(target, &via), vec!["x.org"]);
        assert_eq!(servers(target, &[]), vec!["example.org"]);
        let v12 = <&RoomOrAliasId>::try_from("!kXR4UQcNTgp2HjG_uMftxdMHfbVD").unwrap();
        assert!(servers(v12, &[]).is_empty());
    }

    #[test]
    fn label_prefers_the_name_over_the_alias() {
        assert_eq!(
            label(Some(" Books ".into()), Some("#b:x".into())),
            Some("Books".into())
        );
        assert_eq!(
            label(Some(" ".into()), Some("#b:x".into())),
            Some("#b:x".into())
        );
        assert_eq!(label(None, None), None);
    }
}
