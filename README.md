<div align="center">
  <img src="apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>Your folders. A streaming library.</strong></p>
  <p>Browse the videos you already have, in your browser or on your own server.<br />Free and open source. No uploads to Virelo.</p>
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
    <a href="https://virelo.dev/setup"><img src="docs/images/readme/self-host.svg" alt="Set up your own Virelo server" width="158" height="46" /></a>
  </p>
  <p><a href="https://virelo.dev/">Website</a> &nbsp;·&nbsp; <a href="https://virelo.dev/blog">What's new</a> &nbsp;·&nbsp; <a href="https://github.com/VireloHQ/Virelo/issues">Feedback</a></p>
  <p><strong>English</strong> · <a href="docs/readme/ja.md">日本語</a> · <a href="docs/readme/zh-CN.md">简体中文</a> · <a href="docs/readme/ko.md">한국어</a> · <a href="docs/readme/ru.md">Русский</a></p>
</div>

<a href="https://app.virelo.dev/"><img src="docs/images/readme/library.webp" alt="Virelo self-hosted library with movie artwork and a Continue Watching row" width="1440" /></a>

<p align="center">Self-hosted demo library. Videos are not included. <a href="docs/images/readme/README.md">Media credits</a></p>

## Two ways to start

| | Browser app | Self-hosted server |
| --- | --- | --- |
| Video files | Folders on this device | Folders on your server |
| Where you watch | This device, or invited viewers over WebRTC | Devices on your trusted network |
| Accounts | Optional for hosting, unnecessary for local viewing | Administrator and user accounts |
| Movie / TV artwork | Locally generated thumbnails | Optional online title and artwork matching |

### In your browser

No installation or account required.

1. Open **[app.virelo.dev](https://app.virelo.dev/)**.
2. Choose your video folder and grant read access.
3. Browse, play, and build your first playlist.

Your folders are private by default. For temporary read-only access from another device, see [WebRTC hosting](apps/web/README.md#webrtc-hosting). Folder access and supported formats depend on your browser. The public browser app uses local thumbnails. Online title and artwork matching requires a configured Web deployment.

### On your own server

You'll need Node.js 22.23.4+, 24.22.1+, or 26.12.1+ within one of those release lines. Open a terminal in your video folder and run:

```sh
npx virelo --here
```

Create the first administrator account from localhost on the server device. The server adds user accounts, shared libraries, access permissions and optional movie/TV metadata and artwork. Use it on your trusted network, not directly on the public internet.

Already have saved libraries? Run `npx virelo` without `--here`.

[Self-hosting guide](https://virelo.dev/setup) · [Server and CLI reference](apps/server/README.md) · [Browser player docs](apps/web/README.md)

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

Build either edition with `npm run build -w apps/web` or `npm run build -w apps/server`.

[Workspace structure](docs/workspace.md) · [Contributing](CONTRIBUTING.md) · [Release documentation](docs/releasing.md)

</details>

---

Virelo's player and server are [AGPL-3.0-only](LICENSE). Third-party code and artwork retain their own licenses; see the [screenshot credits](docs/images/readme/README.md). The [official website](https://virelo.dev/) is maintained separately. Browser and self-hosted editions have independent storage, permissions and release schedules.
