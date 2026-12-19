# Virelo Desktop dependencies

Virelo Desktop is licensed under AGPL-3.0-only. The desktop sources and the build workflow live in [VireloHQ/Virelo](https://github.com/VireloHQ/Virelo).

- The player loads [libmpv](https://github.com/mpv-player/mpv). The Windows build uses [shinchiro's SDK](https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261210) from mpv commit afd386480c. The DLL stays separate from the application executable.
- The server and thumbnail worker use [FFmpeg](https://ffmpeg.org/). Windows packages use [Gyan's full shared 9.1 build](https://github.com/GyanD/codexffmpeg/releases/tag/9.1). Apple silicon packages resolve the installed Homebrew builds of mpv and FFmpeg and their dynamic dependencies. The Linux package depends on the distribution's libmpv and FFmpeg.
- The Intel Mac build uses [media-kit video-full v0.7.3](https://github.com/media-kit/libmpv-darwin-build/releases/tag/v0.7.3), [mpv headers](https://github.com/mpv-player/mpv/tree/v0.42.0/include/mpv) and [Jellyfin FFmpeg 8.1.3-2](https://github.com/jellyfin/jellyfin-ffmpeg/releases/tag/v8.1.3-2).
- Server control runs on the packaged [Node.js 22.23.4 runtime](https://nodejs.org/dist/v22.23.4/). The server's dependency lock and notices are included in its own directory.
- UI and shell dependencies are recorded in the workspace package lock and the desktop Cargo lock. The application uses Tauri, React and the Virelo UI, with Inter Variable and Phosphor icons.

For each public build, retain the exact corresponding third-party source, build options, license texts and notices for the shipped binaries alongside the build records. Check the packaged files and the source distribution together before publishing.
