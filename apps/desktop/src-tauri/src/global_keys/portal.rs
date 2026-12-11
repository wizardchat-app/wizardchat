use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::{Arc, Mutex},
    time::Duration,
};

use ashpd::desktop::{
    global_shortcuts::{GlobalShortcuts, NewShortcut, Shortcut},
    ResponseError, Session,
};
use futures_util::{stream, StreamExt};
use tauri::Emitter;
use tokio::sync::{mpsc, oneshot, OnceCell};

use super::KeyEvent;
use crate::rt::AppHandle;

const SETTLE: Duration = Duration::from_millis(150);
const RETRY: Duration = Duration::from_millis(500);

pub type SystemShortcuts = HashMap<String, String>;

enum Request {
    Bind {
        codes: Vec<(String, Option<String>)>,
        done: oneshot::Sender<Option<SystemShortcuts>>,
    },
    Want {
        id: String,
        code: Option<String>,
        done: oneshot::Sender<bool>,
    },
}

static PORTAL: OnceCell<Option<mpsc::UnboundedSender<Request>>> = OnceCell::const_new();

async fn portal(app: &AppHandle) -> Option<&'static mpsc::UnboundedSender<Request>> {
    PORTAL
        .get_or_init(|| async {
            crate::register_with_portals().await;
            let proxy = GlobalShortcuts::new()
                .await
                .inspect_err(
                    |e| tracing::info!(target: "wizardchat", "no global shortcuts portal: {e}"),
                )
                .ok()?;
            let (sender, receiver) = mpsc::unbounded_channel();
            tauri::async_runtime::spawn(run(app.clone(), proxy, receiver));
            Some(sender)
        })
        .await
        .as_ref()
}

pub async fn set(app: &AppHandle, id: &str, code: Option<&str>) -> bool {
    let Some(portal) = portal(app).await else {
        return false;
    };
    let (done, bound) = oneshot::channel();
    let request = Request::Want {
        id: id.to_owned(),
        code: code.and_then(trigger),
        done,
    };
    portal.send(request).is_ok() && bound.await.unwrap_or(false)
}

pub async fn shortcuts(app: &AppHandle, codes: HashMap<String, String>) -> Option<SystemShortcuts> {
    let portal = portal(app).await?;
    let (done, shortcuts) = oneshot::channel();
    let codes = codes
        .into_iter()
        .map(|(id, code)| (id, trigger(&code)))
        .collect();
    portal.send(Request::Bind { codes, done }).ok()?;
    shortcuts.await.ok().flatten()
}

#[derive(Default)]
struct Shared {
    wanted: HashSet<String>,
    held: HashSet<String>,
    shortcuts: HashMap<String, String>,
}

impl Shared {
    fn record(&mut self, list: &[Shortcut]) {
        self.shortcuts.clear();
        for shortcut in list {
            tracing::info!(
                target: "wizardchat",
                "global shortcut {} bound to {}",
                shortcut.id(),
                shortcut.trigger_description()
            );
            self.shortcuts.insert(
                shortcut.id().to_owned(),
                shortcut.trigger_description().to_owned(),
            );
        }
    }

    fn assigned(&self, id: &str) -> bool {
        self.shortcuts
            .get(id)
            .is_some_and(|trigger| !trigger.is_empty())
    }

    fn release(&mut self, app: &AppHandle, id: &str) {
        if self.held.remove(id) {
            let _ = app.emit("global-key", KeyEvent { id, down: false });
        }
    }

    fn release_all(&mut self, app: &AppHandle) {
        for id in std::mem::take(&mut self.held) {
            let _ = app.emit(
                "global-key",
                KeyEvent {
                    id: &id,
                    down: false,
                },
            );
        }
    }
}

enum Event {
    Key(String, bool),
    Changed(Vec<Shortcut>),
}

async fn run(
    app: AppHandle,
    proxy: GlobalShortcuts,
    mut requests: mpsc::UnboundedReceiver<Request>,
) {
    let shared = Arc::new(Mutex::new(Shared::default()));
    let snapshot = {
        let shared = shared.clone();
        move || shared.lock().unwrap().shortcuts.clone()
    };
    listen(&app, &proxy, shared.clone(), snapshot.clone()).await;
    let mut triggers = BTreeMap::new();
    let mut requested: Option<BTreeMap<String, Option<String>>> = None;
    let mut session: Option<Session<GlobalShortcuts>> = None;
    while let Some(first) = requests.recv().await {
        let mut batch = vec![first];
        while let Ok(Some(request)) = tokio::time::timeout(SETTLE, requests.recv()).await {
            batch.push(request);
        }
        for request in &batch {
            match request {
                Request::Bind { codes, .. } => {
                    for (id, trigger) in codes {
                        triggers.insert(id.clone(), trigger.clone());
                    }
                }
                Request::Want {
                    id,
                    code: Some(trigger),
                    ..
                } => {
                    triggers.insert(id.clone(), Some(trigger.clone()));
                }
                _ => {}
            }
        }
        if requested.as_ref() != Some(&triggers) {
            let before = requested.replace(triggers.clone()).unwrap_or_default();
            if let Some(old) = session.take() {
                let _ = old.close().await;
                shared.lock().unwrap().release_all(&app);
            }
            let unchanged: BTreeMap<String, Option<String>> = triggers
                .iter()
                .filter(|&(id, trigger)| {
                    !matches!((before.get(id), trigger), (Some(Some(old)), Some(new)) if old != new)
                })
                .map(|(id, trigger)| (id.clone(), trigger.clone()))
                .collect();
            if unchanged.len() < triggers.len() {
                if let Ok(forgetting) = bind(&proxy, &unchanged, &shared).await {
                    let _ = forgetting.close().await;
                }
            }
            session = if triggers.values().all(Option::is_none) {
                None
            } else {
                match bind(&proxy, &triggers, &shared).await {
                    Err(ashpd::Error::Response(ResponseError::Other)) => {
                        tokio::time::sleep(RETRY).await;
                        bind(&proxy, &triggers, &shared).await.ok()
                    }
                    result => result.ok(),
                }
            };
            if session.is_none() {
                shared.lock().unwrap().shortcuts.clear();
            }
            let _ = app.emit("system-shortcuts", snapshot());
        }
        for request in batch {
            match request {
                Request::Bind { done, .. } => {
                    let _ = done.send(session.is_some().then(&snapshot));
                }
                Request::Want {
                    id,
                    code: Some(_),
                    done,
                } => {
                    let mut shared = shared.lock().unwrap();
                    let ok = session.is_some() && shared.assigned(&id);
                    if ok {
                        shared.wanted.insert(id);
                    }
                    let _ = done.send(ok);
                }
                Request::Want { id, done, .. } => {
                    let mut shared = shared.lock().unwrap();
                    shared.wanted.remove(&id);
                    shared.release(&app, &id);
                    let _ = done.send(false);
                }
            }
        }
    }
}

async fn listen(
    app: &AppHandle,
    proxy: &GlobalShortcuts,
    shared: Arc<Mutex<Shared>>,
    snapshot: impl Fn() -> SystemShortcuts + Send + 'static,
) {
    let (Ok(activated), Ok(deactivated), Ok(changed)) = (
        proxy.receive_activated().await.inspect_err(warn),
        proxy.receive_deactivated().await.inspect_err(warn),
        proxy.receive_shortcuts_changed().await.inspect_err(warn),
    ) else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut events = stream::select(
            stream::select(
                activated.map(|a| Event::Key(a.shortcut_id().to_owned(), true)),
                deactivated.map(|d| Event::Key(d.shortcut_id().to_owned(), false)),
            ),
            changed.map(|c| Event::Changed(c.shortcuts().to_vec())),
        );
        while let Some(event) = events.next().await {
            match event {
                Event::Key(id, true) => {
                    tracing::info!(target: "wizardchat", "global shortcut {id} pressed");
                    let mut shared = shared.lock().unwrap();
                    if shared.wanted.contains(&id) && shared.held.insert(id.clone()) {
                        let _ = app.emit(
                            "global-key",
                            KeyEvent {
                                id: &id,
                                down: true,
                            },
                        );
                    }
                }
                Event::Key(id, false) => {
                    tracing::info!(target: "wizardchat", "global shortcut {id} released");
                    shared.lock().unwrap().release(&app, &id);
                }
                Event::Changed(list) => {
                    shared.lock().unwrap().record(&list);
                    let _ = app.emit("system-shortcuts", snapshot());
                }
            }
        }
    });
}

async fn bind(
    proxy: &GlobalShortcuts,
    triggers: &BTreeMap<String, Option<String>>,
    shared: &Mutex<Shared>,
) -> Result<Session<GlobalShortcuts>, ashpd::Error> {
    let session = proxy
        .create_session(Default::default())
        .await
        .inspect_err(warn)?;
    let shortcuts: Vec<NewShortcut> = triggers
        .iter()
        .filter_map(|(id, trigger)| {
            let trigger = trigger.as_deref()?;
            Some(NewShortcut::new(id.as_str(), describe(id)).preferred_trigger(trigger))
        })
        .collect();
    match proxy
        .bind_shortcuts(&session, &shortcuts, None, Default::default())
        .await
        .and_then(|request| request.response())
    {
        Ok(response) => {
            shared.lock().unwrap().record(response.shortcuts());
            Ok(session)
        }
        Err(e) => {
            warn(&e);
            if matches!(e, ashpd::Error::Response(ResponseError::Other)) {
                let listed = proxy
                    .list_shortcuts(&session, Default::default())
                    .await
                    .and_then(|request| request.response());
                if let Ok(listed) = listed.inspect_err(warn) {
                    if !listed.shortcuts().is_empty() {
                        shared.lock().unwrap().record(listed.shortcuts());
                        return Ok(session);
                    }
                }
            }
            let _ = session.close().await;
            Err(e)
        }
    }
}

fn warn(e: &ashpd::Error) {
    tracing::warn!(target: "wizardchat", "global shortcuts portal: {e}");
}

fn describe(id: &str) -> &str {
    match id {
        "pushToTalk" => "Push to talk",
        "toggleMute" => "Mute or unmute in a call",
        "toggleDeafen" => "Deafen or undeafen in a call",
        "toggleScreenShare" => "Start or stop sharing your screen",
        "toggleCamera" => "Turn the camera on or off",
        other => other,
    }
}

fn trigger(code: &str) -> Option<String> {
    let mut parts: Vec<&str> = code.split('+').collect();
    let key = keysym(parts.pop()?)?;
    let mut trigger = String::new();
    for part in parts {
        trigger.push_str(match part {
            "Ctrl" => "CTRL",
            "Alt" => "ALT",
            "Shift" => "SHIFT",
            "Meta" => "LOGO",
            _ => return None,
        });
        trigger.push('+');
    }
    trigger.push_str(&key);
    Some(trigger)
}

fn keysym(code: &str) -> Option<String> {
    if let Some(letter) = code.strip_prefix("Key") {
        let [c] = letter.as_bytes() else { return None };
        return c
            .is_ascii_uppercase()
            .then(|| (c.to_ascii_lowercase() as char).to_string());
    }
    if let Some(digit) = code.strip_prefix("Digit") {
        return (digit.len() == 1 && digit.as_bytes()[0].is_ascii_digit())
            .then(|| digit.to_owned());
    }
    if let Some(n) = code.strip_prefix('F').and_then(|n| n.parse::<u8>().ok()) {
        return (1..=24).contains(&n).then(|| format!("F{n}"));
    }
    if let Some(digit) = code
        .strip_prefix("Numpad")
        .and_then(|d| d.parse::<u8>().ok())
    {
        return (digit <= 9).then(|| format!("KP_{digit}"));
    }
    Some(
        match code {
            "Escape" => "Escape",
            "Space" => "space",
            "Enter" => "Return",
            "Tab" => "Tab",
            "Backspace" => "BackSpace",
            "CapsLock" => "Caps_Lock",
            "ArrowUp" => "Up",
            "ArrowDown" => "Down",
            "ArrowLeft" => "Left",
            "ArrowRight" => "Right",
            "Home" => "Home",
            "End" => "End",
            "PageUp" => "Page_Up",
            "PageDown" => "Page_Down",
            "Insert" => "Insert",
            "Delete" => "Delete",
            "NumpadAdd" => "KP_Add",
            "NumpadSubtract" => "KP_Subtract",
            "NumpadMultiply" => "KP_Multiply",
            "NumpadDivide" => "KP_Divide",
            "NumpadDecimal" => "KP_Decimal",
            "NumpadEqual" => "KP_Equal",
            "NumpadEnter" => "KP_Enter",
            "Backquote" => "grave",
            "Minus" => "minus",
            "Equal" => "equal",
            "BracketLeft" => "bracketleft",
            "BracketRight" => "bracketright",
            "Backslash" => "backslash",
            "Semicolon" => "semicolon",
            "Quote" => "apostrophe",
            "Comma" => "comma",
            "Period" => "period",
            "Slash" => "slash",
            _ => return None,
        }
        .to_owned(),
    )
}

#[cfg(test)]
mod tests {
    use super::trigger;

    #[test]
    fn converts_combos_to_xdg_triggers() {
        assert_eq!(trigger("Ctrl+Shift+KeyV").as_deref(), Some("CTRL+SHIFT+v"));
        assert_eq!(trigger("Meta+Alt+F13").as_deref(), Some("LOGO+ALT+F13"));
        assert_eq!(trigger("Backquote").as_deref(), Some("grave"));
        assert_eq!(trigger("Ctrl+Numpad5").as_deref(), Some("CTRL+KP_5"));
        assert_eq!(trigger("ControlRight"), None);
        assert_eq!(trigger("Mouse4"), None);
        assert_eq!(trigger("Ctrl+Mouse5"), None);
    }
}
