<img src="apps/web/public/assets/images/logo.svg" alt="WizardChat Logo" width="128" />

# WizardChat - Simple, Secure, Magical

[![pipeline status](https://gitlab.com/wizardchat/wizardchat/badges/main/pipeline.svg)](https://gitlab.com/wizardchat/wizardchat/-/pipelines)
[![release](https://img.shields.io/gitlab/v/release/wizardchat/wizardchat?sort=semver&logo=gitlab)](https://gitlab.com/wizardchat/wizardchat/-/releases)
![license](https://img.shields.io/badge/License-AGPL%203.0-blue.svg)
[![chat](https://img.shields.io/matrix/wizardchat-app:matrix.org?logo=matrix)](https://matrix.to/#/#wizardchat-app:matrix.org)
[![translation status](https://hosted.weblate.org/widget/wizardchat/svg-badge.svg)](https://hosted.weblate.org/engage/wizardchat/)

WizardChat is a Matrix client. End-to-end encrypted, open source, and works in your browser, as a desktop app for Windows,
macOS and Linux, and as a native app for iOS and Android. All apps share one Rust core built on matrix-rust-sdk.

<img align="center" src="https://gitlab.com/wizardchat/wizardchat-site/-/raw/main/assets/wizardchat-screenshot.png" height="320">

## Features

- End-to-end encryption, with device confirmation and key storage
- Direct messages and Spaces
- Custom roles with colours and icons, and fine-grained permissions
- Voice and video calls (1:1 and group, via MatrixRTC + LiveKit) with screen sharing, push-to-talk and Watch Together
- Threads, replies, reactions, edits and pinned messages
- Advanced message formatting, custom stickers and emojis, GIFs
- File, image and video sharing, voice messages, polls and location sharing
- Link previews and message search
- Typing indicators, read receipts and online status
- Sign in with SSO, OAuth or a QR code
- Multiple accounts
- A range of dark and light themes to choose from
- English, German, Ukrainian, Persian, Russian and Chinese (Simplified)

## Get WizardChat

| Platform              | Get it                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| Web                   | [![Open in your browser][b-web]][web]                                                                |
| Windows, macOS, Linux | [![Download][b-desktop]][desktop] [![Flathub][b-flathub]][flathub]                                   |
| Android               | [![Google Play][b-play]][play] [![F-Droid][b-fdroid]][fdroid] [![Obtainium][b-obtainium]][obtainium] |
| iOS                   | [![TestFlight beta][b-ios]][ios-beta]                                                                |

### Desktop

Download the installer for your system from [wizardchat.org][desktop]: Windows, macOS (Apple Silicon or Intel) and Linux
(`.deb`, `.rpm`, Arch package or tarball; `.deb`, `.rpm` and tarball for arm64 are on the [releases page][releases]). Arch and Gentoo users can also install a [community package](#community-packages).

On Linux, you can also get it from [Flathub][flathub], for x86_64 and arm64:

```sh
flatpak install flathub org.wizardchat.WizardChat
```

### Android

Get it on [Google Play][play]. Rather skip Google? Install it with one of these, and it stays up to date:

- **F-Droid** (or Droid-ify, Neo Store): open <https://fdroid.wizardchat.org/repo> on your phone, tap the link to add
  our repository, then install WizardChat.
- **[Obtainium](https://obtainium.imranr.dev)**: install Obtainium, then tap [Add to Obtainium][obtainium] on your phone.

This is the version without any Google code. For push notifications it needs a [UnifiedPush](https://unifiedpush.org)
app like [ntfy](https://f-droid.org/packages/io.heckel.ntfy/); WizardChat's notification settings walk you through it.

<details>
<summary>Prefer push through Google's Firebase?</summary>

Install [this version with Obtainium][obtainium-firebase], or download `WizardChat_<version>_arm64.apk` from the
[releases page][releases]. It gets push notifications without an extra app. Both versions are signed with the same key,
so you can switch between them without losing your data.

</details>

<details>
<summary>Verify the app</summary>

Compare the app's signing certificate with these SHA-256 fingerprints. The package name is `org.wizardchat.android`.

F-Droid, Obtainium and the releases page:

```
37:96:D8:C2:98:6E:8F:5B:91:29:A5:D5:E6:32:18:BC:00:50:CC:0F:AB:74:E0:A8:1E:F9:1C:0D:3D:A0:55:C2
```

Google Play, on Android 16 and older:

```
17:AE:F5:74:0A:19:76:2C:4D:4A:90:85:AE:C9:01:0D:9F:C4:DE:79:83:61:75:5D:1C:61:23:0B:9D:3F:6D:4B
```

Google Play, on Android 17 and newer (classical and post-quantum key; either one is genuine):

```
F7:37:82:2D:BE:D4:A6:33:16:D9:48:61:8C:23:9F:94:5E:2E:23:A0:2D:B1:3C:17:82:DC:BA:82:61:30:2B:AD
72:A6:2B:06:37:F7:17:D8:E9:D3:AD:F6:CF:E3:32:60:E0:CF:48:3D:63:6D:F1:DD:3C:F1:9F:8F:CB:80:63:DD
```

</details>

### iOS

Not in the App Store yet, but you can [join the beta on TestFlight][ios-beta].

Or sideload it with [SideStore](https://sidestore.io) or [AltStore](https://altstore.io), which also bring the updates:

1. Install SideStore or AltStore and set it up, following its guide.
2. In **Sources**, tap **+** and add
   `https://gitlab.com/api/v4/projects/wizardchat%2Fwizardchat/packages/generic/wizardchat-desktop/stable/sidestore.json`
3. Open the WizardChat source and install it.

With a free Apple account, push notifications, the share sheet and widgets may not work. The `.ipa` is also on the
[releases page][releases] if you'd rather install it by hand.

### Community packages

Packaged and kept up to date by people from the community, not by us, so a new release may take a little while to
arrive there:

- **Arch Linux**: [`wizardchat-bin`](https://aur.archlinux.org/packages/wizardchat-bin) from the AUR, e.g.
  `yay -S wizardchat-bin`
- **Gentoo**: [`net-im/wizardchat-bin`](https://github.com/Weuxel/portage-weuxel/tree/master/net-im/wizardchat-bin)
  from the `weuxel` overlay:

  ```sh
  eselect repository add weuxel git https://github.com/Weuxel/portage-weuxel.git
  emaint sync -r weuxel
  emerge net-im/wizardchat-bin
  ```

### Pre-releases

<details>
<summary>Try new features early with the <b>next</b> channel</summary>

- **Web**: [next.wizardchat.org](https://next.wizardchat.org)
- **Desktop**: download a release marked as pre-release from the [releases page][releases]. On Arch:

  ```sh
  curl -LO https://gitlab.com/api/v4/projects/wizardchat%2Fwizardchat/packages/generic/wizardchat-desktop/next/PKGBUILD
  makepkg -si
  ```

- **Android**: [open testing on Google Play][play-testing], or [next with Obtainium][obtainium-next] (or [with Firebase][obtainium-next-firebase])
- **iOS**: in SideStore or AltStore, add `https://gitlab.com/api/v4/projects/wizardchat%2Fwizardchat/packages/generic/wizardchat-desktop/next/sidestore.json` as a source

</details>

[web]: https://app.wizardchat.org
[desktop]: https://wizardchat.org
[flathub]: https://flathub.org/apps/org.wizardchat.WizardChat
[fdroid]: https://fdroid.wizardchat.org/repo
[ios-beta]: https://wizardchat.org/ios-beta/
[releases]: https://gitlab.com/wizardchat/wizardchat/-/releases
[obtainium]: https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22org.wizardchat.android%22%2C%22url%22%3A%22https%3A%2F%2Fgitlab.com%2Fapi%2Fv4%2Fprojects%2F88253244%2Fpackages%2Fgeneric%2Fwizardchat-desktop%2Fstable%2FWizardChat_arm64_foss.apk%22%2C%22author%22%3A%22WizardChat%22%2C%22name%22%3A%22WizardChat%22%2C%22preferredApkIndex%22%3A0%2C%22additionalSettings%22%3A%22%7B%5C%22about%5C%22%3A%5C%22A%20Matrix%20chat%20app%20for%20communities%5C%22%2C%5C%22defaultPseudoVersioningMethod%5C%22%3A%5C%22ETag%5C%22%7D%22%2C%22overrideSource%22%3A%22DirectAPKLink%22%7D
[obtainium-firebase]: https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22org.wizardchat.android%22%2C%22url%22%3A%22https%3A%2F%2Fgitlab.com%2Fapi%2Fv4%2Fprojects%2F88253244%2Fpackages%2Fgeneric%2Fwizardchat-desktop%2Fstable%2FWizardChat_arm64.apk%22%2C%22author%22%3A%22WizardChat%22%2C%22name%22%3A%22WizardChat%22%2C%22preferredApkIndex%22%3A0%2C%22additionalSettings%22%3A%22%7B%5C%22about%5C%22%3A%5C%22A%20Matrix%20chat%20app%20for%20communities%5C%22%2C%5C%22defaultPseudoVersioningMethod%5C%22%3A%5C%22ETag%5C%22%7D%22%2C%22overrideSource%22%3A%22DirectAPKLink%22%7D
[obtainium-next]: https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22org.wizardchat.android%22%2C%22url%22%3A%22https%3A%2F%2Fgitlab.com%2Fwizardchat%2Fwizardchat%22%2C%22author%22%3A%22WizardChat%22%2C%22name%22%3A%22WizardChat%20Next%22%2C%22preferredApkIndex%22%3A0%2C%22additionalSettings%22%3A%22%7B%5C%22about%5C%22%3A%5C%22A%20Matrix%20chat%20app%20for%20communities%5C%22%2C%5C%22apkFilterRegEx%5C%22%3A%5C%22_arm64_foss%5C%5C%5C%5C.apk%24%5C%22%2C%5C%22fallbackToOlderReleases%5C%22%3Atrue%2C%5C%22includePrereleases%5C%22%3Atrue%7D%22%2C%22overrideSource%22%3A%22GitLab%22%7D
[obtainium-next-firebase]: https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22org.wizardchat.android%22%2C%22url%22%3A%22https%3A%2F%2Fgitlab.com%2Fwizardchat%2Fwizardchat%22%2C%22author%22%3A%22WizardChat%22%2C%22name%22%3A%22WizardChat%20Next%22%2C%22preferredApkIndex%22%3A0%2C%22additionalSettings%22%3A%22%7B%5C%22about%5C%22%3A%5C%22A%20Matrix%20chat%20app%20for%20communities%5C%22%2C%5C%22apkFilterRegEx%5C%22%3A%5C%22_arm64%5C%5C%5C%5C.apk%24%5C%22%2C%5C%22fallbackToOlderReleases%5C%22%3Atrue%2C%5C%22includePrereleases%5C%22%3Atrue%7D%22%2C%22overrideSource%22%3A%22GitLab%22%7D
[b-web]: https://img.shields.io/badge/Web-5865F2?style=for-the-badge&logo=firefoxbrowser&logoColor=white
[b-desktop]: https://img.shields.io/badge/Desktop-0078D6?style=for-the-badge&logo=tauri&logoColor=white
[b-flathub]: https://img.shields.io/badge/Flathub-000000?style=for-the-badge&logo=flathub&logoColor=white
[play]: https://play.google.com/store/apps/details?id=org.wizardchat.android
[play-testing]: https://play.google.com/apps/testing/org.wizardchat.android
[b-play]: https://img.shields.io/badge/Google_Play-414141?style=for-the-badge&logo=googleplay&logoColor=white
[b-fdroid]: https://img.shields.io/badge/F--Droid-1976D2?style=for-the-badge&logo=fdroid&logoColor=white
[b-obtainium]: https://img.shields.io/badge/Obtainium-6750A3?style=for-the-badge
[b-ios]: https://img.shields.io/badge/TestFlight-000000?style=for-the-badge&logo=apple&logoColor=white

## Help

New to WizardChat or Matrix? The [help center](https://wizardchat.org/help) covers getting started, calls, spaces,
settings and common questions. Still stuck? Ask in [#wizardchat-app:matrix.org](https://matrix.to/#/#wizardchat-app:matrix.org).

## Translations

Help translate WizardChat into your language on [Weblate](https://hosted.weblate.org/engage/wizardchat/). A language
shows up in the apps once 80% of it is translated. See [Contributing](CONTRIBUTING.md#translating) for details.

## Local Development

- [Development](docs/DEVELOPMENT.md): setting up, running the apps, checks
- [Building and releasing](docs/BUILDING.md)
- [Working on the codebase](docs/CODEBASE.md): where code goes and the conventions
- [Unread indicators](docs/UNREAD-INDICATORS.md): what the dots and badges mean on every platform
- [Account data sync](docs/ACCOUNT-DATA-SYNC.md): what is synced where, and what stays on the device
- [Contributing](CONTRIBUTING.md): reporting bugs, suggesting features and contributing code

## Self-hosting

Host the web app yourself with the Docker image or any web server:
see [Self-hosting](docs/SELFHOSTING.md).

## License

- **Code:** [AGPL-3.0](LICENSE). Forks and modified versions must stay under the AGPL, and if you host a modified version,
  its users must be able to get the source code. An [extra permission](LICENSE-APP-STORES.md) allows offering the apps in
  app stores.
- **Logo and app icons** (`apps/web/public/assets/images/logo*.svg` and the app icons in `apps/`):
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), © WizardChat. Share and adapt them with attribution,
  under the same license.
- **Name:** the licenses don't cover the WizardChat name. If you publish a fork, please give it its own name and logo so it
  isn't mistaken for the official app.
