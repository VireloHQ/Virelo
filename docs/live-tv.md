# Live TV

Open **Live TV** in the desktop header or sidebar, or from **Library** on a phone. Select **Add playlist** to reveal the form below the button on desktop, or open it in a dialog on a phone. Add an M3U or M3U8 playlist from an HTTPS link, a file, or pasted text. Search or filter the channel list and select a channel. Live TV uses the usual Virelo playback, volume, and fullscreen controls, without queue controls. Virelo does not include streams.

The player shows a progress bar for every stream. On-demand streams use their normal timeline. The live bar is full when you are watching live, and shows your position if you rewind. If the stream does not offer seeking, the bar is full but disabled.

While a channel plays, browse to another page to keep it playing in the miniplayer. Select **Expand player** to return to the guide or **Close miniplayer** to stop the stream.

Entering and leaving fullscreen uses the browser's standard behavior. The frame moves when docking and restoring the miniplayer, while the same video keeps playing. The app skips the miniplayer animation when the system asks for reduced motion.

Drag the picture to move it; it snaps to the nearest corner. The title and timeline stay visible. Hover, tap, or focus the picture to reveal the controls in your selected player style. Use the arrow keys on the focused picture to choose a corner, or focus the timeline to seek when supported.

For a single HLS stream, choose **Add playlist → Stream link**, enter its HTTPS URL (for example, a link ending in `.m3u8`), and select **Add stream**. The stream appears as one channel and its connection is checked in the background. Use the hosted URL for an HLS manifest, not a local copy of the file. For a channel list imported from a file or pasted text, channel URLs must be absolute. Relative channel URLs in a remote list are resolved against that list's URL.

Right-click a channel (or focus it and press **Shift+F10**) for **Play** and a connection check. For a source with one channel, **Edit stream** opens the name and HTTPS link fields beside the menu, or below its actions when space is tight. Press **Esc** to return to the menu. On a phone, the pencil by the playlist picker opens a dialog instead. Saving stops that channel if it was playing and checks the new link without playing it. Multi-channel playlists cannot be edited as a single stream. Self-hosted links still need to use an allowed origin.

Virelo starts checking channel links in the background after you add a playlist. Checks run a few at a time, including channels behind **Load more**, without opening the player. Use the stop button to cancel; the pulse button lets you continue with unchecked channels or recheck the current filtered results. Click the result at the end of a row to check just that channel.

Results are saved per playlist in your browser or self-hosted account. Opening a saved playlist does not check it again. **Last checked** shows the most recent completed check, which might cover only one channel. Filter by **Channel group** (tag icon) or **Stream status** (broadcast icon). Both menus use the guide width and show icons beside their options. Active filters are highlighted.

The displayed milliseconds measure the response to an HLS playlist request, not when playback starts. An accessible playlist does not guarantee its segments will play. If the browser cannot read a response, it shows **Could not confirm**. A channel that is actually playing shows **Playing** instead of the last check result.

- **Web:** Your playlists are saved in this browser. Connections go directly to the provider. Native HLS playback can work even if the background check reports **Could not confirm**. Importing a remote channel list, checking a channel, and playing through the JavaScript HLS player require the provider to allow browser access (CORS). Imported credentials in signed playlist links are kept out of library backups.
- **Self-hosted:** An administrator adds each trusted HTTPS origin in **Settings → Live TV → Allowed Live TV sources**, including separate origins serving variants or segments. Enter origins only, such as `https://streams.example.com`, without paths. The server relays only the approved public sources. Other users' playlists are not shared with you.

**DNS blocked** means the server resolved an approved source to a non-public address. In **Settings → Live TV**, an administrator can enable **Retry with DNS records for approved sources** if a local DNS override or proxy returns only non-public addresses for an otherwise public source. This is off by default. It queries the server's configured DNS servers and still rejects non-public addresses; it does not allow access to private streams.

Live TV supports standard unencrypted HLS with MPEG-TS or fMP4 segments. It does not convert standalone transport streams, offer a channel catalog or programme guide, record broadcasts, or relay private-network endpoints. Use playlists you have permission to play.

If a connection drops, the player shows **Reconnecting to the stream…** and retries up to three times. It stops retrying when you change channels or close the player. A source blocked by the allowlist or DNS policy shows the specific reason without retrying. Use **Try again** after resolving the problem.

The shared M3U parser is adapted from [Riyoway/iptv-player](https://github.com/Riyoway/iptv-player/tree/6aec6d858283e0574327f4fb4f444c1988606a35) under the MIT license. Virelo includes the original notice in both distributions.
