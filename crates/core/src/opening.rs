//! Loading a big room's members or settings holds up everything else for a while, so it waits here
//! until a room that is being opened has its messages.

use std::time::Duration;

use matrix_sdk::{sleep::sleep, timeout::timeout};
use tokio::sync::watch;

/// Apps ask for the messages and the rest at the same time, in any order
const GRACE: Duration = Duration::from_millis(30);
const MAX_WAIT: Duration = Duration::from_secs(3);

#[derive(Clone, Default)]
pub(crate) struct Opening(watch::Sender<usize>);

pub(crate) struct OpeningGuard(watch::Sender<usize>);

impl Opening {
    pub(crate) fn start(&self) -> OpeningGuard {
        self.0.send_modify(|open| *open += 1);
        OpeningGuard(self.0.clone())
    }

    pub(crate) async fn messages_first(&self) {
        sleep(GRACE).await;
        self.messages_loaded().await;
    }

    pub(crate) async fn messages_loaded(&self) {
        let mut open = self.0.subscribe();
        let _ = timeout(open.wait_for(|open| *open == 0), MAX_WAIT).await;
    }
}

impl Drop for OpeningGuard {
    fn drop(&mut self) {
        self.0.send_modify(|open| *open -= 1);
    }
}
