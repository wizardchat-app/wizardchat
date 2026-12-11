use std::path::PathBuf;

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_opener::OpenerExt;

fn log_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path().app_log_dir().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_log_dir<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let dir = log_dir(&app)?;
    let file = dir.join("wizardchat.log");
    if file.exists() {
        match app.opener().reveal_item_in_dir(&file) {
            Ok(()) => return Ok(()),
            Err(e) => tracing::warn!(target: "wizardchat", "couldn't reveal the log file: {e}"),
        }
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_web_log(error: bool, line: String) {
    let line: String = line.chars().take(4000).collect();
    if error {
        tracing::error!(target: "wizardchat::web", "{line}");
    } else {
        tracing::warn!(target: "wizardchat::web", "{line}");
    }
}

pub fn setup<R: Runtime>(app: &AppHandle<R>) {
    let started = log_dir(app).and_then(|dir| {
        wizardchat_core::logging::start_log_file(&dir, "wizardchat").map_err(|e| e.to_string())
    });
    if let Err(error) = started {
        eprintln!("couldn't start the log file: {error}");
        return;
    }
    let info = app.package_info();
    tracing::info!(target: "wizardchat", "{} {}", info.name, info.version);
}
