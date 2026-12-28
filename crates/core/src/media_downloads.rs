use std::{collections::BTreeMap, future::IntoFuture};

use matrix_sdk::{
    media::{Media, MediaFormat, MediaRequestParameters},
    ruma::events::room::MediaSource,
};
use serde::Serialize;
use tokio::sync::watch;

use crate::{
    timeline::{with_progress, UploadProgress},
    WizardClient,
};

/// Smaller files are done before their progress is worth showing
const MIN_REPORTED_BYTES: u64 = 256 * 1024;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MediaDownload {
    pub url: String,
    pub percent: u8,
}

pub(crate) struct MediaDownloads(watch::Sender<BTreeMap<String, u8>>);

impl Default for MediaDownloads {
    fn default() -> Self {
        Self(watch::Sender::new(BTreeMap::new()))
    }
}

impl MediaDownloads {
    pub(crate) async fn fetch(
        &self,
        media: &Media,
        request: &MediaRequestParameters,
    ) -> matrix_sdk::Result<Vec<u8>> {
        let mut download = media.get_media_content(request, true);
        if matches!(request.format, MediaFormat::Thumbnail(_)) {
            return download.await;
        }
        let url = match &request.source {
            MediaSource::Plain(uri) => uri.to_string(),
            MediaSource::Encrypted(file) => file.url.to_string(),
        };
        let running = Running {
            downloads: self,
            url,
        };
        let progress = download.subscribe_to_recv_progress();
        with_progress(download.into_future(), progress, &mut |p| running.report(p)).await
    }
}

struct Running<'a> {
    downloads: &'a MediaDownloads,
    url: String,
}

impl Running<'_> {
    fn report(&self, progress: UploadProgress) {
        let Some(percent) = percent(progress) else {
            return;
        };
        self.downloads.0.send_if_modified(|downloads| {
            downloads.insert(self.url.clone(), percent) != Some(percent)
        });
    }
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.downloads
            .0
            .send_if_modified(|downloads| downloads.remove(&self.url).is_some());
    }
}

fn percent(progress: UploadProgress) -> Option<u8> {
    (progress.total >= MIN_REPORTED_BYTES)
        .then(|| (progress.current.saturating_mul(100) / progress.total).min(100) as u8)
}

impl WizardClient {
    pub async fn watch_media_downloads(&self, mut on_change: impl FnMut(Vec<MediaDownload>)) {
        let mut downloads = self.media_downloads.0.subscribe();
        loop {
            let running = downloads
                .borrow_and_update()
                .iter()
                .map(|(url, percent)| MediaDownload {
                    url: url.clone(),
                    percent: *percent,
                })
                .collect();
            on_change(running);
            if downloads.changed().await.is_err() {
                return;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn progress(current: u64, total: u64) -> UploadProgress {
        UploadProgress { current, total }
    }

    #[test]
    fn only_large_files_of_known_size_report_progress() {
        assert_eq!(percent(progress(10, 0)), None);
        assert_eq!(percent(progress(10, MIN_REPORTED_BYTES - 1)), None);
        assert_eq!(percent(progress(500_000, 1_000_000)), Some(50));
        // A retried request counts its bytes again
        assert_eq!(percent(progress(1_500_000, 1_000_000)), Some(100));
    }

    #[test]
    fn a_download_leaves_the_list_when_dropped() {
        let downloads = MediaDownloads::default();
        let running = Running {
            downloads: &downloads,
            url: "mxc://example.org/a".into(),
        };
        running.report(progress(500_000, 1_000_000));
        assert_eq!(downloads.0.borrow().get("mxc://example.org/a"), Some(&50));
        drop(running);
        assert!(downloads.0.borrow().is_empty());
    }
}
