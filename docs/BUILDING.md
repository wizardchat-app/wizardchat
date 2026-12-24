# Building and releasing

| App     | Command                 | Result                                                                   |
| ------- | ----------------------- | ------------------------------------------------------------------------ |
| Web     | `npm run build`         | `apps/web/dist/` (or `docker build -t wizardchat .`)                     |
| Desktop | `npm run desktop:build` | `target/release/bundle/`, for the platform you build on                  |
| iOS     | `npm run ios:build`     | `apps/ios/build/Build/Products/Release-iphoneos/WizardChat.app`          |
| Android | `npm run android:build` | `apps/android/app/build/outputs/apk/gplay/release/app-gplay-release.apk` |

Releases upload to TestFlight from CI. To upload by hand, `npm run ios:release` builds the release core and opens
Xcode: choose **Any iOS Device**, then **Product -> Archive** and **Distribute App**. Raise the version in
`package.json` first, since the build number comes from it (`26.12.4` builds `26120400`) and App Store Connect rejects
one it already has.

## Releases

Every build is a next release; a stable release promotes the newest next, so stable users get exactly what testers
had, without building anything. `package.json` holds the version being worked on:

1. At the start of a version, bump `package.json` to it (`npm version <version> --no-git-tag-version`) and commit it
   as `chore(release): prepare v<version>`.
2. Release a next from **Build -> Pipelines -> Run pipeline** on `main` with **RELEASE** `new next release`. It tags
   `v26.12.4-next.1`, then `-next.2` and so on, counting up from the existing tags.
3. To release the newest next as stable, click **promote-to-stable** in its pipeline, or run the pipeline with
   **RELEASE** `promote newest next to stable`. It tags `v26.12.4` on the same commit, so the next must be on the
   latest commit of `main`: to release later changes, release them as a next first, then promote that.
4. After the stable release, bump `package.json` to the next version.

`checks only`, the default, only runs the checks. Add `DRY_RUN=true` to try a release without publishing.

Every app carries the plain version (`26.12.4`) and a build number: `26.12.4-next.3` builds `26120403`, which Android
uses as its versionCode, iOS and macOS as their build number, the rpm as its release (`3`) and the desktop updater to
order releases. Local builds get `…00`. CI writes both into `package.json` (`.gitlab/scripts/release-version.sh`,
`.gitlab/scripts/stamp-version.mjs`). Only when all builds pass does a release publish, and the tag is created last,
with the GitLab release. A next release:

- builds the web app and deploys it to <https://next.wizardchat.org>
- pushes the Docker image to the container registry as `v26.12.4-next.3` and `next`
- builds the desktop apps for macOS, Windows and Linux and publishes them with the next update feed. Linux gets an
  `.deb` and `.rpm`, which install their updates, and a tarball, its `PKGBUILD` (from
  `packaging/aur/wizardchat-bin/`, `pkgver=26.12.4.3`) and the Arch package built from it, which point to the new
  release instead (`apps/desktop/scripts/package-linux.mjs`). `build-desktop-linux-arm64` builds the same `.deb`,
  `.rpm` and tarball for arm64 (`TARGET=aarch64-unknown-linux-gnu`, on GitLab's arm64 runner), which are listed
  with the release and in the update feed as `linux-aarch64-deb` and `linux-aarch64-rpm`, but get no `PKGBUILD` or
  Arch package
- bundles Chromium into the Linux packages: `build-desktop-linux` builds with `CEF_PATH=.cef`, then
  `apps/desktop/scripts/stage-cef.mjs` copies the Chromium files to `apps/desktop/src-tauri/cef-dist`, which
  `tauri.linux.conf.json` installs to `/usr/lib/wizardchat` (the binary finds it through an rpath, so the tarball and
  Flatpak use the same layout)
- repackages each Linux tarball as a Flatpak bundle on the Freedesktop runtime (`packaging/flatpak/`,
  `build-desktop-flatpak` and `build-desktop-flatpak-arm64`), which installs the runtime from Flathub and doesn't check for updates. The tarball is laid out as a prefix (`bin/`,
  `lib/`, `share/`) with everything named after the app ID: the binary, Chromium in `lib/wizardchat`, the desktop file
  from `packaging/flatpak/`, the AppStream metainfo with this release in it, the icons and the license. The AUR
  package copies it into `/usr` and the Flatpak copies it into `/app` as is. The manifest has one source per arch (`only-arches`): `package-linux.mjs` fills in the url and sha256 of the
  tarball it built, which that arch's Flatpak is built from, and `publish-desktop.mjs` fills in the arm64 one before
  publishing the manifest with the release as the one for Flathub. Both sources' `x-checker-data` follow the stable
  update feed, so Flathub's bot opens a pull request for every stable release in
  [flathub/org.wizardchat.WizardChat](https://github.com/flathub/org.wizardchat.WizardChat). Stable releases reach users
  through Flathub, which also updates them; the bundle is for next releases and for testing
- builds two signed Android APKs (arm64) and lists them with the installers, for people who don't use Google Play: the
  `gplay` flavor (`WizardChat_<version>_arm64.apk`) and the `fdroid` flavor without Google code
  (`WizardChat_<version>_arm64_foss.apk`). Both also go to a fixed link per channel
  (`wizardchat-desktop/<channel>/WizardChat_arm64.apk` and `..._foss.apk`), which Obtainium can follow, since it can't
  tell next releases from stable ones on the releases page
- uploads the `gplay` bundle to Google Play's open testing track (`publish-play` in `.gitlab/ci/mobile.yml`,
  `.gitlab/scripts/play-upload.py`), with fixed release notes
- archives the iOS app and uploads it to TestFlight (`.gitlab/scripts/build-ios.sh`,
  `apps/ios/Config/ExportOptions.plist`); testers get it once it's added to their TestFlight group
- builds an iOS `.ipa` for sideloading and lists it with the installers, in the next SideStore / AltStore source
  (`wizardchat-desktop/<channel>/sidestore.json`, from `.gitlab/scripts/sidestore-source.mjs`) with every earlier
  release's
- deletes all but the newest 20 next releases (`NEXT_KEEP` in `cleanup-next`, `.gitlab/scripts/cleanup-next.mjs`)
  with their tag, installers in the package registry and Docker image tag, before the new release is published.
  Stable releases and the channel folders aren't touched. It needs `CLEANUP_TOKEN`, a project access token with the
  Maintainer role and the `api` scope (masked, protected), and is skipped without it; a dry run only lists what it would
  delete
- creates the tag and the GitLab release with the notes from the commits and the installers

A stable release builds nothing and ships the next's files:

- tags the next's Docker image as `v26.12.4` and `latest` and deploys the web app inside it to
  <https://app.wizardchat.org> (`promote-docker` in `.gitlab/ci/web.yml`)
- publishes the next's installers, apps and update bundles again under its own tag
  (`.gitlab/scripts/fetch-release.mjs`), with the stable update feed, the fixed APK links and the stable SideStore
  source, and the next's `PKGBUILD` and Flatpak manifest as the stable ones (`pkgver=26.12.4`, `pkgrel=1`)
- moves the next's build on Google Play from open testing to production, to everyone, or with `PLAY_USER_FRACTION=0.2`
  (for example) to that share of users first
- rebuilds our own F-Droid repository (`.gitlab/ci/fdroid.yml`, `.gitlab/scripts/fdroid-repo.sh`) and publishes it on
  the project's GitLab Pages: the Google-free APK of this and the previous two stable releases, the metadata from
  `packaging/fdroid/` and the store screenshots, signed with the repository key
- doesn't touch TestFlight or the App Store yet; later it'll submit the next's TestFlight build for review
- creates the tag and the GitLab release, whose notes name the next it ships

A desktop install keeps the channel it starts with: stable when it's no newer than the stable release, next otherwise
(`apps/desktop/src-tauri/src/update.rs`). To switch, install the other channel's build from the releases page.

The "What's new" notes in the apps come from `whatsnew/<version>.md`, with translations in `whatsnew/<version>.<lang>.md`.
Each section starts with a `##` heading. Optional frontmatter sets the release date
shown under the title, which translations inherit from the English file:

```markdown
---
date: 2026-11-01
---

## A section
```

Keep the notes short and concise: only new features and important changes, no small fixes or tweaks. Commit them
as `chore(release): release notes for <version>`, e.g. `chore(release): release notes for 26.12.5`.

CI needs `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` (the Pages projects `wizardchat` and `wizardchat-next`) and the updater key. The updates are signed with Tauri's updater key, which CI reads from the `TAURI_SIGNING_PRIVATE_KEY`,
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and `TAURI_UPDATER_PUBKEY` variables. Create it once with
`npx -w @wizardchat/desktop tauri signer generate -w wizardchat-updater.key` and keep it safe: without it, installed
apps can't verify updates any more.

The macOS app is signed with a Developer ID certificate and notarized by Apple, so Gatekeeper opens it without asking.
CI reads the certificate from `APPLE_CERTIFICATE` (the `.p12`, base64) and `APPLE_CERTIFICATE_PASSWORD`, its name from
`APPLE_SIGNING_IDENTITY` (`Developer ID Application: <name> (<team ID>)`, not masked since it can't contain spaces), and
an App Store Connect API key for notarization from `APPLE_API_KEY` (key ID), `APPLE_API_ISSUER` and `APPLE_API_KEY_P8`
(the `.p8`, base64). They're protected variables, so only pipelines of protected branches like `main` and protected tags get them. Without them, the app
is signed ad hoc and macOS asks people to allow it in **System Settings -> Privacy & Security**.

The iOS build signs with an Apple Distribution certificate, since Xcode can't sign apps with an App Group through an
API key. It's in the masked, protected variables `IOS_DISTRIBUTION_P12` (the `.p12`, base64) and
`IOS_DISTRIBUTION_P12_PASSWORD`. The App Store profiles for the app and its extensions are found or created
with the API key above (`.gitlab/scripts/ios-profiles.mjs`, named `WizardChat CI <bundle ID> <serial>`). The build is
archived unsigned, signed ad hoc with the entitlements, exported with the profiles and uploaded with `altool` (a dry
run only validates it). The certificate expires after a year: create a new one, replace `IOS_DISTRIBUTION_P12`, and new
profiles follow on their own. Without `IOS_DISTRIBUTION_P12`, the iOS build is unsigned and nothing goes to TestFlight.

Android release builds are signed with the key in `apps/android/keystore.properties` (`storeFile`, `storePassword`,
`keyAlias`, `keyPassword`; not committed), and are debug-signed without it. `npm run android:bundle` builds the bundle for
Google Play. In CI, the APK is signed with the same key, from the masked variables `ANDROID_KEYSTORE_BASE64` (the
keystore, `base64 -i wizardchat-release.jks`) and `ANDROID_KEYSTORE_PASSWORD`; the job fails without them.

Google Play re-signs the bundle with its app signing key; ours is the upload key. The Play upload uses a Google Cloud
service account with the Google Play Android Developer API enabled, invited in Play Console under **Users and
permissions** with **Release apps to testing tracks** and, for stable releases, **Release to production, exclude
devices, and use Play App Signing**, for WizardChat only. Its JSON key goes base64-encoded into the masked, protected
variable `PLAY_SERVICE_ACCOUNT_JSON_BASE64` (`base64 -i key.json | tr -d '\n'`); without it, the upload is skipped. To
upload without rolling out, run the pipeline with `PLAY_RELEASE_STATUS=draft`.

Both build the `gplay` flavor, which gets push notifications through Firebase. Its config in
`apps/android/app/src/gplay/res/values/firebase.xml` comes from the Firebase project's `google-services.json`. The
`fdroid` flavor has no Google code.

## F-Droid repository

The repository is signed with its own key, separate from the APK's. Create it once and keep it safe: F-Droid remembers
its fingerprint, and a new key means everyone has to add the repository again.

```sh
keytool -genkeypair -keystore wizardchat-fdroid.p12 -storetype PKCS12 -alias wizardchat-fdroid -keyalg RSA \
  -keysize 4096 -validity 10000 -dname "CN=WizardChat F-Droid repository"
```

CI reads it from the masked variables `FDROID_KEYSTORE_BASE64` (`base64 -i wizardchat-fdroid.p12`) and
`FDROID_KEYSTORE_PASSWORD`. It's published on the project's GitLab Pages, at `fdroid.wizardchat.org` once that domain
is added in **Deploy -> Pages**; set `FDROID_REPO_URL` to `https://fdroid.wizardchat.org/repo` then, since the
address is part of the signed index.
