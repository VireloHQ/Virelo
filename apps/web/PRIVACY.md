# Privacy

Virelo Web runs in the browser. Local viewing sends no video files off your device. You can explicitly host selected libraries for other people.

## Stored on this device

The app stores its library index, generated thumbnails, settings, favorites, and watch progress in IndexedDB for the current site origin. Browsers that support persistent directory handles may also store the permission handle needed to reconnect a selected folder.

The original video files remain in their existing folders. Playback uses temporary browser-generated `blob:` URLs.

## Network behavior

Share links and QR codes are generated locally, without an external QR service.
Normally they open the app or a page in the same browser profile. During hosting, they contain an invitation, optionally with a video ID. Passwords are never embedded.

### Optional WebRTC hosting

Sharing choices (library IDs and creation times) and **Auto Host** are saved in this browser, not in library backups. Auto Host is off by default. If enabled, signing in as the local administrator can start the same WebRTC connection as **Start hosting** for selected, connected libraries. Reloading alone or signing in as a viewer does not start hosting. Clearing the last selection turns Auto Host off.

The hosting tab shows the current connection count and, in the administrator's Activity view, the username, IP address and start time of each active login. Cloudflare forwards the address observed at WebSocket setup to the host during negotiation. It can be a VPN, proxy or shared address. While hosting, disconnected remembered sessions can also show the last IP address observed during this broadcast. The list lives in memory and is cleared when hosting stops. IPs are excluded from saved login records and no viewing activity log is created.

The user icon or **Settings → Sharing → Host your library** opens administrator setup. At setup or the next successful administrator sign-in, this browser encrypts the hosting credential records, grant signing key and reusable host secret with AES-GCM under a key derived from the administrator password. The administrator’s display name and avatar, collection identifiers and saved sign-in metadata remain readable locally. Hosting credentials are excluded from library backups. Signing out of the host locks the controls. An active publication keeps the data needed to serve viewers in memory until it stops. **Reset hosting accounts** removes them. These accounts do not lock local access to your device.

The browser crops and re-encodes a custom profile picture into a 128 × 128 JPEG before saving it. The original file stays on the device. After sign-in the host sends the viewer their own profile picture over the WebRTC data channel.

The Web sharing terms acceptance and hosting options preference are stored in this browser. **Start hosting** connects to a same-origin Cloudflare Worker. The Worker receives the host secret during the secure WebSocket handshake, derives the room ID and forwards WebRTC connection descriptions and network candidates over WebSockets. Cloudflare's STUN service helps establish a direct connection. Cloudflare sees connection information, including IP addresses. Signaling sessions are temporary. A block applied by the official service stores a flag for the affected invitation on the Worker so it cannot reconnect. Opening an invitation checks the room. Submitting the login form or resuming a saved session establishes a peer connection, which can expose each device's IP address to the other even if authentication fails.

**Report a shared library** opens your email app. On the official sites the message can include the room link. The report reaches the operator when you send the email and includes your sender address and the details you choose to share. Provide the time, the issue, and relevant public links. Keep files and sign-in details out of the email.

The host checks a one-time password proof over the encrypted data channel. Authorized viewers receive library labels, relative subfolder names and their display labels, video titles, IDs, sizes, formats, durations and available thumbnails. Titles may be derived from filenames. Renaming a subfolder in Virelo does not hide its original relative name. The catalog excludes absolute filesystem paths and file handles.

The host sends requested ranges of the original video or lower-resolution fragments directly to the viewer. Conversion uses the host browser and does not upload video to a cloud encoder. Choosing a lower playback quality does not restrict an authorized viewer's access to the original file. The viewing tab keeps streamed media out of the offline app cache.

Only folders with **Sharing** on in **Settings → Libraries** can be sent. The host also checks the account’s library permissions before sending catalog entries and media. Changes to shared folders take effect while hosting. Editing an account in the hosting tab revokes its logins. Changing accounts in another tab stops hosting to prevent stale permissions.

**Remember this device for 7 days** is selected by default. If selected, the viewer stores a session reference, account name, expiry and a non-exportable signing key in IndexedDB. Local storage holds a marker for sign-out across tabs. The host stores a signed grant with a session digest, public key, account name, revision, credential salt and expiry. Returning viewers sign a fresh challenge over the peer connection. Existing saved logins migrate on their next successful connection to an updated host. Scripts running on the same site can still use browser-held keys, so only use a trusted deployment.

The viewer caches the authorized catalog, viewing position and favorite flags in a separate database. When the last viewing tab disconnects normally, the app clears the cached catalog. Closing the browser abruptly can interrupt cleanup. **Sign out** or **Forget this login on this device** removes the saved login and requests deletion of the viewer database. The host can revoke a saved login from **Settings → Activity**, even while the viewer is offline. Revocation prevents the next sign-in with that grant. It cannot erase files from an offline device.

Share only with people you trust and use a unique password for each account. Viewers can save original files, including embedded metadata such as recording times or location if present. Stopping blocks access until you restart. The same link works again after a restart. Use **Regenerate code** to retire the link and all sign-ins while keeping accounts and permissions. Previously received data cannot be recalled.

### Other features

Optional live volume leveling processes decoded audio on this device and stores
its on/off preference in localStorage. Optional scan-time audio analysis is
disabled by default. When enabled, per-track integrated loudness and true-peak
measurements are saved with the library index in IndexedDB. Audio samples are
not retained or uploaded, and original files are not modified. The browser-only app
has no administrator inbox or developer-originated notification feed.

During WebRTC hosting, the host browser stores each account’s favorites, playlist names and ordered video IDs in IndexedDB. Devices signed in to the same account exchange these records directly with the host. Only authorized video IDs are sent. A playlist with videos entirely outside the current selection is hidden, including its name. Empty playlists and mixed playlists with accessible items are visible to their owner. The administrator uses the host browser’s existing collection. Deleting a viewer removes that viewer’s hosted collection. The host also stores viewing progress, completion, queue order and selection, Home library visibility, controller style and accent color by account. Anyone with access to the hosting browser’s data can read these records. Administrator choices for Shorts library inclusion, landscape videos and queue playback apply to all viewers. Matched descriptions, genres and video addition times can accompany shared titles. Collections previously saved only on viewer devices are not uploaded. The host code contains the same room identifier as the invitation link.
For WebRTC sessions signed in as the host administrator, Live TV also reads and changes the host's saved playlists over the direct connection. Opening a playlist sends its channel names, groups and stream URLs (which may contain access tokens) to that administrator's device. These entries are kept in memory on the viewer, separate from its local Live TV database. A remote import sends the playlist contents and, for a fetched list, its base URL to the host. Playlist downloads, stream checks and playback contact the provider from the viewing device. Other accounts do not receive the host's Live TV sources.

Deleting a playlist does not affect source videos, favorites or watch history.
Clearing site data removes saved playlists as well as the local index.

Virelo Web loads its application files from the site that hosts it. It does not include analytics, advertising or cloud account registration. By default, it does not send video titles or filenames.

Online metadata is off by default. **Settings → Libraries** asks for permission before enabling it for a specific library. When enabled, the same-origin Worker passes search titles derived from video basenames and the UI language to [TMDB](https://www.themoviedb.org/privacy-policy). Virelo may request a matched title's poster from TMDB's image service. Virelo does not send videos, original filenames, library identifiers, or folder paths for this feature. Lookups run when you enable a library and after that library is scanned, not just by opening the app. The Worker checks request rates and does not persist search terms in application storage.

Matched titles, years, descriptions and downloaded posters expire after 90 days. Hosting can share matched titles, years and descriptions with authorized viewers. Metadata lookup permissions stay local. Exports exclude the matches and those permissions. Turning online metadata off for a library stops future lookups and removes its matches. To clear matches from all libraries, use **Settings → Metadata → Clear all metadata**. Removing a library removes its saved title information.

## Removing access

Removing a library deletes its Virelo index and generated thumbnails. Folder permissions can also be revoked from the browser's site settings. Clearing site data removes all Virelo Web settings and local indexes for that origin.
