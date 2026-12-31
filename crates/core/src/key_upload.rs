// SDK workaround (0.21): matrix-sdk backs up the key of a sent message only with a later sync response,
// which can take longer than it takes to log out

use std::time::Duration;

use futures_util::{
    future::{abortable, AbortHandle},
    FutureExt, StreamExt,
};
use matrix_sdk::{executor::spawn, sleep::sleep, timeout::timeout, Client};

/// Lets keys that arrive together go up together
const UPLOAD_DELAY: Duration = Duration::from_millis(500);

/// Backs up new message keys as soon as this device has them
pub(crate) fn start(client: &Client) -> AbortHandle {
    let client = client.downgrade();
    let (upload, handle) = abortable(async move {
        let keys = match client.get() {
            Some(client) => client.encryption().room_keys_received_stream().await,
            None => None,
        };
        let Some(keys) = keys else { return };
        let mut keys = Box::pin(keys);
        while keys.next().await.is_some() {
            sleep(UPLOAD_DELAY).await;
            while let Some(Some(_)) = keys.next().now_or_never() {}
            let Some(client) = client.get() else { return };
            finish(&client, Duration::from_secs(60)).await;
        }
    });
    spawn(async move {
        let _ = upload.await;
    });
    handle
}

/// Waits until every message key is backed up, but not longer than `limit`
pub(crate) async fn finish(client: &Client, limit: Duration) {
    let backups = client.encryption().backups();
    if !backups.are_enabled().await {
        return;
    }
    match timeout(async { backups.wait_for_steady_state().await }, limit).await {
        Ok(Ok(())) => {}
        Ok(Err(error)) => tracing::warn!("couldn't back up message keys: {error}"),
        Err(_) => tracing::warn!("backing up message keys took too long"),
    }
}
