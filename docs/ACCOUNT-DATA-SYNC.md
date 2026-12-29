# Account data sync

What WizardChat stores in Matrix account data, what stays on the device, and how writes work.

## Settings

| Event                             | Shared by                     |
| --------------------------------- | ----------------------------- |
| `org.wizardchat.settings`         | Every device                  |
| `org.wizardchat.settings.desktop` | Web and desktop               |
| `org.wizardchat.settings.mobile`  | iOS and Android (tablets too) |

The core ([`synced_settings.rs`](../crates/core/src/synced_settings.rs)) picks the event per key; the apps use
`watchSyncedSettings` and `updateSyncedSettings` and send only changed keys.

**Every device:** `language`, `typingIndicators`, `sendReadReceipts`, `mediaVisibility`, `markdown`,
`emoticonsToEmoji`, `stripPhotoMetadata`, `compressImages`, `timeFormat`, `prettifyLinks`, `roleColors`,
`largeEmoji`, `showJoinLeave`, `showProfileChanges`, `alwaysShowTime`, `showRoomAvatars`, `showSpaceAvatars`, `avatarPlaceholder`, `showPresenceDots`,
`mergeHomeAndDms`, `sortRoomsByActivity`, `customThemes`, `lightTheme`, `darkTheme`, `reducedMotion`

**Per form factor:** `messageLayout`, `groupImages`, `chatDensity`, `chatFontSize`, `alignOwnRight`, `uiDensity`,
`showLastMessage`, `streamerMode`, `themedAppIcon`

**Device only:** light/dark/system mode, UI zoom, notification sounds and banners, own presence (mobile), audio and
video devices, volumes, noise filter, push-to-talk, keybinds, developer mode, panel widths, collapsed sections,
YouTube and GIF consent, people in the call panel, the room list as a tree (web), whether settings sync is on, blocking screen capture (Windows), GIF autoplay, sending photos and videos as one gallery, opening the last chat on startup (mobile), drafts.

**Turned off:** "Sync settings across devices" in the privacy settings (`setSettingsSyncEnabled`) is per account and
device, and stored only in the device's state store. While it is off, the core keeps this device's own copy of the
synced settings above: `updateSyncedSettings` changes only that copy, and changes from other devices are ignored. The
account events stay as they are. Turning it on again drops the copy, so every setting the account has replaces the
device's. The other synced data below isn't affected.

Not every app has every setting; an app leaves the keys it doesn't have untouched.

| Value            | In the event                                | iOS and Android           |
| ---------------- | ------------------------------------------- | ------------------------- |
| Light/dark theme | Built-in name (`Carbon`) or custom theme id | `carbon`, `custom:<id>`   |
| Time format      | `auto`, `12h`, `24h`                        | `automatic`, `12h`, `24h` |

Older versions kept everything in `org.wizardchat.settings`. The first new client of a form factor copies its keys
into its own event (desktop: all form factor keys; mobile: `groupImages`), and reads them from the account event
until that copy exists.

## Other synced data

| Data                                                        | Where                                                                                                                           | Written by                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Room list sections                                          | `im.vector.web.settings` (`RoomList.CustomSectionData`, `RoomList.OrderedCustomSections`), room tag `element.io.section.<uuid>` | Core                                    |
| Home order                                                  | `org.wizardchat.home_order` `{ rooms }`                                                                                         | Core (`setHomeOrder`)                   |
| Space bar order                                             | `org.matrix.msc3230.space_order` `{ order }` in each space's room data                                                          | Web; the core sorts `watchSpaces` by it |
| Room order in a space                                       | `order` in the space's `m.space.child` state                                                                                    | Web                                     |
| Favourites and their order                                  | `m.tag` `m.favourite` (with `order`)                                                                                            | Core (SDK)                              |
| Recent emoji                                                | `m.recent_emoji` `{ recent_emoji: [{ emoji, label?, url?, total }] }`, at most 30                                               | Core (`recordEmojiUsed`)                |
| Frequently played sounds                                    | `org.wizardchat.frequent_sounds` `{ sounds: { <url>: <plays> } }`                                                               | Core (`recordSoundPlayed`)              |
| GIF favourites                                              | `org.wizardchat.gif_favourites` `{ gifs: [{ url, width?, height?, size?, mimetype? }], urls }`, newest first, at most 50        | Core (`setGifFavourites`)               |
| Personal emoji                                              | `im.ponies.user_emotes`                                                                                                         | Apps                                    |
| Favourite emoji packs                                       | `im.ponies.emote_rooms`, `m.image_pack.rooms`                                                                                   | Apps                                    |
| Personal sounds                                             | `moe.crafty.soundboard`                                                                                                         | Core                                    |
| Enabled room sound packs                                    | `moe.crafty.soundboard_rooms`                                                                                                   | Core                                    |
| Uploaded built-in sounds                                    | `org.wizardchat.soundboard_defaults`                                                                                            | Core                                    |
| Invite blocking                                             | `m.invite_permission_config` (and the unstable one)                                                                             | Apps                                    |
| Ignored users, DMs, push rules, read markers, marked unread | `m.ignored_user_list`, `m.direct`, `m.push_rules`, `m.fully_read`, `m.marked_unread`                                            | Core (SDK)                              |

A favourite GIF is a Giphy link or the `mxc://` address of an unencrypted upload, never the key of an encrypted
file. GIFs sent from the picker carry that address in `org.wizardchat.gif_source`, so they can be favourited in
encrypted rooms too. `urls` repeats the links for app versions that only know that list.

## Device only

Everything not listed above stays on the device: `localStorage` (web and desktop), `UserDefaults` (iOS) and
`SharedPreferences` (Android).

## Writes

For the settings events, recent emoji, frequent sounds, GIF favourites, the Home order and sections
([`synced_data.rs`](../crates/core/src/synced_data.rs)):

- A change shows right away and is applied to the server's latest copy of the event, one write at a time. Changes
  made while a write runs go out together in the next one.
- Each write bumps this device's counter in `org.wizardchat.device_writes`. Until an echo carries that write, the
  change stays applied over whatever the server sends.
- Between devices the last write wins: per key for settings, per list for the Home order. Uses and favourites are
  applied as changes, so uses on two devices add up.
- The web app saves settings 500 ms after the last change; keys changed since its last save win over echoes.

`cargo run -p wizardchat-core --example synced_settings` checks quick toggles, the form factor events and turning
settings sync off and on between two devices against a local homeserver.
