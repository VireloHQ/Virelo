// Exercise the compiled Tauri window with a fresh profile, without opening
// the owner's library, changing default applications or touching a CLI daemon.
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const exe = resolve(desktop, 'src-tauri/target/debug/virelo-desktop.exe');
const audits = join(desktop, '.audit');
await mkdir(audits, { recursive: true });
const root = await mkdtemp(join(audits, 'windows-'));
const media = join(root, '日本語 sample.mkv');
const ffmpeg = (...args) =>
  execFileSync('ffmpeg', ['-loglevel', 'error', '-nostdin', ...args], { windowsHide: true });
await writeFile(join(root, 'test.srt'), '1\n00:00:01,000 --> 00:00:08,000\nVirelo\n');
ffmpeg(
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=1280x720:r=30',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=220',
  '-i',
  join(root, 'test.srt'),
  '-t',
  '30',
  '-map',
  '0',
  '-map',
  '1',
  '-map',
  '1',
  '-map',
  '2',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-c:a',
  'aac',
  '-c:s',
  'srt',
  media
);
const socket = createServer();
socket.listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
socket.close();
await once(socket, 'close');
const start = performance.now();
const env = {
  ...process.env,
  VIRELO_TEST_PROFILE: join(root, 'profile'),
  WEBVIEW2_USER_DATA_FOLDER: join(root, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port + ' --mute-audio --lang=en-US'
};
const child = spawn(exe, [media], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env });
console.log({ root, port, pid: child.pid });
child.stderr.on('data', d => console.log(String(d).slice(0, 400)));
child.stdout.on('data', d => console.log(String(d).slice(0, 400)));
const exit = once(child, 'exit');
let browser, page;
try {
  for (let i = 0; i < 350; i++) {
    assert.equal(child.exitCode, null, 'desktop exited before attaching');
    const address = 'http://127.0.0.1:' + port;
    const info = await fetch(address + '/json/list')
      .then(r => r.json())
      .catch(() => []);
    if (i % 50 === 49)
      console.log(
        'WebView startup',
        info.map(t => [t.type, t.url.slice(0, 110)])
      );
    if (info.some(t => t.type === 'page' && t.url.includes('tauri.localhost'))) {
      browser = await chromium.connectOverCDP(address);
      const context = browser.contexts()[0];
      page = context.pages()[0] ?? (await context.waitForEvent('page', { timeout: 10000 }));
      console.log('Attached', page.url().slice(0, 120));
      await page.waitForURL(url => url.host === 'tauri.localhost', { timeout: 9000 });
      break;
    }
    await delay(80);
  }
  assert(page, 'the Tauri renderer should load');
  page.on('pageerror', e => console.error('webview', e.message));
  page.on('console', m => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 250));
  });
  page.setDefaultTimeout(12000);
  const theater = page.locator('.theater');
  await page.locator('[data-player-ready="true"],[role=alert]').first().waitFor();
  const timing = {
    loadMs: Math.round(performance.now() - start),
    mpvMs: Number(await theater.getAttribute('data-latency'))
  };
  console.log(timing);
  assert.equal(
    await theater.getAttribute('data-player-ready'),
    'true',
    await page.locator('body').innerText()
  );
  const seek = page.locator('.player-seek');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 0.25);
  await page.keyboard.press('Space');
  await delay(350);
  const paused = await seek.inputValue();
  await delay(400);
  assert.equal(await seek.inputValue(), paused);
  await page.keyboard.press('5');
  await page.waitForFunction(
    () => Math.abs(Number(document.querySelector('.player-seek')?.value) - 15) < 0.25
  );
  await delay(350);
  timing.seekMs = Number(await theater.getAttribute('data-latency'));
  console.log('Paused seek', await seek.inputValue(), timing);
  await page.keyboard.press('c');
  await page.locator('.player-panel select').first().selectOption({ index: 1 });
  await page.locator('.player-panel select').last().selectOption({ index: 1 });
  await delay(450);
  assert.equal(await page.locator('.player-panel select').first().inputValue(), '2');
  assert.equal(await page.locator('.player-panel select').last().inputValue(), '1');
  await page.keyboard.press('i');
  await page.screenshot({ path: join(root, 'player.png') });
  execFileSync(
    'pwsh',
    [
      '-NoProfile',
      '-File',
      join(desktop, 'scripts/check-native-frame.ps1'),
      '-PlayerId',
      String(child.pid),
      '-OutputPath',
      join(root, 'native.png')
    ],
    { windowsHide: true, timeout: 25000, stdio: 'inherit' }
  );
  console.log(await page.locator('.panel-body').innerText());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 15.25);
  await page.keyboard.press('d');
  await page.locator('.mini .dock-bar').waitFor();
  await page.locator('.sidebar nav button').nth(1).click();
  await page.locator('.dock-title').click();
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 15.25);
  await page.keyboard.press('f');
  await page.waitForFunction(() => innerWidth === screen.width);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => innerWidth < screen.width);
  if (process.env.VIRELO_TEST_HOLD) await delay(Number(process.env.VIRELO_TEST_HOLD));
  await page.keyboard.press('Escape');
  await theater.waitFor({ state: 'detached' });
  await page.locator('.sidebar nav button').first().click();
  await page.locator('.start').waitFor();
  await page.screenshot({ path: join(root, 'home.png') });
  console.log('PASS local playback, pause, seek, audio, subtitles, return');
  if (process.env.VIRELO_TEST_FORMATS) {
    const { formats } = await import('./formats.mjs');
    await formats(page, desktop, exe, env);
  }
  if (process.env.VIRELO_TEST_FULL) {
    process.env.VIRELO_LOG_LEVEL = 'silent';
    const { auditLibrary, auditServer, auditController } = await import('./library-audit.mjs');
    await auditLibrary(page, root, media);
    await auditServer(page, root, media);
    await auditController(page, root);
  }
} catch (error) {
  if (page) {
    console.log((await page.locator('body').innerText()).slice(0, 700));
    await page.screenshot({ path: join(root, 'failed.png') }).catch(() => {});
  }
  throw error;
} finally {
  await browser?.close();
  if (child.exitCode === null) child.kill();
  await exit;
}
