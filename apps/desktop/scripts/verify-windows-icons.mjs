import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

const icon = await readFile(new URL('../src-tauri/icons/icon.ico', import.meta.url));
const frames = new Map();
for (let i = 0; i < icon.readUInt16LE(4); i++) {
  const entry = 6 + i * 16;
  const size = icon[entry] || 256;
  const length = icon.readUInt32LE(entry + 8);
  const offset = icon.readUInt32LE(entry + 12);
  frames.set(size, icon.subarray(offset, offset + length));
}
assert.deepEqual([...frames.keys()].sort((a, b) => a - b), [16, 24, 32, 48, 64, 256]);

// Inspect PE resources. A byte search of the whole executable could match
// an embedded payload or the WebView bundle instead of the application's icon.
const binaries = process.argv.slice(2);
assert.ok(binaries.length, 'Pass the built Windows executables');
for (const file of binaries) {
  const resources = execFileSync('7z', ['e', '-so', '-tPE', file, '.rsrc\\ICON\\*'], { windowsHide: true });
  let expectedLength = 0;
  for (const [size, png] of frames) {
    assert.ok(resources.includes(png), basename(file) + ' has a stale or missing ' + size + 'px icon');
    expectedLength += png.length;
  }
  assert.equal(resources.length, expectedLength, basename(file) + ' contains unexpected icons');
  console.log('PASS all ' + frames.size + ' Windows icon sizes in ' + basename(file));
}
