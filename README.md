<div align="center">
  <img src="apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>Your folders. A streaming library.</strong></p>
  <p>Watch your own videos in a browser, in the Desktop app or from a server you run.<br />Free and open source. No video uploads to Virelo.</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="npm version" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="Monthly npm downloads" height="20" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="License: AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="CI status on main" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Product Hunt launch: 64 points</a> · November 2026</p>
  <p>
    <a href="https://app.virelo.dev/"><img src="docs/images/readme/open-browser.svg" alt="Try Virelo in your browser" width="194" height="46" /></a>
    &nbsp;
    <a href="https://virelo.dev/desktop#downloads"><img src="docs/images/readme/download-desktop.svg" alt="Download Virelo Desktop" width="208" height="46" /></a>
    &nbsp;
    <a href="https://virelo.dev/setup"><img src="docs/images/readme/self-host.svg" alt="Set up your own Virelo server" width="158" height="46" /></a>
  </p>
  <p><a href="https://virelo.dev/">Website</a> &nbsp;·&nbsp; <a href="https://virelo.dev/blog">What's new</a> &nbsp;·&nbsp; <a href="https://github.com/VireloHQ/Virelo/issues">Feedback</a></p>
  <p><strong>English</strong> · <a href="docs/readme/ja.md">日本語</a> · <a href="docs/readme/zh-CN.md">简体中文</a> · <a href="docs/readme/ko.md">한국어</a> · <a href="docs/readme/ru.md">Русский</a></p>
</div>

<a href="https://virelo.dev/setup"><img src="docs/images/readme/library.webp" alt="Virelo self-hosted library with movie artwork and a Continue Watching row" width="1440" /></a>

<p align="center">Self-hosted demo library. Videos are not included. <a href="docs/images/readme/README.md">Media credits</a></p>

## Choose how to watch

| Edition | Best for | Account and server requirements |
| --- | --- | --- |
| **Web** | Play a folder right away without installing anything | Neither for local playback. Hosting requires accounts and an open tab. |
| **Desktop** | Open files like MKV in a native player and keep a private library on your computer | Neither for local playback. Sign in to access a shared library. |
| **npm** | Keep a shared library available to several devices after you close the browser | Run your own server and create an administrator account. Give each viewer a login and folder permissions. |

### Web · Try a folder

Open [Virelo Web](https://app.virelo.dev/), choose a folder and allow read access. The library and its thumbnails stay in this browser profile. Folder access and supported video formats depend on the browser. The public Web app uses local thumbnails and does not look up posters online.

To watch on another device, [set up WebRTC hosting](apps/web/README.md#webrtc-hosting). Choose the folders to share and grant access to a viewer account. Start hosting and keep the tab open. The viewer opens the invitation and signs in.

### Desktop · Play local files with libmpv

[Download Desktop](https://virelo.dev/desktop#downloads) for Windows x64, macOS (Apple Silicon or Intel) or Ubuntu 24.04 x64. Install the app, then drop in a file to play it or choose **Add folder** to build a library. No Node.js setup is needed.

Your Desktop library is separate from your browser and server libraries. Adding a folder locally does not share it.

- **Connect to server** accepts a server address or WebRTC invitation.
- **Local server → Start and connect** runs the bundled server on this computer. Set up the administrator and add folders to the server separately. Network sharing is off by default.

### npm · Run a shared library

You'll need Node.js 22.23.4+, 24.22.1+, or 26.12.1+ within one of those release lines. Run the following command in your video folder.

```sh
npx virelo --here
```

`--here` adds the current folder for this session. Use `npx virelo` to start with saved libraries only.

Open the localhost address printed in the terminal on the server computer and create the first administrator. Add libraries and set access for each user. The server listens locally by default. Follow the [setup guide](https://virelo.dev/setup) to allow access on a trusted network. Keep the server running and avoid exposing it directly to the internet.

### Privacy

Videos stay on your device or server. Sharing sends video to authorized viewers. If you enable online metadata on the server, it sends title queries to external providers for details and artwork. [Server privacy details](apps/server/PRIVACY.md)

**Edition guides** · [Web](apps/web/README.md) · [Desktop](apps/desktop/README.md) · [npm](apps/server/README.md)

## What you can do

- Resume a video or pick up a queue or playlist where you stopped.
- Search your library, save favorites, create playlists and shuffle your queue.
- Swipe through your own vertical clips in Shorts.
- Switch subtitles and audio tracks, adjust playback speed, and turn on volume leveling where supported.
- Keep a video or Shorts playing while you browse. Drag the miniplayer to a corner, then hover or tap to show the controls.

Change the app language under **Settings → Appearance → Language**. [Supported languages and localization details](docs/LOCALIZATION.md).

<img src="docs/images/readme/player.webp" alt="Virelo playing Sintel with a seek bar, queue controls, volume and fullscreen controls" width="1440" />

<p align="center">Player demo: <a href="https://durian.blender.org/">Sintel</a>, © Blender Foundation · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p>

## Help shape Virelo

Something getting in the way of watching your collection? [Report a bug](https://github.com/VireloHQ/Virelo/issues) or [share a feature idea](https://github.com/VireloHQ/Virelo/discussions).

If Virelo is useful to you, [star the repository](https://github.com/VireloHQ/Virelo/stargazers) so you can find it again and help others discover it.

<details>
<summary><strong>Development</strong></summary>

Use Node.js 22.23.4+, 24.22.1+ or 26.12.1+ within those release lines. From the repository root:

```sh
npm ci
npm run check
```

- Web — `npm run build -w apps/web`
- Desktop — [`npm run build:desktop`](apps/desktop/README.md#development)
- npm — `npm run build -w apps/server`

[Workspace structure](docs/workspace.md) · [Contributing](CONTRIBUTING.md) · [Release documentation](docs/releasing.md)

</details>

---

Virelo's player and server are [AGPL-3.0-only](LICENSE). Third-party code and artwork retain their own licenses; see the [screenshot credits](docs/images/readme/README.md). The [official website](https://virelo.dev/) is maintained separately. Each edition has its own storage, permissions and release schedule.
