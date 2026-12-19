//! What goes into the app's logs, the same on every platform. Debug and trace stay out: the SDK
//! puts event contents there. The SDK sites turned down log once per room on every sync

pub const LOG_FILTER: &str = "info,matrix_sdk_base::room::display_name=error,matrix_sdk::latest_events=off,matrix_sdk::http_client=off";

#[cfg(not(target_arch = "wasm32"))]
pub use file::start_log_file;

pub fn app_line(category: &str, warning: bool, message: &str) {
    if warning {
        tracing::warn!(target: "wizardchat::app", "{category}: {message}");
    } else {
        tracing::info!(target: "wizardchat::app", "{category}: {message}");
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod file {
    use std::{
        fs::{File, OpenOptions},
        io::{self, Read, Seek, SeekFrom, Write},
        path::{Path, PathBuf},
        sync::Mutex,
    };

    use super::LOG_FILTER;

    const MAX_BYTES: u64 = 10 * 1024 * 1024;
    const KEEP_BYTES: u64 = MAX_BYTES / 2;

    /// One file that never passes `MAX_BYTES`: when it gets there, the oldest half goes
    pub(super) struct LogFile {
        path: PathBuf,
        open: Mutex<Option<(File, u64)>>,
    }

    impl LogFile {
        pub(super) fn new(path: PathBuf) -> Self {
            LogFile {
                path,
                open: Mutex::new(None),
            }
        }

        fn open(&self) -> io::Result<(File, u64)> {
            let file = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&self.path)?;
            let size = file.metadata()?.len();
            Ok((file, size))
        }

        fn drop_oldest(&self) -> io::Result<()> {
            let mut file = File::open(&self.path)?;
            let size = file.metadata()?.len();
            file.seek(SeekFrom::Start(size.saturating_sub(KEEP_BYTES)))?;
            let mut newest = Vec::new();
            file.read_to_end(&mut newest)?;
            let start = newest.iter().position(|&b| b == b'\n').map_or(0, |i| i + 1);
            let trimmed = self.path.with_extension("log.tmp");
            std::fs::write(&trimmed, &newest[start..])?;
            std::fs::rename(&trimmed, &self.path)
        }
    }

    impl Write for &LogFile {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            let mut open = self.open.lock().unwrap_or_else(|e| e.into_inner());
            if open.is_none() {
                *open = self.open().ok();
            }
            let Some((file, size)) = open.as_mut() else {
                return Ok(bytes.len());
            };
            if file.write_all(bytes).is_ok() {
                *size += bytes.len() as u64;
            }
            if *size >= MAX_BYTES {
                *open = None;
                let _ = self.drop_oldest();
            }
            Ok(bytes.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    /// The log file `{name}.log` in `dir`, at most 10 MB with the newest lines kept, plus stderr
    /// in debug builds. `WIZARDCHAT_LOG` replaces the filter
    pub fn start_log_file(
        dir: &Path,
        name: &str,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        use tracing_subscriber::{fmt, prelude::*, EnvFilter};

        std::fs::create_dir_all(dir)?;
        let file: &'static LogFile =
            Box::leak(Box::new(LogFile::new(dir.join(format!("{name}.log")))));
        let filter = std::env::var("WIZARDCHAT_LOG")
            .ok()
            .and_then(|custom| EnvFilter::try_new(custom).ok())
            .unwrap_or_else(|| EnvFilter::new(LOG_FILTER));
        tracing_subscriber::registry()
            .with(filter)
            .with(fmt::layer().with_ansi(false).with_writer(move || file))
            .with(
                cfg!(debug_assertions)
                    .then(|| fmt::layer().with_ansi(false).with_writer(io::stderr)),
            )
            .try_init()?;
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            tracing::error!(target: "wizardchat", "panic: {info}");
            previous(info);
        }));
        tracing::info!(
            target: "wizardchat",
            "started on {} {}, version {}",
            std::env::consts::OS,
            std::env::consts::ARCH,
            env!("WIZARDCHAT_APP_VERSION")
        );
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn keeps_the_newest_lines_under_the_cap() {
            let dir =
                std::env::temp_dir().join(format!("wizardchat-log-cap-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let log = LogFile::new(dir.join("test.log"));
            let lines = MAX_BYTES / 64 * 3;
            for i in 0..lines {
                (&log).write_all(format!("{i:0>63}\n").as_bytes()).unwrap();
            }
            let text = std::fs::read_to_string(dir.join("test.log")).unwrap();
            assert!(text.len() as u64 <= MAX_BYTES, "{}", text.len());
            assert!(text.len() as u64 >= KEEP_BYTES - 64, "{}", text.len());
            assert!(text.lines().all(|line| line.len() == 63));
            assert_eq!(
                text.lines().last().unwrap().parse::<u64>().unwrap(),
                lines - 1
            );
            assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
            std::fs::remove_dir_all(&dir).unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::LOG_FILTER;

    #[test]
    fn filter_parses() {
        assert!(tracing_subscriber::EnvFilter::try_new(LOG_FILTER).is_ok());
        assert!(LOG_FILTER
            .parse::<tracing_subscriber::filter::Targets>()
            .is_ok());
    }
}
