# Player assets

The 1200 × 630 PNG at `/share-cards/virelo-web-v1.png` is the Web player's link
preview. It uses only the bundled ribbon, Inter, and vector curves.
Regenerate it from the repository root with `npm run render:og -w apps/web`
using Playwright Chromium or set `VIRELO_TEST_CHROMIUM` to a Chromium executable.
The shared player shell never puts media titles, paths or invitation data in the card.

The Web and npm players bundle the same ribbon logo, rasterized from the
[maintainer-supplied SVG](../../packages/web-ui/assets/virelo-icon.svg) into
both `web/public` directories. The player also bundles required font/icon
notices and the locally executed FFmpeg
runtime described in `LICENSES/FFmpeg-NOTICE.txt`. It does not include a film catalogue
or marketing screenshots and demo recordings.

Run `npm run icons` at the repository root to regenerate the Web, npm and
Desktop icons. The generator rasterizes the SVG at its intrinsic 1254 × 1254
size before resizing. This keeps the gradient masks aligned to whole rows.
The splash uses lossless WebP encodes of the 512px and 1024px PNGs with PNG
fallbacks. Tauri builds the native icon sets from the smooth 1024px export.
Run `npm run icons:check` to compare the shipped files with a fresh export.
When the artwork changes, update its version in both manifests, HTML,
shared components and Web service worker together.

The official website's source, images, product facts, SEO files and capture tools
are maintained separately. Their last combined public snapshot is commit
`2b08b686d8216450b8855d123d9d90e04b80a287`. That Git history remains available;
previously granted MIT, AGPL and Creative Commons permissions are unchanged.
Legacy artwork in `assets/demo/` is not used or included in the player build.

Third-party packages, fonts, icons and previously published Blender excerpts retain
their own licenses and attribution requirements. The player license does not
relicense those third-party works. Branding is addressed separately in [BRANDING.md](BRANDING.md),
without revoking copyright permissions already granted.

Only contribute assets that can be redistributed under their recorded licenses.
Do not commit personal media, browser storage, credentials or generated audit files.
