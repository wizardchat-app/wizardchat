use std::sync::atomic::{AtomicU64, Ordering};

use ashpd::desktop::{
    notification::{Notification, NotificationProxy},
    Icon,
};
use futures_util::StreamExt;
use tauri::{AppHandle, Runtime};
use tokio::sync::OnceCell;

const OPEN: &str = "open";

static PROXY: OnceCell<Option<NotificationProxy>> = OnceCell::const_new();
static NEXT_ID: AtomicU64 = AtomicU64::new(0);

pub fn enabled() -> bool {
    std::path::Path::new("/.flatpak-info").exists()
}

async fn proxy() -> Option<&'static NotificationProxy> {
    PROXY
        .get_or_init(|| async {
            NotificationProxy::new()
                .await
                .inspect_err(|e| tracing::warn!(target: "wizardchat", "notification portal: {e}"))
                .ok()
        })
        .await
        .as_ref()
}

pub fn listen<R: Runtime>(app: AppHandle<R>) {
    tauri::async_runtime::spawn(async move {
        let Some(proxy) = proxy().await else { return };
        let Ok(mut actions) = proxy.receive_action_invoked().await else {
            return;
        };
        while let Some(action) = actions.next().await {
            if action.name() != OPEN {
                continue;
            }
            let room = action
                .parameter()
                .first()
                .and_then(|value| value.downcast_ref::<&str>().ok())
                .filter(|room| room.starts_with('/'))
                .map(str::to_owned);
            match room {
                Some(room) => super::open_room(&app, room),
                None => crate::focus_main(&app),
            }
        }
    });
}

pub fn show(title: String, body: String, icon: Option<Vec<u8>>, room_url: Option<String>) {
    tauri::async_runtime::spawn(async move {
        let Some(proxy) = proxy().await else { return };
        let id = format!("message-{}", NEXT_ID.fetch_add(1, Ordering::Relaxed));
        let mut notification = Notification::new(&title)
            .body(body.as_str())
            .default_action(OPEN)
            .default_action_target(room_url.as_deref().unwrap_or_default());
        if let Some(icon) = icon {
            notification = notification.icon(Icon::Bytes(icon));
        }
        if let Err(e) = proxy.add_notification(&id, notification).await {
            tracing::warn!(target: "wizardchat", "notification portal: {e}");
        }
    });
}
