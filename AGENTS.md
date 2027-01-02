# For AI tools

WizardChat is a Matrix client: one Rust core on matrix-rust-sdk (`crates/core`) and thin apps on top: web (React),
desktop (Tauri around the web app), iOS (SwiftUI) and Android (Compose).

You don't need the README or all the docs. Read what the task needs:

| Before you                                               | Read                                              |
| -------------------------------------------------------- | ------------------------------------------------- |
| write or review code                                     | [CODEBASE.md](docs/CODEBASE.md)                   |
| set up or run an app, or run the core against a server   | [DEVELOPMENT.md](docs/DEVELOPMENT.md)             |
| touch unread dots, badges, mentions or the inbox         | [UNREAD-INDICATORS.md](docs/UNREAD-INDICATORS.md) |
| store or sync a setting or other account data            | [ACCOUNT-DATA-SYNC.md](docs/ACCOUNT-DATA-SYNC.md) |
| change how rooms, threads or members load                | [PERFORMANCE.md](docs/PERFORMANCE.md)             |
| work on builds, releases, release notes or CI publishing | [BUILDING.md](docs/BUILDING.md)                   |
| change `config.json`, nginx or the Docker image          | [SELFHOSTING.md](docs/SELFHOSTING.md)             |

## Always

- Matrix logic goes in the core, never in an app. Apps render state and call the core's generated API.
- Web, iOS and Android each follow their own platform's conventions and may differ in design and behaviour. Don't copy
  one app's look to another, and change only the apps the task is about. Which control to use where is in
  [CODEBASE.md](docs/CODEBASE.md#each-apps-own-controls).
- Colours, sizes, texts, icons and sounds come from `packages/`, never hard-coded.
- Never open issues or merge requests, or comment on them.
- Find a bug's cause before fixing it.
- Keep comments rare and short: say why, not what, and update the ones around code you change.
- Commits follow Conventional Commits, without AI attribution.

## Commands

| Command                                                            | When                                                                   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `npm run check:quick`                                              | while you work: checks what you changed, prints only failures          |
| `npm run check`                                                    | when you're done                                                       |
| `npm run core:types`                                               | after changing `crates/core/src/rpc`: regenerates the API of every app |
| `npm run core:web:dev`, `npm run ios:core`, `npm run android:core` | after changing `crates/`, before running that app                      |

## Finding things

- The API's methods are declared in `crates/core/src/rpc/*.rs`. Search there, not in the generated `api.gen.ts`,
  `Api.gen.swift` and `Api.gen.kt`, which are huge.
- Many screens and core files are thousands of lines long: search first, then read only the part you need.
- Skip `target/`, `node_modules/`, `dist/`, `apps/ios/build/` and `apps/android/**/build/` when searching with `grep` or
  `find`; `git grep` does that by itself.
