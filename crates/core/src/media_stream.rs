//! Media files served by byte range while they download, so players can start before the end.
//! Encrypted files are decrypted per range (AES-CTR) and their hash is checked once complete.

use std::sync::{Arc, Mutex, Weak};

use aes::cipher::{KeyIvInit, StreamCipher, StreamCipherSeek};
use futures_util::future::{abortable, AbortHandle};
use matrix_sdk::executor::spawn;
use matrix_sdk::ruma::{
    api::{client::authenticated_media, Metadata},
    events::room::{EncryptedFileHash, EncryptedFileHashAlgorithm, EncryptedFileInfo, MediaSource},
    OwnedMxcUri,
};
use sha2::{Digest, Sha256};
use tokio::sync::watch;

use crate::{Error, Result, WizardClient};

type Aes256Ctr = ctr::Ctr128BE<aes::Aes256>;

struct Cipher {
    key: [u8; 32],
    iv: [u8; 16],
    sha256: [u8; 32],
}

#[derive(Clone, Default)]
struct Progress {
    len: u64,
    total: Option<u64>,
    done: bool,
    failed: Option<String>,
}

pub struct MediaStream {
    url: String,
    token: Option<String>,
    cipher: Option<Cipher>,
    data: Mutex<Vec<u8>>,
    progress: watch::Sender<Progress>,
    download: Mutex<Option<AbortHandle>>,
}

impl Drop for MediaStream {
    fn drop(&mut self) {
        if let Some(download) = self.download.lock().unwrap().take() {
            download.abort();
        }
    }
}

impl WizardClient {
    /// Prepares a message's media for ranged reads; nothing downloads until the first read
    pub async fn media_stream(&self, source: serde_json::Value) -> Result<Arc<MediaStream>> {
        let source: MediaSource = serde_json::from_value(source)
            .map_err(|e| Error::InvalidId(format!("media source: {e}")))?;
        let (uri, cipher) = match source {
            MediaSource::Plain(uri) => (uri, None),
            MediaSource::Encrypted(file) => {
                let EncryptedFileInfo::V2(info) = &file.info else {
                    return Err(Error::Sdk("unknown attachment encryption version".into()));
                };
                let Some(EncryptedFileHash::Sha256(hash)) =
                    file.hashes.get(&EncryptedFileHashAlgorithm::Sha256)
                else {
                    return Err(Error::Sdk("encrypted attachment is missing a hash".into()));
                };
                let cipher = Cipher {
                    key: *info.k.as_inner(),
                    iv: *info.iv.as_inner(),
                    sha256: *hash.as_inner(),
                };
                (file.url.clone(), Some(cipher))
            }
        };
        let versions = self.sdk().supported_versions().await?;
        let authenticated =
            authenticated_media::get_content::v1::Request::PATH_BUILDER.is_supported(&versions);
        Ok(Arc::new(MediaStream {
            url: download_url(&self.sdk().homeserver(), &uri, authenticated)?,
            token: authenticated.then(|| self.sdk().access_token()).flatten(),
            cipher,
            data: Mutex::default(),
            progress: watch::Sender::new(Progress::default()),
            download: Mutex::default(),
        }))
    }
}

fn download_url(homeserver: &url::Url, uri: &OwnedMxcUri, authenticated: bool) -> Result<String> {
    let (server, id) = uri
        .parts()
        .map_err(|e| Error::InvalidId(format!("media url: {e}")))?;
    let path = if authenticated {
        "_matrix/client/v1/media/download"
    } else {
        "_matrix/media/v3/download"
    };
    let base = homeserver.as_str().trim_end_matches('/');
    Ok(format!("{base}/{path}/{server}/{id}"))
}

impl MediaStream {
    /// Up to `max` bytes from `start` once they've arrived, and the file's size when known
    pub async fn read(self: &Arc<Self>, start: u64, max: u64) -> Result<(Vec<u8>, Option<u64>)> {
        self.start();
        let want = start.saturating_add(max);
        let verify = self.cipher.is_some();
        let mut progress = self.progress.subscribe();
        let ready = progress
            .wait_for(|p| {
                let reaches_end = p.total.is_some_and(|total| want >= total);
                p.failed.is_some()
                    || p.done
                    || (!(verify && reaches_end)
                        && p.len >= p.total.map_or(want, |total| want.min(total)))
            })
            .await
            .map_err(|_| Error::Sdk("media download stopped".into()))?
            .clone();
        if let Some(failed) = ready.failed {
            return Err(Error::Sdk(failed));
        }
        let total = ready.total.or(ready.done.then_some(ready.len));
        let end = want.min(ready.len);
        if start >= end {
            return Ok((Vec::new(), total));
        }
        let mut bytes = self.data.lock().unwrap()[start as usize..end as usize].to_vec();
        if let Some(cipher) = &self.cipher {
            let mut aes = Aes256Ctr::new(&cipher.key.into(), &cipher.iv.into());
            aes.seek(start);
            aes.apply_keystream(&mut bytes);
        }
        Ok((bytes, total))
    }

    fn start(self: &Arc<Self>) {
        let mut download = self.download.lock().unwrap();
        if download.is_some() {
            return;
        }
        let (task, handle) = abortable(Self::fetch(Arc::downgrade(self)));
        *download = Some(handle);
        spawn(task);
    }

    async fn fetch(this: Weak<Self>) {
        let Some(stream) = this.upgrade() else { return };
        let (url, token) = (stream.url.clone(), stream.token.clone());
        drop(stream);
        let fail = |message: String| {
            if let Some(stream) = this.upgrade() {
                stream.progress.send_modify(|p| p.failed = Some(message));
            }
        };
        let mut request = reqwest::Client::new().get(&url);
        if let Some(token) = token {
            request = request.bearer_auth(token);
        }
        let mut response = match request.send().await {
            Ok(response) if response.status().is_success() => response,
            Ok(response) => return fail(format!("media download failed: {}", response.status())),
            Err(e) => return fail(format!("media download failed: {e}")),
        };
        let total = response.content_length();
        if let Some(stream) = this.upgrade() {
            if let Some(total) = total {
                stream.data.lock().unwrap().reserve_exact(total as usize);
            }
            stream.progress.send_modify(|p| p.total = total);
        }
        let mut sha = Sha256::new();
        loop {
            let chunk = match response.chunk().await {
                Ok(Some(chunk)) => chunk,
                Ok(None) => break,
                Err(e) => return fail(format!("media download failed: {e}")),
            };
            let Some(stream) = this.upgrade() else { return };
            sha.update(&chunk);
            let len = {
                let mut data = stream.data.lock().unwrap();
                data.extend_from_slice(&chunk);
                data.len() as u64
            };
            stream.progress.send_modify(|p| p.len = len);
        }
        let Some(stream) = this.upgrade() else { return };
        if let Some(cipher) = &stream.cipher {
            if sha.finalize().as_slice() != cipher.sha256 {
                return fail("encrypted attachment hash mismatch".into());
            }
        }
        stream.progress.send_modify(|p| {
            p.total = Some(p.len);
            p.done = true;
        });
    }
}
