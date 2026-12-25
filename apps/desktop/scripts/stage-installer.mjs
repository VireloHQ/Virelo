import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [target, source, output] = process.argv.slice(2);
const suffix = {
  'windows-x64': '-setup.exe',
  'macos-arm64': '.dmg',
  'macos-x64': '.dmg',
  'linux-x64': '.deb'
};
assert(Object.hasOwn(suffix, target) && source?.endsWith(suffix[target]) && output,
  'Usage: node scripts/stage-installer.mjs <platform> <installer> <output-directory>');

const { version } = JSON.parse(await readFile(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const name = `Virelo-${version}-${target}${suffix[target]}`;
const installer = join(output, name);
await mkdir(output, { recursive: true });
await copyFile(source, installer);
const hash = createHash('sha256');
for await (const chunk of createReadStream(installer)) hash.update(chunk);
await writeFile(installer + '.sha256', `${hash.digest('hex')}  ${name}\n`);
console.log('Staged', name);
