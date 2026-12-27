<div align="center">
  <img src="https://raw.githubusercontent.com/VireloHQ/Virelo/main/apps/web/web/public/virelo-icon-512.png" alt="Virelo" width="128" />
  <h1>Virelo Web</h1>
  <p>Turn a local video folder into a private streaming-style library, entirely in your browser.</p>
</div>

## What it does

Virelo Web runs at [app.virelo.dev](https://app.virelo.dev). Choose a folder and the app builds a local library with thumbnails, search, favorites, watch progress, queues, and Shorts. The product website is [virelo.dev](https://virelo.dev).

### Backups and browser migration

In **Settings → Export / Import**, export either settings only or your library and settings. Library backups include folder registrations, favorites, watch progress, metadata, and playlists, but not video files, artwork, or folder access permissions. Backups contain private library information; store and share them accordingly.

Importing settings updates preferences without replacing your library. Importing a library requires an empty browser library to prevent overwriting existing data. Reconnect each folder in Settings after importing; the original video files are never changed.

Users arriving at `virelo.riyo.me/app` with saved data can export it before opening the new app. The old library remains available from that migration screen; a redirect alone cannot move browser storage to another origin.

This repository contains the standalone player. The official marketing website and setup pages are maintained separately and are not part of this open-source distribution. Building or self-hosting the player does not require private website source or credentials.

Video files are read through browser file APIs. Local playback sends no media off the device.

### WebRTC hosting

1. Add or reconnect your video folders. Open the user icon beside Settings or turn on **Settings → Sharing → Host your library**. Set a unique password of at least 12 characters for `admin`. This does not start sharing. Local playback is still account-free.
2. In **Settings → Libraries**, turn on **Sharing** for the folders to publish. This switch is independent of **Show on Home** and **Online metadata**. New folders are private by default.
3. In **Settings → Admin → Account Manager**, choose **Add user**. Enter credentials under **Profile** and grant access under **Libraries**. **All libraries, including future additions** covers only libraries you explicitly share. Without it, an empty selection grants no access. Give viewers their own credentials separately from the link.
4. Return to **Sharing** and choose **Start hosting**. **Share Virelo** shows a reusable URL, QR code and host code. On a second device open the same site and choose **Settings → Sharing → Connect to host** or use the profile button. Paste the host code or share link, then sign in. Connections open in the current tab. If this tab is hosting, switching hosts asks you to stop the current stream first. A code opens the library and a video link opens that video. Sharing an included video opens it after sign-in if the account has access. Other video buttons share the library link.
5. Keep the tab open and device awake. Choose **Stop hosting** to disconnect everyone. Closing or reloading stops hosting but keeps your Sharing selections in this browser. Select at least one connected library to enable **Auto Host** in Sharing. It is off by default. When enabled, the next administrator sign-in starts hosting only connected, selected libraries after terms acceptance. Reloading alone never starts hosting. If you replace a folder, select it again.
6. The next start in the same browser profile reuses the URL and QR. To retire it, choose **Regenerate code** in Sharing or Activity. This stops the broadcast and revokes saved logins while keeping accounts and permissions. Start hosting again to share the new link.

Before starting, review the browser and self-hosting options and accept the Web sharing terms. The browser remembers your choices. Turn the prompt back on from **Settings → Sharing → Hosting options**. Updated terms require a new acceptance even if the hosting options prompt is hidden.

The host can change **Libraries → Sharing** during a session. Connected viewers see only folders both shared and allowed for their account. Grid and Explorer preserve the relative subfolders containing those videos, including custom folder labels. Turning a folder off blocks new reads and removes it from the viewer catalog. Already received data cannot be recalled. A manual scan refreshes the published catalog. No restart or new link is needed.

Use **Report a shared library** on the invitation sign-in screen or in the viewer's sharing settings. Send the invitation, the time and a description of the issue. Include a public reference link if available. Keep passwords and files out of the report.

As in the self-hosted edition, **Account Manager** stays available during hosting. Adding a user leaves existing viewers connected. Saving, disabling or deleting a user signs out that user's devices, including saved logins. Other users stay connected. Only the hosting browser can administer accounts. Edit them in the publishing tab. Changes made in another tab stop the current publication to prevent stale permissions. The admin login through a shared link has read-only access to the permitted media. To recover a forgotten password, stop hosting and use **Reset hosting accounts**.

The profile menu opens account management, activity and sharing for a signed-in host. Signing out of the local administrator locks those controls in this tab. Use **Stop hosting** to disconnect viewers. Reloading the page requires a fresh administrator sign-in.

Choose a face and background color or crop an image under **Edit profile picture** when setting up the administrator, adding a user or editing a profile in Account Manager. Virelo accepts JPEG, PNG and WebP files up to 12 MB. Drag or use arrow keys to position the image and adjust the zoom. Save the account to keep the result.

Invitations open the standard Virelo interface after sign-in. Viewers can use their profile menu to open account settings or sign out. The viewer uses the same Home, Library, search, detail pages, player, playlists, favorites and Shorts as the local Web app. Favorites and playlists follow the account on this host. Admin uses the hosting browser’s existing favorites and playlists. Other accounts start with separate collections. Playlist edits preserve inaccessible items. Playlists containing only inaccessible videos are hidden. Continue watching, video positions, completion, saved queues, library visibility on Home, controller style and accent color follow the same account. The host browser stores these preferences. Older data saved only on viewing devices is not imported automatically.

**Settings → Shorts → Libraries in Shorts**, **Include landscape videos**, **Resume videos in Shorts**, queue advance and autoplay resume are administrator settings shared by all accounts. Shorts start from the beginning unless **Resume videos in Shorts** is enabled. A signed-in administrator can change these options for the host. Library access still limits which videos each viewer receives. Show on Home affects only the current account. The host controls file access and metadata matching. Matched titles and descriptions refresh for authorized viewers during hosting.

On the hosting tab, open **Settings → Activity** or choose **Online now** under **Sharing**. Each active login appears once with its username, IP address and connection start time. Multiple tabs and overlapping reconnects sharing that login count once. Saved logins and visitors at the sign-in screen do not count. **Sign out session** revokes that login, including all tabs sharing it. Other logins for the same account remain connected. The viewer can sign in again with valid credentials.

**Remember this device for 7 days** keeps the login across hosting restarts. Open **Connect to host** and choose a saved account to reconnect without entering its code. Each entry shows the account name and the last eight characters of the host code. Signing out or forgetting a login removes the entry from this device. Turn this off on shared devices. A remembered login uses a signing key held by the viewer’s browser. The host can revoke individual online and offline logins in **Settings → Activity**. When hosting is stopped, **Forget this login on this device** clears the local sign-in. Use **Settings → Account → Sign out** while connected. Reopen the saved URL or choose **Try again** after hosting resumes. Changing a password or deleting an account invalidates its saved sign-ins. Temporary signaling failures no longer tear down working video connections. The host retries with its original invitation and the viewer can restore the connection and retry outstanding reads automatically.

Existing hosting credentials and the invitation secret are encrypted locally on the next successful administrator sign-in. Existing viewer sessions upgrade on reconnection. Refresh both devices to use the new login protection. Expiration, revocation and key checks run on the two devices.

Direct WebRTC requires HTTPS or localhost and compatible networks. Restrictive NATs or firewalls can prevent connections. There is no TURN relay. Each viewer uses the host's upload bandwidth. A room supports up to eight viewer connections including pending sign-ins. Original playback uses a service worker and the viewing browser's native codecs. See [Privacy](PRIVACY.md) before sharing.

#### Live TV on another device

When both browsers support Live TV sync, signing in to an invitation as **admin** opens the hosting browser's Live TV sources. Add a stream, import an M3U playlist, edit a single stream or remove a source from either device. Changes are saved on the host. Only use the administrator login on trusted devices: channel URLs may contain access tokens. Library permissions, even access to all libraries, do not grant other viewers access to these sources.

The viewing device contacts providers directly, so playback and channel checks depend on its network and browser. Existing local playlists are not copied or merged. Open the local app outside the invitation to use them. Older hosts and non-admin sessions keep using device-local Live TV.

#### WebRTC playback quality

Use the player's **Quality** menu to choose **Auto**, 360p, 480p, 720p or **Original Quality**. Available lower resolutions depend on the source and browser support. The viewer saves this choice separately from local playback. Auto targets up to 480p for sources above 4 Mbps and starts at original quality for smaller bitrates. If playback stalls for three seconds, Auto can try a lower resolution.

The host browser converts short segments on demand using its CPU or GPU. Video travels directly between devices. Up to two viewers per host tab can use conversion at once. The host needs a compatible AVC encoder and decoder, and the viewer needs Media Source support. Auto falls back to the original file if conversion is unavailable. A manual lower-quality selection stays fixed. If it fails, choose **Original Quality**.

## Features

- Outside hosting, **Settings → Sharing** shares the app and video links work in the same browser profile. QR codes are generated locally and downloadable as PNG.
- Optional **Settings → Playback → Volume leveling**, also available in the player's Audio menu, attenuates loud audio without amplifying quiet recordings. It is off by default, saved on this device and shared by normal videos, Shorts and selected tracks. Manual volume/mute still apply and the 30ms lookahead is unchanged.
- **Settings → Libraries → Analyze audio during scans** optionally measures each audio track's integrated LUFS and true peak. It is off by default; long scans take longer. Cached measurements allow constant, non-positive gain targeting −18 LUFS with −3dB peak headroom, preserving each video's quiet/loud contrast. Unanalyzed tracks use live stereo estimates. Source files are never changed or uploaded; browser audio processing support is required.
  Browser analysis currently supports files smaller than 2 GB, up to 64 audio tracks, 8 channels and 192 kHz. Larger or unsupported recordings keep live leveling; the self-hosted server can analyze larger files with native FFmpeg.
- Folder selection with the File System Access API and a compatible folder-input fallback.
- Local indexing, thumbnails, favorites, settings, and progress stored in IndexedDB.
- Named playlists stored in the same browser, with ordered playback, shuffle, queue saving, drag/keyboard sorting and confirmed deletion. Removing a playlist never changes source files, favorites or watch history.
- Direct playback from temporary `blob:` URLs, with pitch-preserving 0.25–2× speed and synchronized converted audio.
- Video settings: fit or crop to fill, rotate in 90° steps, and adjust brightness, contrast and saturation without modifying files or changing quality. Adjustments reset for each video and do not apply to native Picture in Picture.
- Selectable embedded audio and text subtitle tracks for Matroska videos.
- Audio and subtitle preferences, including subtitle Off, retained across videos and reloads. Compatible track configurations restore the choice; changed, ambiguous or unsupported tracks use the video's defaults without overwriting preferences.
- Local AC-3/E-AC-3 to AAC audio conversion when the browser cannot decode the selected track.
- Local AVI playback and thumbnails, including Xvid/DivX, with on-demand AVC/AAC conversion, selectable audio, quality changes and seeking. Original video files are never rewritten.
- Responsive Home, Library, Favorites, Details, Player, and Shorts views.
- In **Settings → App**, install Virelo as a web app or follow your browser's install instructions. **Check for updates** leaves the current tab running; choose **Reload to update** when you're ready to stop playback and switch to the new version.
- No account required for local playback. No analytics, advertising or uploads to Virelo.

### Online metadata

Online title and artwork matching is not configured on [app.virelo.dev](https://app.virelo.dev/). Local search, thumbnails, and playback do not require it.

On a [deployment with TMDB configured](#cloudflare-workers-static-assets), turn on **Online metadata** in **Settings → Libraries** for the folders you want to match. Review the notice before enabling each library. Virelo uses titles derived from filenames to match movies and series on TMDB without uploading video or folder paths. Matches start from the existing index and run again for eligible files after a scan. The local scan and playback do not wait for TMDB. If several results fit, the local listing stays unchanged.

The library row shows how many titles have been checked in the current lookup. Episodes that share a series lookup count once. If the service asks Virelo to slow down, the row keeps its progress and shows when the automatic retry is due.

Matched titles, years, descriptions and posters are stored only in this browser and can be read offline. Turn the setting off to stop lookups and remove matches from that library, leaving files, thumbnails, favorites and watch progress intact. Results expire after 90 days and are not included in browser backups. Re-selecting a physical folder without a saved handle requires new consent.

## Appearance

Open **Settings → Appearance** to choose Virelo, Streamline, Theater or Centerstage controller layouts and an accent color. Custom colors are adjusted for readable controls. The hosting browser stores the administrator’s appearance. Each viewer account has its own controller style and accent color. Controller layouts apply to normal videos. Shorts keep their vertical controls. No video files are changed.

## Browser behavior

Live volume leveling is disabled on Safari/iOS WebKit to avoid native-HLS
audio-routing problems. Original playback remains available. The implementation
does not claim full-file EBU R128 or true-peak mastering conformance.

The player, library and settings support English, Japanese, Simplified Chinese, Korean and Russian. They initially follow the browser's preferred supported language, with English as the fallback. Change language in **Settings → Appearance → Language**. The choice is shared across player tabs on the same origin; if browser storage is blocked, it remains available in the current tab. Translations are bundled with Virelo. User filenames, titles and playlist names are not translated. See [Localization](https://github.com/VireloHQ/Virelo/blob/main/docs/LOCALIZATION.md) to add a language.

Folder access requires a secure context, so production must use HTTPS. Browsers that can persist directory handles can reconnect the same folder after permission is granted. The fallback keeps selected files available for the current session. If access is lost after reloading, choose **Reconnect folder** in the player and select the original folder to return to the same video.

Selecting an already registered folder with direct folder access refreshes the
existing library instead of creating a duplicate, preserving its ID and personal
state. Different folders with the same name remain separate. The folder-input
fallback cannot expose a unique directory identity, so same-name selections must
use **Reconnect** rather than Add folder; ambiguous selections are never merged.
Previously created duplicate entries are not automatically deleted.

Playback support still depends on the video formats and codecs supported by the browser. For Matroska files, Virelo Web can convert selected AC-3/E-AC-3 audio to AAC and extract SRT/SSA/ASS subtitles entirely on the device. Where browser encoders are available, lower video qualities are prepared incrementally from the current position. No media is uploaded and original files stay unchanged.

AVI playback loads a self-hosted FFmpeg WebAssembly decoder only when needed
(approximately 10 MB compressed on first use). Input files are mounted read-only;
only four-second playback segments are generated, and paused playback does not
convert the rest of the file. Seeking starts a new window at the requested time.
"Original" retains the source resolution but requires AVC/AAC conversion for
browser compatibility. Browsers must support MediaSource with AVC/AAC. AVI files
must be smaller than 2 GB; unusually high resolutions, damaged files and unsupported
codecs can still fail. Embedded AVI subtitles are not currently extracted. On
slower devices or for larger AVI files, use the [local Virelo server](https://github.com/VireloHQ/Virelo).
Native MP4/WebM playback does not load this decoder. See the
[FFmpeg notice and corresponding-source links](LICENSES/FFmpeg-NOTICE.txt).

Legacy codecs inside MKV, including WMV video/WMA audio and MPEG-4 Part 2
(DivX), use the same on-demand browser conversion when the normal decoder cannot
handle them. The player converts short sections to AVC/AAC while preserving the
original file and selectable text subtitles. Software conversion can delay
playback startup or seeking; its 2 GB input limit does not apply to native playback.

During a library scan, header-only compatibility checks display a dismissible,
non-blocking warning for videos requiring this fallback. The scan still adds the
videos without confirmation, media uploads or full-video conversion. Results are
cached for unchanged files; a new scan can show the warning again. After the
scan and any optional audio analysis, Virelo tries to save one thumbnail per
legacy video in the background, without waiting for first playback. Saved
thumbnails are reused on later scans.
This reads only enough to extract a still image, not a converted video or hover
preview. Opening the player stops the remaining thumbnail jobs for that scan;
scan again to retry missing thumbnails. Unavailable images keep their placeholders.

Open **Playlists** from Library or desktop navigation. Add videos from their
details or save a playback queue, then use **Save changes** to keep order/name
edits. Browser playlists are not cloud-synced; clearing this site's browser data
also removes them. Missing library references are retained and skipped during
playback. Concurrent edits cannot silently overwrite each other.

**Continue watching** can resume a queue or playlist, preserving its selected
video, custom order, removed entries and shuffle state. The 12 most recent queues
(up to 10,000 videos each) stay in this browser's storage. Unavailable videos are
skipped and completed queues disappear. Queue sessions are not included in
library backups; playlists and individual watch positions still are.

Card previews are on by default. Disable **Settings → Playback → Video previews**
to stop active previews and prevent preview videos from loading, including on
keyboard focus. This browser-local choice syncs across tabs and is included in
settings backups; it does not change the separate preview mute preference.

Card previews start muted. Use the speaker button at the top right to enable
sound; the browser remembers that choice, including in settings backups. If
audible autoplay is blocked, click the speaker button again. Leaving the card or
hiding the page stops its preview.

The preview timeline covers the full video. Click or drag it, or focus it and
use the arrow, Home and End keys to seek without opening the full player.
After reaching the end, the preview restarts from the beginning, not a short
section around a saved watch position.

**Settings → Playback → Resume videos when switching queue items** controls playback when switching items in a queue. By default, the next
video starts at 0:00 whether you use Next, Previous, choose a queue item or
let playback advance automatically. Turn it on to resume each video's saved
position. Opening a video directly or using **Continue watching** still
restores its saved position.

A saved playlist's **Play all** starts a fresh run: every video starts from
the beginning, even when queue resume is enabled. You can still
resume that run later through **Continue watching**.

## Development

Use stable Node.js 22.23.4+, 24.22.1+ or 26.12.1+ within those release lines.
These minimums match the CLI and include the
[October 2026 security fixes](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases).
The deployed web player itself does not require Node.js on the viewer's device.

```bash
npm ci
npm run dev:web
```

Run the complete local check with:

```bash
npm run check -w apps/web
```

With FFmpeg and Playwright available, run `npm run build -w apps/web` followed by
`node apps/web/scripts/audit-avi.mjs` to verify AVI playback, thumbnails, audio selection,
seeking and source-file integrity against the built app.

For WebRTC, start the built app with Wrangler locally on port 8873 and run
`node apps/web/scripts/audit-peer-quality.mjs` with FFmpeg and an AVC-capable
Chromium (set `VIRELO_TEST_CHROMIUM` to its executable). This checks nested folders,
transfer size, playback, seeking, quality changes and live unsharing. Repeat with
`VIRELO_TEST_ORIGINAL=1` for Explorer and a host without video encoding.
On the same local build, `node apps/web/scripts/audit-peer-live-tv.mjs` checks administrator sync, viewer isolation, HLS playback and multi-part playlist imports using mock providers.

For physical PC and Android playback, see the [WebRTC performance benchmark](docs/webrtc-performance.md) (Japanese instructions). It records transfer size, first-frame latency, stalls and host browser CPU.

## Build and deploy

```bash
npm run build -w apps/web
```

The build output is `apps/web/dist`. No server process or database is required.

### Cloudflare Workers Static Assets

Connect the existing `virelo-web` Worker to `VireloHQ/Virelo` with Workers Builds:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | Repository root |
| Build command | `npm run build -w apps/web` |
| Deploy command | `npm run deploy:web` |
| Preview command | `npm run preview:web` |
| Build watch paths | `apps/web/*`, `packages/*`, `package.json`, `package-lock.json`, `.node-version`, `tsconfig.base.json` |
| Node.js | `22.23.4`, pinned by `.node-version` |

Install dependencies from the repository root and include development dependencies. Preserve the existing Worker and both custom domains. See [Workers Builds monorepos](https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/#monorepos) and [build watch paths](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/).

The Worker handles `/api/metadata/*` and WebSocket signaling at `/api/rtc/*`. Hosting requires the `ROOMS` Durable Object binding, the initial `SignalingRoom` migration and `ROOM_LIMIT` from `wrangler.jsonc`. Preview environments use separate bindings. No video storage, signaling database writes or TURN credentials are needed. A static-only mirror can still play local files.

### Pausing sharing or blocking an invitation

The deployed Worker accepts optional runtime secrets for its signaling endpoint.

- Set `VIRELO_WEBRTC_PAUSED` to `1` to refuse new and reconnecting WebRTC signaling connections. Remove it or set it to `0` to resume.
- For a status list shared by all of the Worker's custom domains, set `VIRELO_WEBRTC_BLOCKED_ROOMS` to invitation IDs separated by commas or whitespace. Use the 32 hexadecimal characters immediately after `#share=`, without a video ID.
- For a single reported invitation, set `VIRELO_WEBRTC_MODERATION_TOKEN` to a randomly generated 32-byte lowercase hex secret. Set it in the Worker dashboard and in the operator's shell. Run `node apps/web/scripts/moderate-webrtc.mjs block <invitation>` from the repository root after reviewing the report. Use `unblock` to lift the stored restriction. Pass the full link when its domain differs from app.virelo.dev. The command only connects to the official domains and takes no viewer credentials.

Keep the token and active invitation IDs out of public Git and logs. The operator command saves only a block flag for the reported room and tells connected browsers to stop. The current host player closes its streams upon receiving the notice and requires a recent signaling acknowledgment to keep sending media. A brief interruption can recover. Without acknowledgment, the active host player stops serving after about two minutes. Older or modified clients can continue an already established peer connection. Previously transferred data stays on the receiving device. Revoke the reported invitation as needed. A block applies to an invitation, and a different invitation has a different ID.

To exercise the full flow locally, run `npm run build -w apps/web` then `npx wrangler dev --local --config apps/web/wrangler.jsonc --port 8873` at the repository root. In another terminal run `node apps/web/scripts/audit-hosting.mjs` with FFmpeg and Playwright Chromium available. The audit uses isolated profiles and generated video.

To enable metadata search for a deployment, configure the TMDB **API Read Access Token** as the runtime secret `TMDB_READ_TOKEN`. Keep test credentials on the specific Preview. Do not add this token to client code or Git. Search fails closed without its secret and rate-limit bindings. Per-client and per-location limits protect the shared token, but Cloudflare's counters are not a strict global cap.

TMDB attribution appears under **Settings → Privacy → Credits**. The unmodified logo in `web/public/brands/tmdb.svg` comes from [TMDB's official attribution page](https://www.themoviedb.org/about/logos-attribution) and is not covered by the app's AGPL.

Production uses only the custom domains. Keep `workers_dev` disabled and
`preview_urls` enabled so Wrangler preserves the branch preview URLs.

For the repository cutover, record the active Worker version and Git build
settings. Verify the candidate with `npm run preview:web -- --name monorepo`
and `npm run verify:web -- <preview-url>` before reconnecting Builds. After
reconnecting, confirm that the deployed version came from the new repository's
`main` commit and verify the live app and legacy-domain data flow. If the
production verification fails, [roll back to the previous Worker version](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)
without moving the custom domains.

Vite copies `_headers`, `_redirects`, and `404.html` from `web/public` to `dist`. Only application routes receive the SPA shell; missing scripts and styles return a real 404. HTML, the manifest, and the service worker revalidate on each load, while hashed `/assets/` files use immutable caching. The CSP permits local `blob:` media/workers and WebAssembly audio codecs without allowing JavaScript `eval` or third-party connections.

To test these host rules locally (Vite preview does not apply them):

```bash
npm run build -w apps/web
npx wrangler dev --config apps/web/wrangler.jsonc
```

Verify `/`, `/settings`, `/library`, `/playlists`, and a direct `/watch/<id>` URL on `app.virelo.dev`. That hostname exposes the player without an `/app` prefix; local and other deployments keep the existing `/app` routes. Retaining the same HTTPS origin preserves browser library storage and settings; a preview or another hostname has separate browser storage. The official site's root and setup URLs are provided by a separate deployment. This repository keeps `vercel.json` for rollback compatibility; it is not used by Pages.

The browser shell sends a noindex directive. Search crawlers can read it on
legacy /app/ paths as well. The player publishes no sitemap. Keep training
crawler exclusions in web/public/robots.txt when updating search rules.

### Deployment verification

After a Git-triggered build succeeds, run `npm run verify:web` from the repository root (or pass
another production URL). This checks player routes, scripts, the full AGPL license,
PWA assets and missing-module handling. Marketing pages and their SEO checks run
in the separate website project. A successful push alone does not deploy
a site. When a repository is recreated, reconnect it in the hosting dashboard;
the same repository URL can refer to a different repository ID.

`node apps/web/scripts/verify-app-migration.mjs` additionally checks the live domain migration,
backups, language handoff, mobile settings and offline PWA in disposable Chromium
profiles. It never opens or modifies your normal browser profile.

### Recommended headers

```text
Cross-Origin-Opener-Policy: same-origin
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

## Privacy

See [PRIVACY.md](PRIVACY.md). Browser permission controls remain the source of truth: removing a library clears its Virelo index, while site settings can revoke the browser's underlying folder permission.

## Bundled media

See [ASSETS.md](ASSETS.md) for the provenance of the logo, sample artwork, screenshots and original Shorts recording, and instructions to recreate the demo without private files or third-party footage.

## License

Copyright (c) 2026 Virelo contributors.

The player is licensed under the [GNU Affero General Public License, version 3 only (AGPL-3.0-only)](LICENSE). Commercial use and sale are permitted under its terms. Distribution requires the corresponding source, and modified versions that users access over a network must offer those users the corresponding source at no charge. Private modifications used only by their author do not need to be published.

The separately maintained official website is not included in this player license. Previously granted MIT and AGPL permissions remain unchanged, including for website material in this repository's earlier history. The last combined public snapshot is `2b08b686d8216450b8855d123d9d90e04b80a287`. See [BRANDING.md](BRANDING.md) for the separate branding policy; it does not restrict lawful self-hosting or revoke existing copyright permissions.

Source and build instructions are available in [this repository](https://github.com/VireloHQ/Virelo). When distributing or hosting a modified build, provide the source and build instructions for that exact build and update the app's source link. Your video files and library data are not subject to this source-code requirement.

Permissions for any material previously received under MIT are unchanged. The legacy Virelo MIT notice is preserved in [LICENSES/LEGACY-MIT.txt](LICENSES/LEGACY-MIT.txt); it does not license new changes under MIT. Third-party dependencies and assets retain their own licenses and required notices.

The software is provided without warranty; see [LICENSE](LICENSE) for the full terms.
