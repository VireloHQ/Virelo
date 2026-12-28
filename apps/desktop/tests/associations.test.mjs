import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = name => readFile(new URL('../src-tauri/' + name, import.meta.url), 'utf8');
test('Windows registers choices and preserves the Explorer thumbnail and preview handlers', async () => {
  const [config, platform, hook, library] = await Promise.all([
    read('tauri.conf.json'),
    read('tauri.windows.conf.json'),
    read('native/associations.nsh'),
    read('src/library.rs')
  ]);
  const windows = JSON.parse(platform).bundle;
  assert.deepEqual(windows.fileAssociations, [], 'disable default NSIS takeover macros');
  assert.equal(windows.windows.nsis.installMode, 'currentUser');
  const exts = JSON.parse(config).bundle.fileAssociations[0].ext.sort();
  assert.deepEqual(
    [...hook.matchAll(/!insertmacro \$\{Operation\} "([a-z0-9]+)"/g)].map(r => r[1]).sort(),
    exts
  );
  assert.deepEqual(
    [...library.split('pub const SUBTITLES')[0].matchAll(/"([a-z0-9]+)"/g)].map(r => r[1]).sort(),
    exts
  );
  assert.match(hook, /RegisteredApplications/);
  assert.match(hook, /OpenWithProgids/);
  assert.equal(windows.windows.nsis.installerIcon, 'icons/icon.ico');
  assert.equal(windows.windows.nsis.uninstallerIcon, 'icons/icon.ico');
  const overlays = hook.split(/\r?\n/).filter(line => line.includes('"TypeOverlay"')).map(line => line.trim());
  assert.deepEqual(overlays, [
    'WriteRegStr HKCU "Software\\Classes\\Virelo.Video.${EXT}" "TypeOverlay" ""',
    'WriteRegStr HKCU "Software\\Classes\\Applications\\${MAINBINARYNAME}.exe" "TypeOverlay" ""'
  ]);
  for (const id of ['E357FCCD', 'BB2E617C', '8895B1C6']) assert.ok(hook.includes(id));
  for (const line of hook.split('\n').filter(line => /^\s*(WriteReg|DeleteReg)/i.test(line))) {
    assert.match(line, / HKCU /);
    assert.doesNotMatch(line, /UserChoice|PerceivedType|SystemFileAssociations|DisableProcessIsolation/i);
    if (line.includes('ShellEx')) assert.match(line, /Virelo\.Video/);
    if (/WriteReg.*Classes\\\./.test(line)) assert.match(line, /OpenWithProgids/);
  }
  assert.match(hook, /NSIS_HOOK_PREUNINSTALL/);
});
test('privileged capabilities are limited to the local webview', async () => {
  const permissions = JSON.parse(await read('capabilities/desktop.json'));
  assert.deepEqual(permissions.windows, ['main']);
  assert.equal(permissions.remote, undefined);
  assert.deepEqual(permissions.permissions, [
    'core:event:allow-listen',
    'core:event:allow-unlisten',
    'core:window:allow-start-dragging',
    'core:window:allow-internal-toggle-maximize',
    'core:window:allow-is-maximized',
    'core:window:allow-toggle-maximize',
    'core:window:allow-minimize',
    'core:window:allow-close'
  ]);
  const { app } = JSON.parse(await read('tauri.conf.json'));
  assert.doesNotMatch(app.security.csp, /unsafe-eval|file:|https:\/\/\*/);
  assert.equal(app.security.csp.split(';').map(rule => rule.trim()).find(rule => rule.startsWith('frame-src')),
    'frame-src virelotv://localhost/tv.html http://virelotv.localhost/tv.html');
  assert.match(app.security.csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost;/);
});
