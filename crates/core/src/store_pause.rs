//! Closing an account's stores while the app is suspended. iOS kills an app that still holds a
//! lock on a file in its app group then (`0xdead10cc`).

use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};

use matrix_sdk::{
    send_queue::{LocalEcho, LocalEchoContent},
    sleep::sleep,
    timeout::timeout,
};
use tokio::sync::{Mutex, OwnedRwLockWriteGuard, RwLock, RwLockReadGuard};

use crate::{Result, WizardClient};

const SEND_CHECK: Duration = Duration::from_millis(100);
const SEND_CHECKS: u32 = 50;
const GATE_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Default)]
pub(crate) struct StoreGate {
    gate: Arc<RwLock<()>>,
    closed: Mutex<Option<Closed>>,
    resumes: AtomicU64,
}

/// Keeps the gate shut, unless whoever was using the stores didn't finish in time
struct Closed(#[allow(dead_code)] Option<OwnedRwLockWriteGuard<()>>);

impl StoreGate {
    /// Waits while the stores are closed, and keeps them open until the guard is dropped
    pub(crate) async fn open(&self) -> RwLockReadGuard<'_, ()> {
        self.gate.read().await
    }
}

fn is_sending(echoes: &[LocalEcho]) -> bool {
    !echoes.is_empty()
        && !echoes.iter().any(|echo| {
            matches!(
                &echo.content,
                LocalEchoContent::Event {
                    send_error: Some(_),
                    ..
                } | LocalEchoContent::Redaction {
                    send_error: Some(_),
                    ..
                }
            )
        })
}

impl WizardClient {
    /// Stops the sync and closes the stores until [`Self::resume`], after giving messages on
    /// their way out a few seconds with `finish_sending`. A resume that comes in meanwhile wins.
    pub async fn pause(&self, finish_sending: bool) -> Result<()> {
        let stores = &self.stores;
        let before = stores.resumes.load(Ordering::SeqCst);
        let resumed = || stores.resumes.load(Ordering::SeqCst) != before;
        if finish_sending {
            for _ in 0..SEND_CHECKS {
                if resumed() || !self.has_sends_in_progress().await {
                    break;
                }
                sleep(SEND_CHECK).await;
            }
        }
        let mut closed = stores.closed.lock().await;
        if closed.is_some() || resumed() {
            return Ok(());
        }
        let guard = timeout(stores.gate.clone().write_owned(), GATE_TIMEOUT)
            .await
            .ok();
        if resumed() {
            return Ok(());
        }
        self.stop_sync().await;
        if resumed() {
            return Ok(());
        }
        // Set first, so a resume also reopens what a failed or dropped pause closed
        *closed = Some(Closed(guard));
        self.sdk().pause().await?;
        Ok(())
    }

    /// Reopens the stores after [`Self::pause`]. Doesn't start the sync.
    pub async fn resume(&self) -> Result<()> {
        self.stores.resumes.fetch_add(1, Ordering::SeqCst);
        let mut closed = self.stores.closed.lock().await;
        if closed.is_some() {
            self.sdk().resume().await?;
            *closed = None;
        }
        Ok(())
    }

    async fn has_sends_in_progress(&self) -> bool {
        let Ok(rooms) = self.sdk().send_queue().local_echoes().await else {
            return false;
        };
        rooms.iter().any(|(room_id, echoes)| {
            is_sending(echoes)
                && self
                    .sdk()
                    .get_room(room_id)
                    .is_some_and(|room| room.send_queue().is_enabled())
        })
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::*;
    use crate::{Session, StoreConfig};

    struct TestClient {
        client: Arc<WizardClient>,
        dir: PathBuf,
    }

    impl Drop for TestClient {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn store(dir: &Path) -> StoreConfig {
        StoreConfig {
            location: dir.to_string_lossy().into_owned(),
            passphrase: Some("secret".into()),
            exclude_insecure_devices: false,
            manual_encryption_setup: true,
            process_name: Some("main".into()),
            cache_location: None,
            push_room: None,
            extra_tab: false,
        }
    }

    async fn client(name: &str) -> TestClient {
        let dir =
            std::env::temp_dir().join(format!("wz-store-pause-{name}-{}", std::process::id()));
        let session = Session {
            homeserver_url: "http://127.0.0.1:9".into(),
            user_id: "@pause:localhost".into(),
            device_id: "PAUSE".into(),
            access_token: "token".into(),
            refresh_token: None,
            oauth_client_id: None,
        };
        let client = WizardClient::restore(session, store(&dir)).await.unwrap();
        TestClient {
            client: Arc::new(client),
            dir,
        }
    }

    async fn is_open(client: &WizardClient) -> bool {
        let store = client.sdk().state_store();
        store
            .set_custom_value(b"key", b"value".to_vec())
            .await
            .is_ok()
            && store.get_custom_value(b"key").await.is_ok()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn pausing_and_resuming_twice_is_fine() {
        let test = client("twice").await;
        let client = &test.client;
        client.resume().await.unwrap();
        assert!(is_open(client).await);
        for _ in 0..2 {
            client.pause(true).await.unwrap();
            client.pause(false).await.unwrap();
            assert!(!is_open(client).await);
            assert!(!client.sdk().send_queue().is_enabled());
            client.resume().await.unwrap();
            client.resume().await.unwrap();
            assert!(is_open(client).await);
            assert!(client.sdk().send_queue().is_enabled());
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_resume_beats_a_pause_still_running() {
        let test = client("late").await;
        let client = &test.client;
        let using = client.stores.open().await;
        let pause = tokio::spawn({
            let client = client.clone();
            async move { client.pause(false).await }
        });
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(!pause.is_finished());
        let resume = tokio::spawn({
            let client = client.clone();
            async move { client.resume().await }
        });
        tokio::time::sleep(Duration::from_millis(50)).await;
        drop(using);
        pause.await.unwrap().unwrap();
        resume.await.unwrap().unwrap();
        assert!(is_open(client).await);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn overlapping_calls_end_open_after_a_last_resume() {
        let test = client("overlap").await;
        let client = &test.client;
        for _ in 0..20 {
            let calls = (0..6).map(|i| {
                let client = client.clone();
                tokio::spawn(async move {
                    if i % 2 == 0 {
                        client.pause(i % 4 == 0).await
                    } else {
                        client.resume().await
                    }
                })
            });
            for call in calls.collect::<Vec<_>>() {
                call.await.unwrap().unwrap();
            }
            client.resume().await.unwrap();
            assert!(is_open(client).await);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_pause_closes_even_if_the_stores_stay_in_use() {
        let test = client("stuck").await;
        let client = &test.client;
        let using = client.stores.open().await;
        client.pause(false).await.unwrap();
        assert!(!is_open(client).await);
        drop(using);
        client.resume().await.unwrap();
        assert!(is_open(client).await);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_sync_only_starts_once_resumed() {
        let test = client("sync").await;
        let client = &test.client;
        client.pause(false).await.unwrap();
        let start = tokio::spawn({
            let client = client.clone();
            async move { client.start_sync().await }
        });
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(!start.is_finished());
        client.resume().await.unwrap();
        start.await.unwrap().unwrap();
        client.pause(false).await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_paused_store_can_be_opened_again_elsewhere() {
        let test = client("reopen").await;
        test.client.pause(false).await.unwrap();
        let session = test.client.session().unwrap();
        let other = WizardClient::restore(session, store(&test.dir))
            .await
            .unwrap();
        assert!(is_open(&other).await);
        other.pause(false).await.unwrap();
        test.client.resume().await.unwrap();
        assert!(is_open(&test.client).await);
    }
}
