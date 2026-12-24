use std::{collections::HashMap, time::Duration};

use matrix_sdk::{
    executor::spawn,
    send_queue::{LocalEcho, LocalEchoContent},
    sleep::sleep,
    Client,
};
use tokio::sync::broadcast::error::RecvError;
use tracing::{info, warn};

const FIRST_DELAY_SECS: u64 = 2;
const MAX_DELAY_SECS: u64 = 60;
const CALM_AFTER_MS: u64 = 120_000;

pub(crate) fn watch_send_errors(client: Client) {
    let mut errors = client.send_queue().subscribe_errors();
    let weak = client.downgrade();
    spawn(async move {
        match client.send_queue().local_echoes().await {
            Ok(rooms) => {
                for echoes in rooms.into_values() {
                    drop_rejected_side_requests(echoes).await;
                }
            }
            Err(err) => warn!("couldn't load unsent requests: {err}"),
        }
        drop(client);
        let mut attempts: HashMap<String, (u32, u64)> = HashMap::new();
        loop {
            let error = errors.recv().await;
            let Some(client) = weak.get() else { break };
            let error = match error {
                Ok(error) => error,
                Err(RecvError::Lagged(_)) => {
                    if client.send_queue().is_enabled() {
                        client.send_queue().set_enabled(true).await;
                    }
                    continue;
                }
                Err(RecvError::Closed) => break,
            };
            let Some(room) = client.get_room(&error.room_id) else {
                continue;
            };
            if !error.is_recoverable {
                if let Ok((echoes, _)) = room.send_queue().subscribe().await {
                    drop_rejected_side_requests(echoes).await;
                }
                continue;
            }
            let now = u64::from(matrix_sdk::ruma::MilliSecondsSinceUnixEpoch::now().0);
            let entry = attempts
                .entry(error.room_id.to_string())
                .or_insert((0, now));
            if now.saturating_sub(entry.1) > CALM_AFTER_MS {
                entry.0 = 0;
            }
            entry.1 = now;
            let delay = (FIRST_DELAY_SECS << entry.0.min(5)).min(MAX_DELAY_SECS);
            entry.0 += 1;
            spawn(async move {
                sleep(Duration::from_secs(delay)).await;
                // Off for all rooms while the stores are closed; resuming turns them back on
                if room.client().send_queue().is_enabled() {
                    room.send_queue().set_enabled(true);
                }
            });
        }
    });
}

async fn drop_rejected_side_requests(echoes: Vec<LocalEcho>) {
    for echo in echoes {
        let (handle, kind) = match &echo.content {
            LocalEchoContent::Redaction {
                send_handle,
                send_error: Some(_),
                ..
            } => (send_handle, "redaction"),
            LocalEchoContent::Event {
                serialized_event,
                send_handle,
                send_error: Some(_),
            } => {
                let (raw, event_type) = serialized_event.raw();
                let is_edit = raw
                    .get_field::<serde_json::Value>("m.relates_to")
                    .ok()
                    .flatten()
                    .is_some_and(|rel| rel["rel_type"] == "m.replace");
                match event_type {
                    "m.reaction" => (send_handle, "reaction"),
                    _ if is_edit => (send_handle, "edit"),
                    _ => continue,
                }
            }
            _ => continue,
        };
        info!(txn_id = %echo.transaction_id, "dropping rejected {kind} so later messages can be sent");
        if let Err(err) = handle.abort().await {
            warn!("couldn't drop rejected {kind}: {err}");
        }
    }
}
