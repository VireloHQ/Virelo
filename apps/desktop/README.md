# Virelo Desktop

Development preview for Windows, macOS and Linux. Open a file directly, drop one or more videos into the window, or use **Add folder** to build a private library. A server and account are optional for local playback.

## Switch modes

The desktop player opens with your private local library. **Local server → Start and connect** opens the bundled server. **Connect to server** opens another server or a WebRTC invitation. Each connection uses the server's own Virelo interface, including sign-in, artwork, playlists, navigation, and settings. Add folders to the server only when you want accounts with access to see them.

The shared Virelo splash appears at app startup and briefly when switching the active view. Returning to an open server restores its existing page after the transition.

- **Settings → Appearance** includes header and sidebar navigation, header customization, player styles and colors. Administrators can enable **Settings → Metadata** and control matching per folder under **Libraries**. Online matching sends title information to metadata providers.
- Use **On this device** in the server navigation or Settings to return to local files. The server window stays open in the background. Select its name in the desktop toolbar or in **Connect to server** to resume the same page. A valid login continues to work.
- Desktop keeps one server window at a time. **Disconnect** closes that window. Sign out in the server's account menu to end the login on a shared device. The server webview can retain site cookies and device sign-ins.
- The bundled full library uses libmpv for video playback. Back or Escape closes the video and restores the full view. Reaching the end follows the queue and repeat settings.
- Connected servers and WebRTC invitations need a version of the server UI or Virelo Web with desktop playback support. Older deployments keep their web playback. Live TV and hover previews still use their existing web players.

## Using the player

- **Picture in Picture** fills the floating window with video. Hover to show restore at the upper left, close at the upper right and play/pause at the bottom. Drag the picture to move it or drag the lower-right corner to resize at the video's aspect ratio.
- Navigating to the library during standard playback keeps the video in the in-app miniplayer. Hover or focus it for expand at the upper left, close at the upper right, pause in the middle and a seek bar along the bottom. Drag the picture or focus it and use the arrow keys to dock it in another corner. The dock uses native rendering when idle. While interacting with the small dock, it uses bounded frames from the same decoder, up to 480 × 270. Player menus and volume controls keep the surrounding native picture visible.
- The sidebar and queue can be collapsed independently. Use the sidebar icon or the queue icon to reopen them. Both preferences are remembered. Shorts uses the shared vertical feed, action rail and timeline. The system reduced motion preference controls transitions.
- The window bar contains the sidebar toggle and the playback **Back** button. Fullscreen overlays the playback controls on the picture. While playing, the controls and pointer disappear together after inactivity and return when the pointer moves.

- **Open file** plays a temporary selection immediately. **Add folder** remembers an explicit read grant and indexes supported videos in subfolders. Hidden folders and symbolic links are skipped. While Desktop is open, filesystem notifications update changed files in registered folders, including new videos in **Recently added**. Use **Scan now** to catch up after Desktop was closed or when a drive cannot deliver notifications. Removing a folder clears its catalog entries, history, favorites and playlist references. The source videos stay on disk.
- While a video is open, opening another file from the system file manager, **Open file** or drag and drop starts a separate player window. A selection of several files opens as one queue. Turn off **Settings → Playback → Open files in a new window during playback** to reuse the current player.
- For a local video, use **Open file location** in the library, player, Shorts or queue context menu to open its folder in the system file manager. The file manager selects the video when it supports file selection.
- **Home** shows recent additions, available Shorts and a resume shelf. Choose which folders appear in **Settings → Local folders** and **Settings → Shorts**. Browse a folder, search, switch between grid and list, save favorites, or create and rename playlists. Hover or focus a card for a muted preview.
- **Play all** opens the shared Virelo queue beside the picture. Drag to reorder, choose **Play next** from an item's menu, undo an edit, or save a library queue as a playlist. The layout button moves the queue below the picture. **Settings → Playback** controls layout, auto advance, loop, manual advance, resuming queue items and previews. Fullscreen hides the queue until you press Q.
- **Shorts** uses portrait and square videos whose dimensions have been read. Use **Settings → Shorts** to include landscape videos or choose which folders feed Shorts. **Play as Shorts** starts a selection from the library and skips hidden videos. Use the wheel, arrow buttons or Up and Down to change clips. Shorts repeat individually by default.
- **Library** uses the same library and folder rows as Web and npm. More videos load as you scroll. **Settings → Appearance → Library view** switches between Grid and Explorer, which has a folder tree, editable path and navigation history. Right-click folders to open them, change their display name, or open them in the system file manager. Collapse **Folders** from its heading in the sidebar.
- **Settings → Local folders** lets you include videos from nested folders when browsing a library root or folder. This is off by default.
- **Settings → Sidebar** uses the same drag and keyboard reordering as the Web header. Choose which navigation items to show and whether the sidebar shows the Folders section.
- **Settings → About** checks GitHub for Desktop updates automatically each day. You can turn this off or check manually. Select **Install and restart** and confirm to download the package for your OS and CPU. Playback and the bundled server stop when Virelo restarts. Windows reuses your per-user setup preferences. macOS needs a writable installation folder. Ubuntu uses Polkit and dpkg and may request administrator approval. The official release page remains available for manual installation.
- **Settings → Playback → Resume videos when switching queue items** controls playback when switching items in a queue. By default, the next video starts at 0:00 whether you use Next, Previous, choose a queue item or let playback advance automatically. Turn it on to resume each video's saved position. Opening a video directly or using **Continue watching** still restores its saved position. Starting a playlist with **Play all** starts each item at zero.
- Local playback and Live TV share volume and mute. Only these two audio preferences are exchanged with the isolated TV player. Native playback matches the linear volume scale of the web player.
- **Live TV** keeps the current channel playing in a miniplayer when you browse other pages. Return with **Expand player** or **Live TV**. Add your own HTTPS playlist or stream, choose an M3U file or paste a playlist. Sources are saved locally in the TV frame's IndexedDB. Checks and playback contact the channel providers directly. Browser access policies and OS codec support apply. The player window's network policy remains limited to local app resources.
- Reopening the same individual file resumes its saved position. Desktop retains up to 500 fingerprints of file paths and revisions with playback times in the local database. These records cannot open files. **Clear watch history** also deletes them.
- Open **Playback settings** on the player to switch audio and subtitle tracks, load external subtitles, and adjust delays and subtitle size. The same menu controls speed, zoom, aspect ratio, rotation, picture adjustments and hardware decoding. **Video information** shows formats, dimensions, frame rate, acceleration, dropped frames and available chapters.
- In **Settings → Default video player**, Windows opens Default Apps, macOS reveals the selected video for Finder's Get Info action, and Linux opens a supported desktop preferences panel. Choose the file types yourself. Your file manager's Open With menu is also available.

| Shortcut | Action |
| --- | --- |
| Ctrl or Command + O / Shift + O with the same modifier | Open files / add a library folder |
| Ctrl or Command + F | Search |
| Space or K | Play or pause |
| Left / Right | Seek 5 seconds, or 30 seconds with Shift |
| J / L, 0–9 | Seek 10 seconds, or jump to a tenth of the video |
| Up / Down, M | Adjust volume or mute |
| , / . | Step backward or forward one frame |
| [ / ] | Change speed in 0.25× increments |
| P / N | Previous / next, with restart after three seconds |
| F or Enter / Escape | Enter fullscreen / close the panel, leave fullscreen or go back |
| D | Toggle the in-app miniplayer while browsing |
| Q / C / I | Queue / audio and subtitles / information |

The exact codecs available depend on libmpv, its FFmpeg build and the device. Software decoding remains available where hardware decoding cannot handle the video. Desktop plays original streams. Quality conversion, browser invitations and the web administration interface remain available in the corresponding Virelo editions.

## Local server

Open **Local server**. The Desktop profile is separate from the local catalog and the regular CLI profile. Nothing is hosted when the player starts. Choose **Start server**, then **Connect** to create the first administrator on this computer or sign in. The initial bind is loopback. Switching to network sharing requires a restart and a native confirmation. Use a trusted network or a protected connection.

| CLI operation | Desktop |
| --- | --- |
| Start, status, stop, restart | Local server → Overview |
| Background, detach, foreground | Leave **Stop the server when Virelo closes** off for a detached server. Turn it on for a server tied to the app's lifetime. |
| `--port`, `--random-port`, `--host` | Choose a port or use 0. Select loopback, one of this computer's network interfaces, or all interfaces for IPv4 or IPv6. |
| `--media`, `--here` | **Add for this run** opens the folder picker. Select the desired folder explicitly, including a working directory if needed. Repeat to add more folders. |
| Permanent folders | Open the server with a library manager account, then use **Settings → Libraries → Add folder**. |
| `--data` | Server profile → Desktop profile, CLI profile or Choose folder. Switching profiles does not stop detached servers. |
| Logs and scans | **Live logs** supports pause, level and text filters. **Scan now** starts a library scan. |
| `--no-open`, `--no-tui` | The GUI starts the server without opening a terminal or browser. **Open in browser** opens Web Admin explicitly. |
| `--reset-password` | Stop the server, select **Server profile**, enter the administrator username and confirm recovery. Record the temporary password immediately. |

External service managers retain control of their own processes. The server can update an existing profile's database. Use only a trusted profile and back it up before changing server versions.

## Connect to another computer

Use **Connect to server**. Enter a Virelo server origin, such as `https://videos.example.org` or a private address with a port. Public connections require HTTPS. A plain HTTP LAN connection requires an explicit warning acknowledgment. It does not provide encryption. Follow the monitoring notice if the server has enabled it.

Opened servers appear under **Recent servers** on this device. Enter a connection name or save a server later with the pencil button. Saved connections stay separate from the 12 most recent unsaved addresses. Use the trash icon to remove either kind. The native server list stores the address, optional name, last use time and saved status. Passwords and session cookies stay out of that list.

Paste an official WebRTC invitation or a room code into the same field. **Save this invitation on this device** is selected by default. Clear it for a one-time connection. A saved host contains the room code, with any individual video ID removed. The list displays only the last eight characters. The host's **Remember this device** option separately controls sign-in.

The privileged player window receives structured data. It has no generic command launcher, filesystem read bridge or arbitrary mpv command interface. Full mode loads the selected site in a separate window restricted to that origin, with popups and main-window commands blocked. Its dedicated viewer permission allows playback requests for catalog IDs, ending playback and switching modes. For servers, the native process reads the selected origin's HTTP-only session cookie, rejects redirects and opens authenticated byte ranges. The server enforces account permissions and library grants. For WebRTC, the authenticated viewer answers one pending read at a time with up to 256 KiB of encoded media. No site can supply a local path, arbitrary playback URL or mpv command. No local video is shared by selecting it for local playback.

Local catalog metadata, thumbnails and history live in `desktop.sqlite` under the platform application data directory for `dev.virelo.desktop`. Individual files opened outside a library are kept in a bounded session list. The optional server stores data separately in its selected profile. App settings and opt-in saved addresses use the local webview's storage.

## Development

Use the [repository Node version](../../.node-version), a current Rust stable toolchain, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. Install the relevant native tools before building.

Use `npm run icons` from the repository root to refresh the application,
installer, tray and Web icons together. Run `npm run icons:check` to verify
them against the [shared ribbon export](../web/ASSETS.md).
On Windows the installer registers an empty `TypeOverlay` on Virelo's own
file types so Explorer can show video thumbnails without a player badge.

- Windows x64 needs MSVC, WebView2 and 7-Zip. The setup script verifies the pinned libmpv and FFmpeg archives and Node executable before staging them.
- macOS needs Xcode tools. On Intel and Apple silicon, setup verifies pinned media binaries and the mpv header archive.
- Linux x64 uses system libmpv 2, GTK 3, WebKitGTK 4.1, libepoxy and FFmpeg. [The workflow](../../.github/workflows/desktop.yml) lists the Ubuntu build packages. For a software display, set `VIRELO_VIDEO_OUTPUT=software` before launch. WSL and `LIBGL_ALWAYS_SOFTWARE=1` select this path automatically.

From the repository root:

```sh
npm ci
npm run setup:runtime -w apps/desktop
npm run dev:desktop
```

The setup command builds the current server, checks its release lock, installs its production dependencies in a dedicated staging directory and runs the production npm audit. During development, use a separate profile and test media. A debug build accepts `VIRELO_TEST_PROFILE` for isolated tests and uses a null audio sink in that mode.

```sh
npm run check:desktop
npm run i18n:check
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo build --locked --features custom-protocol --manifest-path apps/desktop/src-tauri/Cargo.toml
```

The native smoke tests run the last command's executable. On Windows, set `VIRELO_TEST_FULL=1` and `VIRELO_TEST_FORMATS=1` and run `node apps/desktop/scripts/windows-smoke.mjs` with FFmpeg on PATH. The test uses synthetic clips, a private WebView2 profile and a local ephemeral debugging port. On Linux and macOS use the corresponding smoke commands in the workflow.

## Startup and close

In **Settings → Startup and close**, choose whether Virelo opens when you sign in. The setting applies to your account. Starting the player does not start a media server.

Enable **Close to the system tray** to keep Virelo running when you close its window. Click the Virelo icon or choose **Open Virelo** to return, or choose **Quit Virelo** to exit. On macOS the icon is in the menu bar. Linux needs a desktop that displays application indicators. Launching Virelo again also restores a hidden window. Both preferences default to off.

## Packaging and verification

Run `npm run package:desktop` on the target OS. Runtime files are staged below `.runtime`. Generated packages stay in the Cargo target tree. The Windows wizard is under `src-tauri/target/release/bundle/setup` in the Desktop workspace. Desktop runs with its packaged server runtime and does not require an npm install on the viewer's computer. On Linux the package manager supplies FFmpeg and libmpv. The desktop client is private in npm workspaces.

The [Desktop workflow](../../.github/workflows/desktop.yml) builds and verifies packages on relevant pull requests and main pushes. Manual runs and pull requests from branches in this repository upload the verified packages as `Virelo-preview-<platform>` artifacts for 14 days. Each download contains a versioned package and its SHA-256 checksum.

| Preview package | Install |
| --- | --- |
| Windows x64 `-setup.exe` | Open Virelo Setup, choose the setup language and install location, and install for your Windows account. Choose default file types in Windows Settings. |
| macOS Apple Silicon or Intel `.dmg` | Open the disk image matching your Mac and drag Virelo to Applications. |
| Ubuntu 24.04 x64 `.deb` | Install through your package manager or run `sudo apt install ./<package>.deb`. |

CI mounts each macOS disk image and verifies its Applications link, architecture, ad-hoc app signature and bundled runtime. On disposable hosted runners, it installs and removes the Debian package and runs the Windows setup and uninstaller, checking the available Explorer handlers, existing file defaults and application data.

Release assets belong to this GitHub repository. Before public distribution, verify the source revision, [third-party notices and source availability](THIRD_PARTY.md), platform signing and notarization, package checksums, upgrades from a previous version and real hardware playback. Preview artifacts use unsigned Windows packages and ad-hoc signed macOS apps. The workflow has read-only repository permissions.

Publish `SHA256SUMS.txt` and its detached DER CMS signature `SHA256SUMS.txt.p7s` alongside the versioned installation packages. Sign the exact manifest bytes with the release key using RSA PKCS#1 v1.5, SHA-256 and no signed attributes. The updater verifies the direct signature against the bundled public key in `src-tauri/src/update-key.der` and matches the package name and digest before installing. New signing keys require a transition release or a manual installation. Run `cargo test --locked verify_published_download -- --ignored` in `src-tauri` to check the historical 0.1.1 package without running it. Older clients without this installer need a manual upgrade first.

Tag published Desktop releases as `desktop-v<version>` so the update checker can distinguish them from npm releases in the same repository.

On Windows, Virelo Setup embeds the current-user NSIS package. Its opening screen shows the version, approximate installed size and folder. Choose the desktop shortcut, Start menu entry and Windows startup options before installing. The setup language carries over to the player. A language change in **Settings → Appearance** also applies the next time you open setup. Fresh installations start at `%LOCALAPPDATA%\Programs\Virelo` or the next available sibling folder. Setup offers **Reinstall Virelo** at the registered location for existing installations.

CI checks the setup screens in all five languages and verifies the default install and uninstall with pre-existing Virelo data and another occupied folder. The NSIS payload also runs through `scripts/verify-windows.ps1`, which checks packaged bytes, native media tools, loopback server control and first-run authentication in a temporary profile.

The current-user installer registers per-format ProgIDs and Open With entries, preserves available thumbnail and preview handlers, and leaves defaults to Windows. To verify a real switch on a disposable test PC, run `scripts/check-explorer.ps1` before installation. Select Virelo for MP4 and MKV in Settings and rerun with `-ExpectVirelo`. Check Explorer's large icons and preview pane, then switch back and uninstall. Existing OS, codec and Explorer settings still determine whether individual files have previews.
