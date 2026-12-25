import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const targets = { win32: 'nsis', darwin: 'dmg', linux: 'deb' };
const bundle = targets[process.platform];
assert(bundle, 'Unsupported Desktop packaging platform');
const cli = fileURLToPath(import.meta.resolve('@tauri-apps/cli/tauri.js'));
const flags = process.argv.slice(2);
assert(flags.every(flag => flag === '--ci'), 'Desktop packaging accepts only --ci');
execFileSync(process.execPath, [cli, 'build', '--config', 'src-tauri/bundle.json', '--bundles', bundle, ...flags], {
  cwd: desktop, stdio: 'inherit'
});

if (process.platform === 'win32') {
  const config = JSON.parse(readFileSync(join(desktop, 'src-tauri/tauri.conf.json'), 'utf8'));
  const bundles = join(desktop, 'src-tauri/target/release/bundle');
  const payload = join(bundles, 'nsis', `${config.productName}_${config.version}_x64-setup.exe`);
  const directory = join(bundles, 'setup');
  const output = join(directory, `Virelo-${config.version}-windows-x64-setup.exe`);
  mkdirSync(directory, { recursive: true });
  execFileSync('powershell.exe', ['-NoProfile', '-File', join(desktop, 'scripts/build-windows-setup.ps1'),
    '-Payload', payload, '-Output', output], { cwd: desktop, stdio: 'inherit', windowsHide: true });
  console.log('Virelo Setup:', output);
}
