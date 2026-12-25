//! Loading a notification's message into its room without waiting for the sync of the whole room list

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use futures_util::future::{select, Either};
use matrix_sdk::{
    ruma::{
        api::client::sync::sync_events::msc4186::request::{Receipts, RoomSubscription},
        assign,
        events::StateEventType,
        uint, EventId, OwnedRoomId, RoomId,
    },
    timeout::timeout,
};
use tokio::sync::broadcast::error::RecvError;

use crate::{rooms::parse_room_id, timeline::parse_event_id, Error, Result, WizardClient};

const CONNECTION_ID: &str = "catch-up";
const OPEN_TIMEOUT: Duration = Duration::from_secs(4);
const PRELOAD_TIMEOUT: Duration = Duration::from_secs(10);
const STORE_TIMEOUT: Duration = Duration::from_millis(500);
const GAP_EVENTS: u16 = 30;

const REQUIRED_STATE: &[(StateEventType, &str)] = &[
    (StateEventType::RoomCreate, ""),
    (StateEventType::RoomName, ""),
    (StateEventType::RoomAvatar, ""),
    (StateEventType::RoomTopic, ""),
    (StateEventType::RoomCanonicalAlias, ""),
    (StateEventType::RoomEncryption, ""),
    (StateEventType::RoomJoinRules, ""),
    (StateEventType::RoomHistoryVisibility, ""),
    (StateEventType::RoomPowerLevels, ""),
    (StateEventType::RoomPinnedEvents, ""),
    (StateEventType::RoomTombstone, ""),
    (StateEventType::RoomMember, "$LAZY"),
    (StateEventType::RoomMember, "$ME"),
];

type RoomLock = Arc<tokio::sync::Mutex<()>>;

#[derive(Default)]
pub(crate) struct CatchUps(Mutex<HashMap<OwnedRoomId, RoomLock>>);

impl CatchUps {
    fn of(&self, room_id: &RoomId) -> RoomLock {
        let mut rooms = self.0.lock().unwrap();
        rooms.entry(room_id.to_owned()).or_default().clone()
    }
}

impl WizardClient {
    /// For a tapped notification: returns once its message is in the room, or after a few seconds
    pub async fn catch_up_room(&self, room_id: &str, event_id: &str) -> Result<()> {
        let room_id = parse_room_id(room_id)?;
        let event_id = parse_event_id(event_id)?;
        self.catch_up(room_id, &event_id, OPEN_TIMEOUT).await?;
        Ok(())
    }

    /// For a push, ahead of opening its notification
    pub async fn preload_room(&self, room_id: &str, event_id: &str) -> Result<()> {
        let room_id = parse_room_id(room_id)?;
        let event_id = parse_event_id(event_id)?;
        if !self.catch_up(room_id, &event_id, PRELOAD_TIMEOUT).await? {
            return Ok(());
        }
        // The one-off sync leaves a gap before its messages, which would end the history offline
        let _open = self.stores.open().await;
        let Some(room) = self.sdk().get_room(room_id) else {
            return Ok(());
        };
        let (cache, _handles) = crate::rooms::room_event_cache(&room)
            .await
            .map_err(Error::Sdk)?;
        let _ = timeout(
            cache.pagination().run_backwards_once(GAP_EVENTS),
            PRELOAD_TIMEOUT,
        )
        .await;
        Ok(())
    }

    /// Whether anything had to be loaded
    async fn catch_up(
        &self,
        room_id: &RoomId,
        event_id: &EventId,
        limit: Duration,
    ) -> Result<bool> {
        let lock = self.catch_ups.of(room_id);
        let load = async {
            let _running = lock.lock().await;
            let _open = self.stores.open().await;
            if self.has_stored_event(room_id, event_id).await {
                return Ok(false);
            }
            let arrival = Box::pin(self.wait_for_event(room_id, event_id));
            let sync = Box::pin(self.sync_room(room_id));
            match select(arrival, sync).await {
                Either::Left(_) => {}
                Either::Right((synced, arrival)) => {
                    synced?;
                    let _ = timeout(arrival, STORE_TIMEOUT).await;
                }
            }
            Ok(true)
        };
        timeout(load, limit)
            .await
            .map_err(|_| Error::Sdk("catching up with the room timed out".into()))?
    }

    async fn sync_room(&self, room_id: &RoomId) -> Result<()> {
        let sync = self
            .sdk()
            .sliding_sync(CONNECTION_ID)?
            .poll_timeout(Duration::ZERO)
            .with_receipt_extension(assign!(Receipts::default(), { enabled: Some(true) }))
            .build()
            .await?;
        let settings = assign!(RoomSubscription::default(), {
            required_state: REQUIRED_STATE
                .iter()
                .map(|(kind, key)| (kind.clone(), (*key).to_owned()))
                .collect(),
            timeline_limit: uint!(20),
        });
        sync.add_room_subscriptions(&[room_id], Some(settings), false);
        sync.sync_once().await?;
        Ok(())
    }

    async fn has_stored_event(&self, room_id: &RoomId, event_id: &EventId) -> bool {
        let Some(room) = self.sdk().get_room(room_id) else {
            return false;
        };
        let Ok((cache, _handles)) = crate::rooms::room_event_cache(&room).await else {
            return false;
        };
        cache.find_event(event_id).await.ok().flatten().is_some()
    }

    async fn wait_for_event(&self, room_id: &RoomId, event_id: &EventId) {
        let Some(cache) = self.sdk().event_cache() else {
            return futures_util::future::pending().await;
        };
        let mut updates = cache.subscribe_to_room_generic_updates();
        while !self.has_stored_event(room_id, event_id).await {
            loop {
                match updates.recv().await {
                    Ok(update) if update.room_id != room_id => {}
                    Ok(_) | Err(RecvError::Lagged(_)) => break,
                    Err(RecvError::Closed) => return futures_util::future::pending().await,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read, Write},
        net::{TcpListener, TcpStream},
        sync::atomic::{AtomicUsize, Ordering},
    };

    use matrix_sdk::ruma::{event_id, room_id};
    use serde_json::{json, Value};

    use super::*;
    use crate::{Session, StoreConfig};

    const SLOW_CI_TIMEOUT: Duration = Duration::from_secs(30);

    fn read_request(stream: &mut TcpStream) -> String {
        let mut data = Vec::new();
        let mut buffer = [0; 4096];
        loop {
            let read = stream.read(&mut buffer).unwrap_or(0);
            data.extend_from_slice(&buffer[..read]);
            let text = String::from_utf8_lossy(&data).into_owned();
            let Some((head, body)) = text.split_once("\r\n\r\n") else {
                if read == 0 {
                    return text;
                }
                continue;
            };
            let length = head
                .lines()
                .filter_map(|line| line.split_once(':'))
                .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
                .and_then(|(_, value)| value.trim().parse().ok())
                .unwrap_or(0);
            if read == 0 || body.len() >= length {
                return text;
            }
        }
    }

    fn answer(request: &str, syncs: &AtomicUsize) -> Value {
        if request.starts_with("POST") && request.contains("/sync") {
            syncs.fetch_add(1, Ordering::SeqCst);
            assert!(request.contains("!room:localhost"));
            return json!({ "pos": "1", "rooms": { "!room:localhost": {
                "initial": true,
                "required_state": [{
                    "type": "m.room.member", "state_key": "@me:localhost", "event_id": "$me",
                    "sender": "@me:localhost", "origin_server_ts": 1,
                    "content": { "membership": "join" },
                }],
                "timeline": [{
                    "type": "m.room.message", "event_id": "$new", "sender": "@other:localhost",
                    "origin_server_ts": 2, "content": { "msgtype": "m.text", "body": "hi" },
                }],
            }}});
        }
        json!({ "versions": ["v1.11"], "unstable_features": {
            "org.matrix.simplified_msc3575": true
        }})
    }

    fn serve(syncs: Arc<AtomicUsize>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let syncs = syncs.clone();
                std::thread::spawn(move || {
                    let body = answer(&read_request(&mut stream), &syncs).to_string();
                    let _ = write!(
                        stream,
                        "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\
                         content-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                });
            }
        });
        url
    }

    async fn client(name: &str, url: String) -> (Arc<WizardClient>, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("wz-catch-up-{name}-{}", std::process::id()));
        let session = Session {
            homeserver_url: url,
            user_id: "@me:localhost".into(),
            device_id: "ME".into(),
            access_token: "token".into(),
            refresh_token: None,
            oauth_client_id: None,
        };
        let store = StoreConfig {
            location: dir.to_string_lossy().into_owned(),
            passphrase: Some("secret".into()),
            exclude_insecure_devices: false,
            manual_encryption_setup: true,
            process_name: Some("main".into()),
            cache_location: None,
            push_room: None,
            extra_tab: false,
        };
        let client = WizardClient::restore(session, store).await.unwrap();
        (Arc::new(client), dir)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_message_is_in_the_room_after_one_request() {
        let syncs = Arc::new(AtomicUsize::new(0));
        let (client, dir) = client("loads", serve(syncs.clone())).await;
        let (room_id, event_id) = (room_id!("!room:localhost"), event_id!("$new"));
        let (first, second) = tokio::join!(
            client.catch_up(room_id, event_id, SLOW_CI_TIMEOUT),
            client.catch_up(room_id, event_id, SLOW_CI_TIMEOUT),
        );
        first.unwrap();
        second.unwrap();
        client
            .preload_room("!room:localhost", "$new")
            .await
            .unwrap();
        assert!(client.has_stored_event(room_id, event_id).await);
        assert_eq!(syncs.load(Ordering::SeqCst), 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_message_missing_from_the_answer_doesnt_block() {
        let syncs = Arc::new(AtomicUsize::new(0));
        let (client, dir) = client("missing", serve(syncs)).await;
        client
            .catch_up(
                room_id!("!room:localhost"),
                event_id!("$older"),
                SLOW_CI_TIMEOUT,
            )
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn no_connection_gives_up_in_time() {
        let (client, dir) = client("offline", "http://127.0.0.1:9".into()).await;
        let started = std::time::Instant::now();
        assert!(client
            .catch_up_room("!room:localhost", "$new")
            .await
            .is_err());
        assert!(started.elapsed() < OPEN_TIMEOUT + Duration::from_secs(1));
        let _ = std::fs::remove_dir_all(dir);
    }
}
