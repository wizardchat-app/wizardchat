# Working on the codebase

## Where code goes

**Features live in the Rust core. Apps only render state and call the core.**

- Anything that talks to Matrix, stores data, encrypts, syncs, decides what a room list or timeline contains, or would
  be the same on every platform goes in `crates/core`.
- An app (`apps/web`, `apps/desktop`, `apps/ios`, `apps/android`) contains only what is platform-specific: UI,
  navigation, OS integration (notifications, keychain, share sheets, CallKit, push) and media capture and playback.
- If an app needs data or an action the core doesn't offer, add it to the core. Never re-implement Matrix logic in an
  app or call a homeserver from app code.

The same goes for everything else that is shared:

| Need                                                  | Use                                                                           | Never                                                              |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Matrix data or actions                                | the core's API (generated bindings)                                           | an SDK in the app, raw HTTP to the homeserver                      |
| Colours, spacing, radii, sizes, type, motion, shadows | `packages/design-tokens`                                                      | hard-coded values                                                  |
| User-facing text                                      | `packages/i18n`                                                               | string literals in UI code                                         |
| Emoji data                                            | `emojibase-data` on the web, `packages/emoji` on iOS and Android              | a second emoji list                                                |
| Icons                                                 | Phosphor: `@phosphor-icons/react` on the web, `packages/icons` on iOS/Android | other icon sets (except SF Symbols on iOS, see below), copied SVGs |
| Sounds                                                | `packages/sounds`                                                             | sound files inside an app                                          |
| The app version                                       | the root `package.json`                                                       | a version number anywhere else                                     |

Web, iOS and Android share the core, not their design. Each follows its own platform's conventions, so the same feature
may look and work a little differently in each.

## Each app's own controls

Use what the app already has for the job. A design from one app, or a screenshot of another one, shows the idea, not the
look.

| For                            | Web                                                   | iOS                                                           | Android                                     |
| ------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------- |
| Actions behind a button        | `useContextMenu`, opened at the button                | `Menu`, also for the composer's plus                          | `WizardActionSheet`                         |
| Actions on an item             | right click: `useContextMenu`                         | long press: `.contextMenu`, for messages `MessageMenuOverlay` | long press: `WizardActionSheet`             |
| Picking one of several values  | `Select`                                              | `PickerRow` in a form, `Picker` elsewhere                     | `PickerRow` in a form, `PickMenu` elsewhere |
| A page over the current screen | `Modal`, for full-size windows like settings `Dialog` | `.sheet`                                                      | `WizardSheet`                               |
| Confirming                     | `useConfirm`                                          | `.confirmationDialog` or `.alert`                             | `ConfirmDialog`                             |
| Asking for a short text        | `usePrompt`                                           | `.alert` with a text field                                    | `TextFieldDialog`                           |

On Android, actions always open in a bottom sheet, never in a dropdown. `PickMenu`, the only dropdown, is for a short
list of values; lists that can grow, or that need avatars, go in a `WizardActionSheet` with the current one checked. A
small control like a volume slider may still pop up at its button. When only one harmless action applies, a button can do
it directly.

## Layout

```
crates/
|- core/        matrix-rust-sdk + every feature, no UI
|  |- src/rpc/  the app-facing API, one declaration per method
|  `- examples/ end-to-end runs against a homeserver
|- wasm/        transport: core <-> web app
|- ffi/         transport: core <-> iOS and Android (UniFFI)
`- denoise/     call noise filter (RNNoise): wasm AudioWorklet on web, C ABI in ffi for mobile
packages/       design-tokens, i18n, emoji, icons, sounds
whatsnew/       release notes per version
apps/
|- web/         React web app
|- desktop/     Tauri: the web UI with the core running natively
|- ios/         SwiftUI app
`- android/     Jetpack Compose app
```

## Adding to the core

Apps talk to the core through one entry point, `Rpc::call("Class.method", handle, args, blobs)`, and get pushed state
through `watch...` methods as diffs. Objects (clients, timelines, calls) live in the core and apps hold handles. Errors
carry a stable `code` so the UI can show translated messages.

1. Implement the feature in `crates/core/src/<area>.rs` and return plain serialisable view models, never SDK types.
2. Declare the method in the matching `crates/core/src/rpc/*.rs` file:
   ```rust
   rpc_methods! {
       WizardClient(this: WizardClient) {
           /// Docs end up in every generated API
           call fn sendMessage(room_id: String, body: String) -> () { this.send_message(&room_id, &body).await }
       }
   }
   ```
3. Run `npm run core:types`. It generates the TypeScript, Swift and Kotlin APIs.
4. Use it from the apps. If you change an existing signature, update every app that calls it.

The core has to compile for native targets and for `wasm32-unknown-unknown`; `npm run check` builds both.

## Shared packages

- **Design tokens** (`packages/design-tokens/src`): `base.json` for everything theme-independent, `themes/*.json` for
  each theme's colours. A new colour must go into every theme. The web keeps a second copy of the main theme colours in
  `apps/web/src/theme/themeTokens.ts`, so change a theme or add one there too.
- **Translations** (`packages/i18n/locales/<lang>.json`, i18next format, English is the source): add new strings to
  `en.json` and write a real translation in each language listed in `COMPLETE` in `packages/i18n/languages.js`.
  Leave the other languages to translators on [Weblate](https://hosted.weblate.org/engage/wizardchat/). A language
  shows up in the apps once it reaches `MIN_COMPLETION` percent, and its missing strings fall back to English.
  Placeholders must match English, and reuse existing keys where you can. `npm run i18n` also fails when the apps use a
  key `en.json` doesn't have; a quoted string that only looks like a key goes in `NOT_KEYS` in
  `packages/i18n/scripts/keys.mjs`.
- **Icons** (`packages/icons/src/icons.json`): the Phosphor icons and weights the native apps use. Add the one a screen
  needs, with the same icon and weight as the web. iOS may use Apple's own symbols (SF Symbols) for
  standard system actions such as share or close.
- **Sounds** (`packages/sounds/raw`): lowercase names with digits and underscores only, so Android can use them as
  resources.

## Checking a change

Unit tests exist only in Rust, mostly in the core (`cargo test -p wizardchat-core`); add them for logic that doesn't
need a homeserver. `npm run check` runs them, except the desktop app's few. Build, run `npm run check`
(`npm run check:quick` while you work), and use the app: the web app in a browser, `npm run desktop`, `npm run android`
on an emulator (it reaches a server on your machine at `http://10.0.2.2:8008`), `npm run ios` in the simulator. For core
changes, also run the example for the area you changed (see [DEVELOPMENT.md](DEVELOPMENT.md)).

## Conventions

- Commit messages follow Conventional Commits, with a scope when the change belongs to one part of the repo:
  `feat(ios):`, `fix(core):`, `chore(ci):`. The release notes are built from them. No AI attribution in commits.
- Most code needs no comment. Write one, as short as possible, when a reader would otherwise wonder why: an unusual
  decision, a constraint, a workaround for an SDK or platform quirk. If a longer block is hard to follow, say in a line
  above it what it does as a whole instead of commenting its steps.
- A comment that no longer matches the code is worse than none: when you change code, correct or remove the comments
  that describe it. No commented-out code or leftover TODOs.
- Code that only exists because of a bug or gap in matrix-sdk, or in a library it uses, gets a comment starting with
  `SDK workaround (0.21): `, with the matrix-sdk version you checked it against. After an SDK update, `npm run check`
  lists every workaround with an older version. Test each one or read the SDK's code: remove it if it's no longer
  needed, otherwise update the version. Never update the version without checking.
- If you have to switch off a lint or type rule, say next to it why that's fine there.
- Don't edit generated files (`api.gen.ts`, `Api.gen.swift`, `Bridge.gen.swift`, `Api.gen.kt`, `dist/`,
  `crates/wasm/pkg`); change the source and regenerate.
- Never hard-code the iOS team, bundle IDs or app group; they come from `apps/ios/Config/Signing.xcconfig`.
- Settings descriptions on iOS and Android: a setting in its own box gets its description below the box, as the
  section's note; a toggle that shares a box with others gets it inside its row. A picker never has a description in
  its row (the row shows only its label and current value), so a picker that needs one goes in its own box. A note
  below a shared box describes the whole box. The web always shows descriptions inside the row.
- In user-facing text, the brandline is always written "Simple, Secure, Magical", with all three words capitalized.
