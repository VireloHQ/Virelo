# Library storage

Folders explicitly passed with `--here` or `--media` are temporary for the
current server run. Starting Virelo without either option loads saved libraries
without scanning the current directory. Explicit startup folders do not become
permanently active simply by starting Virelo.

Folders added in Settings → Libraries are saved libraries. They remain available
when the server is started from another folder using the same data directory.
Use **Save library** to promote a temporary folder.

On the server PC, open Virelo using its localhost address and use **Browse** to
select a folder in the system folder chooser. Confirm the path with **Add folder**.
When connecting from another device or through a proxy, Browse is disabled: enter
the folder's path on the server PC instead. Manual entry also works on headless
servers; Linux desktop browsing requires Zenity or KDialog.

Each account's library allowlist applies to both saved and active temporary
libraries. Account Manager lists the active catalog, including libraries outside
the administrator's own browsing allowlist; administrators manage server-wide access.
Only administrators can view the collapsed **Previously used folders** list.

For overlapping folders, media belongs to the most specific active library.
Scanning a parent cannot move that media out of a nested library's access rules.

## Existing installations

Older databases did not record whether a folder was added manually or at startup.
Those entries are retained as previous folders. The current startup folders remain
active; save any other previous folder to restore it across future starts.
Migration does not remove videos, indexed media, accounts, favorites or watch history.

Windows paths differing only in letter case resolve to one library. Existing
aliases are merged transactionally, retaining media IDs and account grants.
Removing a library deactivates it without deleting its index or personal state.
Saving the same folder restores it. A complete scan can still remove records for
files that were actually deleted; incomplete or unavailable-folder scans do not.

Libraries are shared server configuration, not separate filesystem sandboxes.
Grant folder-management permission only to trusted users who may access folders
readable by the server process.

## Browsing and playlists

When you open a video or another page, **Library** keeps your current folder
and Explorer's Back and Forward history until you reload or close the tab.

**Library** shows shortcuts to **Live TV** and **Playlists** only when those
destinations are absent from the current navigation. In a playlist, use
**Add videos** to search and select videos without leaving the editor.
If the editor has unsaved changes, it asks you to save them together with
the selection.

In a saved playlist, choose **Play as Shorts** next to **Play all** to swipe
through its available videos in the saved order. Tap the playlist name below
the video title to return to the editor. The position counts only available
videos. Save any edits before starting playback.

This mode plays the playlist you selected, including landscape videos.
The library and orientation filters in **Settings → Shorts** apply to the
regular feed and its Home shelf, not to an explicitly opened playlist.
Library access permissions still apply.

In the browser edition, **Share page** copies the video's current URL. It
can be used as a bookmark in the same browser profile; it does not give
another profile or device access to the video. The self-hosted edition's
video links still require access to the server and its library.

If the browser loses access to a registered folder, use **Reconnect** beside
that folder's name in **Settings → Libraries**.

**Analyze audio during scans** saves immediately in both editions. A manual
scan cannot start from Settings while the preference is being saved. In the
browser edition, **Clear all metadata** removes saved matches without
changing which videos can be matched on a later scan. Library opt-ins,
existing per-video exclusions, and the original files stay unchanged.

## Shorts

In **Settings → Shorts**, all libraries are included by default. Turn off a
library under **Libraries in Shorts** to hide its videos from the feed and
the Home Shorts shelf without affecting browsing or favorites. **Include
landscape videos** still controls which videos are eligible in included
libraries. Both self-hosted and WebRTC libraries use the administrator’s Shorts
settings for every account. **Show on Home** is personal to each account.
