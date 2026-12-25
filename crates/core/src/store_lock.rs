//! Lets one instance at a time open an account's store, across the app and its background processes

use std::{
    fs::{File, TryLockError},
    path::Path,
    time::Duration,
};

const FILE_NAME: &str = "opening.lock";
const POLL: Duration = Duration::from_millis(20);
const MAX_POLLS: usize = 1500;

/// Held until the file is dropped. Gives up after a while, so a stuck process can't block sign-in.
pub(crate) async fn lock(location: &str) -> Option<File> {
    let file = std::fs::create_dir_all(location)
        .and_then(|()| File::create(Path::new(location).join(FILE_NAME)))
        .inspect_err(|error| tracing::warn!("couldn't create the store's lock file: {error}"))
        .ok()?;
    for _ in 0..MAX_POLLS {
        match file.try_lock() {
            Ok(()) => return Some(file),
            Err(TryLockError::WouldBlock) => matrix_sdk::sleep::sleep(POLL).await,
            Err(TryLockError::Error(error)) => {
                tracing::warn!("couldn't lock the store: {error}");
                return None;
            }
        }
    }
    tracing::warn!("another instance is still opening the store");
    None
}
