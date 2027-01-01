# Changelog

## 0.13.2

- Keep the server's player controls, queue and Shorts when playing videos with libmpv in Virelo Desktop 0.1.6.
- Give Settings its own row in the sidebar and align page headings across library views.
- Update the bundled static file dependencies.

## 0.13.1

- Videos start at 0:00 when you switch queue items by default. Enable **Resume videos when switching queue items** in Playback settings to use the saved position for Next, Previous, selecting a queue item and automatic progression.
- About uses the smooth Virelo icon.

Use `virelo update` with a managed server, or start the new version with the same data directory to retain accounts and libraries.

## 0.13.0

- Favorites sorts by when you saved each video. Removing and saving a video again moves it to the top in Newest. Your sort stays in place when you open a video and go back.
- In Library folders, show videos in the current folder or include subfolders. Search covers the folder path, shows the total number of matches, and keeps its results in the same order when you use **Play all**.
- Check for the next npm release with `virelo update --check`. Use `virelo update` to update a running, managed server without changing its data directory.
- Fix a brief flash of the thumbnail when starting a Short, and update the server and media dependencies.

Stop the previous server and start 0.13.0 with the same data directory to keep your accounts and libraries.

## 0.12.0

- Use **Play all** to start a playlist from its first video, with each video playing from the beginning. To pick up where you left off, use **Continue watching**.
- Shorts start from the beginning by default. Administrators can enable resuming from the saved position in **Settings → Shorts**.
- Search the library in **Add videos** without moving the playlist. The Add videos and account menus now have clearer anchors, and Favorites shows localized hints on hover and keyboard focus.
- Sharing uses the new Virelo ribbon icon with a rounded opening in the QR pattern. The QR remains available as a downloadable PNG. The new icon also appears in the app.
- Update production and build dependencies. The standalone npm release keeps its own lockfile and audits the actual package and its installed production dependencies.

Stop the previous server and start 0.12.0 with the same data directory to keep your accounts and libraries.

## 0.11.0

- Open a saved playlist in Shorts to swipe through its videos.
- Open the profile menu beside Settings to manage your account or sign out. Choose a face and background color or crop a custom picture. Administrators can set pictures when creating or editing accounts.
- With activity monitoring enabled, administrators can see active sessions and their IP addresses in **Settings → Activity**. Sign out one session to stop its streams and sign out all tabs sharing that login. Other logins stay active.
- Settings keeps the selected section in view and uses a single focus outline for controls.

Stop the previous server and start 0.11.0 with the same data directory to keep your accounts and libraries.

## 0.10.0

- Return to the folder you were browsing in Library after opening a video or visiting another screen. Folder history stays in the current tab; a reload starts fresh.
- Choose which libraries appear in **Settings → Shorts**. All libraries are included by default. Excluding one hides it from the feed and the Shorts shelf on Home, without changing the orientation setting or removing videos from Library.
- Manage approved stream origins in **Settings → Live TV** as a server administrator. The player explains when a source is blocked. An optional DNS retry for approved public sources is off by default. A channel that is actually playing takes precedence over its earlier check result.
- Right-click a Live TV channel to play or check it, or edit the name and link of a single-stream source.
- Keep the video moving between the full-size player and the miniplayer while playback continues. Fullscreen uses the browser's native transitions; its button changes icon when you enter or exit.
- Keep playback tools on one row while they fit. Use a neutral highlight and the **Now playing** label on the current queue row, without a play icon over its thumbnail.
- Update browser UI and build dependencies, and the bundled minimatch version.

Stop the old server and start 0.10.0 with the same data directory to keep your accounts and libraries.

## 0.9.1

- The player volume panel now matches the playback settings menu, closes on outside presses, and disappears with the controls.

- Use **Add videos** in an open playlist to search your library and add several videos without leaving the editor.
- **Analyze audio during scans** and **Watch local folders** save immediately. You can start a manual scan once the save finishes.
- Keep Library shortcuts for screens where the main navigation does not already reach Playlists or Live TV. Align the language selector with other Appearance settings and make **Reset to default** easier to spot.

Stop the old server and start 0.9.1 with the same data directory to keep your accounts and libraries.

## 0.9.0

- Choose which libraries use online title and artwork matching. Turning it off for a library removes its matches and artwork from the catalog without changing other libraries, source videos, generated thumbnails, or personal viewing data.
- In **Settings → Appearance → Header items**, reorder desktop navigation, hide items, or put them under **More**. Navigation icons are optional.
- Live TV tries to reconnect after a temporary stream failure. Changing video quality restores the playback position, play or pause state, and selected audio.
- When a newer build is available and an open tab cannot download a page, reload directly into the page you selected. Playback is not interrupted until you choose to reload.
- Center empty screens, reorganize library settings for narrow layouts, and give videos without online artwork a larger detail preview. Move the source and license links to **Settings → About**.
- Update dependencies, including the patched versions of glob and minimatch bundled in the npm package.

Stop the old server and start 0.9.0 with the same data directory to keep your accounts and libraries.

## 0.8.0

- Watch Live TV from your own M3U or M3U8 playlists, or add a single HTTPS HLS stream. The channel guide can check and remember source responses. Administrators approve stream sources on self-hosted servers; Virelo does not supply channels.
- Keep videos, Shorts and Live TV playing in a corner miniplayer while you browse. Queues keep advancing, and expanding the miniplayer restores playback to the full player.
- Choose a header or sidebar in desktop appearance settings. Pick which libraries appear on Home without removing them from Library or search.
- Let permitted self-hosted accounts download the original video file. Download permission is separate from playback permission.
- Guide new administrators to add a video folder first. When the server is PC-only, sharing explains how to enable access from another device before showing a QR code.
- Find and create playlists in a bounded, searchable picker. On desktop, it opens near the button or beside the context menu. The Live TV importer also opens near its button on desktop.
- Add illustrated empty states and keep Home Shorts thumbnails portrait even when landscape videos are included.
- Start the next queued video from the beginning when autoplay resume has never been configured. Preserve saved on/off choices and manual resume behavior.
- Bundle the patched `@fastify/static` dependency tree in the published server.

Stop the old server and start 0.8.0 with the same data directory to keep your accounts and libraries.

## 0.7.0

- Resume a queue or playlist from Continue watching, retaining the selected video, custom order and shuffle state.
- Add full-length hover previews with a seekable timeline and an icon-only top-right mute button. Previews start muted and remember an explicit sound preference; stale end positions no longer trap playback in a few frames.
- Apply the player's saved volume and volume leveling to hover previews, using validated scan measurements when available and live adjustment otherwise. Preview mute remains independent.
- Allow every user to disable video previews in Playback settings on this browser.
- Choose whether automatic queue advancement resumes saved watch positions or starts videos from the beginning.

## 0.6.1

- Share browser and self-hosted player development in one repository. The npm command, data directory, accounts and saved libraries are unchanged.
- Add Play all to series details, starting at the first episode in season and episode order. Match series names consistently across Unicode case variants without mixing libraries.
- Restart the current video with Previous after three seconds; press again near the start to select the preceding queue item. Single videos can restart too.
- Keep Movies and Series available in desktop navigation, add navigation icons and balance compact header spacing.
- Keep selected switch thumbs inside their tracks and prevent the playlist picker from being clipped by its dialog.

## 0.6.0

- Start from saved libraries without scanning the current directory. Use `--here` to include it or `--media <path>` to add another folder for the current run.
- Manage a self-hosted server from an interactive terminal: view live logs, change the port, scan folders, and close the console without stopping playback. Use `status`, `stop`, or `restart` from another terminal.
- Keep temporary libraries across managed restarts. Local Web Admin can save a bind address and port, then reconnect to the restarted server at a fixed port. For an automatic port, check the console or `npx virelo status` for the new address.
- Authenticate both ends of the local management connection without sending its shared key. Stop active streams during shutdown so a paused client cannot hold a restart open.
- Existing accounts and saved libraries are retained. Stop the previous server before updating. Use `--foreground` with a service manager; noninteractive and container starts still run in the foreground by default.

## 0.5.4 — 2026-11-05

- Reduce startup image transfers with responsive lossless splash assets and appropriately sized header and sign-in logos. Preserve the splash design, horizontal exit and timing, with PNG and offline-cache fallbacks.

- Make volume leveling attenuation-only, including cancellation of the compressor's automatic makeup gain. Preserve the 30ms lookahead, fast attenuation and stable recovery.
- Add optional scan-time, per-track loudness analysis. Reuse integrated LUFS and true-peak measurements for constant-gain playback without boosting quiet scenes or modifying source videos.

- Update application icons, sharing QR branding and install assets to the ribbon mark.

- Refine repeat controls with shared Phosphor icons, compact press feedback and neutral keyboard focus.
- Add a theme-aware gradient ring to the circular Original play/pause button and the appearance preview.

## 0.5.3 — 2026-11-02

- Use the same HLS engine for converted audio and video when Media Source Extensions are supported, avoiding native-HLS backward-seek failures. Keep native playback as a fallback.
- Search all accessible libraries and subfolders from either library layout. Clearing search restores the current folder, and Play all keeps the search result scope.
- Clear the search text and active filter when closing the header search or pressing Escape.

- Prevent volume leveling from making every sound tremble when voices and music overlap: hold recovery across short gaps, then bound increases to 3dB per second. Initial attenuation, 30ms audio lookahead and limiter timing are unchanged.
- Reset detector and recovery history together on source changes and seeks, avoiding stale gain when moving from a loud video to a quiet one. Add mixed-tone modulation and bidirectional video-switching regressions.

- Apply manual volume after leveling so gain detection cannot counteract the volume slider or leave a loud buffered tail after lowering it. Keep saved volume, mute and selected audio in sync before playback.
- Improve quiet-recording detection and bounded amplification to reduce differences between differently mastered videos. Preserve the 30ms lookahead, detector response and limiter timing.
- Test actual media output, rapid volume changes, quiet/loud recordings and playback-control state in Chromium, in addition to offline distortion and recovery checks.

## 0.5.2 — 2026-11-01

- Reduce bass distortion and gain flutter after loud sounds by covering the existing gain-hold window instead of sampling only its endpoints. Preserve the 30ms lookahead, detector response and limiter attack/release settings.
- Add browser audio regressions for harmonic distortion, bass-burst recovery, startup bursts, mute, manual volume and multiple sample rates in both editions.

## 0.5.1 — 2026-11-01

- Return explicit non-cacheable 404s for asset-directory requests, avoiding duplicate static fallback responses.
- Update folder monitoring to Chokidar 6, retaining the existing Node.js requirements and native Windows watcher.
- Update query, routing, state and build/test dependencies. Accounts, libraries and source video files are unchanged.

## 0.5.0 — 2026-11-01

### Highlights

- Personal named playlists, editable horizontal/vertical queues, drag sorting, shuffle and queue saving.
- Live volume leveling, faster quality/audio switching, expanded playback controls and unobtrusive Shorts controls.
- Explorer library navigation, path completion, resizable folders and display names that leave source paths untouched.
- Per-account appearance and five interface languages: English, Japanese, Simplified Chinese, Korean and Russian.
- Compact account administration, optional disclosed activity monitoring, private announcements and link/QR sharing.

### Upgrade notes

- Existing accounts, libraries, favorites and watch history are retained. Playlist and appearance settings belong to each account; volume leveling remains a device-local option and is unavailable on Safari/iOS WebKit.
- The supported Node.js versions remain 22.23.4+, 24.22.1+ and 26.12.1+ within those release lines. Source video files are never modified by this upgrade.

### Changes

- Bundle the patched static-file dependency tree so fresh production installations retain the glob and minimatch security fixes, not just development checkouts.
- Separate watch-page video actions from queue management so controls remain aligned at desktop and mobile widths.

- Compact Explorer folders and add a resizable, keyboard-accessible sidebar. Use the first available video as playlist artwork, align creation controls, tighten playlist headings, and join dropdown panels without corner gaps.

- Move library layout selection to Appearance settings and keep folder renaming in context menus, with press feedback and long-press access on touch screens.

- Add an optional Explorer library layout with a folder sidebar, address completion, navigation history and paginated video grids.

- Rename library and subfolder display names without changing source paths, and extend vertical queue highlights across the complete video row.

- Group playlist videos in a compact bordered list with explicit add/reset controls, clearer row actions, and responsive spacing.

- Refresh artwork after library scans, retain folder changes detected during a scan, and dismiss playlist-save feedback without shifting action buttons.

- Add videos to existing or new playlists from media-card context menus.

- Save personal appearance preferences automatically and keep administrator Save actions scoped to their own settings section.

- Keep Shorts action labels compact and aligned across languages; prevent the volume popup from closing and reopening on a trigger click.
- Harden public-host validation and local-only administration, cache/source filesystem boundaries, in-flight permission revocation, and concurrent playback-cache budgets. Preserve startup and direct playback when legacy library paths overlap the cache instead of pruning possible originals.
- Validate settings before persisting them and bound decoded metadata/artwork downloads. Recover malformed preferences, account-language isolation, cross-tab appearance changes and restricted browser messaging/storage.
- Retain HeroUI's accessible primitives while loading only used component styles. Move bundled fonts out of server runtime dependencies, retain their license and remove unused legacy transcode helpers/types.
- Run feature-branch CI through pull requests rather than duplicate push checks, with read-only workflow tokens; retain main/release-tag verification.
- Lock browser regression tooling alongside application dependencies so CI does not silently re-resolve the tested package tree.

- Stabilize browser regression fixtures for playback continuity and background media work; keep language selection and connection recovery usable in short windows.
- Pin media regression jobs to Ubuntu 24.04 and bound FFmpeg setup time while keeping the cross-platform build matrix on current runner images.

- Align the Audio menu toggle with other player controls and remove redundant implementation commentary from routine interface messages.

- Localize the web interface, including accounts, settings, playback, queues, notifications, sharing and recovery, into English, Japanese, Simplified Chinese, Korean and Russian. Add an account-owned language preference, browser detection, lazy catalogs and translation completeness checks.

- Center the checkmark inside accent-color swatches without changing their colors or 44px hit targets.

- Add Appearance settings with four original controller layouts and preset/custom accent colors. Store preferences per authenticated account, available to all users; keep account isolation, validation and deletion cleanup. Preserve playback state, mobile controls and keyboard access.

- Match the Activity settings heading to other sections and inset keyboard-focus outlines to the navigation row, avoiding detached or doubled borders.

- Present media-tool availability in a neutral settings group with aligned names and statuses; distinguish checks in progress and failed requests from missing tools.

- Tighten vertical Queue rows by removing stacked padding and reducing the row gap, preserving horizontal layout and action target sizes.

- Curve context-menu bubble tails at both the tip and the join, sharing the same shape with nested side settings while preserving placement and behavior.

- Narrow the desktop vertical Queue to 300–340px and pin it inside the viewport. Scroll only its video list, retain space beside the player and recommendations, and preserve horizontal/mobile layouts.

- Apply volume leveling before audible output with a 30ms native-audio lookahead and an audio-rate detector, including startup and seeks. Bind processing before playback effects, preserve manual volume and mute, and remove the delayed main-thread polling loop without modifying source files.

- Animate pointer-driven settings selection with a shared moving highlight and a short, position-stable panel fade; keep keyboard and reduced-motion navigation immediate. Add share/playlist action icons, align video action heights, and shorten nonessential helper copy.

- Restore the startup splash with a brief visible logo/wordmark hold before a 560ms leftward slide. Start timing only when the screen is visible, wait briefly for the logo without blocking startup indefinitely, and disable the slide for reduced motion.

- Match settings selection rails to the full highlighted row in Web and npm. Reuse the existing Admin card styling for announcement composition and sent history instead of introducing separate tinted surfaces.

- Rework received and sent announcements as neutral, divider-separated lists with dates beside titles, a small unread indicator, readable body/metadata contrast and quiet read/withdrawal controls. Remove tinted cards and nested composer framing. Preserve read-state isolation, publishing permissions and plain-text rendering; test mobile widths, long messages, bulk reads and withdrawal.

- Reserve a clear central area around share-QR logos, including their transparent parts, without a separate badge. Verify the empty margin and decoding in both the displayed and downloadable image.

- Brand share QR codes with a centered Virelo logo, rounded modules/finder corners, high error correction and a PNG export with the logo embedded. Verify decoding independently at native, 256px and 192px sizes, including LAN/IPv6/long addresses.
- Replace the header share icon with labelled video actions and a Sharing settings section. Enlarge header search, notifications and settings icons to 28px with 48px touch targets.

- Add local link/QR sharing without access tokens, public exposure or permission bypasses. Offer existing LAN listener addresses on the host PC and preserve QR generator notices.
- Add opt-in device-local live volume leveling to normal playback, Shorts and selected audio, with bounded gain, silence gating and manual volume/mute preservation. Keep sources untouched and distinguish live stereo estimates from full-file integrated LUFS normalization.
- Add administrator-originated in-app announcements for current enabled or selected users, private per-account inbox/read state, withdrawal, pagination, storage/rate limits and 90-day expiry. No developer feed, email, OS push or third-party notification service is used.

- Share bounded media-tool scheduling across video conversion, audio, probing, subtitles and scanning. Reserve an audio/remux slot, fairly rotate waiting accounts, cancel abandoned work promptly and return retry information on overload. Limit decoder/encoder threads and background work, and verify multi-user behavior with isolated synthetic-media regressions.
- Honor compatible-video copying only for verified independent H.264 boundaries without reordered frames; safely re-encode other cases. Include source identity, duration and copy mode in segment cache fingerprints, preserving original files.

- Reuse existing library registrations when a folder is selected through a symlink or Windows junction, as well as normalized path spellings. Preserve stored paths, library/media IDs, permissions and personal state; keep distinct same-named directories separate.

- Rebuild the npm Account Manager around a searchable, compact user table and Profile/Libraries/Permissions/Data/Activity tabs. Group server administration separately, add confirmed per-user database-only data clears and session revocation, and keep original videos untouched.
- Add optional, visibly disclosed live activity and retained operation/playback logs. Default monitoring to off; require the current notice acknowledgement, scope titles to administrator library access, offer 7/30/90-day retention with a 10,000-event limit, and support filtered log review and deletion. Keep passwords, session tokens, IP addresses and file paths out of activity events.

- Add npm-only External tools settings for custom CLI launchers, with explicit start/stop, bounded process output, optional fixed or domain-scoped generated HTTPS addresses, and exact active Host allowlisting. Restrict every command API to direct localhost administrators, keep public cookies Secure, preserve localhost-only administration, and never auto-start tools. Document arbitrary-executable risks and provider-policy responsibilities.

- Keep the first touch on a hidden normal-player overlay reveal-only, without pausing playback, and restart its idle timer. Clear the pending touch intent when a gesture is cancelled.

- Replace the stacked mobile player panel with centered playback controls, top-edge tools and a 44px bottom seek strip over a light edge gradient. Keep title details below the inline video, retain the fullscreen title, fit landscape playback above navigation, and leave repeat in Settings and shuffle in the Queue or fullscreen without duplicating them over the inline picture.

- Make the Library's Playlists entry a filled, bordered navigation button with a list icon, direction arrow and 44px touch target. Keep it visible and usable beside sorting controls on mobile, with keyboard focus and normal link behavior.

- Use the full detail-page text column for titles, with natural wrapping and matching loading placeholders. Keep compact queue drag previews aligned with the pointer in both layouts. Reveal header search beside a fixed toggle, preserve immediate keyboard operation, and replace purple playlist-field frames with a neutral keyboard-focus underline.

- Replace the normal player's toolbar with a translucent media-control panel, title and remaining-time display, circular play/pause, 10-second rewind and 30-second forward. Keep shuffle, previous, next and repeat in a stable order, synchronize queue controls, and expose volume and Picture in Picture outside the ellipsis Settings menu.
- Add device-local 0.25–2× playback speeds with pitch preservation and matching converted-audio rates. Animate pointer-driven Settings and submenu changes, separate options from header dividers, fade idle controls downward, and keep keyboard/reduced-motion operation immediate. Correct recovery-message text contrast in the Web app.

- Add persistent named playlists with creation, renaming, ordered playback, shuffle, queue saving, video additions, drag/keyboard sorting, removal, undo and confirmed deletion. Keep playlists private to each npm account or local to the Web browser, preserve unavailable references and reject conflicting edits without modifying source files.

- Reduce manual quality/audio switching delays with two-second demand segments, fingerprinted shared playback probes and immediate bounded HLS level changes. Switch only the audio when video conversion is already active, start audio at the current position, and preserve pause and selected tracks. Keep versioned caches and source files separate.

- Add editable horizontal and vertical playback queues, including a desktop side panel, touch/keyboard drag sorting, shuffle, repeat toggling, play-next, queue-only removal, undo and reset. Save layout preferences on each device and keep current playback stable during edits and refreshes. Remove competing scroll snapping and load queues beyond 500 videos.

- Complete confirmation-dialog exits through the overlay lifecycle, including interrupted transitions. Read motion durations in milliseconds or seconds so production CSS minification preserves startup timing.

- Consolidate normal-player quality, audio, subtitles, picture adjustments and repeat into Settings. Keep the mobile transport together, remove the redundant Back button and matching loading gap, and label Shorts audio/subtitle controls.

- Unify app motion with 160–250ms feedback, restrained fades and small surface scales. Keep page text and search layout stationary, use reversible dialog/dropdown transitions, and preserve immediate keyboard operation and reduced-motion preferences.

- Keep Shorts controls unobtrusive: remove icon discs and the back overlay while preserving accessible touch targets. Share the normal player's quality, audio and subtitle pipeline with Shorts, including account conversion permissions, selected tracks and Original Quality.

## 0.4.0 — 2026-10-24

### Upgrade notes

- Use stable Node.js 22.23.4+, 24.22.1+ or 26.12.1+ within those release lines. Earlier releases are rejected before data initialization or server startup; these minimums include the October 2026 security fixes, including CVE-2026-111497.
- All server access now requires a local account. After upgrading, open Virelo directly on the server PC using localhost to create the first administrator. That account inherits existing favorites and watch history; media files are unchanged. Existing API clients must sign in and include `X-Virelo-Request: 1` for state-changing requests.
- Startup folders are temporary unless explicitly saved in Libraries. Older indexed folders and personal state remain in the database and can be restored from Previously used folders.
- The project is now AGPL-3.0-only; see LICENSE for the terms and preserved permissions for older MIT releases.

### Changes

- Update both transitive fast-uri release lines to patched versions (3.1.9 and 4.2.3), addressing URI scheme spoofing, relative-reference normalization and host canonicalization advisories.
- Verify the packed release in CI with a fresh production-only installation, dependency audit, CLI and HTTP startup checks, and first-administrator setup in isolated temporary storage.

- Enforce the supported Node.js security baseline in package metadata and at runtime, including direct server creation. Keep help/version available on unsupported runtimes, add rejection-before-data tests, and test the latest patches of Node 22, 24 and 26 in cross-platform CI. Bound test-file concurrency to keep parallel server/media checks reliable.

- Keep cold startup responsive during folder discovery: bound traversal, skip dependency trees, use native recursive Windows monitoring without a startup crawl and distinguish TS recordings from TypeScript. Show a static loading screen independently of pending scripts/styles, recover failed startup CSS and finish active scans before shutdown.
- Harden rescan recovery for changed sources, invalid/truncated images, very short clips, failed generation retries and accurate completed/skipped counts. Bound media-tool processes and keep failed technical probes retryable.
- Remove recursive legacy-cache deletion from scanning. Extract subtitles atomically with shared jobs and source-specific cache keys; reject generated-path links and encode provider IDs within the artwork directory.
- Keep historical Windows IDs consistent for metadata, technical details, favorite UI state and Shorts deep links. Preserve the active Shorts feed during scan refresh, count artwork download failures and cache standalone startup recovery for offline use.
- Add media/browser regression CI alongside the cross-platform checks, using FFmpeg and pinned Playwright with synthetic data.
- Distinguish initial thumbnail generation from missing-thumbnail restoration in scan progress and completion counts.
- Repair thumbnails for every historical Windows case-variant media record, retaining IDs, favorites and watch history. Show each file only once in libraries, Home, favorites and Shorts, and prevent new case-variant duplicates.
- Recognize new web build files without a server restart. Show a recovery screen when startup scripts cannot load, and make navigation error explanations and details readable.
- Normalize library-section spacing and description widths, separating scan help and results from previously used folders while retaining mobile layout and disclosure controls.
- Left-align desktop Settings with the app gutter, widen navigation descriptions and let section descriptions use more horizontal space while preserving mobile section navigation.
- Make rescans restore missing or empty thumbnails and missing downloaded artwork even for unchanged videos, retry missing technical details, report repair counts and refresh library images after completion. Preserve original files and personal viewing data.
- Add administrator-only Data management with storage usage and confirmed cleanup of unused playback cache. Preserve source videos, active playback, extracted subtitles and personal/catalog data; refuse cleanup across media-library overlaps and filesystem links.
- Accept short passwords and PINs without complexity rules; preserve hashing, sign-in rate limits and optional localhost-only administration.
- Separate temporary startup folders from saved libraries. Keep UI-added libraries across startup folders, allow saving temporary/previous folders, and show only the active catalog in Account Manager.
- Preserve indexed media and personal state when deactivating a library; merge Windows path aliases without changing media IDs or grants, and avoid pruning during incomplete/offline scans.
- Group Account Manager into user selection, profile, role/status, library access, actions and network settings with visible section boundaries.
- Add Play all to Favorites in both players, including unloaded pages. Default new quality preferences to Original Quality while retaining explicit selections.
- Replace obsolete development run reports with current contribution and library-storage documentation.

- Require local accounts in the npm server. Add localhost-only first-administrator setup, sign-in/out, Account Manager, per-user library and action permissions, profile/password changes, administrator promotion, disabling/deletion, optional localhost-only administrator access and local CLI recovery. Isolate favorites and watch history, migrate legacy personal data to the first administrator, revoke sessions on account changes, and protect media, cached playback and artwork at the server boundary. Web-only Virelo is unchanged.

- Add a visible eight-ray spark burst when saving a favorite from Shorts, the video player or title details. Keep playback and button layout stable, cancel interrupted effects, and use a gentle fade for reduced motion.

- Open context menus beside the pointer, with edge-aware left/right placement and side-facing bubble tails. Open Video settings beside its context-menu row as a nested panel, preserving the parent menu and keyboard/focus behavior.

- Add a dedicated Video settings bubble with aspect-preserving fit/fill, 90° rotation and brightness, contrast and saturation sliders. Apply changes without reloading playback or modifying files, reset them for each video, and keep subtitles and controls unaffected. Native Picture in Picture retains the original view.

- Use frosted, rounded speech-bubble menus for playback quality, audio and subtitles, anchored to their toolbar buttons with a short entrance transition. Preserve standard background blur in production CSS, improve text contrast and provide an opaque fallback. Keep keyboard opening instant and respect reduced motion.

- Remember audio and subtitle choices across videos and reloads. Restore compatible track configurations without relying on container stream IDs; fall back to each video's defaults for changed, ambiguous or unsupported tracks without overwriting preferences.

- License the current project and new contributions under AGPL-3.0-only, permit commercial use under its terms, and add in-app source/license links. Preserve previously granted MIT permissions and third-party notices.

## 0.3.1 — 2026-10-09

- Match route and data-loading skeletons to the real Home, library, player, detail, settings and Shorts layouts, with restrained surfaces and reduced-motion support.

- Unify app, splash, favicon, social preview and PWA icons with the transparent Virelo logo; refresh asset references to avoid stale cached branding.

- Replace whole-film, all-rendition conversion with on-demand six-second video/audio segments. Preserve full-duration seeking and manual quality ceilings without encoding the skipped prefix or unrequested resolutions.
- Limit the shared playback cache to 512 MiB by default, prune legacy caches and least-recently-used files, protect active responses, limit encoders to two and cancel abandoned requests.

- Group player viewing controls, theme scrollbars, and add keyboard-accessible video context menus that work in fullscreen.
- Add explicit repeat-off, repeat-video and repeat-queue modes, retaining the choice between queued videos and supporting single-item queues.
- Replace framed queue cards with a compact filmstrip; scroll its rail with arrows, wheel, touch and keyboard without changing playback. Keep captions above wrapping controls on narrow screens.

## 0.3.0 — 2026-10-06

- Integrate Home categories into desktop navigation, restore compact featured-title dots and automatic rotation with hover/focus, hidden-tab, visibility and reduced-motion safeguards.

- Start Shorts card playback with the selected video, preserving randomized discovery afterwards and stable pagination; opening Shorts navigation still starts a fresh random feed.

- Improve media-row scrolling in both apps by cancelling wheel easing on button, keyboard and touch takeover, reversing immediately, and retaining native mobile swipes.

- Avoid repeating Recently added titles in the Home Movies shelf; show older library titles or omit the redundant row in small libraries.

- Preserve playback intent across browser-tab suspension; keep separate soundtracks running, catch video up on return, respect explicit/media-key pauses, and recover active Shorts without restarting inactive clips.

- Split player quality, audio and subtitles into independent toolbar controls with single-purpose, viewport-safe menus, keyboard navigation and fullscreen support.

- Persist manual quality ceilings across videos and reloads in both apps; preserve lower-source playback, stop rather than increase quality on conversion failures, and keep HLS initial loads and portrait streams within the saved limit.

- Enrich Home with next episodes, unwatched discoveries, short movies and metadata-driven genre shelves; group series, filter Movies/Series and browse featured titles without automatic rotation.
- Resolve only displayed Home thumbnails in the browser-only app and add responsive, keyboard and shelf-curation regression coverage.
- Remove persistent Shorts play/pause controls, move sound above Like, shuffle each Shorts visit and preserve clip alignment on rotation.
- Respect pause/play intent during quality and audio preparation, cancel stale source restores, and keep preparation overlays off paused playback.
- Add a settings-level bulk metadata reset across all libraries, preserving files, thumbnails, favorites and watch progress without automatic rematching.
- Replace browser confirmation dialogs with Virelo-styled accessible modals, including cancellation, pending protection and inline error/retry.
- Contain field focus, flatten native seek tracks, and fix context-menu event propagation and keyboard focus.
- Keep queue selection stable on refresh and add repeatable browser/FFmpeg regression audits.

- Start playable videos directly on LAN connections instead of waiting for Auto quality renditions; prepare adaptive HLS only after sustained buffering.
- Keep preparation indicators off already-playing video and retain the session's bandwidth estimate between adaptive videos.
- Start compatible HLS from completed segments while conversion continues, copying H.264 video when only audio needs conversion.
- Preserve playback positions during progressive HLS handoffs and keep interrupted caches and failed conversion jobs from being mistaken for ready playback.

## 0.2.1 — 2026-08-22

- Fixed first-play audio fallback starting before FFmpeg had finished writing the converted HLS playlist.
- Stabilized converted audio playback by retrying audio start and resynchronizing it with the video clock.

## 0.2.0 — 2026-08-22

- Added selectable audio tracks and embedded text subtitles to the video player.
- Added progressive, audio-only AAC/HLS fallback for AC-3 and other browser-incompatible codecs without re-encoding compatible video.
- Added cached adaptive HLS playback with Auto bandwidth selection and manual quality controls based on each video's source resolution.
- Fixed playback duration and saved progress while switching adaptive quality levels.
- Made localhost playback direct-play the original file without preparing adaptive variants; LAN playback still defaults to Auto.
- Remembered the selected quality between videos and capped it at each video's source resolution instead of upscaling.
- Made overflowing library and folder chips scroll horizontally with a mouse wheel while preserving native trackpad and touch scrolling.
- Smoothed mouse-wheel movement across overflowing library and folder chip rows.
- Stabilized audio track switching by preserving the video clock, waiting for audio metadata before seeking, and resuming the audio clock after buffering.
- Restored playback positions after HLS source switches without reapplying the item's old saved progress.
- Kept hover previews at the card's original size and removed redundant preview playback controls.

## 0.1.2 — 2026-08-15

- Added setup-free movie and series metadata matching with automatic poster, backdrop, and episode artwork downloads.
- Kept user-provided TMDB keys as an optional compatibility path for localized metadata.
- Added a visible Play All queue with previous, next, automatic advance, and folder-loop behavior.
- Added a current-video loop control and made normal playback start automatically.
- Improved Termux folder watching by ignoring hidden directories and using polling where required.

## 0.1.1 — 2026-08-14

- Improved responsive headers, typography, settings controls and mobile playback navigation.
- Fixed player controls auto-hiding on desktop, phones and tablets.
- Fixed fullscreen playback on iPad.
- Added a dedicated not-found page and normalized dark-theme control states.
- Removed the in-app PWA install prompt.
- Use fixed port `41777` by default for a stable PWA origin, with `--port 0` and `--random-port` available when a conflict occurs.

## 0.1.0 — 2026-08-08

- Initial Virelo release.
- One-command `npx` startup with localhost-only default binding.
- Local library scanning, change watching, SQLite catalog and watch progress.
- Streaming-style responsive React UI built with HeroUI v3 and Phosphor Icons.
- HTTP Range direct play and local FFmpeg HLS fallback.
- Local thumbnail generation and movie/series filename parsing.
- Explicit opt-in TMDB metadata enrichment and separate artwork permission.
- Host/origin validation and restrictive browser security headers.
