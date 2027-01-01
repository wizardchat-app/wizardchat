# Unread indicators

How WizardChat shows what is new, on web, desktop, iOS and Android.

## Two indicators

| Indicator                         | Meaning                                          |
| --------------------------------- | ------------------------------------------------ |
| Accent dot, no number             | Something new to read                            |
| Red (`danger`) badge with a count | Someone mentioned you (count of unread mentions) |

Red always wins over the accent dot. On iOS and Android the time in a room row has the same colour as its dot or badge. Where there is no room for a number (section headers, the inbox button, thread pills) the red version is a dot.

Notification settings (all messages, mentions only, mute, keywords) decide only what alerts you: system notifications, sounds and the app icon badge. They never change the dots and badges in the app. A muted room shows the same indicators as any other room (plus a bell-slash icon).

## What counts as a mention

- An intentional mention of you (`m.mentions` or a pill)
- A reply to one of your messages
- A push-rule highlight: `@room` or one of your keywords (switched off by the mute rule, so not in muted rooms)

## Rooms and threads are separate

- The room's dot only counts messages in the main timeline.
- Thread replies show on the thread itself: its pill in the timeline, the threads button in the room header, the thread list and the inbox. In a web voice room the threads button is in the chat panel, and the button that opens the chat shows the dot too.
- A mention in any thread also counts on the room's red badge, so it can't be missed.
- Reading the room sends a main-timeline receipt and leaves threads unread; reading a thread sends only that thread's receipt.
- A room or thread counts as read only while its newest message is on screen: scrolled to the end, with the app focused and nothing covering it. In a room, the first message that arrives while you're not reading gets the "new messages" line.
- A thread shows only people who read that thread or wrote in it. Reading the room, reacting, editing or deleting doesn't count.
- Forum rooms (web): a thread's first message is a main-timeline message, so seeing the list reads the room; replies are thread replies. Threads that are new since the last visit and threads with unread replies get the accent dot on their card.
- "Mark as read" (room menu, swipe, space menu, inbox) reads the room and all its threads. It is offered whenever the room or a thread you're part of is unread.
- The accent dot never depends on notification settings: it comes from unread main-timeline messages, mentions or the marked-unread flag, not from the notification count.

## What shows where

🔵 something new (accent dot) · 🔴 someone mentioned you (red dot) · 🔴 **n** red badge with the number of unread mentions · – nothing

| What happened                        | Room row | Section header | Space, tabs | Thread pill, threads button |        Inbox         |       App icon        |
| ------------------------------------ | :------: | :------------: | :---------: | :-------------------------: | :------------------: | :-------------------: |
| Message in the main timeline         |    🔵    |       🔵       |    🔵 *     |              –              |          –           |    if it notifies     |
| Mention of you in the main timeline  | 🔴 **n** |       🔴       |  🔴 **n**   |              –              |     🔴 Mentions      |    if it notifies     |
| Room marked unread                   |    🔵    |       🔵       |    🔵 *     |              –              |          –           | counted (not Android) |
| Reply in a thread you're not part of |    –     |       –        |      –      |             🔵              |          –           |           –           |
| Reply in a thread you're part of     |    –     |       –        |      –      |             🔵              |      🔵 Threads      |    if it notifies     |
| Mention of you in any thread         | 🔴 **n** |       🔴       |  🔴 **n**   |             🔴              | 🔴 Mentions, Threads |    if it notifies     |
| Invite                               |    –     |       –        |      –      |              –              |      🔵 Invites      |           –           |

\* Not on the iOS tab bar, which only shows the red mention count; iOS space tiles and Android tabs show the dot.

"Part of a thread" means you started it or replied in it.

## Inbox and thread lists

- Inbox button: red if you have unread mentions (including in threads), otherwise accent for invites or unread threads.
- Inbox tab counts: Invites accent; Mentions red; Threads red if any listed thread mentions you, otherwise accent.
- Web Threads panel: the red badge next to the title counts the unread mentions in the threads the filter shows (all or yours). Other unread threads only get the dot on their row.
- Thread lists: every unread thread has an accent or red dot on its row. Right-click a thread (web) or hold an unread one (iOS, Android) to mark it as read. Matrix has no way to mark a thread unread, so that isn't offered.

## App icon and system badges

These follow the notification rules, not the dots: everything that sends you a notification counts, replies in threads you are part of included, plus rooms marked unread. Muted rooms never count.

| Platform                                   | Shows                                                                |
| ------------------------------------------ | -------------------------------------------------------------------- |
| iOS app icon                               | Rooms with messages that notify you, plus rooms marked unread        |
| Android launcher                           | One per room notification showing (launchers may show a dot instead) |
| Browser tab, Windows and Linux window icon | The notification logo when a room notifies or is marked unread       |
| macOS Dock                                 | A dot in the same cases                                              |
| Desktop tray (Windows, Linux)              | The notification logo in the same cases                              |
| Desktop tray (macOS)                       | A dot in the same cases                                              |

The Linux window icon only shows on taskbars that draw window icons (KDE Plasma, Xfce, Cinnamon on X11). Docks that draw the `.desktop` icon (Ubuntu Dock, Dash to Dock, Plank) and Wayland sessions show the unread state on the tray only. A ready update replaces the tray's unread mark with a download arrow: green on Windows and Linux, monochrome on macOS.

## Where it lives

- Core: `unread_counts`, `scan_unread` (main timeline), `scan_threads` (per thread) and `thread_unreads` in `crates/core/src/rooms.rs`; thread replies missed while the app was away in `crates/core/src/server_threads.rs`; sending read receipts in `crates/core/src/timeline.rs`, who has read what in `crates/core/src/readers.rs`.
- Web: `apps/web/src/util/mentions.ts` (`roomUnreadState`, `sumUnread`) and `apps/web/src/app/hooks/useHasUnreadThreads.ts`.
- iOS: `RoomSummary.unreadState` in `Matrix/RoomListModel.swift`; `MentionBadge`, `UnreadDot`, `UnreadIndicator`, `IconWithDot` in `Views/Components.swift`.
- Android: `RoomSummary.unreadState` in `matrix/RoomListModel.kt`; `MentionBadge`, `UnreadDot`, `UnreadIndicator`, `IconWithDot` in `ui/Components.kt`.
