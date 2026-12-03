//! Calls in the user's browser, for webviews without WebRTC (WebKitGTK)

use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{
        mpsc::{unbounded_channel, UnboundedSender},
        Notify,
    },
};
use tokio_tungstenite::{
    tungstenite::{handshake::derive_accept_key, protocol::Role, Message},
    WebSocketStream,
};
use wizardchat_core::{rpc::Rpc, CallSession, WizardClient};

use crate::rpc;

const PREFERRED_PORT: u16 = 47_391;
const EVENT: &str = "browser-call";
const MAX_HEAD: usize = 16 * 1024;
const LEAVE_WAIT: Duration = Duration::from_secs(5);
const CSP: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; \
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; \
media-src 'self' data: blob: https: http:; font-src 'self' data:; \
connect-src 'self' https: http: wss: ws: data: blob:; frame-src 'self' blob: https: http:; \
worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'";
const PLAYER_PAGE: &str = "youtube-player.html";
const PLAYER_CSP: &str = "default-src 'none'; \
script-src 'unsafe-inline' https://www.youtube.com https://s.ytimg.com; style-src 'unsafe-inline'; \
img-src https: data:; connect-src https:; \
frame-src https://www.youtube-nocookie.com https://www.youtube.com; base-uri 'none'; \
form-action 'none'; frame-ancestors 'self'";

struct Call {
    token: String,
    client: Arc<WizardClient>,
    request: Value,
    page: Option<UnboundedSender<Message>>,
    queued: Vec<Message>,
    connected: bool,
}

#[derive(Default)]
pub struct BrowserCall {
    port: tokio::sync::Mutex<Option<u16>>,
    call: Mutex<Option<Call>>,
}

impl BrowserCall {
    fn send(&self, message: Message) {
        let mut call = self.call.lock().unwrap();
        let Some(call) = call.as_mut() else { return };
        match &call.page {
            Some(page) => {
                let _ = page.send(message);
            }
            None => call.queued.push(message),
        }
    }
}

fn control(data: Value) -> Message {
    Message::text(json!({ "t": "control", "data": data }).to_string())
}

pub fn end(app: &AppHandle) {
    let Some(state) = app.try_state::<BrowserCall>() else {
        return;
    };
    let call = state.call.lock().unwrap().take();
    if let Some(page) = call.and_then(|call| call.page) {
        let _ = page.send(Message::text(json!({ "t": "end" }).to_string()));
    }
}

#[tauri::command]
pub async fn browser_call_open(
    app: AppHandle,
    core: tauri::State<'_, rpc::Core>,
    state: tauri::State<'_, BrowserCall>,
    client: u64,
    request: Value,
) -> Result<(), String> {
    let client = core
        .client(client)
        .ok_or("this WizardClient was released")?;
    end(&app);
    let port = serve(&app, &state).await?;
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    *state.call.lock().unwrap() = Some(Call {
        token: token.clone(),
        client,
        request,
        page: None,
        queued: Vec::new(),
        connected: false,
    });
    let base = match app.config().build.dev_url.as_ref() {
        Some(url) if tauri::is_dev() => url.as_str().trim_end_matches('/').to_owned(),
        _ => format!("http://127.0.0.1:{port}"),
    };
    let url = format!("{base}/?window=call#port={port}&token={token}");
    if let Err(error) = launch(&app, &url) {
        state.call.lock().unwrap().take();
        return Err(error);
    }
    Ok(())
}

#[tauri::command]
pub fn browser_call_send(state: tauri::State<'_, BrowserCall>, message: Value) {
    state.send(control(message));
}

#[tauri::command]
pub fn browser_call_close(app: AppHandle) {
    end(&app);
}

async fn serve(app: &AppHandle, state: &BrowserCall) -> Result<u16, String> {
    let mut port = state.port.lock().await;
    if let Some(port) = *port {
        return Ok(port);
    }
    let listener = match TcpListener::bind(("127.0.0.1", PREFERRED_PORT)).await {
        Ok(listener) => listener,
        Err(_) => TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|e| e.to_string())?,
    };
    let bound = listener.local_addr().map_err(|e| e.to_string())?.port();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let handshake = handle(app, stream, bound);
                if let Ok(Some((app, ws, client))) =
                    tokio::time::timeout(Duration::from_secs(10), handshake).await
                {
                    run(app, ws, client).await;
                }
            });
        }
    });
    *port = Some(bound);
    Ok(bound)
}

struct Head {
    path: String,
    query: String,
    headers: Vec<(String, String)>,
}

impl Head {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    fn param(&self, name: &str) -> Option<&str> {
        self.query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .find(|(key, _)| *key == name)
            .map(|(_, value)| value)
    }
}

async fn read_head(stream: &mut TcpStream) -> Option<Head> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 2048];
    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = stream.read(&mut chunk).await.ok()?;
        if n == 0 || buf.len() + n > MAX_HEAD {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
    }
    let text = String::from_utf8_lossy(&buf);
    let mut lines = text.split("\r\n");
    let mut request = lines.next()?.split_whitespace();
    if request.next()? != "GET" {
        return None;
    }
    let target = request.next()?;
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let headers = lines
        .take_while(|line| !line.is_empty())
        .filter_map(|line| line.split_once(':'))
        .map(|(key, value)| (key.trim().to_owned(), value.trim().to_owned()))
        .collect();
    Some(Head {
        path: path.to_owned(),
        query: query.to_owned(),
        headers,
    })
}

async fn respond(stream: &mut TcpStream, status: &str, extra: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n{extra}\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes()).await;
    let _ = stream.write_all(body).await;
}

fn allowed_origin(app: &AppHandle, origin: Option<&str>, port: u16) -> bool {
    let Some(origin) = origin else { return false };
    if origin == format!("http://127.0.0.1:{port}") {
        return true;
    }
    tauri::is_dev()
        && app
            .config()
            .build
            .dev_url
            .as_ref()
            .is_some_and(|url| url.origin().ascii_serialization() == origin)
}

async fn handle(
    app: AppHandle,
    mut stream: TcpStream,
    port: u16,
) -> Option<(AppHandle, WebSocketStream<TcpStream>, Arc<WizardClient>)> {
    let head = read_head(&mut stream).await?;
    if head.path == "/call" {
        let key = head.header("Sec-WebSocket-Key").map(str::to_owned);
        let client = accept(&app, &head, port);
        let (Some(key), Some(client)) = (key, client) else {
            respond(&mut stream, "403 Forbidden", "", b"").await;
            return None;
        };
        let reply = format!(
            "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n",
            derive_accept_key(key.as_bytes())
        );
        stream.write_all(reply.as_bytes()).await.ok()?;
        let ws = WebSocketStream::from_raw_socket(stream, Role::Server, None).await;
        return Some((app, ws, client));
    }
    let path = if head.path == "/" || !head.path.rsplit('/').next().unwrap_or("").contains('.') {
        "index.html".to_owned()
    } else {
        head.path.trim_start_matches('/').to_owned()
    };
    let csp = if path == PLAYER_PAGE { PLAYER_CSP } else { CSP };
    let cache = if path.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    match app.asset_resolver().get(path) {
        Some(asset) => {
            let extra = format!(
                "Content-Type: {}\r\nContent-Security-Policy: {csp}\r\nCache-Control: {cache}\r\nX-Content-Type-Options: nosniff\r\n",
                asset.mime_type
            );
            respond(&mut stream, "200 OK", &extra, &asset.bytes).await;
        }
        None => respond(&mut stream, "404 Not Found", "", b"").await,
    }
    None
}

fn accept(app: &AppHandle, head: &Head, port: u16) -> Option<Arc<WizardClient>> {
    if !allowed_origin(app, head.header("Origin"), port) {
        return None;
    }
    let state = app.state::<BrowserCall>();
    let mut call = state.call.lock().unwrap();
    let call = call.as_mut()?;
    if call.connected || head.param("token") != Some(call.token.as_str()) {
        return None;
    }
    call.connected = true;
    Some(call.client.clone())
}

async fn run(app: AppHandle, ws: WebSocketStream<TcpStream>, client: Arc<WizardClient>) {
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = unbounded_channel::<Message>();
    let writer = tauri::async_runtime::spawn(async move {
        while let Some(message) = rx.recv().await {
            if sink.send(message).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    let events = tx.clone();
    let rpc = Rpc::new(move |listener, json| {
        let _ = events.send(Message::text(
            json!({ "t": "event", "l": listener, "j": json }).to_string(),
        ));
    });
    let state = app.state::<BrowserCall>();
    let hello = match rpc.share(client) {
        Ok(client) => serde_json::from_str::<Value>(&client).unwrap_or(Value::Null),
        Err(error) => json!({ "error": error.message }),
    };
    {
        let mut call = state.call.lock().unwrap();
        let Some(call) = call.as_mut() else { return };
        let hello = json!({ "t": "hello", "client": hello, "request": call.request });
        let _ = tx.send(Message::text(hello.to_string()));
        for message in call.queued.drain(..) {
            let _ = tx.send(message);
        }
        call.page = Some(tx.clone());
    }
    let _ = app.emit_to("main", EVENT, json!({ "type": "connected" }));
    let in_flight = Arc::new((AtomicUsize::new(0), Notify::new()));

    while let Some(Ok(message)) = stream.next().await {
        match message {
            Message::Binary(body) if body.len() >= 4 => {
                let id = body[..4].to_vec();
                let rpc = rpc.clone();
                let tx = tx.clone();
                let framed = rpc::unframe(&body[4..]);
                let in_flight = in_flight.clone();
                in_flight.0.fetch_add(1, Ordering::SeqCst);
                tauri::async_runtime::spawn(async move {
                    let result = match framed {
                        Ok(framed) => rpc::call(&rpc, framed).await,
                        Err(error) => Err(error),
                    };
                    let mut out = id;
                    match result {
                        Ok(reply) => {
                            out.push(1);
                            out.extend(reply);
                        }
                        Err(error) => {
                            out.push(0);
                            out.extend(error.into_bytes());
                        }
                    }
                    let _ = tx.send(Message::binary(out));
                    if in_flight.0.fetch_sub(1, Ordering::SeqCst) == 1 {
                        in_flight.1.notify_waiters();
                    }
                });
            }
            Message::Text(text) => {
                let Ok(value) = serde_json::from_str::<Value>(text.as_str()) else {
                    continue;
                };
                match value["t"].as_str() {
                    Some("release") => {
                        if let Some(handle) = value["handle"].as_u64() {
                            rpc.release(handle);
                        }
                    }
                    Some("cancel") => {
                        if let Some(listener) = value["listener"].as_u64() {
                            rpc.cancel(listener);
                        }
                    }
                    Some("control") => {
                        let _ = app.emit_to("main", EVENT, value["data"].clone());
                    }
                    _ => {}
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    // A page that closes mid-call can't finish leaving it: wait for its calls, then leave for it
    let _ = tokio::time::timeout(LEAVE_WAIT, async {
        loop {
            let done = in_flight.1.notified();
            if in_flight.0.load(Ordering::SeqCst) == 0 {
                break;
            }
            done.await;
        }
    })
    .await;
    for session in rpc.objects::<CallSession>() {
        if !session.has_left() {
            let _ = tokio::time::timeout(LEAVE_WAIT, session.leave()).await;
        }
    }
    rpc.close();
    {
        let mut call = state.call.lock().unwrap();
        if call
            .as_ref()
            .and_then(|call| call.page.as_ref())
            .is_some_and(|page| page.same_channel(&tx))
        {
            call.take();
            let _ = app.emit_to("main", EVENT, json!({ "type": "closed" }));
        }
    }
    drop(tx);
    let _ = writer.await;
}

fn launch(app: &AppHandle, url: &str) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if std::env::var_os("FLATPAK_ID").is_none() {
        if let Some(browser) = linux::chromium() {
            return linux::open_app_window(&browser, url);
        }
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
mod linux {
    use std::{
        path::{Path, PathBuf},
        process::{Command, Stdio},
    };

    const COMMANDS: &[(&str, &str)] = &[
        ("google-chrome-stable", "google-chrome"),
        ("google-chrome", "google-chrome"),
        ("chromium", "chromium"),
        ("chromium-browser", "chromium"),
        ("brave-browser", "brave"),
        ("brave", "brave"),
        ("microsoft-edge-stable", "microsoft-edge"),
        ("microsoft-edge", "microsoft-edge"),
        ("vivaldi-stable", "vivaldi"),
        ("vivaldi", "vivaldi"),
    ];

    const FLATPAKS: &[&str] = &[
        "com.google.Chrome",
        "org.chromium.Chromium",
        "com.brave.Browser",
        "com.microsoft.Edge",
        "com.vivaldi.Vivaldi",
        "io.github.ungoogled_software.ungoogled_chromium",
    ];

    const APPIMAGE_ENV: &[&str] = &[
        "APPDIR",
        "APPIMAGE",
        "ARGV0",
        "OWD",
        "LD_LIBRARY_PATH",
        "LD_PRELOAD",
        "GST_PLUGIN_PATH",
        "GST_PLUGIN_PATH_1_0",
        "GST_PLUGIN_SYSTEM_PATH",
        "GST_PLUGIN_SYSTEM_PATH_1_0",
        "GST_PLUGIN_SCANNER",
        "GST_PLUGIN_SCANNER_1_0",
        "GST_REGISTRY",
        "GST_REGISTRY_1_0",
        "GIO_MODULE_DIR",
        "GIO_EXTRA_MODULES",
        "GDK_PIXBUF_MODULE_FILE",
        "GDK_PIXBUF_MODULEDIR",
        "GTK_PATH",
        "GTK_EXE_PREFIX",
        "GTK_DATA_PREFIX",
        "GTK_IM_MODULE_FILE",
        "GSETTINGS_SCHEMA_DIR",
        "PYTHONHOME",
        "PYTHONPATH",
        "PERLLIB",
        "QT_PLUGIN_PATH",
    ];

    fn in_path(name: &str) -> Option<PathBuf> {
        std::env::split_paths(&std::env::var_os("PATH")?)
            .map(|dir| dir.join(name))
            .find(|path| path.is_file())
    }

    fn default_browser() -> String {
        Command::new("xdg-settings")
            .args(["get", "default-web-browser"])
            .stderr(Stdio::null())
            .output()
            .ok()
            .map(|output| String::from_utf8_lossy(&output.stdout).to_lowercase())
            .unwrap_or_default()
    }

    pub fn chromium() -> Option<PathBuf> {
        let mut found: Vec<(PathBuf, String)> = COMMANDS
            .iter()
            .filter_map(|(command, family)| in_path(command).map(|p| (p, family.to_string())))
            .collect();
        let home = std::env::var_os("HOME").map(PathBuf::from);
        for id in FLATPAKS {
            let exports = [
                Some(PathBuf::from("/var/lib/flatpak/exports/bin")),
                home.as_ref()
                    .map(|home| home.join(".local/share/flatpak/exports/bin")),
            ];
            if let Some(path) = exports
                .into_iter()
                .flatten()
                .map(|dir| dir.join(id))
                .find(|path| path.is_file())
            {
                found.push((path, id.to_lowercase()));
            }
        }
        let default = default_browser();
        let preferred = found
            .iter()
            .position(|(_, family)| !default.is_empty() && default.contains(family.as_str()))
            .unwrap_or(0);
        (!found.is_empty()).then(|| found.swap_remove(preferred).0)
    }

    pub fn open_app_window(browser: &Path, url: &str) -> Result<(), String> {
        let mut command = Command::new(browser);
        command
            .arg(format!("--app={url}"))
            .args(["--no-first-run", "--no-default-browser-check"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if std::env::var_os("APPIMAGE").is_some() {
            for name in APPIMAGE_ENV {
                command.env_remove(name);
            }
        }
        let mut child = command.spawn().map_err(|e| e.to_string())?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }
}
