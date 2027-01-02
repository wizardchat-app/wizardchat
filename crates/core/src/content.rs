use std::{collections::VecDeque, sync::Mutex};

use matrix_sdk::ruma::{
    events::{
        poll::start::PollKind,
        room::message::{
            sanitize::remove_plain_reply_fallback, FormattedBody, MessageFormat, MessageType,
        },
    },
    html::{Html, ListBehavior, PropertiesNames, SanitizerConfig},
    MxcUri, UserId,
};
use matrix_sdk_crypto::types::events::UtdCause;
use matrix_sdk_ui::timeline::{
    EncryptedMessage, InReplyToDetails, MsgLikeKind, TimelineDetails, TimelineItemContent,
};
use serde::Serialize;
use serde_json::Value;

use crate::{
    persona::PersonaView,
    synced_data::{giphy_link, GifFavourite},
};

pub(crate) const GIF_SOURCE_KEY: &str = "org.wizardchat.gif_source";

/// What a message shows. Media keeps its source opaque; pass it to
/// [`crate::WizardClient::media`] to get the (decrypted) bytes.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum EntryContent {
    Text {
        body: String,
        html: Option<String>,
        /// The formatting in `html` as blocks to draw; `None` when it has none
        rich: Option<Vec<crate::rich_text::RichBlock>>,
        /// The text with its spoilers masked; `None` when it has none
        masked: Option<String>,
        /// Markdown with `||` around its spoilers, to edit; `None` when it has none
        editable: Option<String>,
    },
    Notice {
        body: String,
        html: Option<String>,
        /// The formatting in `html` as blocks to draw; `None` when it has none
        rich: Option<Vec<crate::rich_text::RichBlock>>,
        /// The text with its spoilers masked; `None` when it has none
        masked: Option<String>,
        /// Markdown with `||` around its spoilers, to edit; `None` when it has none
        editable: Option<String>,
    },
    Emote {
        body: String,
        html: Option<String>,
        /// The formatting in `html` as blocks to draw; `None` when it has none
        rich: Option<Vec<crate::rich_text::RichBlock>>,
        /// The text with its spoilers masked; `None` when it has none
        masked: Option<String>,
        /// Markdown with `||` around its spoilers, to edit; `None` when it has none
        editable: Option<String>,
    },
    Image {
        media: MediaInfo,
    },
    Video {
        media: MediaInfo,
    },
    Audio {
        media: MediaInfo,
    },
    File {
        media: MediaInfo,
    },
    Sticker {
        body: String,
        media: MediaInfo,
    },
    Poll {
        poll: PollView,
    },
    /// Several media items in one message (MSC4274), with `body` as the caption
    Gallery {
        body: String,
        html: Option<String>,
        /// The formatting in `html` as blocks to draw; `None` when it has none
        rich: Option<Vec<crate::rich_text::RichBlock>>,
        /// The text with its spoilers masked; `None` when it has none
        masked: Option<String>,
        items: Vec<GalleryItem>,
    },
    #[serde(rename_all = "camelCase")]
    Location {
        body: String,
        /// `geo:lat,long`
        geo_uri: String,
        description: Option<String>,
    },
    /// An in-room request to verify, from the sender to `to`
    VerificationRequest {
        to: String,
    },
    /// Deleted, by the sender or a moderator (`by`)
    Redacted {
        by: Option<String>,
    },
    /// `reason`: unknown, sentBeforeWeJoined, verificationViolation, unsignedDevice,
    /// unknownDevice, historicalMessageAndBackupIsDisabled, withheldForUnverifiedOrInsecureDevice,
    /// withheldBySender, historicalMessageAndDeviceIsUnverified, malformed
    UnableToDecrypt {
        #[cfg_attr(feature = "typegen", specta(type = crate::rpc::types::UtdReason))]
        reason: String,
    },
    #[serde(rename_all = "camelCase")]
    Membership {
        user_id: String,
        display_name: Option<String>,
        avatar_url: Option<String>,
        change: Option<String>,
        reason: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    ProfileChange {
        user_id: String,
        name_changed: bool,
        old_name: Option<String>,
        new_name: Option<String>,
        avatar_changed: bool,
        display_name: Option<String>,
        avatar_url: Option<String>,
    },
    /// Any other state change, with its content as sent
    #[serde(rename_all = "camelCase")]
    State {
        event_type: String,
        state_key: String,
        content: Value,
        prev_content: Option<Value>,
    },
    /// A call, shown on the first of its events
    Call {
        call: crate::call_history::CallHistoryView,
    },
    /// One of a call's other events: shown as part of its `call`
    CallPart,
    Other,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    /// Opaque media source (`{ url }` or `{ file }` for encrypted media)
    pub source: Value,
    pub thumbnail_source: Option<Value>,
    pub filename: String,
    /// The text sent along with the media, if any
    pub caption: Option<String>,
    pub mimetype: Option<String>,
    pub size: Option<u64>,
    pub width: Option<u64>,
    pub height: Option<u64>,
    pub duration_ms: Option<u64>,
    /// Blurred until clicked (MSC4193)
    pub spoiler: bool,
    pub spoiler_reason: Option<String>,
    /// A recorded voice message (MSC3245)
    pub voice: bool,
    /// Loudness samples 0-1024 for drawing voice messages (MSC1767)
    pub waveform: Option<Vec<u16>>,
    pub blurhash: Option<String>,
    /// Animated image (GIF, animated WebP); play on hover when autoplay is off
    pub is_animated: bool,
    /// The caption as sanitised HTML, if it was formatted
    pub caption_html: Option<String>,
    pub caption_rich: Option<Vec<crate::rich_text::RichBlock>>,
    /// The caption with its spoilers masked; `None` when it has none
    pub caption_masked: Option<String>,
    /// The caption's Markdown with `||` around its spoilers, to edit; `None` when it has none
    pub caption_editable: Option<String>,
    /// What to save to have this GIF as a favourite; `None` when it can't be one
    pub gif: Option<GifFavourite>,
}

/// Fills in what typed contents drop: spoilers, voice and waveform, blurhash
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct GalleryItem {
    pub kind: GalleryItemKind,
    pub media: MediaInfo,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum GalleryItemKind {
    Image,
    Video,
    Audio,
    File,
}

pub(crate) const GALLERY_MSGTYPES: [&str; 2] = ["m.gallery", "dm.filament.gallery"];

fn enrich_media(media: &mut MediaInfo, raw: Option<&Value>) {
    let Some(raw) = raw else { return };
    let flag = raw
        .get("m.spoiler")
        .or_else(|| raw.get("page.codeberg.everypizza.msc4193.spoiler"));
    media.spoiler =
        matches!(flag, Some(Value::Bool(true))) || flag.and_then(Value::as_str) == Some("true");
    media.spoiler_reason = raw
        .get("m.spoiler.reason")
        .or_else(|| raw.get("page.codeberg.everypizza.msc4193.spoiler.reason"))
        .and_then(Value::as_str)
        .filter(|r| !r.is_empty())
        .map(ToOwned::to_owned);
    media.voice = raw.get("org.matrix.msc3245.voice").is_some() || raw.get("m.voice").is_some();
    media.waveform = raw
        .pointer("/org.matrix.msc1767.audio/waveform")
        .or_else(|| raw.pointer("/m.audio_details/waveform"))
        .and_then(Value::as_array)
        .map(|w| {
            w.iter()
                .filter_map(Value::as_u64)
                .map(|v| v.min(1024) as u16)
                .collect()
        });
    if media.duration_ms.is_none() {
        media.duration_ms = raw
            .pointer("/org.matrix.msc1767.audio/duration")
            .and_then(Value::as_u64);
    }
    if media.caption.is_some()
        && raw.get("format").and_then(Value::as_str) == Some("org.matrix.custom.html")
    {
        media.caption_html = raw
            .get("formatted_body")
            .and_then(Value::as_str)
            .map(sanitize);
    }
    enrich_image(media, raw);
}

type SentSpoiler = ((String, u64), Option<String>);

const SENT_SPOILERS_KEPT: usize = 64;

static SENT_SPOILERS: Mutex<VecDeque<SentSpoiler>> = Mutex::new(VecDeque::new());

/// Pending messages don't carry the extra fields they are sent with
pub(crate) fn remember_spoiler(filename: &str, size: u64, spoiler: bool, reason: Option<&str>) {
    let mut sent = SENT_SPOILERS.lock().expect("sent spoilers");
    sent.retain(|((name, bytes), _)| name != filename || *bytes != size);
    if !spoiler {
        return;
    }
    let reason = reason.filter(|r| !r.trim().is_empty());
    sent.push_back(((filename.to_owned(), size), reason.map(ToOwned::to_owned)));
    while sent.len() > SENT_SPOILERS_KEPT {
        sent.pop_front();
    }
}

pub(crate) fn restore_sent_spoiler(content: &mut EntryContent) {
    let pending: Vec<&mut MediaInfo> = match content {
        EntryContent::Image { media } | EntryContent::Video { media } => vec![media],
        EntryContent::Gallery { items, .. } => items.iter_mut().map(|i| &mut i.media).collect(),
        _ => return,
    };
    let sent = SENT_SPOILERS.lock().expect("sent spoilers");
    for media in pending {
        let found = sent
            .iter()
            .find(|((name, size), _)| *name == media.filename && Some(*size) == media.size);
        if let Some((_, reason)) = found {
            media.spoiler = true;
            media.spoiler_reason = reason.clone();
        }
    }
}

fn read_caption(media: &mut MediaInfo) {
    (media.caption_rich, media.caption_masked) = rich_and_masked(media.caption_html.as_deref());
    media.caption_editable = editable(
        media.caption_rich.as_deref(),
        media.caption_masked.as_deref(),
    );
}

fn editable(rich: Option<&[crate::rich_text::RichBlock]>, masked: Option<&str>) -> Option<String> {
    masked.and(rich).map(crate::spoilers::editable)
}

fn rich_and_masked(
    html: Option<&str>,
) -> (Option<Vec<crate::rich_text::RichBlock>>, Option<String>) {
    let rich = html.and_then(crate::rich_text::rich_blocks);
    let masked = rich.as_deref().and_then(crate::rich_text::masked_text);
    (rich, masked)
}

/// A raw message content's text for showing outside the message, with spoilers masked
pub(crate) fn preview_body(content: &Value, fallback: Option<&str>) -> Option<String> {
    masked_body(content, fallback).or_else(|| {
        let body = remove_plain_reply_fallback(content.get("body")?.as_str()?);
        Some(crate::persona::strip_body_fallback(body, fallback))
    })
}

pub(crate) fn masked_body(content: &Value, fallback: Option<&str>) -> Option<String> {
    let html = content.get("formatted_body")?.as_str()?;
    if !html.contains("data-mx-spoiler") {
        return None;
    }
    let html = crate::persona::strip_html_fallback(&sanitize(html), fallback);
    rich_and_masked(Some(&html)).1
}

fn animated_flag(raw: &Value) -> Option<bool> {
    let flag = |key: &str| match raw.pointer(key) {
        Some(Value::Bool(b)) => Some(*b),
        Some(Value::String(s)) if s == "true" => Some(true),
        _ => None,
    };
    flag("/info/is_animated").or_else(|| flag("/info/org.matrix.msc4230.is_animated"))
}

fn enrich_image(media: &mut MediaInfo, raw: &Value) {
    media.is_animated = animated_flag(raw).unwrap_or_else(|| {
        matches!(
            media.mimetype.as_deref().map(str::to_lowercase).as_deref(),
            Some("image/gif" | "image/webp" | "image/apng" | "image/avif")
        )
    });
    media.blurhash = raw
        .pointer("/info/xyz.amorgan.blurhash")
        .or_else(|| raw.pointer("/info/blurhash"))
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
}

/// Favourites are readable by the server, so an encrypted GIF needs the public source its sender
/// put in the message
fn gif_favourite(media: &MediaInfo, raw: &Value) -> Option<GifFavourite> {
    let is_gif = media.mimetype.as_deref() == Some("image/gif");
    if !animated_flag(raw).unwrap_or(is_gif) {
        return None;
    }
    let mxc = |url: &str| <&MxcUri>::from(url).is_valid().then(|| url.to_owned());
    let url = raw
        .get(GIF_SOURCE_KEY)
        .and_then(Value::as_str)
        .and_then(|url| giphy_link(url).or_else(|| mxc(url)))
        .or_else(|| mxc(raw.get("url")?.as_str()?))?;
    let pixels = |size: Option<u64>| size.and_then(|size| size.try_into().ok());
    Some(GifFavourite {
        url,
        width: pixels(media.width),
        height: pixels(media.height),
        size: media.size,
        mimetype: media.mimetype.clone(),
    })
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PollView {
    pub question: String,
    /// Results are only shown once the poll ends
    pub undisclosed: bool,
    pub max_selections: u64,
    pub answers: Vec<PollAnswerView>,
    /// Answer IDs the user voted for
    pub my_votes: Vec<String>,
    pub total_votes: usize,
    pub ended: bool,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PollAnswerView {
    pub id: String,
    pub text: String,
    pub votes: usize,
}

/// The message a reply points at, as far as it's known yet
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum ReplyPreview {
    #[serde(rename_all = "camelCase")]
    Ready {
        event_id: String,
        sender: String,
        sender_name: Option<String>,
        summary: String,
        /// The replied-to message as far as it's known (formatting, media, decryption failure)
        content: Box<EntryContent>,
        /// Per-message profile (MSC4144) the replied-to message was sent with
        persona: Option<PersonaView>,
    },
    /// Not loaded yet: call `loadReplyDetails(eventId)`
    #[serde(rename_all = "camelCase")]
    Unavailable { event_id: String },
    #[serde(rename_all = "camelCase")]
    Pending { event_id: String },
}

/// Matrix-spec sanitising plus what clients commonly send: `matrix:` links and custom emoji
pub(crate) fn sanitize(html: &str) -> String {
    let config = SanitizerConfig::compat()
        .remove_reply_fallback()
        .allow_attributes(
            [
                PropertiesNames {
                    parent: "img",
                    properties: &["data-mx-emoticon"],
                },
                PropertiesNames {
                    parent: "ol",
                    properties: &["type"],
                },
            ],
            ListBehavior::Add,
        );
    let html = Html::parse(html);
    html.sanitize_with(&config);
    html.to_string()
}

/// The text of a message's formatted body without its formatting, or `None` when it has none
pub(crate) fn formatted_text(html: &str) -> Option<String> {
    crate::rich_text::rich_blocks(&sanitize(html))
        .map(|blocks| crate::rich_text::plain_text(&blocks))
}

/// The HTML a message's Markdown turns into, as sending it without HTML would produce; `None`
/// when it has no formatting
pub fn markdown_to_html(body: &str) -> Option<String> {
    FormattedBody::markdown(body).map(|formatted| formatted.body)
}

/// Sanitised once here so every app renders the same safe subset
pub(crate) fn sanitized(formatted: Option<&FormattedBody>) -> Option<String> {
    let formatted = formatted?;
    (formatted.format == MessageFormat::Html).then(|| sanitize(&formatted.body))
}

fn media_source(json: &Value, plain: &str, encrypted: &str) -> Option<Value> {
    if let Some(url) = json.get(plain) {
        Some(serde_json::json!({ "url": url }))
    } else {
        json.get(encrypted)
            .map(|file| serde_json::json!({ "file": file }))
    }
}

fn media_info(msgtype: &MessageType) -> Option<MediaInfo> {
    let json = serde_json::to_value(msgtype).ok()?;
    let info = json.get("info").cloned().unwrap_or(Value::Null);
    let body = json
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let filename = json
        .get("filename")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    // Per spec, `body` is the caption when a separate filename is given
    let caption = filename
        .as_ref()
        .filter(|name| **name != body)
        .map(|_| body.clone());
    let number = |key: &str| info.get(key).and_then(Value::as_u64);
    let caption_html = caption
        .as_ref()
        .filter(|_| json.get("format").and_then(Value::as_str) == Some("org.matrix.custom.html"))
        .and_then(|_| json.get("formatted_body").and_then(Value::as_str))
        .map(sanitize);
    let mut media = MediaInfo {
        source: media_source(&json, "url", "file")?,
        thumbnail_source: media_source(&info, "thumbnail_url", "thumbnail_file"),
        filename: filename.unwrap_or(body),
        caption,
        mimetype: info
            .get("mimetype")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned),
        size: number("size"),
        width: number("w"),
        height: number("h"),
        duration_ms: number("duration"),
        spoiler: false,
        spoiler_reason: None,
        voice: false,
        waveform: None,
        blurhash: None,
        is_animated: false,
        caption_html,
        caption_rich: None,
        caption_masked: None,
        caption_editable: None,
        gif: None,
    };
    // Pending messages have no raw event to read this from
    enrich_image(&mut media, &json);
    Some(media)
}

fn gallery_item(item: &Value) -> Option<GalleryItem> {
    let itemtype = item.get("itemtype")?.as_str()?;
    let mut json = item.clone();
    let object = json.as_object_mut()?;
    object.remove("itemtype");
    object.insert("msgtype".into(), itemtype.into());
    let msgtype: MessageType = serde_json::from_value(json).ok()?;
    let mut media = media_info(&msgtype)?;
    enrich_media(&mut media, Some(item));
    read_caption(&mut media);
    let kind = match msgtype {
        MessageType::Image(_) if is_svg(&media) => GalleryItemKind::File,
        MessageType::Image(_) => {
            enrich_image(&mut media, item);
            GalleryItemKind::Image
        }
        MessageType::Video(_) => GalleryItemKind::Video,
        MessageType::Audio(_) => GalleryItemKind::Audio,
        MessageType::File(_) => GalleryItemKind::File,
        _ => return None,
    };
    Some(GalleryItem { kind, media })
}

fn gallery_content(content: &Value, body: &str, html: Option<String>) -> EntryContent {
    let items = content
        .get("itemtypes")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(gallery_item).collect())
        .unwrap_or_default();
    let (rich, masked) = rich_and_masked(html.as_deref());
    EntryContent::Gallery {
        body: body.to_owned(),
        html,
        rich,
        masked,
        items,
    }
}

pub(crate) fn message_content(
    msgtype: &MessageType,
    body: &str,
    raw: Option<&Value>,
    fallback: Option<&str>,
) -> EntryContent {
    let strip_html = |html: &str| crate::persona::strip_html_fallback(html, fallback);
    let stripped_body = crate::persona::strip_body_fallback(body, fallback);
    let body = stripped_body.as_str();
    // The SDK already sanitised the typed content (dropping custom emoji), so start over from
    // the event as sent where there is one
    let raw_html = raw
        .map(|r| r.get("m.new_content").unwrap_or(r))
        .filter(|c| c.get("format").and_then(Value::as_str) == Some("org.matrix.custom.html"))
        .and_then(|c| c.get("formatted_body"))
        .and_then(Value::as_str)
        .map(|html| sanitize(&strip_html(html)));
    let text = |formatted: Option<&FormattedBody>| {
        let html = sanitized(formatted).map(|typed| raw_html.clone().unwrap_or(strip_html(&typed)));
        (body.to_owned(), html)
    };
    let media = || {
        media_info(msgtype).map(|mut media| {
            enrich_media(&mut media, raw);
            if fallback.is_some() {
                media.caption = media
                    .caption
                    .map(|caption| crate::persona::strip_body_fallback(&caption, fallback))
                    .filter(|caption| !caption.is_empty());
                media.caption_html = media.caption_html.map(|html| strip_html(&html));
            }
            read_caption(&mut media);
            media
        })
    };
    match msgtype {
        MessageType::Text(c) => {
            let (body, html) = text(c.formatted.as_ref());
            let (rich, masked) = rich_and_masked(html.as_deref());
            EntryContent::Text {
                body,
                html,
                editable: editable(rich.as_deref(), masked.as_deref()),
                rich,
                masked,
            }
        }
        MessageType::Notice(c) => {
            let (body, html) = text(c.formatted.as_ref());
            let (rich, masked) = rich_and_masked(html.as_deref());
            EntryContent::Notice {
                body,
                html,
                editable: editable(rich.as_deref(), masked.as_deref()),
                rich,
                masked,
            }
        }
        MessageType::Emote(c) => {
            let (body, html) = text(c.formatted.as_ref());
            let (rich, masked) = rich_and_masked(html.as_deref());
            EntryContent::Emote {
                body,
                html,
                editable: editable(rich.as_deref(), masked.as_deref()),
                rich,
                masked,
            }
        }
        MessageType::Image(_) => media().map_or(EntryContent::Other, |mut media| {
            media.gif = raw.and_then(|raw| gif_favourite(&media, raw));
            if is_svg(&media) {
                EntryContent::File { media }
            } else {
                EntryContent::Image { media }
            }
        }),
        MessageType::Video(_) => {
            media().map_or(EntryContent::Other, |media| EntryContent::Video { media })
        }
        MessageType::Audio(audio) => media().map_or(EntryContent::Other, |mut media| {
            media.voice |= audio.voice.is_some();
            EntryContent::Audio { media }
        }),
        MessageType::File(_) => {
            media().map_or(EntryContent::Other, |media| EntryContent::File { media })
        }
        MessageType::Location(c) => EntryContent::Location {
            body: c.body.clone(),
            geo_uri: c.geo_uri.clone(),
            description: raw
                .and_then(|r| {
                    r.pointer("/org.matrix.msc3488.location/description")
                        .or_else(|| r.get("title"))
                        .or_else(|| r.get("org.matrix.msc3488.body"))
                })
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
        },
        MessageType::VerificationRequest(c) => EntryContent::VerificationRequest {
            to: c.to.to_string(),
        },
        _ if GALLERY_MSGTYPES.contains(&msgtype.msgtype()) => {
            let typed = serde_json::to_value(msgtype).unwrap_or(Value::Null);
            let content = raw
                .map(|r| r.get("m.new_content").unwrap_or(r))
                .unwrap_or(&typed);
            let html = raw_html.clone().or_else(|| {
                (typed.get("format").and_then(Value::as_str) == Some("org.matrix.custom.html"))
                    .then(|| typed.get("formatted_body").and_then(Value::as_str))
                    .flatten()
                    .map(|html| sanitize(&strip_html(html)))
            });
            gallery_content(content, body, html)
        }
        _ => EntryContent::Text {
            body: body.to_owned(),
            html: None,
            rich: None,
            masked: None,
            editable: None,
        },
    }
}

fn utd_reason(cause: UtdCause) -> &'static str {
    match cause {
        UtdCause::Unknown => "unknown",
        UtdCause::SentBeforeWeJoined => "sentBeforeWeJoined",
        UtdCause::VerificationViolation => "verificationViolation",
        UtdCause::UnsignedDevice => "unsignedDevice",
        UtdCause::UnknownDevice => "unknownDevice",
        UtdCause::HistoricalMessageAndBackupIsDisabled => "historicalMessageAndBackupIsDisabled",
        UtdCause::WithheldForUnverifiedOrInsecureDevice => "withheldForUnverifiedOrInsecureDevice",
        UtdCause::WithheldBySender => "withheldBySender",
        UtdCause::Malformed => "malformed",
        UtdCause::HistoricalMessageAndDeviceIsUnverified => {
            "historicalMessageAndDeviceIsUnverified"
        }
        #[allow(unreachable_patterns)]
        _ => "unknown",
    }
}

/// `raw` is the event as sent (decrypted), for what the typed content leaves out
/// `fallback`: the per-message display name the sender put in front of the body
pub(crate) fn content_with_fallback(
    content: &TimelineItemContent,
    own_user: Option<&UserId>,
    raw: Option<&Value>,
    fallback: Option<&str>,
) -> EntryContent {
    let raw_content = raw.and_then(|r| r.get("content"));
    match content {
        TimelineItemContent::MsgLike(msg_like) => match &msg_like.kind {
            MsgLikeKind::Message(message) => {
                let body = message.body();
                // An edit can bring the quote along that the SDK only removes from the original
                let quotes = msg_like.in_reply_to.is_some() || msg_like.thread_root.is_some();
                let embedded = raw_content.is_none();
                let body = if embedded || (message.is_edited() && quotes) {
                    remove_plain_reply_fallback(body)
                } else {
                    body
                };
                message_content(message.msgtype(), body, raw_content, fallback)
            }
            MsgLikeKind::Sticker(sticker) => {
                let content = sticker.content();
                let json = serde_json::to_value(content).unwrap_or(Value::Null);
                let info = json.get("info").cloned().unwrap_or(Value::Null);
                match media_source(&json, "url", "file") {
                    Some(source) => {
                        let mut media = MediaInfo {
                            source,
                            thumbnail_source: None,
                            filename: content.body.clone(),
                            caption: None,
                            mimetype: info
                                .get("mimetype")
                                .and_then(Value::as_str)
                                .map(ToOwned::to_owned),
                            size: info.get("size").and_then(Value::as_u64),
                            width: info.get("w").and_then(Value::as_u64),
                            height: info.get("h").and_then(Value::as_u64),
                            duration_ms: None,
                            spoiler: false,
                            spoiler_reason: None,
                            voice: false,
                            waveform: None,
                            blurhash: None,
                            is_animated: false,
                            caption_html: None,
                            caption_rich: None,
                            caption_masked: None,
                            caption_editable: None,
                            gif: None,
                        };
                        enrich_image(&mut media, raw_content.unwrap_or(&json));
                        EntryContent::Sticker {
                            body: content.body.clone(),
                            media,
                        }
                    }
                    None => EntryContent::Other,
                }
            }
            MsgLikeKind::Poll(state) => {
                let result = state.results();
                let my_votes = own_user
                    .map(|own| {
                        result
                            .votes
                            .iter()
                            .filter(|(_, voters)| voters.iter().any(|v| v.as_str() == own.as_str()))
                            .map(|(answer, _)| answer.clone())
                            .collect()
                    })
                    .unwrap_or_default();
                let voters: std::collections::HashSet<&matrix_sdk::ruma::OwnedUserId> =
                    result.votes.values().flatten().collect();
                EntryContent::Poll {
                    poll: PollView {
                        question: result.question.clone(),
                        undisclosed: result.kind == PollKind::Undisclosed,
                        max_selections: result.max_selections,
                        answers: result
                            .answers
                            .iter()
                            .map(|a| PollAnswerView {
                                id: a.id.clone(),
                                text: a.text.clone(),
                                votes: result.votes.get(&a.id).map_or(0, Vec::len),
                            })
                            .collect(),
                        my_votes,
                        total_votes: voters.len(),
                        ended: result.end_time.is_some(),
                    },
                }
            }
            MsgLikeKind::Redacted => EntryContent::Redacted {
                by: raw
                    .and_then(|r| r.pointer("/unsigned/redacted_because/sender"))
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
            },
            MsgLikeKind::UnableToDecrypt(message) => EntryContent::UnableToDecrypt {
                reason: match message {
                    EncryptedMessage::MegolmV1AesSha2 { cause, .. } => utd_reason(*cause),
                    _ => "unknown",
                }
                .to_owned(),
            },
            MsgLikeKind::Other(other) if other.event_type().to_string() == "m.poll.start" => {
                fallback_text(raw_content).map_or(EntryContent::Other, |body| EntryContent::Text {
                    body,
                    html: None,
                    rich: None,
                    masked: None,
                    editable: None,
                })
            }
            _ => EntryContent::Other,
        },
        TimelineItemContent::MembershipChange(change) => EntryContent::Membership {
            user_id: change.user_id().to_string(),
            display_name: change.display_name(),
            avatar_url: change.avatar_url().map(|u| u.to_string()),
            change: change.change().map(|c| format!("{c:?}")),
            reason: raw_content
                .and_then(|c| c.get("reason"))
                .and_then(Value::as_str)
                .map(ToOwned::to_owned),
        },
        TimelineItemContent::ProfileChange(change) => {
            let name = change.displayname_change();
            EntryContent::ProfileChange {
                user_id: change.user_id().to_string(),
                name_changed: name.is_some(),
                old_name: name.and_then(|c| c.old.clone()),
                new_name: name.and_then(|c| c.new.clone()),
                avatar_changed: change.avatar_url_change().is_some(),
                display_name: raw_content
                    .and_then(|c| c.get("displayname"))
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                avatar_url: raw_content
                    .and_then(|c| c.get("avatar_url"))
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
            }
        }
        content
            if crate::call_history::is_call_item(
                content,
                raw.and_then(|r| r.get("type")).and_then(Value::as_str),
            ) =>
        {
            EntryContent::CallPart
        }
        TimelineItemContent::OtherState(state) => EntryContent::State {
            event_type: raw
                .and_then(|r| r.get("type"))
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            state_key: state.state_key().to_owned(),
            content: raw_content.cloned().unwrap_or(Value::Null),
            prev_content: raw
                .and_then(|r| r.pointer("/unsigned/prev_content"))
                .cloned(),
        },
        _ => EntryContent::Other,
    }
}

/// The plain-text fallback of extensible events (stable polls)
pub(crate) fn fallback_text(content: Option<&Value>) -> Option<String> {
    let content = content?;
    content
        .get("body")
        .or_else(|| content.get("org.matrix.msc1767.text"))
        .and_then(Value::as_str)
        .or_else(|| {
            content
                .get("m.text")
                .and_then(Value::as_array)
                .and_then(|texts| texts.first())
                .and_then(|t| t.get("body"))
                .and_then(Value::as_str)
        })
        .map(ToOwned::to_owned)
}

// SVGs can carry scripts and render differently per client, so they're offered as files
fn is_svg(media: &MediaInfo) -> bool {
    media
        .mimetype
        .as_deref()
        .is_some_and(|m| m.eq_ignore_ascii_case("image/svg+xml"))
        || media.filename.to_ascii_lowercase().ends_with(".svg")
}

/// A one-line plain-text summary, for reply previews and notifications
pub(crate) fn summary_of(content: &TimelineItemContent, fallback: Option<&str>) -> String {
    match content_with_fallback(content, None, None, fallback) {
        EntryContent::Text { body, rich, .. }
        | EntryContent::Notice { body, rich, .. }
        | EntryContent::Emote { body, rich, .. } => rich
            .as_deref()
            .and_then(crate::rich_text::first_line)
            .unwrap_or_else(|| body.lines().next().unwrap_or_default().to_owned()),
        EntryContent::Sticker { body, .. } => body.lines().next().unwrap_or_default().to_owned(),
        EntryContent::Image { media }
        | EntryContent::Video { media }
        | EntryContent::Audio { media }
        | EntryContent::File { media } => media
            .caption_html
            .as_deref()
            .and_then(crate::rich_text::rich_blocks)
            .as_deref()
            .and_then(crate::rich_text::first_line)
            .or(media.caption)
            .unwrap_or(media.filename),
        EntryContent::Poll { poll } => poll.question,
        EntryContent::Location { body, .. } => body,
        EntryContent::Gallery {
            body, rich, items, ..
        } => rich
            .as_deref()
            .and_then(crate::rich_text::first_line)
            .or_else(|| body.lines().next().map(ToOwned::to_owned))
            .filter(|line| !line.is_empty())
            .or_else(|| items.into_iter().next().map(|item| item.media.filename))
            .unwrap_or_default(),
        _ => String::new(),
    }
}

/// `persona`: the replied-to message's per-message profile, if it's loaded and has one
pub(crate) fn reply_preview(
    details: &InReplyToDetails,
    persona: Option<PersonaView>,
) -> ReplyPreview {
    let event_id = details.event_id.to_string();
    match &details.event {
        TimelineDetails::Ready(event) => {
            let fallback = persona.as_ref().and_then(PersonaView::fallback_name);
            ReplyPreview::Ready {
                event_id,
                sender: event.sender.to_string(),
                sender_name: match &event.sender_profile {
                    TimelineDetails::Ready(profile) => profile.display_name.clone(),
                    _ => None,
                },
                summary: summary_of(&event.content, fallback),
                content: Box::new(content_with_fallback(&event.content, None, None, fallback)),
                persona,
            }
        }
        TimelineDetails::Pending => ReplyPreview::Pending { event_id },
        _ => ReplyPreview::Unavailable { event_id },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use matrix_sdk::ruma::events::room::message::{
        AudioMessageEventContent, ImageMessageEventContent, TextMessageEventContent,
        UnstableVoiceContentBlock,
    };
    use matrix_sdk::ruma::{events::room::MediaSource, mxc_uri};

    #[test]
    fn pending_media_keeps_its_spoiler() {
        let pending = |size: u32| {
            let mut content = serde_json::json!({ "msgtype": "m.image", "body": "pending-spoiler.png",
                "url": "mxc://x/y", "info": { "size": size } });
            content["filename"] = content["body"].clone();
            let msgtype: MessageType = serde_json::from_value(content).unwrap();
            let mut content = message_content(&msgtype, "pending-spoiler.png", None, None);
            restore_sent_spoiler(&mut content);
            match content {
                EntryContent::Image { media } => (media.spoiler, media.spoiler_reason),
                _ => panic!("not an image"),
            }
        };
        remember_spoiler("pending-spoiler.png", 10, true, Some("the ending"));
        assert_eq!(pending(10), (true, Some("the ending".into())));
        assert_eq!(pending(11), (false, None));
        remember_spoiler("pending-spoiler.png", 10, false, None);
        assert_eq!(pending(10), (false, None));
    }

    #[test]
    fn a_gif_is_animated_while_it_is_sending() {
        let animated = |info: Value| {
            let msgtype: MessageType = serde_json::from_value(serde_json::json!({
                "msgtype": "m.image", "body": "a", "url": "mxc://x/y", "info": info,
            }))
            .unwrap();
            media_info(&msgtype).unwrap().is_animated
        };
        assert!(animated(serde_json::json!({ "mimetype": "image/gif" })));
        assert!(!animated(serde_json::json!({ "mimetype": "image/jpeg" })));
        assert!(!animated(
            serde_json::json!({ "mimetype": "image/webp", "is_animated": false })
        ));
    }

    #[test]
    fn a_gif_can_be_a_favourite_only_from_a_public_source() {
        let link = "https://media.giphy.com/media/abc/giphy.gif";
        let saved = |content: Value| {
            let mut json = serde_json::json!({
                "msgtype": "m.image", "body": "a", "info": { "mimetype": "image/gif", "w": 4 },
            });
            let object = json.as_object_mut().unwrap();
            object.extend(content.as_object().unwrap().clone());
            let msgtype: MessageType = serde_json::from_value(json.clone()).unwrap();
            match message_content(&msgtype, "a", Some(&json), None) {
                EntryContent::Image { media } => media.gif.map(|gif| gif.url),
                _ => panic!("not an image"),
            }
        };
        let file = serde_json::json!({
            "url": "mxc://x/secret", "v": "v2", "iv": "AAAAAAAAAAAAAAAAAAAAAA",
            "key": { "kty": "oct", "key_ops": ["encrypt", "decrypt"], "alg": "A256CTR",
                "k": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "ext": true },
            "hashes": { "sha256": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
        });
        let plain = "mxc://x/y";
        let source = |url: &str| saved(serde_json::json!({ "file": file, GIF_SOURCE_KEY: url }));
        assert_eq!(
            saved(serde_json::json!({ "url": plain })).as_deref(),
            Some(plain)
        );
        assert_eq!(saved(serde_json::json!({ "file": file })), None);
        assert_eq!(source(link).as_deref(), Some(link));
        assert_eq!(source(plain).as_deref(), Some(plain));
        assert_eq!(source("https://evil.org/media/abc/giphy.gif"), None);
        assert_eq!(
            saved(serde_json::json!({ "url": plain, "info": { "mimetype": "image/png" } })),
            None
        );
    }

    fn gallery_json(msgtype: &str) -> Value {
        serde_json::json!({
            "msgtype": msgtype,
            "body": "Trip **photos**",
            "format": "org.matrix.custom.html",
            "formatted_body": "Trip <strong>photos</strong>",
            "itemtypes": [
                { "itemtype": "m.image", "body": "a.png", "url": "mxc://x/a",
                  "info": { "mimetype": "image/png", "w": 10, "h": 20 } },
                { "itemtype": "m.image", "body": "b.png", "file": {
                    "url": "mxc://x/b", "v": "v2", "iv": "AAAAAAAAAAAAAAAAAAAAAA",
                    "hashes": { "sha256": "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU" },
                    "key": { "kty": "oct", "key_ops": ["encrypt", "decrypt"], "alg": "A256CTR",
                             "k": "qcHVMSgYg-71CauWBezXI5qkaRb0LuIy-Wx5kIaHMIA", "ext": true } } },
                { "itemtype": "m.video", "body": "c.mp4", "url": "mxc://x/c" },
                { "itemtype": "m.file", "body": "d.txt", "url": "mxc://x/d" },
                { "itemtype": "m.text", "body": "skipped" }
            ]
        })
    }

    #[test]
    fn galleries_list_their_items_under_both_msgtypes() {
        for msgtype in GALLERY_MSGTYPES {
            let raw = gallery_json(msgtype);
            let typed: MessageType = serde_json::from_value(raw.clone()).expect("msgtype");
            for raw in [Some(&raw), None] {
                let EntryContent::Gallery {
                    body, html, items, ..
                } = message_content(&typed, typed.body(), raw, None)
                else {
                    panic!("{msgtype} is not a gallery");
                };
                assert_eq!(body, "Trip **photos**");
                assert_eq!(html.as_deref(), Some("Trip <strong>photos</strong>"));
                let kinds: Vec<_> = items.iter().map(|i| i.kind).collect();
                assert_eq!(
                    kinds,
                    [
                        GalleryItemKind::Image,
                        GalleryItemKind::Image,
                        GalleryItemKind::Video,
                        GalleryItemKind::File
                    ]
                );
                assert_eq!(items[0].media.source["url"], "mxc://x/a");
                assert_eq!(items[0].media.height, Some(20));
                assert_eq!(items[1].media.source["file"]["url"], "mxc://x/b");
            }
        }
    }

    #[test]
    fn profile_fallbacks_are_stripped_from_text_and_captions() {
        let raw = serde_json::json!({
            "msgtype": "m.text", "body": "cat: Hello",
            "format": "org.matrix.custom.html",
            "formatted_body": "<p><strong data-mx-profile-fallback>cat: </strong>Hello</p>"
        });
        let typed: MessageType = serde_json::from_value(raw.clone()).expect("msgtype");
        for raw in [Some(&raw), None] {
            let EntryContent::Text { body, html, .. } =
                message_content(&typed, typed.body(), raw, Some("cat"))
            else {
                panic!("not text");
            };
            assert_eq!(body, "Hello");
            assert_eq!(html.as_deref(), Some("<p>Hello</p>"));
        }
        let image: MessageType = serde_json::from_value(serde_json::json!({
            "msgtype": "m.image", "body": "cat: look", "filename": "a.png", "url": "mxc://x/a"
        }))
        .expect("msgtype");
        let EntryContent::Image { media } =
            message_content(&image, image.body(), None, Some("cat"))
        else {
            panic!("not an image");
        };
        assert_eq!(media.caption.as_deref(), Some("look"));
    }

    #[test]
    fn caption_spoilers_are_formatting() {
        let raw = serde_json::json!({
            "msgtype": "m.image", "body": "[Spoiler]", "filename": "a.png", "url": "mxc://x/a",
            "format": "org.matrix.custom.html",
            "formatted_body": "<span data-mx-spoiler>secret</span>"
        });
        let image: MessageType = serde_json::from_value(raw.clone()).expect("msgtype");
        let EntryContent::Image { media } = message_content(&image, image.body(), Some(&raw), None)
        else {
            panic!("not an image");
        };
        assert_eq!(media.caption_masked.as_deref(), Some("[Spoiler]"));
        let rich = media.caption_rich.expect("rich caption");
        let crate::rich_text::RichBlock::Paragraph { spans } = &rich[0] else {
            panic!("{rich:?}");
        };
        assert!(spans[0].spoiler && spans[0].text == "secret");
    }

    #[test]
    fn previews_mask_both_ways_of_sending_spoilers() {
        for body in ["it was [Spoiler]", "it was secret"] {
            let content = serde_json::json!({
                "msgtype": "m.text", "body": body, "format": "org.matrix.custom.html",
                "formatted_body": "it was <span data-mx-spoiler>secret</span>"
            });
            assert_eq!(
                preview_body(&content, None).as_deref(),
                Some("it was [Spoiler]")
            );
        }
        let plain = serde_json::json!({ "msgtype": "m.text", "body": "hi" });
        assert_eq!(preview_body(&plain, None).as_deref(), Some("hi"));
        assert_eq!(masked_body(&plain, None), None);
    }

    #[test]
    fn previews_leave_out_the_quote_before_a_reply() {
        let body = |body: &str| {
            preview_body(
                &serde_json::json!({ "msgtype": "m.text", "body": body }),
                None,
            )
        };
        assert_eq!(
            body("> <@aria:example.org> original\n\nthe reply").as_deref(),
            Some("the reply")
        );
        assert_eq!(
            body("> a quote\n\nmy answer").as_deref(),
            Some("> a quote\n\nmy answer")
        );
    }

    #[test]
    fn unknown_msgtypes_show_their_body() {
        let typed: MessageType = serde_json::from_value(serde_json::json!({
            "msgtype": "org.example.custom", "body": "fallback"
        }))
        .expect("msgtype");
        assert!(matches!(
            message_content(&typed, typed.body(), None, None),
            EntryContent::Text { body, .. } if body == "fallback"
        ));
    }

    #[test]
    fn html_is_sanitised_and_scripts_dropped() {
        let html = sanitized(Some(&FormattedBody::html(
            "<b>hi</b><script>alert(1)</script><img src=x onerror=alert(2)>",
        )))
        .unwrap();
        assert!(html.starts_with("<b>hi</b>"));
        assert!(!html.contains("<script") && !html.contains("onerror"));
    }

    #[test]
    fn plain_text_has_no_html() {
        let content = message_content(
            &MessageType::Text(TextMessageEventContent::plain("hey")),
            "hey",
            None,
            None,
        );
        assert!(matches!(content, EntryContent::Text { html: None, .. }));
    }

    #[test]
    fn voice_flag_survives_without_the_raw_event() {
        let mut audio = AudioMessageEventContent::new(
            "voice.ogg".into(),
            MediaSource::Plain(mxc_uri!("mxc://localhost/voice").to_owned()),
        );
        audio.voice = Some(UnstableVoiceContentBlock::new());
        let content = message_content(&MessageType::Audio(audio), "voice.ogg", None, None);
        assert!(matches!(content, EntryContent::Audio { media } if media.voice));
    }

    #[test]
    fn image_media_info_keeps_the_source_and_caption() {
        let mut image = ImageMessageEventContent::new(
            "look at this".into(),
            MediaSource::Plain(mxc_uri!("mxc://localhost/abc").to_owned()),
        );
        image.filename = Some("cat.png".into());
        let info = media_info(&MessageType::Image(image)).expect("media info");
        assert_eq!(
            info.source,
            serde_json::json!({ "url": "mxc://localhost/abc" })
        );
        assert_eq!(info.filename, "cat.png");
        assert_eq!(info.caption.as_deref(), Some("look at this"));
    }

    #[test]
    fn renders_markdown_like_sending_does() {
        let html = markdown_to_html("**bold** and ~~gone~~").unwrap();
        assert!(html.contains("<strong>bold</strong>"), "{html}");
        assert!(html.contains("<del>gone</del>"), "{html}");
        assert_eq!(markdown_to_html("just text"), None);
        assert_eq!(
            markdown_to_html("[smh](https://a.b)").as_deref(),
            Some(r#"<a href="https://a.b">smh</a>"#)
        );
    }
}
