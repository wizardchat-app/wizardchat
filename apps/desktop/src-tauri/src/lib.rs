#![recursion_limit = "256"]

#[cfg(windows)]
mod audio_session;
mod clipboard;
mod global_keys;
mod keep_awake;
mod links;
mod logs;
mod loopback;
mod media;
mod media_stream;
mod rpc;
mod rt;
mod screen_share;
mod system_idle;
mod time_format;
mod tray;
mod update;
#[cfg(target_os = "linux")]
mod window_visibility;

#[cfg(not(target_os = "linux"))]
use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{window::Color, Manager, Runtime};

use rt::{Rt, WebviewWindow};

/// Deletes the database directory of a signed-out account (`StoreConfig.location`)
#[tauri::command]
fn core_delete_store(location: String) -> Result<(), String> {
    let path = std::path::Path::new(&location);
    let mut components = path.components();
    if !matches!(
        (components.next(), components.next()),
        (Some(std::path::Component::Normal(_)), None)
    ) {
        return Err("invalid store location".into());
    }
    match std::fs::remove_dir_all(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// The theme's background behind the web app, so resizing and reloading don't flash another colour
#[tauri::command]
fn set_background_color(window: WebviewWindow, color: Color) {
    let _ = window.set_background_color(Some(color));
}

#[tauri::command]
fn set_unread(window: WebviewWindow, unread: bool, icon: Option<String>) {
    #[cfg(target_os = "macos")]
    {
        let _ = icon;
        let _ = window.set_badge_label(unread.then(|| "•".to_owned()));
        tray::show_unread(window.app_handle(), unread, None);
    }
    #[cfg(not(target_os = "macos"))]
    {
        use base64::Engine;
        let png = icon.and_then(|icon| base64::engine::general_purpose::STANDARD.decode(icon).ok());
        let image = png.and_then(|png| tauri::image::Image::from_bytes(&png).ok());
        if let Some(image) = &image {
            let _ = window.set_icon(image.clone());
        }
        tray::show_unread(window.app_handle(), unread, image.filter(|_| unread));
    }
}

pub(crate) fn focus_main<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        // On Wayland, unminimize also un-maximizes the window
        #[cfg(target_os = "linux")]
        let restore = !wayland_window() || window.is_minimized().unwrap_or(false);
        #[cfg(not(target_os = "linux"))]
        let restore = true;
        if restore {
            let _ = window.unminimize();
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(not(target_os = "macos"))]
fn hide_to_tray(window: &rt::Window, event: &tauri::WindowEvent) {
    let tauri::WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if window.label() != "main" {
        return;
    }
    if window.state::<tray::Tray>().close_to_tray() {
        api.prevent_close();
        let _ = window.hide();
    }
}

/// macOS keeps the app running when the window closes, like other Mac apps: the window only hides
#[cfg(target_os = "macos")]
fn hide_on_close<R: Runtime>(window: &tauri::Window<R>, event: &tauri::WindowEvent) {
    let tauri::WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if window.label() != "main" {
        return;
    }
    api.prevent_close();
    if window.is_fullscreen().unwrap_or(false) {
        // A fullscreen window that hides leaves a black space behind: leave fullscreen first
        let _ = window.set_fullscreen(false);
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(800));
            let _ = window.hide();
        });
    } else {
        let _ = window.hide();
    }
}

/// Chromium contacts Google by itself for features the app doesn't use
#[cfg(target_os = "linux")]
fn quiet_args() -> Vec<(String, Option<String>)> {
    let features = [
        "AimEnabled",
        "AimServerRequestOnStartupEnabled",
        "NetworkTimeServiceQuerying",
        "PreconnectToSearch",
        "TranslateRankerEnforcement",
        "TranslateRankerQuery",
    ];
    vec![
        ("--disable-features".into(), Some(features.join(","))),
        // Nothing turns off the Google account check, but Chromium refuses to connect to this port
        ("--gaia-url".into(), Some("http://127.0.0.1:9".into())),
        ("--disable-component-update".into(), None),
    ]
}

#[cfg(target_os = "linux")]
fn chromium_args() -> Vec<(String, Option<String>)> {
    use std::os::unix::fs::MetadataExt;
    if std::path::Path::new("/.flatpak-info").exists() {
        return vec![
            ("--no-sandbox".into(), None),
            (
                "--enable-features".into(),
                Some("WebRtcPipeWireCamera".into()),
            ),
        ];
    }
    let helper = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.canonicalize().ok())
        .into_iter()
        .flat_map(|exe| {
            [
                exe.parent().map(|dir| dir.join("chrome-sandbox")),
                exe.parent()
                    .and_then(|dir| dir.parent())
                    .map(|dir| dir.join("lib/wizardchat/chrome-sandbox")),
            ]
        })
        .flatten()
        .find(|path| {
            std::fs::metadata(path).is_ok_and(|meta| meta.uid() == 0 && meta.mode() & 0o4000 != 0)
        });
    if let Some(helper) = helper {
        std::env::set_var("CHROME_DEVEL_SANDBOX", helper);
        return Vec::new();
    }
    let read = |path: &str| std::fs::read_to_string(path).ok();
    let namespaces = read("/proc/sys/user/max_user_namespaces")
        .is_some_and(|value| value.trim().parse::<u64>().is_ok_and(|n| n > 0))
        && read("/proc/sys/kernel/unprivileged_userns_clone")
            .is_none_or(|value| value.trim() != "0")
        && read("/proc/sys/kernel/apparmor_restrict_unprivileged_userns")
            .is_none_or(|value| value.trim() != "1");
    if namespaces {
        Vec::new()
    } else {
        vec![("--no-sandbox".into(), None)]
    }
}

#[cfg(target_os = "linux")]
pub(crate) fn wayland_window() -> bool {
    let flatpak_wayland = std::path::Path::new("/.flatpak-info").exists()
        && std::env::var_os("WAYLAND_DISPLAY").is_some_and(|display| !display.is_empty());
    flatpak_wayland || std::env::var("WIZARDCHAT_WAYLAND").is_ok_and(|value| value == "1")
}

#[cfg(target_os = "linux")]
pub(crate) fn wayland_session() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some_and(|display| !display.is_empty())
}

#[cfg(target_os = "linux")]
pub(crate) async fn register_with_portals() {
    static REGISTERED: tokio::sync::OnceCell<()> = tokio::sync::OnceCell::const_new();
    REGISTERED
        .get_or_init(|| async {
            let registered = match ashpd::AppID::try_from("org.wizardchat.WizardChat") {
                Ok(id) => ashpd::register_host_app(id).await,
                Err(e) => Err(e),
            };
            if let Err(e) = registered {
                tracing::info!(target: "wizardchat", "couldn't register with the portals: {e}");
            }
        })
        .await;
}

#[cfg(target_os = "linux")]
fn xdg_dir(variable: &str, fallback: &str) -> Option<std::path::PathBuf> {
    std::env::var_os(variable)
        .map(std::path::PathBuf::from)
        .filter(|dir| dir.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|home| std::path::Path::new(&home).join(fallback)))
        .map(|dir| dir.join("org.wizardchat.desktop"))
}

/// The profile tauri-runtime-cef derives from the data directory Tauri gives the window
#[cfg(target_os = "linux")]
fn window_profile() -> Option<String> {
    use base64::Engine;
    use sha2::Digest;
    let data = xdg_dir("XDG_DATA_HOME", ".local/share")?;
    let hash = sha2::Sha256::digest(data.as_os_str().as_encoded_bytes());
    let name = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&hash[..16]);
    Some(format!("Profile-{name}"))
}

/// Safe Browsing and the spell-check dictionary contact Google, and only preferences turn them off
#[cfg(target_os = "linux")]
fn write_quiet_preferences(profile: &std::path::Path) -> std::io::Result<()> {
    let path = profile.join("Preferences");
    let mut preferences = match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes)?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => serde_json::json!({}),
        Err(error) => return Err(error),
    };
    if !preferences.is_object()
        || (preferences["safebrowsing"]["enabled"] == false
            && preferences["browser"]["enable_spellchecking"] == false)
    {
        return Ok(());
    }
    preferences["safebrowsing"] = serde_json::json!({ "enabled": false, "enhanced": false });
    preferences["browser"]["enable_spellchecking"] = false.into();
    std::fs::create_dir_all(profile)?;
    let temporary = profile.join("Preferences.wizardchat");
    std::fs::write(&temporary, serde_json::to_vec(&preferences)?)?;
    std::fs::rename(temporary, path)
}

#[cfg(target_os = "linux")]
fn start_cef() -> bool {
    use tauri_runtime_cef::{CefConfig, LinuxWindowing};
    let wayland = wayland_window();
    let cache_path = xdg_dir("XDG_CACHE_HOME", ".cache").map(|dir| dir.join("cef"));
    let helper = std::env::args().any(|arg| arg.starts_with("--type="));
    if let (false, Some(path)) = (helper, &cache_path) {
        for profile in [Some("Default".into()), window_profile()]
            .into_iter()
            .flatten()
        {
            if let Err(error) = write_quiet_preferences(&path.join(profile)) {
                eprintln!("could not write the Chromium preferences: {error}");
            }
        }
    }
    tauri_runtime_cef::configure(CefConfig {
        identifier: "org.wizardchat.WizardChat".into(),
        cache_path,
        custom_schemes: ["tauri", "ipc", "asset", media_stream::SCHEME]
            .map(String::from)
            .into(),
        deep_link_schemes: vec!["org.wizardchat.desktop".into(), "matrix".into()],
        command_line_args: [quiet_args(), chromium_args()].concat(),
        linux_windowing: if wayland {
            LinuxWindowing::Wayland
        } else {
            LinuxWindowing::X11
        },
        ..Default::default()
    });
    if helper {
        tauri_runtime_cef::run_cef_helper_process();
        return false;
    }
    tauri_runtime_cef::set_popup_policy(|_| false);
    tauri_runtime_cef::set_permission_policy(|request, responder| {
        use tauri_runtime_cef::{DenyReason, PermissionKind, Verdict};
        let local = request
            .origin
            .as_ref()
            .is_some_and(|origin| origin.is_app_local());
        if request.webview_label != "main" || !local {
            return responder.deny(DenyReason::InvalidOrigin);
        }
        let verdicts = request
            .kinds
            .iter()
            .map(|kind| match kind {
                PermissionKind::Microphone
                | PermissionKind::Camera
                | PermissionKind::ScreenCapture
                | PermissionKind::Geolocation => Verdict::Allow,
                _ => Verdict::Deny,
            })
            .collect();
        responder.decide(verdicts)
    });
    true
}

/// The single-instance plugin does this too, but only once CEF runs, and CEF refuses to start
/// while another instance holds its cache
#[cfg(target_os = "linux")]
fn hand_over_to_running_app() -> bool {
    let args: Vec<String> = std::env::args_os()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    let cwd = std::env::current_dir().unwrap_or_default();
    zbus::blocking::connection::Builder::session()
        .and_then(|builder| {
            builder
                .method_timeout(std::time::Duration::from_secs(5))
                .build()
        })
        .and_then(|bus| {
            bus.call_method(
                Some("org.wizardchat.WizardChat.SingleInstance"),
                "/org/wizardchat/WizardChat/SingleInstance",
                Some("org.SingleInstance.DBus"),
                "ExecuteCallback",
                &(args, cwd.to_string_lossy().as_ref()),
            )
        })
        .is_ok()
}

pub fn run() {
    #[cfg(target_os = "linux")]
    if !start_cef() || hand_over_to_running_app() {
        return;
    }
    let builder = tauri::Builder::<Rt>::default()
        .plugin(
            tauri_plugin_single_instance::Builder::new()
                .callback(|app, _argv, _cwd| focus_main(app))
                .dbus_id("org.wizardchat.WizardChat")
                .build(),
        )
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(rpc::Core::new())
        .manage(links::Pending::default())
        .manage(global_keys::GlobalKeys::default())
        .manage(keep_awake::KeepAwake::default())
        .manage(update::PendingUpdate::default())
        .manage(update::UpdateChannel::default())
        .manage(screen_share::Capture::default())
        .manage(media_stream::Streams::default())
        .register_asynchronous_uri_scheme_protocol(media_stream::SCHEME, media_stream::handle);
    // Calls, screen sharing and location sharing
    #[cfg(not(target_os = "linux"))]
    let builder = builder.on_permission_request(|_, kind| match kind {
        PermissionKind::Microphone
        | PermissionKind::Camera
        | PermissionKind::DisplayCapture
        | PermissionKind::Geolocation => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    });
    let app = builder
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![tray::MINIMIZED_ARG]),
        ))
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            hide_on_close(window, event);
            #[cfg(not(target_os = "macos"))]
            hide_to_tray(window, event);
        })
        .setup(|app| {
            logs::setup(app.handle());
            // GTK on Wayland next to CEF on XWayland crashes on monitor and scale changes
            #[cfg(target_os = "linux")]
            {
                if !wayland_window() {
                    gtk::gdk::set_allowed_backends("x11");
                }
                gtk::init()?;
                tauri_runtime_cef::install_x_error_handlers();
            }
            #[cfg(target_os = "linux")]
            tauri::async_runtime::spawn(register_with_portals());
            // Account stores (`StoreConfig.location`) are relative paths: keep them in app data
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            std::env::set_current_dir(&data)?;
            // On Windows the app draws its own title bar, window buttons included. Linux keeps the
            // window manager's frame: many ignore a frameless window and draw theirs anyway
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                window.set_decorations(false)?;
                screen_share::track_webview(&window);
            }
            #[cfg(windows)]
            audio_session::start(app.package_info().name.clone());
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                window.set_icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/128x128.png"
                ))?)?;
                window_visibility::follow(&window);
            }
            let start_hidden = tray::setup(app.handle())?;
            if !start_hidden {
                if let Some(window) = app.get_webview_window("main") {
                    window.show()?;
                }
            }
            links::setup(app.handle());
            update::start(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            rpc::rpc_connect,
            rpc::rpc_call,
            rpc::rpc_release,
            rpc::rpc_cancel,
            core_delete_store,
            logs::open_log_dir,
            logs::write_web_log,
            clipboard::clipboard_files,
            media::save_media,
            media::copy_image,
            media_stream::media_stream_open,
            set_background_color,
            set_unread,
            loopback::loopback_listen,
            loopback::loopback_wait,
            loopback::loopback_cancel,
            links::show_notification,
            links::take_pending_room,
            links::take_deep_link,
            global_keys::global_key_set,
            global_keys::global_keys_permission,
            global_keys::system_shortcuts,
            keep_awake::keep_awake,
            system_idle::watch_system_idle,
            time_format::system_uses_12_hour,
            tray::window_settings,
            tray::set_window_settings,
            tray::set_tray_state,
            update::update_ready,
            update::install_update,
            update::update_channel,
            screen_share::screen_capture_supported,
            screen_share::desktop_sources,
            screen_share::start_screen_capture,
            screen_share::set_screen_capture_quality,
            screen_share::stop_screen_capture,
            screen_share::open_share_picker,
            screen_share::open_screen_capture_settings,
        ])
        .build(tauri::generate_context!())
        .expect("error while running WizardChat");
    app.run(|_app, _event| {
        // The Dock icon brings the hidden window back
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } = _event
        {
            focus_main(_app);
        }
    });
}
