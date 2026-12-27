//! Whether someone is away from the computer, as the webview only sees input in its own window

use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, OnceLock,
    },
    thread,
    time::Duration,
};

use tauri::Emitter;

use crate::rt::AppHandle;

const CHECK_EVERY: Duration = Duration::from_secs(5);
const CHECK_RETURN_EVERY: Duration = Duration::from_secs(1);

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemIdle {
    /// False when the system only reports the lock screen, so the UI has to watch for input
    sees_input: bool,
    away: bool,
}

/// Starts the `system-away` events; the first call decides after how long without input
#[tauri::command(async)]
pub fn watch_system_idle(after_ms: u32, app: AppHandle) -> SystemIdle {
    static WATCH: OnceLock<(bool, Arc<AtomicBool>)> = OnceLock::new();
    let (sees_input, away) = WATCH.get_or_init(|| {
        let after = Duration::from_millis(after_ms.into());
        let mut source = imp::Source::open(after);
        let sees_input = source.sees_input();
        let away = Arc::new(AtomicBool::new(source.away(after)));
        let shared = away.clone();
        thread::spawn(move || loop {
            let was_away = shared.load(Ordering::Relaxed);
            thread::sleep(if was_away {
                CHECK_RETURN_EVERY
            } else {
                CHECK_EVERY
            });
            let is_away = source.away(after);
            if is_away != was_away {
                shared.store(is_away, Ordering::Relaxed);
                let _ = app.emit("system-away", is_away);
            }
        });
        (sees_input, away)
    });
    SystemIdle {
        sees_input: *sees_input,
        away: away.load(Ordering::Relaxed),
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use std::time::Duration;

    use objc2::runtime::AnyObject;
    use objc2_core_foundation::CFRetained;
    use objc2_core_graphics::{
        CGEventSource, CGEventSourceStateID, CGEventType, CGSessionCopyCurrentDictionary,
    };
    use objc2_foundation::{ns_string, NSDictionary, NSNumber, NSString};

    const ANY_INPUT: CGEventType = CGEventType(u32::MAX);

    pub struct Source;

    impl Source {
        pub fn open(_after: Duration) -> Self {
            Self
        }

        pub fn sees_input(&self) -> bool {
            true
        }

        pub fn away(&mut self, after: Duration) -> bool {
            let idle = CGEventSource::seconds_since_last_event_type(
                CGEventSourceStateID::CombinedSessionState,
                ANY_INPUT,
            );
            idle >= after.as_secs_f64() || locked()
        }
    }

    fn locked() -> bool {
        let Some(session) = CGSessionCopyCurrentDictionary() else {
            return false;
        };
        // SAFETY: CFDictionary is toll-free bridged, and the session's keys are strings
        let session = unsafe {
            CFRetained::as_ptr(&session)
                .cast::<NSDictionary<NSString, AnyObject>>()
                .as_ref()
        };
        session
            .objectForKey(ns_string!("CGSSessionScreenIsLocked"))
            .and_then(|locked| locked.downcast::<NSNumber>().ok())
            .is_some_and(|locked| locked.as_bool())
    }
}

#[cfg(windows)]
mod imp {
    use std::time::Duration;

    use windows::{
        core::PWSTR,
        Win32::{
            System::{
                RemoteDesktop::{
                    WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW,
                    WTS_CURRENT_SESSION, WTS_SESSIONSTATE_LOCK,
                },
                SystemInformation::GetTickCount,
            },
            UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
        },
    };

    pub struct Source;

    impl Source {
        pub fn open(_after: Duration) -> Self {
            Self
        }

        pub fn sees_input(&self) -> bool {
            true
        }

        pub fn away(&mut self, after: Duration) -> bool {
            idle().is_some_and(|idle| idle >= after) || locked()
        }
    }

    fn idle() -> Option<Duration> {
        let mut last = LASTINPUTINFO {
            cbSize: size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        // Both tick counts start over after 49 days, which the wrapping difference survives
        let now = unsafe {
            GetLastInputInfo(&mut last).ok().ok()?;
            GetTickCount()
        };
        Some(Duration::from_millis(now.wrapping_sub(last.dwTime).into()))
    }

    fn locked() -> bool {
        let mut buffer = PWSTR::null();
        let mut len = 0;
        unsafe {
            if WTSQuerySessionInformationW(
                None,
                WTS_CURRENT_SESSION,
                WTSSessionInfoEx,
                &mut buffer,
                &mut len,
            )
            .is_err()
            {
                return false;
            }
            let locked = len as usize >= size_of::<WTSINFOEXW>() && {
                let info = buffer.0.cast::<WTSINFOEXW>().read_unaligned();
                info.Level == 1
                    && info.Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_LOCK as i32
            };
            WTSFreeMemory(buffer.0.cast());
            locked
        }
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use std::{
        sync::{
            atomic::{AtomicBool, Ordering},
            Arc,
        },
        thread,
        time::Duration,
    };

    use ashpd::desktop::inhibit::{InhibitProxy, SessionState};
    use futures_util::StreamExt;
    use wayland_client::{
        delegate_noop,
        globals::{registry_queue_init, GlobalListContents},
        protocol::{wl_registry::WlRegistry, wl_seat::WlSeat},
        Connection, Dispatch, QueueHandle,
    };
    use wayland_protocols::ext::idle_notify::v1::client::{
        ext_idle_notification_v1::{self, ExtIdleNotificationV1},
        ext_idle_notifier_v1::ExtIdleNotifierV1,
    };
    use x11rb::{
        connection::Connection as _, protocol::screensaver::ConnectionExt as _,
        rust_connection::RustConnection,
    };

    enum Input {
        Wayland(Arc<AtomicBool>),
        Gnome(zbus::blocking::Connection),
        X11(RustConnection, u32),
        Unknown,
    }

    pub struct Source {
        input: Input,
        locked: Arc<AtomicBool>,
    }

    impl Source {
        pub fn open(after: Duration) -> Self {
            // XWayland only sees input in X11 windows
            let input = if crate::wayland_session() {
                watch_wayland(after).map(Input::Wayland).or_else(|| {
                    let bus = zbus::blocking::connection::Builder::session()
                        .and_then(|bus| bus.method_timeout(Duration::from_secs(5)).build())
                        .ok()?;
                    gnome_idle(&bus)?;
                    Some(Input::Gnome(bus))
                })
            } else {
                open_x11()
            }
            .unwrap_or(Input::Unknown);
            let locked = Arc::new(AtomicBool::new(false));
            let shared = locked.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = watch_lock(&shared).await {
                    tracing::info!(target: "wizardchat", "can't watch the lock screen: {e}");
                }
                shared.store(false, Ordering::Relaxed);
            });
            Self { input, locked }
        }

        pub fn sees_input(&self) -> bool {
            !matches!(self.input, Input::Unknown)
        }

        pub fn away(&mut self, after: Duration) -> bool {
            let idle = match &self.input {
                Input::Wayland(idle) => idle.load(Ordering::Relaxed),
                Input::Gnome(bus) => gnome_idle(bus).is_some_and(|idle| idle >= after),
                Input::X11(conn, root) => x11_idle(conn, *root).is_some_and(|idle| idle >= after),
                Input::Unknown => false,
            };
            idle || self.locked.load(Ordering::Relaxed)
        }
    }

    /// GNOME has no `ext-idle-notify`
    fn gnome_idle(bus: &zbus::blocking::Connection) -> Option<Duration> {
        let reply = bus
            .call_method(
                Some("org.gnome.Mutter.IdleMonitor"),
                "/org/gnome/Mutter/IdleMonitor/Core",
                Some("org.gnome.Mutter.IdleMonitor"),
                "GetIdletime",
                &(),
            )
            .ok()?;
        reply.body().deserialize().ok().map(Duration::from_millis)
    }

    fn open_x11() -> Option<Input> {
        let (conn, screen) = x11rb::connect(None).ok()?;
        let root = conn.setup().roots.get(screen)?.root;
        x11_idle(&conn, root)?;
        Some(Input::X11(conn, root))
    }

    fn x11_idle(conn: &RustConnection, root: u32) -> Option<Duration> {
        let info = conn.screensaver_query_info(root).ok()?.reply().ok()?;
        Some(Duration::from_millis(info.ms_since_user_input.into()))
    }

    async fn watch_lock(locked: &AtomicBool) -> ashpd::Result<()> {
        crate::register_with_portals().await;
        let portal = InhibitProxy::new().await?;
        let mut states = portal.receive_state_changed().await?;
        let session = portal.create_monitor(None, Default::default()).await?;
        while let Some(state) = states.next().await {
            locked.store(state.screensaver_active(), Ordering::Relaxed);
            // Logging out waits for every monitor to answer
            if matches!(state.session_state(), SessionState::QueryEnd) {
                portal.query_end_response(&session).await?;
            }
        }
        Ok(())
    }

    struct IdleEvents(Arc<AtomicBool>);

    fn watch_wayland(after: Duration) -> Option<Arc<AtomicBool>> {
        let conn = Connection::connect_to_env().ok()?;
        let (globals, mut queue) = registry_queue_init::<IdleEvents>(&conn).ok()?;
        let handle = queue.handle();
        let notifier: ExtIdleNotifierV1 = globals.bind(&handle, 1..=1, ()).ok()?;
        let seat: WlSeat = globals.bind(&handle, 1..=1, ()).ok()?;
        notifier.get_idle_notification(after.as_millis() as u32, &seat, &handle, ());
        let idle = Arc::new(AtomicBool::new(false));
        let mut events = IdleEvents(idle.clone());
        thread::spawn(move || {
            while queue.blocking_dispatch(&mut events).is_ok() {}
            events.0.store(false, Ordering::Relaxed);
        });
        Some(idle)
    }

    impl Dispatch<ExtIdleNotificationV1, ()> for IdleEvents {
        fn event(
            state: &mut Self,
            _: &ExtIdleNotificationV1,
            event: ext_idle_notification_v1::Event,
            _: &(),
            _: &Connection,
            _: &QueueHandle<Self>,
        ) {
            match event {
                ext_idle_notification_v1::Event::Idled => state.0.store(true, Ordering::Relaxed),
                ext_idle_notification_v1::Event::Resumed => state.0.store(false, Ordering::Relaxed),
                _ => {}
            }
        }
    }

    impl Dispatch<WlRegistry, GlobalListContents> for IdleEvents {
        fn event(
            _: &mut Self,
            _: &WlRegistry,
            _: <WlRegistry as wayland_client::Proxy>::Event,
            _: &GlobalListContents,
            _: &Connection,
            _: &QueueHandle<Self>,
        ) {
        }
    }

    delegate_noop!(IdleEvents: ExtIdleNotifierV1);
    delegate_noop!(IdleEvents: ignore WlSeat);
}
