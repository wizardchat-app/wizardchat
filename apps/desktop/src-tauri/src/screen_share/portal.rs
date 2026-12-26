use std::{os::fd::OwnedFd, thread::JoinHandle, time::Instant};

use ashpd::desktop::{
    screencast::{CursorMode, Screencast, SelectSourcesOptions, SourceType},
    PersistMode,
};
use pipewire as pw;
use pw::{properties::properties, spa};

use super::{
    linux::{fit, scale},
    Session, Sink,
};

pub const CANCELLED: &str = "cancelled";

pub fn supported() -> bool {
    let set = |name| std::env::var_os(name).is_some_and(|v| !v.is_empty());
    set("WAYLAND_DISPLAY") || std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland")
}

struct Portal {
    quit: pw::channel::Sender<()>,
    thread: JoinHandle<()>,
    audio: Option<(pw::channel::Sender<()>, JoinHandle<()>)>,
    session: ashpd::desktop::Session<Screencast>,
}

impl Session for Portal {
    fn stop(self: Box<Self>) {
        let _ = self.quit.send(());
        let _ = self.thread.join();
        if let Some((quit, thread)) = self.audio {
            let _ = quit.send(());
            let _ = thread.join();
        }
        let session = self.session;
        tauri::async_runtime::spawn(async move {
            let _ = session.close().await;
        });
    }
}

fn message(error: ashpd::Error) -> String {
    match error {
        ashpd::Error::Response(ashpd::desktop::ResponseError::Cancelled) => CANCELLED.into(),
        error => error.to_string(),
    }
}

pub async fn start(
    audio: bool,
    sink: Sink,
    ended: impl Fn() + Send + 'static,
) -> Result<Box<dyn super::Session>, String> {
    let proxy = Screencast::new().await.map_err(message)?;
    let session = proxy
        .create_session(Default::default())
        .await
        .map_err(message)?;
    proxy
        .select_sources(
            &session,
            SelectSourcesOptions::default()
                .set_cursor_mode(CursorMode::EMBEDDED)
                .set_sources(SourceType::MONITOR | SourceType::WINDOW)
                .set_multiple(false)
                .set_persist_mode(PersistMode::DoNot),
        )
        .await
        .map_err(message)?;
    let response = proxy
        .start(&session, None, Default::default())
        .await
        .map_err(message)?
        .response()
        .map_err(message)?;
    let node = response
        .streams()
        .first()
        .ok_or(CANCELLED)?
        .pipe_wire_node_id();
    let fd = proxy
        .open_pipe_wire_remote(&session, Default::default())
        .await
        .map_err(message)?;
    let audio = audio.then(|| {
        let (quit, receiver) = pw::channel::channel::<()>();
        let sink = sink.clone();
        let thread = std::thread::spawn(move || {
            if let Err(error) = super::audio::run(sink, receiver, false) {
                tracing::warn!("screen share audio: {error}");
            }
        });
        (quit, thread)
    });
    let (quit, receiver) = pw::channel::channel::<()>();
    let thread = std::thread::spawn(move || {
        if let Err(error) = run(fd, node, sink, receiver, ended) {
            tracing::warn!("screen capture portal: {error}");
        }
    });
    Ok(Box::new(Portal {
        quit,
        thread,
        audio,
        session,
    }))
}

struct Frames {
    format: spa::param::video::VideoInfoRaw,
    scaled: Vec<u8>,
    last: Instant,
}

fn run(
    fd: OwnedFd,
    node: u32,
    sink: Sink,
    quit: pw::channel::Receiver<()>,
    ended: impl Fn() + Send + 'static,
) -> Result<(), pw::Error> {
    pw::init();
    let mainloop = pw::main_loop::MainLoopRc::new(None)?;
    let _quit = quit.attach(mainloop.loop_(), {
        let mainloop = mainloop.clone();
        move |_| mainloop.quit()
    });
    let context = pw::context::ContextRc::new(&mainloop, None)?;
    let core = context.connect_fd_rc(fd, None)?;
    let stream = pw::stream::StreamBox::new(
        &core,
        "wizardchat-screen-share",
        properties! {
            *pw::keys::MEDIA_TYPE => "Video",
            *pw::keys::MEDIA_CATEGORY => "Capture",
            *pw::keys::MEDIA_ROLE => "Screen",
        },
    )?;
    let frames = Frames {
        format: Default::default(),
        scaled: Vec::new(),
        last: Instant::now(),
    };
    let _listener = stream
        .add_local_listener_with_user_data(frames)
        .state_changed(move |_, _, _, new| {
            if matches!(
                new,
                pw::stream::StreamState::Error(_) | pw::stream::StreamState::Unconnected
            ) {
                ended();
            }
        })
        .param_changed(|_, frames, id, param| {
            let Some(param) = param else { return };
            if id != spa::param::ParamType::Format.as_raw() {
                return;
            }
            let Ok((media_type, media_subtype)) = spa::param::format_utils::parse_format(param)
            else {
                return;
            };
            if media_type != spa::param::format::MediaType::Video
                || media_subtype != spa::param::format::MediaSubtype::Raw
            {
                return;
            }
            let _ = frames.format.parse(param);
        })
        .process({
            let sink = sink.clone();
            move |stream, frames| {
                let Some(mut buffer) = stream.dequeue_buffer() else {
                    return;
                };
                let Some(data) = buffer.datas_mut().first_mut() else {
                    return;
                };
                if frames.last.elapsed() < sink.interval() * 4 / 5 {
                    return;
                }
                let size = frames.format.size();
                let (width, height) = (size.width as usize, size.height as usize);
                if width == 0 || height == 0 {
                    return;
                }
                let stride = match data.chunk().stride() {
                    stride if stride > 0 => stride as usize,
                    _ => width * 4,
                };
                let Some(pixels) = data.data() else { return };
                if stride < width * 4 || pixels.len() < stride * (height - 1) + width * 4 {
                    return;
                }
                frames.last = Instant::now();
                let (max_width, max_height) = sink.max_size();
                let (out_width, out_height) = fit(width, height, max_width, max_height);
                scale(
                    pixels,
                    stride,
                    (width, height),
                    (out_width, out_height),
                    &mut frames.scaled,
                );
                sink.video(out_width, out_height, out_width * 4, &frames.scaled);
            }
        })
        .register()?;
    let formats = spa::pod::object!(
        spa::utils::SpaTypes::ObjectParamFormat,
        spa::param::ParamType::EnumFormat,
        spa::pod::property!(
            spa::param::format::FormatProperties::MediaType,
            Id,
            spa::param::format::MediaType::Video
        ),
        spa::pod::property!(
            spa::param::format::FormatProperties::MediaSubtype,
            Id,
            spa::param::format::MediaSubtype::Raw
        ),
        spa::pod::property!(
            spa::param::format::FormatProperties::VideoFormat,
            Choice,
            Enum,
            Id,
            spa::param::video::VideoFormat::BGRx,
            spa::param::video::VideoFormat::BGRx,
            spa::param::video::VideoFormat::BGRA,
        ),
        spa::pod::property!(
            spa::param::format::FormatProperties::VideoSize,
            Choice,
            Range,
            Rectangle,
            spa::utils::Rectangle {
                width: 1920,
                height: 1080
            },
            spa::utils::Rectangle {
                width: 1,
                height: 1
            },
            spa::utils::Rectangle {
                width: 16384,
                height: 16384
            }
        ),
        spa::pod::property!(
            spa::param::format::FormatProperties::VideoFramerate,
            Choice,
            Range,
            Fraction,
            spa::utils::Fraction { num: 30, denom: 1 },
            spa::utils::Fraction { num: 0, denom: 1 },
            spa::utils::Fraction {
                num: 1000,
                denom: 1
            }
        ),
    );
    let bytes = spa::pod::serialize::PodSerializer::serialize(
        std::io::Cursor::new(Vec::new()),
        &spa::pod::Value::Object(formats),
    )
    .map_err(|_| pw::Error::CreationFailed)?
    .0
    .into_inner();
    let mut params = [spa::pod::Pod::from_bytes(&bytes).ok_or(pw::Error::CreationFailed)?];
    stream.connect(
        spa::utils::Direction::Input,
        Some(node),
        pw::stream::StreamFlags::AUTOCONNECT | pw::stream::StreamFlags::MAP_BUFFERS,
        &mut params,
    )?;
    mainloop.run();
    Ok(())
}
