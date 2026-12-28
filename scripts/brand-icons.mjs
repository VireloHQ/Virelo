import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = join(root, 'apps/web/web/public');
const server = join(root, 'apps/server/web/public');
const native = join(root, 'apps/desktop/src-tauri/icons');
const cli = fileURLToPath(import.meta.resolve('@tauri-apps/cli/tauri.js'));
const check = process.argv.includes('--check');

// Resolve the SVG's row masks at their intrinsic pixel boundaries. Resizing an
// SVG input directly lets the renderer rasterize the masks at the output size.
const svg = join(root, 'packages/web-ui/assets/virelo-icon.svg');
const { data, info } = await sharp(svg).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
assert.deepEqual([info.width, info.height, info.channels], [1254, 1254, 4]);

async function publish(path, data) {
  if (check) {
    assert.ok((await readFile(path)).equals(data), 'Stale icon: ' + path);
  } else {
    await writeFile(path, data);
  }
}

// Both browser favicon sizes are PNG-compressed entries in the fallback ICO.
function favicon(images) {
  const directory = Buffer.alloc(6 + 16 * images.length);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(images.length, 4);
  let offset = directory.length;
  for (const [index, image] of images.entries()) {
    const entry = 6 + index * 16;
    directory[entry] = image.readUInt32BE(16);
    directory[entry + 1] = image.readUInt32BE(20);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(image.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  }
  return Buffer.concat([directory, ...images]);
}

const scratch = await mkdtemp(join(tmpdir(), 'virelo-icons-'));
try {
  const desktop = join(scratch, 'desktop');
  const icons = new Map();
  for (const size of [32, 48, 180, 192, 512, 1024]) {
    const name = size === 1024 ? 'virelo-icon' : (size < 100 ? 'favicon-' : 'virelo-icon-') + size;
    const image = sharp(data, { raw: info }).resize(size, size, { kernel: 'linear' });
    const png = await image.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
    icons.set(name + '.png', png);
    if (size >= 512) {
      icons.set(name + '.webp', await sharp(png).webp({ lossless: true, effort: 6 }).toBuffer());
    }
  }
  icons.set('favicon.ico', favicon([icons.get('favicon-32.png'), icons.get('favicon-48.png')]));
  for (const [name, bytes] of icons) {
    await publish(join(web, name), bytes);
    await publish(join(server, name), bytes);
  }
  const preview = await sharp({ create: { width: 1200, height: 630, channels: 4, background: '#020712' } })
    .composite([{ input: icons.get('virelo-icon-512.png') }])
    .png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  await publish(join(server, 'virelo-og.png'), preview);

  const master = join(scratch, 'virelo-icon.png');
  await writeFile(master, icons.get('virelo-icon.png'));
  execFileSync(process.execPath, [cli, 'icon', master, '--output', desktop],
    { cwd: root, windowsHide: true, stdio: 'pipe' });
  const bundled = ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.ico', 'icon.icns'];
  if (check) {
    for (const name of bundled) await publish(join(native, name), await readFile(join(desktop, name)));
  } else {
    // Refresh Tauri's other local platform exports as well as the shipped set.
    await cp(desktop, native, { recursive: true });
  }
  console.log((check ? 'Verified' : 'Generated') + ' Desktop, Web and npm icons from the 1024px splash.');
} finally {
  await rm(scratch, { recursive: true, force: true });
}
