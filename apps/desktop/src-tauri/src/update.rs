//! Updates from the stable or next channel: checked every 10 minutes, downloaded in the background,
//! installed when the user clicks the update button. Releases are ordered by build number. An install
//! keeps the channel it starts with: stable when it's no newer than the stable release, next otherwise.
//! The Linux tarball and Arch package can't install updates, so there the button opens the release.

use crate::rt::AppHandle;
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{utils::config::BundleType, Emitter, Manager, State, Url};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};

/// Written by CI on every release tag (see docs/BUILDING.md)
const FEEDS: &str =
    "https://gitlab.com/api/v4/projects/wizardchat%2Fwizardchat/packages/generic/wizardchat-desktop";
const RELEASES: &str = "https://gitlab.com/wizardchat/wizardchat/-/releases";
const INTERVAL: Duration = Duration::from_secs(10 * 60);
const PREFS_FILE: &str = "updates.json";

pub enum Pending {
    Install(Box<Update>, Vec<u8>),
    Download(String),
}

#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Pending>>);

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Channel {
    Stable,
    Next,
}

impl Channel {
    fn name(self) -> &'static str {
        match self {
            Self::Stable => "stable",
            Self::Next => "next",
        }
    }

    fn feed(self) -> Option<Url> {
        Url::parse(&format!("{FEEDS}/{}/latest.json", self.name())).ok()
    }
}

#[derive(Serialize, Deserialize)]
struct Prefs {
    channel: Channel,
}

#[derive(Default)]
pub struct UpdateChannel(Mutex<Option<Channel>>);

fn current_build() -> u64 {
    env!("WIZARDCHAT_BUILD").parse().unwrap_or(0)
}

fn build_number(version: &str) -> u64 {
    let (core, pre) = version.split_once('-').unwrap_or((version, ""));
    let mut parts = core
        .split('+')
        .next()
        .unwrap_or_default()
        .split('.')
        .map(|part| part.parse::<u64>().unwrap_or(0));
    let mut part = || parts.next().unwrap_or(0);
    let (major, minor, patch) = (part(), part(), part());
    let next = pre
        .strip_prefix("next.")
        .and_then(|n| n.parse().ok())
        .unwrap_or(99);
    major * 1_000_000 + minor * 10_000 + patch * 100 + next
}

fn release_build(update: &Update) -> u64 {
    update
        .raw_json
        .get("build")
        .and_then(|build| build.as_u64())
        .unwrap_or_else(|| build_number(&update.version))
}

/// Releases are signed: without the public key in `plugins.updater.pubkey` nothing can be verified
fn has_pubkey(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get("pubkey"))
        .and_then(|key| key.as_str())
        .is_some_and(|key| !key.trim().is_empty())
}

/// CI marks the deb and rpm binaries; the tarball and Arch package are left unmarked
fn can_install() -> bool {
    if !cfg!(target_os = "linux") {
        return true;
    }
    matches!(
        tauri::utils::platform::bundle_type(),
        Some(BundleType::Deb | BundleType::Rpm)
    )
}

async fn check(app: &AppHandle, feed: &Url, install: bool) -> tauri_plugin_updater::Result<()> {
    if app.state::<PendingUpdate>().0.lock().unwrap().is_some() {
        return Ok(());
    }
    let updater = app
        .updater_builder()
        .endpoints(vec![feed.clone()])?
        .version_comparator(|_, _| true)
        .build()?;
    let Some(update) = updater.check().await? else {
        return Ok(());
    };
    if release_build(&update) <= current_build() {
        return Ok(());
    }
    let pending = if install {
        let bytes = update.download(|_, _| {}, || {}).await?;
        Pending::Install(Box::new(update), bytes)
    } else {
        let tag = update.raw_json.get("tag").and_then(|tag| tag.as_str());
        Pending::Download(match tag {
            Some(tag) => format!("{RELEASES}/{tag}"),
            None => format!("{RELEASES}/v{}", update.version),
        })
    };
    *app.state::<PendingUpdate>().0.lock().unwrap() = Some(pending);
    let _ = app.emit("update-downloaded", ());
    Ok(())
}

async fn stable_build(app: &AppHandle) -> tauri_plugin_updater::Result<Option<u64>> {
    let Some(feed) = Channel::Stable.feed() else {
        return Ok(None);
    };
    let update = app
        .updater_builder()
        .endpoints(vec![feed])?
        .version_comparator(|_, _| true)
        .build()?
        .check()
        .await?;
    Ok(update.as_ref().map(release_build))
}

async fn first_channel(app: &AppHandle, path: &Path) -> Option<Channel> {
    let stable = match stable_build(app).await {
        Ok(stable) => stable?,
        Err(error) => {
            eprintln!("[update] {error}");
            return None;
        }
    };
    let channel = if current_build() <= stable {
        Channel::Stable
    } else {
        Channel::Next
    };
    if let Ok(json) = serde_json::to_vec_pretty(&Prefs { channel }) {
        let _ = std::fs::write(path, json);
    }
    *app.state::<UpdateChannel>().0.lock().unwrap() = Some(channel);
    Some(channel)
}

pub fn start(app: AppHandle) {
    if cfg!(debug_assertions) || !has_pubkey(&app) {
        return;
    }
    let path: PathBuf = app
        .path()
        .app_data_dir()
        .unwrap_or_default()
        .join(PREFS_FILE);
    let saved = std::fs::read(&path)
        .ok()
        .and_then(|json| serde_json::from_slice::<Prefs>(&json).ok())
        .map(|prefs| prefs.channel);
    *app.state::<UpdateChannel>().0.lock().unwrap() = saved;
    let install = can_install();
    tauri::async_runtime::spawn(async move {
        loop {
            let known = *app.state::<UpdateChannel>().0.lock().unwrap();
            let channel = match known {
                Some(channel) => Some(channel),
                None => first_channel(&app, &path).await,
            };
            if let Some(feed) = channel.and_then(Channel::feed) {
                if let Err(error) = check(&app, &feed, install).await {
                    eprintln!("[update] {error}");
                }
            }
            tokio::time::sleep(INTERVAL).await;
        }
    });
}

#[tauri::command]
pub fn update_channel(channel: State<'_, UpdateChannel>) -> Option<&'static str> {
    channel.0.lock().unwrap().map(Channel::name)
}

#[tauri::command]
pub fn update_ready(pending: State<'_, PendingUpdate>) -> bool {
    pending.0.lock().unwrap().is_some()
}

/// Installs the downloaded update and restarts (on Windows the installer restarts the app; deb and
/// rpm ask for the password), or opens the release page where it can't install
#[tauri::command]
pub fn install_update(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<(), String> {
    let mut pending = pending.0.lock().unwrap();
    match pending.take() {
        Some(Pending::Install(update, bytes)) => {
            update.install(bytes).map_err(|e| e.to_string())?;
            #[cfg(target_os = "macos")]
            if relaunch_after_exit() {
                app.exit(0);
                return Ok(());
            }
            app.restart()
        }
        Some(Pending::Download(url)) => {
            let opened = app.opener().open_url(&url, None::<&str>);
            *pending = Some(Pending::Download(url));
            opened.map_err(|e| e.to_string())
        }
        None => Err("no update".into()),
    }
}

#[cfg(target_os = "macos")]
fn relaunch_after_exit() -> bool {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    let Some(bundle) = std::env::current_exe().ok().and_then(|exe| {
        exe.ancestors()
            .nth(3)
            .filter(|dir| dir.extension().is_some_and(|ext| ext == "app"))
            .map(Path::to_path_buf)
    }) else {
        return false;
    };
    Command::new("/bin/sh")
        .args([
            "-c",
            r#"n=0; while kill -0 "$1" 2>/dev/null && [ $n -lt 300 ]; do n=$((n + 1)); sleep 0.1; done; exec /usr/bin/open "$2""#,
            "sh",
        ])
        .arg(std::process::id().to_string())
        .arg(bundle)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .is_ok()
}

#[cfg(test)]
mod tests {
    use super::build_number;

    #[test]
    fn orders_releases_by_build() {
        assert_eq!(build_number("26.12.7-next.3"), 26120703);
        assert_eq!(build_number("26.12.6"), 26120699);
        assert!(26120702 > build_number("26.12.6"));
        assert!(26120702 > build_number("26.12.7-next.1"));
    }
}
