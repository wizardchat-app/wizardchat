use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, VecDeque},
    fs,
    rc::Rc,
    sync::{Arc, Mutex},
    time::Duration,
};

use pipewire as pw;
use pw::{properties::properties, spa};

use super::Sink;

const RATE: usize = 48_000;
const CHUNK: usize = RATE / 100;
const MAX_QUEUED: usize = RATE * 2 * 2;

type Queue = Arc<Mutex<VecDeque<f32>>>;

fn parent(pid: u32) -> Option<u32> {
    let stat = fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let rest = stat.rsplit_once(')')?.1;
    rest.split_whitespace().nth(1)?.parse().ok()
}

fn ours(pid: u32, binary: Option<&str>) -> bool {
    let own = std::process::id();
    if let (Some(binary), Ok(exe)) = (binary, std::env::current_exe()) {
        if exe.file_name().is_some_and(|name| name == binary) {
            return true;
        }
    }
    let mut current = pid;
    for _ in 0..8 {
        if current == own {
            return true;
        }
        match parent(current) {
            Some(next) if next > 1 => current = next,
            _ => return false,
        }
    }
    false
}

fn format() -> Result<Vec<u8>, pw::Error> {
    let mut info = spa::param::audio::AudioInfoRaw::new();
    info.set_format(spa::param::audio::AudioFormat::F32LE);
    info.set_rate(RATE as u32);
    info.set_channels(2);
    let mut position = [0; spa::param::audio::MAX_CHANNELS];
    position[0] = spa::sys::SPA_AUDIO_CHANNEL_FL;
    position[1] = spa::sys::SPA_AUDIO_CHANNEL_FR;
    info.set_position(position);
    let object = spa::pod::Object {
        type_: spa::sys::SPA_TYPE_OBJECT_Format,
        id: spa::sys::SPA_PARAM_EnumFormat,
        properties: info.into(),
    };
    Ok(spa::pod::serialize::PodSerializer::serialize(
        std::io::Cursor::new(Vec::new()),
        &spa::pod::Value::Object(object),
    )
    .map_err(|_| pw::Error::CreationFailed)?
    .0
    .into_inner())
}

struct Watch {
    _node: pw::node::Node,
    _listener: pw::node::NodeListener,
}

struct Tap {
    _stream: pw::stream::StreamRc,
    _listener: pw::stream::StreamListener<Queue>,
    queue: Queue,
}

fn tap(core: &pw::core::CoreRc, node: u32) -> Result<Tap, pw::Error> {
    let queue: Queue = Arc::default();
    let stream = pw::stream::StreamRc::new(
        core.clone(),
        "wizardchat-share-audio",
        properties! {
            *pw::keys::MEDIA_TYPE => "Audio",
            *pw::keys::MEDIA_CATEGORY => "Capture",
            *pw::keys::STREAM_MONITOR => "true",
        },
    )?;
    let listener = stream
        .add_local_listener_with_user_data(queue.clone())
        .process(|stream, queue| {
            let Some(mut buffer) = stream.dequeue_buffer() else {
                return;
            };
            let Some(data) = buffer.datas_mut().first_mut() else {
                return;
            };
            let size = data.chunk().size() as usize;
            let Some(bytes) = data.data() else { return };
            let bytes = &bytes[..size.min(bytes.len())];
            let mut queue = queue.lock().unwrap();
            for sample in bytes.chunks_exact(4) {
                queue.push_back(f32::from_le_bytes([
                    sample[0], sample[1], sample[2], sample[3],
                ]));
            }
            while queue.len() > MAX_QUEUED {
                queue.pop_front();
            }
        })
        .register()?;
    let bytes = format()?;
    let mut params = [spa::pod::Pod::from_bytes(&bytes).ok_or(pw::Error::CreationFailed)?];
    stream.connect(
        spa::utils::Direction::Input,
        Some(node),
        pw::stream::StreamFlags::AUTOCONNECT
            | pw::stream::StreamFlags::MAP_BUFFERS
            | pw::stream::StreamFlags::RT_PROCESS,
        &mut params,
    )?;
    Ok(Tap {
        _stream: stream,
        _listener: listener,
        queue,
    })
}

pub fn available() -> bool {
    if std::env::var_os("PIPEWIRE_REMOTE").is_some_and(|remote| !remote.is_empty()) {
        return true;
    }
    std::env::var_os("XDG_RUNTIME_DIR")
        .is_some_and(|dir| std::path::Path::new(&dir).join("pipewire-0").exists())
}

/// Every other app's audio, or only the app's own (`own`)
pub fn run(sink: Sink, quit: pw::channel::Receiver<()>, own: bool) -> Result<(), pw::Error> {
    pw::init();
    let mainloop = pw::main_loop::MainLoopRc::new(None)?;
    let _quit = quit.attach(mainloop.loop_(), {
        let mainloop = mainloop.clone();
        move |_| mainloop.quit()
    });
    let context = pw::context::ContextRc::new(&mainloop, None)?;
    let core = context.connect_rc(None)?;
    let registry = core.get_registry_rc()?;
    let taps: Rc<RefCell<HashMap<u32, Tap>>> = Rc::default();
    let watches: Rc<RefCell<HashMap<u32, Watch>>> = Rc::default();
    let _registry_listener = registry
        .add_listener_local()
        .global({
            let taps = taps.clone();
            let watches = watches.clone();
            let core = core.clone();
            let registry = registry.clone();
            move |global| {
                if global.type_ != pw::types::ObjectType::Node {
                    return;
                }
                let Some(props) = global.props else { return };
                if props.get("media.class") != Some("Stream/Output/Audio") {
                    return;
                }
                let id = global.id;
                let node: pw::node::Node = match registry.bind(global) {
                    Ok(node) => node,
                    Err(error) => {
                        tracing::warn!("screen share audio: {error}");
                        return;
                    }
                };
                let decided = Rc::new(Cell::new(false));
                let infos = Rc::new(Cell::new(0u32));
                let listener =
                    node.add_listener_local()
                        .info({
                            let taps = taps.clone();
                            let core = core.clone();
                            move |info| {
                                if decided.get() {
                                    return;
                                }
                                let Some(props) = info.props() else { return };
                                let binary = props.get("application.process.binary");
                                let pid = props
                                    .get("application.process.id")
                                    .and_then(|pid| pid.parse().ok());
                                infos.set(infos.get() + 1);
                                if pid.is_none() && binary.is_none() && infos.get() < 3 {
                                    return;
                                }
                                decided.set(true);
                                let is_own = pid.is_some_and(|pid| ours(pid, binary))
                                    || (pid.is_none()
                                        && binary.is_some_and(|b| b.contains("wizardchat")));
                                tracing::info!(
                                "screen share audio: {} node {id} (pid {pid:?}, binary {binary:?})",
                                if is_own == own { "capturing" } else { "skipping" }
                            );
                                if is_own != own {
                                    return;
                                }
                                match tap(&core, id) {
                                    Ok(tap) => {
                                        taps.borrow_mut().insert(id, tap);
                                    }
                                    Err(error) => tracing::warn!("screen share audio: {error}"),
                                }
                            }
                        })
                        .register();
                watches.borrow_mut().insert(
                    id,
                    Watch {
                        _node: node,
                        _listener: listener,
                    },
                );
            }
        })
        .global_remove({
            let taps = taps.clone();
            let watches = watches.clone();
            move |id| {
                taps.borrow_mut().remove(&id);
                watches.borrow_mut().remove(&id);
            }
        })
        .register();
    let timer = mainloop.loop_().add_timer({
        let taps = taps.clone();
        move |_| {
            let mut mix = vec![0f32; CHUNK * 2];
            for tap in taps.borrow().values() {
                let mut queue = tap.queue.lock().unwrap();
                for slot in mix.iter_mut() {
                    match queue.pop_front() {
                        Some(sample) => *slot += sample,
                        None => break,
                    }
                }
            }
            for sample in &mut mix {
                *sample = sample.clamp(-1.0, 1.0);
            }
            sink.audio(&mix);
        }
    });
    timer
        .update_timer(
            Some(Duration::from_millis(10)),
            Some(Duration::from_millis(10)),
        )
        .into_result()
        .map_err(|_| pw::Error::CreationFailed)?;
    mainloop.run();
    Ok(())
}
