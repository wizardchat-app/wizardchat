//! `wzmedia://localhost/<id>`: timeline media served by byte range while it downloads, so videos
//! start playing before the whole file has arrived

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};
use wizardchat_core::MediaStream;

use crate::rpc;

pub const SCHEME: &str = "wzmedia";
const MAX_STREAMS: usize = 8;
const CHUNK: u64 = 2 * 1024 * 1024;
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

struct Entry {
    id: String,
    key: String,
    mime: String,
    stream: Arc<MediaStream>,
}

#[derive(Default)]
pub struct Streams(Mutex<VecDeque<Entry>>);

impl Streams {
    fn get(&self, id: &str) -> Option<(Arc<MediaStream>, String)> {
        let entries = self.0.lock().unwrap();
        let entry = entries.iter().find(|e| e.id == id)?;
        Some((entry.stream.clone(), entry.mime.clone()))
    }
}

fn playable_mime(mime: Option<String>) -> String {
    mime.filter(|m| m.starts_with("video/") || m.starts_with("audio/"))
        .unwrap_or_else(|| "application/octet-stream".into())
}

#[tauri::command]
pub async fn media_stream_open(
    core: tauri::State<'_, rpc::Core>,
    streams: tauri::State<'_, Streams>,
    client: u64,
    source: serde_json::Value,
    mimetype: Option<String>,
) -> Result<String, String> {
    let key = format!("{client}:{source}");
    {
        let mut entries = streams.0.lock().unwrap();
        if let Some(index) = entries.iter().position(|e| e.key == key) {
            let entry = entries.remove(index).unwrap();
            let id = entry.id.clone();
            entries.push_back(entry);
            return Ok(id);
        }
    }
    let client = core
        .client(client)
        .ok_or("this WizardClient was released")?;
    let stream = client
        .media_stream(source)
        .await
        .map_err(|e| e.to_string())?;
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed).to_string();
    let mut entries = streams.0.lock().unwrap();
    entries.push_back(Entry {
        id: id.clone(),
        key,
        mime: playable_mime(mimetype),
        stream,
    });
    while entries.len() > MAX_STREAMS {
        entries.pop_front();
    }
    Ok(id)
}

/// `bytes=start-` or `bytes=start-end`
fn parse_range(value: &str) -> Option<(u64, Option<u64>)> {
    let (start, end) = value.strip_prefix("bytes=")?.split_once('-')?;
    let start = start.trim().parse().ok()?;
    let end = match end.trim() {
        "" => None,
        end => Some(end.parse().ok()?),
    };
    Some((start, end))
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(code).body(Vec::new()).unwrap()
}

async fn serve(
    stream: Arc<MediaStream>,
    mime: String,
    range: Option<(u64, Option<u64>)>,
) -> Response<Vec<u8>> {
    let Some((start, end)) = range else {
        return match stream.read(0, u64::MAX).await {
            Ok((bytes, _)) => Response::builder()
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .body(bytes)
                .unwrap(),
            Err(_) => status(StatusCode::BAD_GATEWAY),
        };
    };
    let max = end.map_or(CHUNK, |end| (end + 1).saturating_sub(start).min(CHUNK));
    match stream.read(start, max).await {
        Ok((bytes, total)) if !bytes.is_empty() => {
            let last = start + bytes.len() as u64 - 1;
            let total = total.map_or("*".into(), |t| t.to_string());
            Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(
                    header::CONTENT_RANGE,
                    format!("bytes {start}-{last}/{total}"),
                )
                .body(bytes)
                .unwrap()
        }
        Ok((_, total)) => Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(
                header::CONTENT_RANGE,
                format!("bytes */{}", total.map_or("*".into(), |t| t.to_string())),
            )
            .body(Vec::new())
            .unwrap(),
        Err(_) => status(StatusCode::BAD_GATEWAY),
    }
}

pub fn handle<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let id = request.uri().path().trim_start_matches('/').to_string();
    let Some((stream, mime)) = ctx.app_handle().state::<Streams>().get(&id) else {
        return responder.respond(status(StatusCode::NOT_FOUND));
    };
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .and_then(parse_range);
    tauri::async_runtime::spawn(async move {
        responder.respond(serve(stream, mime, range).await);
    });
}
