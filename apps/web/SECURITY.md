# Security

## Reporting vulnerabilities

Report suspected vulnerabilities privately to the Virelo maintainers. Do not include private video paths, browser data, or media files in a report.

## Hosting requirements

Serve Virelo Web over HTTPS. Local playback works on a static deployment. Optional WebRTC hosting needs the [signaling Worker](README.md#cloudflare-workers-static-assets). Keep the same-origin checks and separate rate limits. Host reconnects require the original secret, sent via the WebSocket subprotocol. Never log that header. The invitation contains only a digest-derived room ID and an optional video ID. Host-issued session tokens travel over the peer connection and are stored as digests on the host. Stopping closes active peers. On restart, a session must still be unexpired and match the current username and credential salt. Access is recalculated using the current account and publication.

The device and browser profile are the local trust boundary. Protect this profile like the media itself. Browser storage contains salted PBKDF2-SHA256 verifiers (600,000 iterations) that can authenticate an account. Viewers prove possession with HMAC over a fresh host challenge bound to the room. Use unique strong passwords, as a malicious host could test password guesses against a proof. The host limits sign-in attempts across connections, restricts access to a per-session catalog and checks the library registration, permission and file revision when reading. See [Privacy](PRIVACY.md#optional-webrtc-hosting) for network disclosures.

Build with a patched stable Node.js release: 22.23.4+, 24.22.1+ or 26.12.1+
within those release lines. `.node-version` pins the Pages build to 22.23.4;
any dashboard `NODE_VERSION` override must match. This is a build requirement,
not a Node.js installation requirement for people using the browser-only player.

Use restrictive response headers, including `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and a Content Security Policy limited to the application origin plus `blob:` media and images.

## Local permissions

Folder access is controlled by the browser. Virelo Web requests read access only. It does not modify or delete source video files.
