#[cfg(target_os = "linux")]
pub type Rt = tauri_runtime_cef::CefRuntime<tauri::EventLoopMessage>;
#[cfg(not(target_os = "linux"))]
pub type Rt = tauri::Wry;

pub type AppHandle = tauri::AppHandle<Rt>;
pub type WebviewWindow = tauri::WebviewWindow<Rt>;
#[cfg(not(target_os = "macos"))]
pub type Window = tauri::Window<Rt>;
