#![recursion_limit = "256"]

#[cfg(windows)]
mod audio_session;
mod browser_call;
mod clipboard;
mod global_keys;
mod keep_awake;
mod links;
mod logs;
mod loopback;
mod media;
mod media_stream;
mod rpc;
mod screen_share;
mod time_format;
mod tray;
mod update;

use tauri::{
    webview::{PermissionKind, PermissionResponse},
    window::Color,
    AppHandle, Manager, Runtime, WebviewWindow,
};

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
    }
    #[cfg(not(target_os = "macos"))]
    {
        use base64::Engine;
        let _ = unread;
        let png = icon.and_then(|icon| base64::engine::general_purpose::STANDARD.decode(icon).ok());
        if let Some(image) = png.and_then(|png| tauri::image::Image::from_bytes(&png).ok()) {
            let _ = window.set_icon(image);
        }
    }
}

pub(crate) fn focus_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(not(target_os = "macos"))]
fn hide_to_tray(window: &tauri::Window, event: &tauri::WindowEvent) {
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

// WebKitGTK ships with WebRTC and getUserMedia turned off
#[cfg(target_os = "linux")]
fn enable_calls(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        let view = webview.inner();
        if let Some(settings) = view.settings() {
            if !settings.enables_webrtc() {
                settings.set_enable_webrtc(true);
                settings.set_enable_media_stream(true);
                view.reload();
            }
        }
    })
}

// WebKitGTK before 2.52 aborts the whole app when an element goes fullscreen
#[cfg(target_os = "linux")]
fn disable_broken_fullscreen(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let version = unsafe {
        use webkit2gtk::ffi::{webkit_get_major_version, webkit_get_minor_version};
        (webkit_get_major_version(), webkit_get_minor_version())
    };
    if version >= (2, 52) {
        return Ok(());
    }
    window.with_webview(|webview| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(settings) = webview.inner().settings() {
            settings.set_enable_fullscreen(false);
        }
    })
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            focus_main(app)
        }))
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
        .manage(browser_call::BrowserCall::default())
        .register_asynchronous_uri_scheme_protocol(media_stream::SCHEME, media_stream::handle)
        // Calls, screen sharing and location sharing
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone
            | PermissionKind::Camera
            | PermissionKind::DisplayCapture
            | PermissionKind::Geolocation => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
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
                disable_broken_fullscreen(&window)?;
                enable_calls(&window)?;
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
            keep_awake::keep_awake,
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
            screen_share::set_screen_capture_fps,
            screen_share::stop_screen_capture,
            screen_share::open_share_picker,
            browser_call::browser_call_open,
            browser_call::browser_call_send,
            browser_call::browser_call_close,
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
