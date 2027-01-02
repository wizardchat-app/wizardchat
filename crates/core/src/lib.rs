//! WizardChat's client core.
//!
//! Everything a WizardChat app needs that isn't UI: signing in, syncing, the room list and room
//! timelines, built on matrix-rust-sdk. Apps talk to it only through [`WizardClient`] and get
//! state pushed to them as [`ListDiff`]s of plain, serialisable view models, so the same core can
//! sit behind the web app (wasm), desktop (Tauri), iOS (SwiftUI) and Android (Compose).

// matrix-sdk's deeply nested futures need more than the default limit
#![recursion_limit = "256"]
// The SDK types aren't Send on wasm, but native builds need the Arcs
#![cfg_attr(target_arch = "wasm32", allow(clippy::arc_with_non_send_sync))]

mod account;
mod audit_log;
mod auth;
mod avatar_color;
mod call_history;
mod call_log;
mod calls;
mod catch_up;
mod chat_export;
mod client;
mod content;
mod deleted_replies;
mod diff;
mod directory;
mod encryption;
mod error;
mod extras;
mod features;
mod forum;
mod image_groups;
mod joining;
mod key_upload;
mod link_label;
mod link_previews;
mod live_timeline;
mod livekit_api;
pub mod logging;
mod media_downloads;
#[cfg(not(target_arch = "wasm32"))]
mod media_stream;
mod member_sync;
mod message_search;
mod opening;
mod persona;
mod personas;
mod profile;
mod push;
mod qr_login;
mod readers;
mod rich_text;
mod role_tags;
mod room_admin;
mod room_details;
mod room_links;
mod room_upgrade;
mod rooms;
pub mod rpc;
#[cfg(not(target_arch = "wasm32"))]
mod search_history;
mod sections;
mod send_recovery;
mod server_threads;
mod session;
mod settings;
mod sound_packs;
mod soundboard;
mod space_sections;
mod spaces;
pub(crate) mod spoilers;
#[cfg(not(target_arch = "wasm32"))]
mod store_lock;
mod store_pause;
mod synced_data;
mod synced_settings;
mod thread_title;
mod timeline;
#[cfg(not(target_arch = "wasm32"))]
mod token_file;
mod trust;
mod widgets;

pub use account::{RegistrationInfo, ServerFeatures, ThirdPartyId};
pub use account::{UiaAuth, UiaOutcome};
pub use audit_log::{AuditCategory, AuditItem, AuditLine, AuditLogPage, AuditPerson};
pub use auth::{AppInfo, IdentityProvider, PendingLogin, ServerInfo, SessionEvent};
pub use call_history::{CallHistoryView, CallOutcome, CallParticipantView};
pub use calls::CallTimings;
pub use calls::{
    CallErrorKind, CallEvent, CallMember, CallSession, CallStatus, IncomingCall, IncomingCallEvent,
    MediaState, RingEnd, SfuConfig,
};
pub use chat_export::{ChatExport, ExportedMessage, ExportedReaction};
pub use client::{decode_blurhash, encode_blurhash, sniff_mime_type, LoadState};
pub use client::{SyncState, WizardClient};
pub use content::{EntryContent, MediaInfo, PollAnswerView, PollView, ReplyPreview};
pub use diff::ListDiff;
pub use directory::{PublicRoom, PublicRoomsPage, UserResult};
pub use encryption::{
    DeviceInfo, EncryptionStatus, VerificationEmoji, VerificationFlow, VerificationStatus,
};
pub use error::{Error, Result};
pub use extras::{ThreadInfo, ThreadPage, UrlPreview};
pub use features::{
    EmojiPack, Notification, NotificationKind, PackImage, RedactedEvent, SearchHit,
};
pub use image_groups::{
    GroupedImage, ImageGroup, MemberChange, MemberChangeKind, MemberRef, MemberSummary,
    MemberSummaryPart, TimelineDisplay,
};
pub use link_label::link_label;
pub use link_previews::LinkPreviewChoice;
pub use media_downloads::MediaDownload;
#[cfg(not(target_arch = "wasm32"))]
pub use media_stream::MediaStream;
pub use message_search::MessageSearch;
pub use persona::PersonaView;
pub use personas::{DraftPersona, PersonaCatalog, PersonaTrigger, RoomPersona, SavedPersona};
pub use profile::{
    CustomStatus, MutualRoom, Presence, PresenceInfo, UserProfile, MAX_STATUS_LENGTH, STATUS_FIELD,
};
pub use push::{PushedEvent, PusherConfig};
pub use qr_login::{QrLoginControl, QrLoginStatus};
pub use rich_text::{RichBlock, RichSpan};
pub use role_tags::{
    DefaultRole, MemberRole, RoleIcon, RoleTag, RoleTagChange, RoleTagCopy, RoleTagInput,
    RoomRoles, UserRole,
};
pub use room_admin::{
    EventSource, MemberEntry, MessageVersion, ResolvedAlias, RoomSettings, RoomTag,
    ServerCapabilities, StateChange, Tombstone,
};
pub use room_details::{HistoryReaders, Member, RoomDetails, RoomPermissions};
pub use room_upgrade::{RoomUpgrade, RoomVersionInfo};
pub use rooms::{CreateRoomOptions, InviteInfo, LastMessage, RoomFilter, RoomKind, RoomSummary};
pub use rooms::{ThreadUnread, UnreadMention, UnreadThread};
pub use sections::RoomSection;
pub use session::{Session, StoreConfig};
pub use settings::{
    MentionRule, NotificationGroup, NotificationLevel, NotificationMode, NotificationPrefs,
    NotificationRules,
};
pub use sound_packs::{RoomSoundPacks, SoundPack, SoundPackSource};
pub use soundboard::{soundboard_credits, SoundCredit, SoundboardSound};
pub use space_sections::{SpaceSection, SpaceSections};
pub use spaces::SpaceHierarchy;
pub use spaces::{SpaceChild, SpaceLink, SpaceNode, SpaceSummary};
pub use synced_data::{GifFavourite, RecentEmoji};
pub use synced_settings::SyncedSettings;
pub use timeline::{
    Attachment, MentionsInput, MentionsView, MessageKind, Reaction, ReadReceiptView, RoomTimeline,
    SendState, ShownUpdate, ThreadSummaryView, TimelineEntry, TimelineKind, TypingUser,
    UnreadStart,
};
pub use timeline::{GalleryCaption, UploadProgress, UploadedAttachment};
pub use trust::{IdentityChange, UserTrust};
pub use widgets::{Widget, WidgetTemplate};
