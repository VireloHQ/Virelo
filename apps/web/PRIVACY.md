# Privacy

Virelo Web runs in the browser. Local viewing sends no video files off your device. You can explicitly host selected libraries for other people.

## Stored on this device

The app stores its library index, generated thumbnails, settings, favorites, and watch progress in IndexedDB for the current site origin. Browsers that support persistent directory handles may also store the permission handle needed to reconnect a selected folder.

The original video files remain in their existing folders. Playback uses temporary browser-generated `blob:` URLs.

## Network behavior

Share links and QR codes are generated locally, without an external QR service.
Normally they open the app or a page in the same browser profile. During hosting, they contain an invitation, optionally with a video ID. Passwords are never embedded.

### Optional WebRTC hosting

The hosting tab shows the current connection count and, in the administrator's Activity view, the username, IP address and start time of each active login. Cloudflare forwards the address observed at WebSocket setup to the host during negotiation. It can be a VPN, proxy or shared address. The list lives in memory and is cleared when hosting stops. IPs are excluded from saved login records and no viewing activity log is created.

The user icon or **Settings → Sharing → Host your library** opens administrator setup. Usernames, salted password verifiers, profile pictures and viewer library grants are stored in this browser's local storage. They are excluded from library backups. **Reset hosting accounts** removes them. These accounts do not lock local access to your device.

The browser crops and re-encodes a custom profile picture into a 128 × 128 JPEG before saving it. The original file stays on the device. After sign-in the host sends the viewer their own profile picture over the WebRTC data channel.

**Start hosting** connects to a same-origin Cloudflare Worker. It derives a room ID from a random key saved in the hosting browser’s local storage and forwards WebRTC connection descriptions and network candidates over WebSockets. Cloudflare's STUN service helps establish a direct connection. Cloudflare sees connection information, including IP addresses. The signaling application stores no persistent room records. Opening an invitation checks the room. Submitting the login form or resuming a saved session establishes a peer connection, which can expose each device's IP address to the other even if authentication fails.

The host checks a one-time password proof over the encrypted data channel. Authorized viewers receive library labels, video titles, IDs, sizes, formats, durations, available thumbnails and requested bytes of the original videos directly from the host. Titles may be derived from filenames. The player does not send folder paths or file handles. The viewing tab streams ranges without placing them in the offline app cache.

Only folders with **Sharing** on in **Settings → Libraries** can be sent. The host also checks the account’s library permissions before sending catalog entries and media. Changes to shared folders take effect while hosting. Editing an account revokes its logins without stopping unrelated viewers.

The viewer stores a random session token, account name and expiration in local storage. The password is not saved by Virelo. The host stores a digest of the token, the account name, account revision, credential salt and expiration in local storage. Sign-ins can resume for up to seven days on the same link, subject to current permissions. An isolated IndexedDB database on the viewer's device holds the authorized catalog, including series and dimension information, plus the viewer's own progress and cached favorite flags. **Settings → Account → Sign out** clears the saved login and requests deletion of that database. If the browser is closed when hosting stops, local data can remain until site data is cleared.

Share only with people you trust and use a unique password for each account. Viewers can save files. Stopping blocks access until you restart. The same link works again after a restart. Reset hosting accounts to retire the link and all sign-ins. Previously received data cannot be recalled.

### Other features

Optional live volume leveling processes decoded audio on this device and stores
its on/off preference in localStorage. Optional scan-time audio analysis is
disabled by default. When enabled, per-track integrated loudness and true-peak
measurements are saved with the library index in IndexedDB. Audio samples are
not retained or uploaded, and original files are not modified. The browser-only app
has no administrator inbox or developer-originated notification feed.

During WebRTC hosting, the host browser stores each account’s favorites, playlist names and ordered video IDs in IndexedDB. Devices signed in to the same account exchange these records directly with the host. Only authorized video IDs are sent. The administrator uses the host browser’s existing collection. Deleting a viewer removes that viewer’s hosted collection. The host also stores viewing progress, completion, queue order and selection, Home library visibility, controller style and accent color by account. Anyone with access to the hosting browser’s data can read these records. Administrator choices for Shorts library inclusion, landscape videos and queue playback apply to all viewers. Matched descriptions, genres and video addition times can accompany shared titles. Collections previously saved only on viewer devices are not uploaded. The host code contains the same room identifier as the invitation link.
Deleting a playlist does not affect source videos, favorites or watch history.
Clearing site data removes saved playlists as well as the local index.

Virelo Web loads its application files from the site that hosts it. It does not include analytics, advertising or cloud account registration. By default, it does not send video titles or filenames.

Online metadata is off by default. **Settings → Libraries** asks for permission before enabling it for a specific library. When enabled, the same-origin Worker passes search titles derived from video basenames and the UI language to [TMDB](https://www.themoviedb.org/privacy-policy). Virelo may request a matched title's poster from TMDB's image service. Virelo does not send videos, original filenames, library identifiers, or folder paths for this feature. Lookups run when you enable a library and after that library is scanned, not just by opening the app. The Worker checks request rates and does not persist search terms in application storage.

Matched titles, years, descriptions and downloaded posters expire after 90 days. They and permission to look up titles are not synced or included in exports. Turning online metadata off for a library stops future lookups and removes its matches. To clear matches from all libraries, use **Settings → Metadata → Clear all metadata**. Removing a library removes its saved title information.

## Removing access

Removing a library deletes its Virelo index and generated thumbnails. Folder permissions can also be revoked from the browser's site settings. Clearing site data removes all Virelo Web settings and local indexes for that origin.
