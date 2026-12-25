use std::{path::PathBuf, sync::Mutex};

use crate::rt::{AppHandle, Rt};
use serde::{Deserialize, Serialize};
use tauri::{
    image::Image,
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, State,
};
use tauri_plugin_autostart::ManagerExt;

pub const MINIMIZED_ARG: &str = "--minimized";
const PREFS_FILE: &str = "window.json";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WindowPrefs {
    pub close_to_tray: bool,
    pub start_minimized: bool,
    pub block_capture: bool,
}

impl Default for WindowPrefs {
    fn default() -> Self {
        Self {
            close_to_tray: true,
            start_minimized: false,
            block_capture: true,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowSettings {
    close_to_tray: bool,
    start_minimized: bool,
    block_capture: bool,
    launch_at_login: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowSettingsPatch {
    close_to_tray: Option<bool>,
    start_minimized: Option<bool>,
    block_capture: Option<bool>,
    launch_at_login: Option<bool>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrayLabels {
    open: String,
    quit: String,
    mute: String,
    deafen: String,
    leave_call: String,
    restart_to_update: String,
}

impl Default for TrayLabels {
    fn default() -> Self {
        Self {
            open: "Open WizardChat".into(),
            quit: "Quit WizardChat".into(),
            mute: "Mute".into(),
            deafen: "Deafen".into(),
            leave_call: "Leave call".into(),
            restart_to_update: "Restart to update".into(),
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayCall {
    title: String,
    muted: bool,
    deafened: bool,
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrayState {
    labels: TrayLabels,
    call: Option<TrayCall>,
    update_ready: bool,
}

#[derive(Clone, Default)]
struct Badge {
    update: bool,
    unread: bool,
    #[cfg(not(target_os = "macos"))]
    unread_icon: Option<Image<'static>>,
}

impl PartialEq for Badge {
    fn eq(&self, other: &Self) -> bool {
        #[cfg(not(target_os = "macos"))]
        let same_icon = match (&self.unread_icon, &other.unread_icon) {
            (Some(a), Some(b)) => {
                a.width() == b.width() && a.height() == b.height() && a.rgba() == b.rgba()
            }
            (None, None) => true,
            _ => false,
        };
        #[cfg(target_os = "macos")]
        let same_icon = true;
        self.update == other.update && self.unread == other.unread && same_icon
    }
}

pub struct Tray {
    prefs: Mutex<WindowPrefs>,
    path: PathBuf,
    badge: Mutex<Badge>,
    shown: Mutex<Option<Badge>>,
}

impl Tray {
    #[cfg(not(target_os = "macos"))]
    pub fn close_to_tray(&self) -> bool {
        self.prefs.lock().unwrap().close_to_tray
    }
}

fn load(path: &PathBuf) -> WindowPrefs {
    std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn build_menu(app: &AppHandle, state: &TrayState) -> tauri::Result<Menu<Rt>> {
    let labels = &state.labels;
    let mut items: Vec<Box<dyn IsMenuItem<Rt>>> = Vec::new();
    if let Some(call) = &state.call {
        items.push(Box::new(MenuItem::with_id(
            app,
            "call-title",
            &call.title,
            false,
            None::<&str>,
        )?));
        items.push(Box::new(CheckMenuItem::with_id(
            app,
            "mute",
            &labels.mute,
            true,
            call.muted,
            None::<&str>,
        )?));
        items.push(Box::new(CheckMenuItem::with_id(
            app,
            "deafen",
            &labels.deafen,
            true,
            call.deafened,
            None::<&str>,
        )?));
        items.push(Box::new(MenuItem::with_id(
            app,
            "leave-call",
            &labels.leave_call,
            true,
            None::<&str>,
        )?));
        items.push(Box::new(PredefinedMenuItem::separator(app)?));
    }
    items.push(Box::new(MenuItem::with_id(
        app,
        "open",
        &labels.open,
        true,
        None::<&str>,
    )?));
    if state.update_ready {
        items.push(Box::new(MenuItem::with_id(
            app,
            "update",
            &labels.restart_to_update,
            true,
            None::<&str>,
        )?));
    }
    items.push(Box::new(PredefinedMenuItem::separator(app)?));
    items.push(Box::new(MenuItem::with_id(
        app,
        "quit",
        &labels.quit,
        true,
        None::<&str>,
    )?));
    let refs: Vec<&dyn IsMenuItem<Rt>> = items.iter().map(|item| item.as_ref()).collect();
    Menu::with_items(app, &refs)
}

fn menu_event(app: &AppHandle, id: &str) {
    match id {
        "open" => crate::focus_main(app),
        "quit" => app.exit(0),
        "update" => {
            let _ = crate::update::install_update(app.clone(), app.state());
        }
        "mute" | "deafen" | "leave-call" => {
            let _ = app.emit("tray-action", id);
        }
        _ => {}
    }
}

const ARROW: [((f32, f32), (f32, f32)); 3] = [
    ((0.0, -13.0), (0.0, 10.0)),
    ((-9.0, 1.0), (0.0, 10.0)),
    ((9.0, 1.0), (0.0, 10.0)),
];
const ARROW_STROKE: f32 = 8.5;
const ARROW_CUTOUT: f32 = 15.0;

fn segment_distance(p: (f32, f32), a: (f32, f32), b: (f32, f32)) -> f32 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let t = (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
    (p.0 - a.0 - t * dx).hypot(p.1 - a.1 - t * dy)
}

fn stamp_update(icon: &Image<'_>, center: (f32, f32), unit: f32, color: [u8; 3]) -> Image<'static> {
    let (width, height) = (icon.width(), icon.height());
    let mut rgba = icon.rgba().to_vec();
    let half = ARROW_STROKE * unit / 2.0;
    let cutout = ARROW_CUTOUT * unit;
    let arrow = ARROW.map(|(a, b)| ((a.0 * unit, a.1 * unit), (b.0 * unit, b.1 * unit)));
    for y in 0..height {
        for x in 0..width {
            let p = (x as f32 + 0.5 - center.0, y as f32 + 0.5 - center.1);
            let keep = (p.0.hypot(p.1) - cutout + 0.5).clamp(0.0, 1.0);
            let distance = arrow
                .iter()
                .map(|&(a, b)| segment_distance(p, a, b))
                .fold(f32::MAX, f32::min);
            let ink = (half - distance + 0.5).clamp(0.0, 1.0);
            if keep == 1.0 && ink == 0.0 {
                continue;
            }
            let at = ((y * width + x) * 4) as usize;
            let base = rgba[at + 3] as f32 / 255.0 * keep * (1.0 - ink);
            let alpha = ink + base;
            for c in 0..3 {
                rgba[at + c] = if alpha > 0.0 {
                    ((color[c] as f32 * ink + rgba[at + c] as f32 * base) / alpha).round() as u8
                } else {
                    0
                };
            }
            rgba[at + 3] = (alpha * 255.0).round() as u8;
        }
    }
    Image::new_owned(rgba, width, height)
}

#[cfg(target_os = "macos")]
fn tray_icon(_app: &AppHandle, badge: &Badge) -> Option<Image<'static>> {
    let bytes: &[u8] = if badge.unread && !badge.update {
        include_bytes!("../icons/tray-template-unread.png")
    } else {
        include_bytes!("../icons/tray-template.png")
    };
    let icon = Image::from_bytes(bytes).ok()?;
    if !badge.update {
        return Some(icon);
    }
    Some(stamp_update(&icon, (65.0, 58.0), 0.9, [0, 0, 0]))
}

#[cfg(not(target_os = "macos"))]
fn tray_icon(app: &AppHandle, badge: &Badge) -> Option<Image<'static>> {
    let icon = match (badge.unread, &badge.unread_icon) {
        (true, Some(icon)) => icon.clone(),
        _ => app.default_window_icon()?.clone().to_owned(),
    };
    if !badge.update {
        return Some(icon);
    }
    let (width, height) = (icon.width() as f32, icon.height() as f32);
    let center = (width * 0.75, height * 0.7875);
    let unit = width.min(height) * 0.013;
    Some(stamp_update(&icon, center, unit, [0x2e, 0xcc, 0x71]))
}

fn refresh_icon(app: &AppHandle, change: impl FnOnce(&mut Badge)) {
    let Some(state) = app.try_state::<Tray>() else {
        return;
    };
    let badge = {
        let mut badge = state.badge.lock().unwrap();
        change(&mut badge);
        badge.clone()
    };
    let mut shown = state.shown.lock().unwrap();
    if shown.as_ref() == Some(&badge) {
        return;
    }
    let (Some(tray), Some(icon)) = (app.tray_by_id("main"), tray_icon(app, &badge)) else {
        return;
    };
    if tray.set_icon(Some(icon)).is_ok() {
        #[cfg(target_os = "macos")]
        let _ = tray.set_icon_as_template(true);
        *shown = Some(badge);
    }
}

pub fn show_unread(app: &AppHandle, unread: bool, _icon: Option<Image<'static>>) {
    refresh_icon(app, |badge| {
        badge.unread = unread;
        #[cfg(not(target_os = "macos"))]
        {
            badge.unread_icon = if unread {
                _icon.or(badge.unread_icon.take())
            } else {
                None
            };
        }
    });
}

#[cfg(windows)]
fn block_capture(app: &AppHandle, on: bool) -> tauri::Result<()> {
    match app.get_webview_window("main") {
        Some(window) => window.set_content_protected(on),
        None => Ok(()),
    }
}

/// Clicking the tray can take the focus first, so this goes by the window order instead
#[cfg(windows)]
fn is_in_front(window: &crate::rt::WebviewWindow) -> bool {
    use windows::{
        core::BOOL,
        Win32::{
            Foundation::{HWND, LPARAM, RECT},
            Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
            UI::WindowsAndMessaging::{
                EnumWindows, GetWindowLongW, GetWindowRect, IsIconic, IsWindowVisible, GWL_EXSTYLE,
                WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
            },
        },
    };

    unsafe extern "system" fn find_front(window: HWND, front: LPARAM) -> BOOL {
        let skipped = (WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE).0;
        let mut cloaked = 0u32;
        let mut rect = RECT::default();
        unsafe {
            if !IsWindowVisible(window).as_bool()
                || IsIconic(window).as_bool()
                || GetWindowLongW(window, GWL_EXSTYLE) as u32 & skipped != 0
            {
                return true.into();
            }
            let _ = DwmGetWindowAttribute(
                window,
                DWMWA_CLOAKED,
                (&raw mut cloaked).cast(),
                size_of::<u32>() as u32,
            );
            let _ = GetWindowRect(window, &mut rect);
            if cloaked != 0 || rect.right <= rect.left || rect.bottom <= rect.top {
                return true.into();
            }
            *(front.0 as *mut HWND) = window;
        }
        false.into()
    }

    let mut front = HWND::default();
    let _ = unsafe { EnumWindows(Some(find_front), LPARAM(&raw mut front as isize)) };
    window.hwnd().is_ok_and(|own| own.0 == front.0)
}

#[cfg(windows)]
fn tray_click(
    tray: &tauri::tray::TrayIcon<Rt>,
    event: &tauri::tray::TrayIconEvent,
    pressed: &std::sync::atomic::AtomicBool,
) {
    use std::sync::atomic::Ordering;
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};

    let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state,
        ..
    } = event
    else {
        return;
    };
    if matches!(button_state, MouseButtonState::Down) {
        pressed.store(true, Ordering::Relaxed);
        return;
    }
    // The second release of a double click comes without a press
    if !pressed.swap(false, Ordering::Relaxed) {
        return;
    }
    let app = tray.app_handle();
    match app.get_webview_window("main") {
        Some(window) if is_in_front(&window) => {
            let _ = window.hide();
        }
        _ => crate::focus_main(app),
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<bool> {
    let path = app.path().app_data_dir()?.join(PREFS_FILE);
    let prefs = load(&path);
    #[cfg(windows)]
    block_capture(app, prefs.block_capture)?;
    let menu = build_menu(app, &TrayState::default())?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("WizardChat")
        .menu(&menu)
        .show_menu_on_left_click(!cfg!(windows))
        .on_menu_event(|app, event| menu_event(app, event.id().as_ref()));
    if let Some(icon) = tray_icon(app, &Badge::default()) {
        tray = tray.icon(icon);
    }
    #[cfg(target_os = "macos")]
    {
        tray = tray.icon_as_template(true);
    }
    #[cfg(windows)]
    {
        let pressed = std::sync::atomic::AtomicBool::new(false);
        tray = tray.on_tray_icon_event(move |tray, event| tray_click(tray, &event, &pressed));
    }
    #[cfg(target_os = "linux")]
    if let (Some(id), Some(runtime)) = (
        std::env::var_os("FLATPAK_ID"),
        std::env::var_os("XDG_RUNTIME_DIR"),
    ) {
        // The panel reads the icon file from outside the sandbox, and Flatpak shares this folder with it
        tray = tray.temp_dir_path(
            std::path::Path::new(&runtime)
                .join("app")
                .join(id)
                .join("tray-icon"),
        );
    }
    tray.build(app)?;
    let launched_at_login = std::env::args().any(|arg| arg == MINIMIZED_ARG);
    let start_hidden = launched_at_login && prefs.start_minimized;
    app.manage(Tray {
        prefs: Mutex::new(prefs),
        path,
        badge: Mutex::new(Badge::default()),
        shown: Mutex::new(Some(Badge::default())),
    });
    Ok(start_hidden)
}

#[tauri::command]
pub fn window_settings(app: AppHandle, tray: State<'_, Tray>) -> WindowSettings {
    let prefs = tray.prefs.lock().unwrap().clone();
    WindowSettings {
        close_to_tray: prefs.close_to_tray,
        start_minimized: prefs.start_minimized,
        block_capture: prefs.block_capture,
        launch_at_login: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

#[tauri::command]
pub fn set_window_settings(
    app: AppHandle,
    tray: State<'_, Tray>,
    patch: WindowSettingsPatch,
) -> Result<WindowSettings, String> {
    if let Some(on) = patch.launch_at_login {
        let autolaunch = app.autolaunch();
        let result = if on {
            autolaunch.enable()
        } else {
            autolaunch.disable()
        };
        result.map_err(|e| e.to_string())?;
    }
    {
        let mut prefs = tray.prefs.lock().unwrap();
        if let Some(on) = patch.close_to_tray {
            prefs.close_to_tray = on;
        }
        if let Some(on) = patch.start_minimized {
            prefs.start_minimized = on;
        }
        if let Some(on) = patch.block_capture {
            prefs.block_capture = on;
        }
        let json = serde_json::to_vec_pretty(&*prefs).map_err(|e| e.to_string())?;
        std::fs::write(&tray.path, json).map_err(|e| e.to_string())?;
    }
    #[cfg(windows)]
    if let Some(on) = patch.block_capture {
        block_capture(&app, on).map_err(|e| e.to_string())?;
    }
    Ok(window_settings(app, tray))
}

#[tauri::command]
pub fn set_tray_state(app: AppHandle, state: TrayState) -> Result<(), String> {
    let Some(tray) = app.tray_by_id("main") else {
        return Ok(());
    };
    let menu = build_menu(&app, &state).map_err(|e| e.to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    refresh_icon(&app, |badge| badge.update = state.update_ready);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pixel(image: &Image<'_>, x: u32, y: u32) -> [u8; 4] {
        let at = ((y * image.width() + x) * 4) as usize;
        image.rgba()[at..at + 4].try_into().unwrap()
    }

    #[test]
    fn update_arrow_replaces_the_corner() {
        let size = 256;
        let base = Image::new_owned(
            [0xe7, 0x4c, 0x3c, 0xff].repeat(size * size),
            size as u32,
            size as u32,
        );
        let unit = size as f32 * 0.013;
        let (cx, cy) = (size as f32 * 0.75, size as f32 * 0.7875);
        let stamped = stamp_update(&base, (cx, cy), unit, [0x2e, 0xcc, 0x71]);
        assert_eq!(
            pixel(&stamped, cx as u32, cy as u32),
            [0x2e, 0xcc, 0x71, 0xff]
        );
        let gap = (cx + 6.0 * unit) as u32;
        assert_eq!(pixel(&stamped, gap, (cy - 8.0 * unit) as u32)[3], 0);
        assert_eq!(pixel(&stamped, 10, 10), [0xe7, 0x4c, 0x3c, 0xff]);
    }
}
