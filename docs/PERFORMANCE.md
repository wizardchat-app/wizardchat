# Performance

What keeps opening rooms and threads fast, and roughly how fast it should be.

## Keep in mind

- **On the web, all of the core runs in one worker.** One big job (2,000 members, a room's whole state) holds up everything else, including the messages of the room being opened.
- **Messages come first.** Core calls that load a lot for a room wait with `opening.messages_first()` ([opening.rs](../crates/core/src/opening.rs)). Add it to new ones.
- **Members of the chat first, then all.** `localMembers` has who wrote the loaded messages (or everyone, as of the last time), `chatMembers` adds others in the newest messages if the server is slow, `members` has them all. On the web, a big room's members are stored in small steps ([member_sync.rs](../crates/core/src/member_sync.rs)), as storing 2,000 at once holds up the next room by about 0.6 s.
- **Many components use the same data.** A hook like `useMembers` runs once per component, so it must not refetch on mount.
- **State events come in bursts.** Joins and name changes are constant in big rooms. Don't reload the room settings for them: that downloads the room's whole state, 750 KB with 2,000 members. `DataSync.tsx` collects what became stale and refetches it once.
- **One request per person adds up.** Limit how many run at once, start them after the messages, and stop them when the room changes.
- **Recent timelines stay in memory**: 8 rooms and 8 threads (`RecentTimelines` in [timeline.rs](../crates/core/src/timeline.rs)). Without that, the SDK drops what was loaded as soon as a room closes. Don't load older messages on every visit, or the timeline grows each time.
- **Show what is known, then refresh**, as the thread list does.

## Rough numbers

Time until the first messages (or threads) show. If a change makes one of these several times slower, something is blocking or waiting that shouldn't. Measured in January 2027 with a production build of the web app in headless Chromium on a Mac, and a local Synapse over HTTP/2 with 80 ms added to every request and 250 ms more to slow ones. Medians of 5 runs; the big rooms have 2,000 members, the unread room 1,000.

| Case                                                | Time     |
| --------------------------------------------------- | -------- |
| Start with a signed-in account                      | 850 ms   |
| Open a big room                                     | 110 ms   |
| Open it again                                       | 80 ms    |
| Switch to another big room and back within a second | 100 ms   |
| Open a room with 10 unread messages                 | 90 ms    |
| Open a room with 17 unread messages                 | 350 ms   |
| Open a room with 25 unread messages                 | 1,020 ms |
| Open the threads panel                              | 40 ms    |
| Open it again                                       | 30 ms    |
| Open a thread                                       | 30 ms    |

The members of a room with 2,000, loaded for the first time. The numbers are the same with the members panel open or closed. Medians of 3 runs.

| Case                                                     | Time   |
| -------------------------------------------------------- | ------ |
| People from the chat show in the panel                   | 80 ms  |
| All members show                                         | 560 ms |
| All members show, first time after a restart             | 560 ms |
| Messages of the next room, opened while the members load | 50 ms  |

With more than about 20 unread messages, two requests in a row are needed: the messages around the read marker, and before that a check that works around an SDK bug.

## Measuring

- Use a production build. Development builds are slower, above all at the start.
- Test servers need HTTP/2, like most real ones. Over HTTP/1.1, browsers only send 6 requests at a time, which makes every request look far more expensive.
- Add delay to a local server, or waiting for requests doesn't show.
- Also switch rooms quickly. With pauses in between, the background work of the last room is over and the worst case stays hidden.

## Tried without success

- Compiling the core for speed (`opt-level = 3`): no measurable gain, but twice the size.
- Loading a page of older messages right away in rooms with many unread ones: no faster with 25, slower with 300.
