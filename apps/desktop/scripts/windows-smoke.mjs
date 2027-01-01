// Exercise the compiled Tauri window with a fresh profile, without opening
// the owner's library, changing default applications or touching a CLI daemon.
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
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
  '-metadata:s:a:0',
  'language=eng',
  '-metadata:s:a:1',
  'language=jpn',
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
const start = performance.now();
const env = {
  ...process.env,
  VIRELO_TEST_PROFILE: join(root, 'profile'),
  WEBVIEW2_USER_DATA_FOLDER: join(root, 'webview'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=0 --mute-audio --lang=en-US'
};
const child = spawn(exe, [media], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env });
console.log({ root, pid: child.pid });
child.stderr.on('data', d => console.log(String(d).slice(0, 400)));
child.stdout.on('data', d => console.log(String(d).slice(0, 400)));
const exit = once(child, 'exit');
let browser, page;
try {
  for (let i = 0; i < 350; i++) {
    assert.equal(child.exitCode, null, 'desktop exited before attaching');
    let endpoint = await readFile(
      join(env.WEBVIEW2_USER_DATA_FOLDER, 'EBWebView', 'DevToolsActivePort'),
      'utf8'
    ).catch(() => '');
    if (!endpoint && process.env.GITHUB_ACTIONS === 'true') {
      // Hosted WebView2 can use Tauri's data directory instead of the
      // WEBVIEW2_USER_DATA_FOLDER supplied by the smoke harness.
      endpoint = await readFile(
        join(process.env.LOCALAPPDATA, 'dev.virelo.desktop', 'EBWebView', 'DevToolsActivePort'),
        'utf8'
      ).catch(() => '');
    }
    const [port, path] = endpoint.trim().split(/\r?\n/);
    if (i % 50 === 49) console.log('Waiting for WebView2 endpoint', { port });
    if (/^\d+$/.test(port) && path?.startsWith('/devtools/browser/')) {
      browser = await chromium.connectOverCDP('ws://127.0.0.1:' + port + path);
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
  await page.locator('.splash-screen').waitFor({ state: 'detached' });
  const seek = page.locator('.player-seek');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 0.25);
  const picture = page.locator('.screen .video-surface');
  const nativePlacement = await page.evaluateHandle(() => {
    const url = window.__TAURI_INTERNALS__.convertFileSrc('place', 'ipc');
    const fetch = window.fetch;
    let applied;
    window.fetch = (...args) => {
      if (args[0] !== url || typeof args[1]?.body !== 'string') return fetch(...args);
      const placement = JSON.parse(args[1].body);
      return fetch(...args).then(response => {
        if (response.ok) applied = placement;
        return response;
      });
    };
    return { get applied() { return applied; }, restore() { window.fetch = fetch; } };
  });
  async function assertNativePopover(popup, name) {
    await popup.and(page.locator('[data-over-native-video]')).waitFor();
    const [video, box] = await Promise.all([picture.boundingBox(), popup.boundingBox()]);
    const scale = await page.evaluate(() => devicePixelRatio);
    const x = ((Math.max(video.x, box.x) + Math.min(video.x + video.width, box.x + box.width)) / 2 - video.x) * scale;
    const y = ((Math.max(video.y, box.y) + Math.min(video.y + video.height, box.y + box.height)) / 2 - video.y) * scale;
    await page.waitForFunction(({ placement, x, y }) =>
      placement.applied?.cutouts.some(hole =>
        x >= hole.x && x < hole.x + hole.width && y >= hole.y && y < hole.y + hole.height
      ), { placement: nativePlacement, x, y });
    let lastError;
    for (let i = 0; i < 3; i++) {
      try {
        execFileSync('pwsh', [
          '-NoProfile', '-File', join(desktop, 'scripts/check-native-frame.ps1'),
          '-PlayerId', String(child.pid), '-OutputPath', join(root, name + '.png'),
          '-OccludedX', String(Math.round(x)), '-OccludedY', String(Math.round(y))
        ], { windowsHide: true, timeout: 25000, stdio: 'pipe' });
        assert.equal(await picture.locator('canvas').count(), 0, name + ' keeps native playback');
        return;
      } catch (error) {
        lastError = error;
        await delay(150);
      }
    }
    if (lastError.stderr) console.error(String(lastError.stderr));
    throw lastError;
  }
  await page.getByRole('button', { name: 'Volume', exact: true }).click();
  const volume = page.locator('.player-volume-popover');
  const slider = volume.getByRole('slider', { name: 'Volume' });
  await slider.waitFor();
  const beforeAdjust = Number(await seek.inputValue());
  await slider.press('ArrowDown');
  await assertNativePopover(volume, 'native-volume');
  await page.waitForFunction(start => Number(document.querySelector('.player-seek')?.value) > start + 0.5, beforeAdjust);
  await slider.press('Escape');
  await volume.waitFor({ state: 'detached' });
  await picture.focus();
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
  const bounds = await picture.boundingBox();
  await picture.click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Video actions' });
  await menu.waitFor();
  await menu.getByRole('menuitem', { name: 'Open file location', exact: true }).waitFor();
  assert.equal((await menu.getByRole('menuitem').last().innerText()).trim(), 'Open file location');
  const position = await menu.boundingBox();
  const pointer = bounds.x + bounds.width / 2;
  assert.ok(Math.min(Math.abs(position.x - pointer), Math.abs(position.x + position.width - pointer)) < 24);
  await assertNativePopover(menu, 'native-context');
  await menu.getByText('Settings', { exact: true }).click();
  await page
    .locator('.context-settings-menu:not([hidden])')
    .getByText('Playback speed', { exact: true })
    .waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  // Restore the paused frame without another seek or playback.
  await page.waitForFunction(probe => probe.applied?.cutouts.length === 0, nativePlacement);
  assert.ok(Math.abs(Number(await seek.inputValue()) - 15) < 0.25);
  await page.keyboard.press('Shift+F10');
  await menu.getByText('Rewind 10 seconds', { exact: true }).click();
  await page.waitForFunction(() => Math.abs(Number(document.querySelector('.player-seek')?.value) - 5) < 0.5);
  await page.keyboard.press('5');
  console.log('PASS video context menu, pointer alignment, settings, keyboard and rewind');
  const settings = page.locator('.player-controls').getByRole('button', { name: 'Playback settings', exact: true });
  const audioMenu = page.getByRole('dialog', { name: 'Audio', exact: true });
  const subtitlesMenu = page.getByRole('dialog', { name: 'Subtitles', exact: true });
  const openAudio = async () => {
    await settings.click();
    await page.getByRole('menu', { name: 'Settings', exact: true }).getByRole('menuitem', { name: 'Audio', exact: true }).click();
    await audioMenu.getByRole('slider', { name: /Audio delay/ }).waitFor();
  };
  await openAudio();
  await assertNativePopover(audioMenu, 'native-audio');
  await audioMenu.locator('button[aria-pressed]').nth(1).click();
  await openAudio();
  await audioMenu.locator('button[aria-pressed]').nth(1).and(audioMenu.locator('button[aria-pressed="true"]')).waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  await subtitlesMenu.getByRole('button', { name: 'Open subtitle file', exact: true }).waitFor();
  await subtitlesMenu.getByRole('slider', { name: /Subtitle delay/ }).waitFor();
  await subtitlesMenu.locator('button[aria-pressed]').nth(1).click();
  await page.keyboard.press('c');
  await subtitlesMenu.locator('button[aria-pressed]').nth(1).and(subtitlesMenu.locator('button[aria-pressed="true"]')).waitFor();
  assert.ok(await page.evaluate(() => ['audio', 'subtitles'].every(kind =>
    JSON.parse(localStorage.getItem('virelo-playback-' + kind + ':v1') || 'null')?.selection
  )));
  assert.equal(await page.locator('.player-panel').count(), 0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('i');
  await page.locator('.player-panel dl').waitFor();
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
  await picture.focus();
  await page.keyboard.press('Space');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 15.25);
  await page.mouse.move(10, 10);
  // Sample a slowed transition so CI can observe intermediate native bounds.
  await theater.evaluate(node => node.style.setProperty('--dur-player-mode', '750ms'));
  const miniPlacement = await page.evaluateHandle(() => {
    const url = window.__TAURI_INTERNALS__.convertFileSrc('place', 'ipc');
    const fetch = window.fetch;
    const frames = [];
    window.fetch = (...args) => {
      const animation = document.querySelector('.theater.mini')?.getAnimations()
        .find(item => item.id === 'virelo-playback-mode');
      if (args[0] === url && animation?.playState === 'running' && typeof args[1]?.body === 'string') {
        const { rect } = JSON.parse(args[1].body);
        if (rect.width && rect.height) frames.push(rect);
      }
      return fetch(...args);
    };
    return { finish() { window.fetch = fetch; return frames; } };
  });
  await page.keyboard.press('d');
  const compact = page.getByRole('group', { name: 'Miniplayer', exact: true });
  await compact.waitFor();
  await page.mouse.move(10, 10);
  await page.locator('.mini[data-native-mini=true]').waitFor();
  await compact.evaluate(node =>
    Promise.all(node.closest('.playback-dock').getAnimations().map(animation => animation.finished))
  );
  const frames = await miniPlacement.evaluate(probe => probe.finish());
  await miniPlacement.dispose();
  await theater.evaluate(node => node.style.removeProperty('--dur-player-mode'));
  assert.ok(frames.length >= 3, 'native video receives intermediate animation bounds: ' + JSON.stringify(frames));
  assert.ok(frames.every(rect => Math.abs(rect.width / rect.height - 16 / 9) < 0.02));
  assert.ok(frames.at(-1).width < frames[0].width * 0.85, 'the native picture shrinks continuously');
  assert.equal(await page.locator('.mini canvas').count(), 0);
  // Reverse a minimize halfway through. A surviving dock transform would
  // compound the restore transform and throw the picture outside the window.
  await page.keyboard.press('d');
  await picture.waitFor();
  await picture.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  await theater.evaluate(el => el.style.setProperty('--dur-player-mode', '750ms'));
  await page.keyboard.press('d');
  await compact.waitFor();
  await theater.evaluate(el => {
    const slide = el.getAnimations().find(a => a.id === 'virelo-playback-mode');
    slide.pause();
    slide.currentTime = 375;
  });
  await page.keyboard.press('d');
  await picture.waitFor();
  assert.equal(await theater.evaluate(el => el.getAnimations().some(a => a.id === 'virelo-playback-mode')), false);
  await picture.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  await theater.evaluate(el => el.style.removeProperty('--dur-player-mode'));
  await page.keyboard.press('d');
  await compact.waitFor();
  await theater.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  await compact.hover();
  await page.locator('.mini canvas[data-ready=true]').waitFor();
  await compact.evaluate(node =>
    Promise.all(
      node
        .closest('.playback-dock')
        .getAnimations()
        .map(animation => animation.finished.catch(() => {}))
    )
  );
  const boxes = await compact.evaluate(node => {
    const box = node.getBoundingClientRect(),
      expand = node.querySelector('.miniplayer-expand').getBoundingClientRect(),
      close = node.querySelector('.miniplayer-close').getBoundingClientRect();
    return [expand.top - box.top, close.top - box.top, expand.left - box.left, box.right - close.right];
  });
  assert.ok(
    boxes.every(offset => Math.abs(offset) < 2),
    'expand and close align to the top corners'
  );
  // On small displays the default layout starts with the sidebar collapsed.
  const windowBar = page.locator('.desktop-window-bar');
  const showSidebar = windowBar.getByRole('button', { name: 'Show sidebar', exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  await page.locator('.sidebar nav button').nth(1).click();
  await compact.hover();
  await compact.locator('.miniplayer-expand').click();
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 15.25);
  const original = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await windowBar.getByRole('button', { name: 'Maximize window', exact: true }).click();
  await windowBar.getByRole('button', { name: 'Restore window', exact: true }).click();
  await windowBar.getByRole('button', { name: 'Maximize window', exact: true }).waitFor();
  await page.waitForFunction(({ width,height }) => innerWidth === width && innerHeight === height, original);
  await windowBar.getByRole('button', { name: 'Back', exact: true }).waitFor();
  const footer = page.locator('.screen > header');
  const frame = await picture.boundingBox();
  assert.ok((await footer.boundingBox()).y >= frame.y + frame.height);
  // Leave enough playback time to observe the idle controls on slow runners.
  await picture.focus();
  await page.keyboard.press('0');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) < 3);
  const play = page.locator('.player-transport').getByRole('button', { name: 'Play', exact: true });
  if (await play.isVisible()) await play.click();
  const fullscreen = page.locator(
    '.player-tools > button:is([aria-label="Fullscreen"],[aria-label="Exit fullscreen"])'
  );
  const enterLabel = await fullscreen.getAttribute('aria-label');
  assert(enterLabel);
  await page.keyboard.press('f');
  await page.waitForFunction(
    ({ trigger, label }) =>
      trigger.getAttribute('aria-label') !== label &&
      innerWidth === screen.width &&
      innerHeight === screen.height,
    { trigger: await fullscreen.elementHandle(), label: enterLabel }
  );
  await windowBar.waitFor({ state: 'hidden' });
  await footer.waitFor({ state: 'detached' });
  async function assertFullPicture(controlsVisible) {
    await page.waitForFunction(({ probe, controlsVisible }) => {
      const placement = probe.applied;
      if (!placement) return false;
      const { rect, cutouts } = placement;
      const fillsViewport = rect.x === 0 && rect.y === 0 &&
        rect.width === Math.round(innerWidth * devicePixelRatio) &&
        rect.height === Math.round(innerHeight * devicePixelRatio);
      const bottomControls = cutouts.some(hole => hole.width === rect.width && hole.y + hole.height === rect.height);
      const surface = document.querySelector('.theater .screen > .video-surface');
      const cursorHidden = surface && getComputedStyle(surface).cursor === 'none';
      return fillsViewport && cursorHidden === !controlsVisible &&
        placement.cursorHidden === !controlsVisible &&
        (controlsVisible ? bottomControls : cutouts.length === 0);
    }, { probe: nativePlacement, controlsVisible });
  }
  await assertFullPicture(true);
  await theater.and(page.locator('.hidden-transport')).waitFor();
  await assertFullPicture(false);
  await delay(350);
  assert.ok(await theater.and(page.locator('.hidden-transport')).isVisible());
  await page.mouse.move(80, 80);
  await fullscreen.waitFor();
  await assertFullPicture(true);
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    ({ trigger, label, width, height }) =>
      trigger.getAttribute('aria-label') === label && innerWidth === width && innerHeight === height,
    { trigger: await fullscreen.elementHandle(), label: enterLabel, ...original }
  );
  await windowBar.waitFor();
  await footer.waitFor();
  await nativePlacement.evaluate(probe => probe.restore());
  await nativePlacement.dispose();
  console.log('PASS window bar controls and full-size native picture with no fullscreen title bars');
  await page.getByRole('button', { name: 'Hide queue', exact: true }).click();
  await page.locator('.playback-queue').waitFor({ state: 'detached' });
  await page.locator('.shell[data-collapsed=true]').waitFor();
  await showSidebar.click();
  await page.locator('.shell[data-collapsed=false]').waitFor();
  await page.locator('.shell').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const sidebarWidth = () => page.locator('#desktop-sidebar').evaluate(el => el.offsetWidth);
  const initialWidth = await sidebarWidth();
  const divider = page.getByRole('separator', { name: 'Resize sidebar', exact: true });
  const handle = await divider.boundingBox();
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 32, y, { steps: 8 });
  await page.mouse.up();
  assert.equal(await sidebarWidth(), initialWidth + 32);
  await divider.press('ArrowLeft');
  await page.waitForFunction(width => document.getElementById('desktop-sidebar')?.offsetWidth === width, initialWidth + 16);
  const resized = await sidebarWidth();
  assert.equal(resized, initialWidth + 16);
  assert.equal(await page.evaluate(() => Number(localStorage.getItem('virelo.desktop.sidebar-width'))), resized);
  assert.ok(Math.abs((await picture.boundingBox()).x - resized - 16) < 1);
  const queue = page.locator('.theater > .playback-queue');
  async function checkQueuePlacement(open, layout) {
    // Slow down the compositor response to reproduce the native video covering
    // controls before the WebView receives confirmation of the new bounds.
    const gate = await page.evaluateHandle(() => {
      const url = window.__TAURI_INTERNALS__.convertFileSrc('place', 'ipc');
      const fetch = window.fetch;
      let count = 0;
      let unblock;
      const wait = new Promise(resolve => { unblock = resolve; });
      window.fetch = (...args) => {
        if (args[0] !== url) return fetch(...args);
        count++;
        return wait.then(() => fetch(...args));
      };
      return {
        get count() { return count; },
        release() { window.fetch = fetch; unblock(); }
      };
    });
    try {
      await open();
      await queue.and(page.locator('[data-layout="' + layout + '"]')).waitFor({ state: 'attached' });
      await page.waitForFunction(gate => gate.count > 0, gate);
      await delay(300);
      assert.equal(await queue.isVisible(), false, 'the queue waits for the native video to move');
    } finally {
      await gate.evaluate(gate => gate.release());
      await gate.dispose();
    }
    await queue.waitFor();
    const box = await queue.boundingBox();
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    assert.ok(box && viewport.width - box.x - box.width >= 10 && viewport.height - box.y - box.height >= 10);
    const scale = await page.evaluate(() => devicePixelRatio);
    const bounds = [box.x, box.y, box.x + box.width, box.y + box.height]
      .map(value => Math.round(value * scale)).join(',');
    execFileSync('pwsh', [
      '-NoProfile', '-File', join(desktop, 'scripts/check-native-frame.ps1'),
      '-PlayerId', String(child.pid), '-OutputPath', join(root, 'queue-' + layout + '.png'),
      '-QueueBounds', bounds
    ], { windowsHide: true, timeout: 25000, stdio: 'inherit' });
  }
  await checkQueuePlacement(() => page.getByRole('button', { name: 'Show queue', exact: true }).click(), 'vertical');
  await checkQueuePlacement(() => queue.getByRole('button', { name: 'Use horizontal queue' }).click(), 'horizontal');
  await checkQueuePlacement(() => queue.getByRole('button', { name: 'Use vertical queue' }).click(), 'vertical');
  console.log('PASS native video stays clear of both queue layouts even when placement is delayed');
  // Only the CDP session that sets the emulated size can clear it.
  // Later PiP checks need WebView2 to track the real window again.
  const metrics = await page.context().newCDPSession(page);
  async function checkQueueAtViewport(width, height) {
    await metrics.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 0 });
    await page.waitForFunction(() => {
      const queue = document.querySelector('.theater > .playback-queue');
      const picture = document.querySelector('.screen .video-surface');
      return queue?.dataset.videoClear === 'vertical' &&
        getComputedStyle(queue).visibility === 'visible' &&
        picture.getBoundingClientRect().right < queue.getBoundingClientRect().left;
    });
    assert.ok(await queue.getByRole('button', { name: 'Hide queue', exact: true }).isVisible());
    const clipped = await theater.locator('.screen .player-toolbar button').evaluateAll(buttons =>
      buttons.find(button => {
        const bounds = button.getBoundingClientRect();
        const player = button.closest('.player').getBoundingClientRect();
        return bounds.left < player.left || bounds.right > player.right ||
          bounds.top < player.top || bounds.bottom > player.bottom;
      })?.getAttribute('aria-label')
    );
    assert.equal(clipped, undefined, 'playback controls fit beside the queue');
  }
  await checkQueueAtViewport(820, original.height);
  await checkQueueAtViewport(760, 480);
  const narrowPicture = await picture.boundingBox();
  await picture.click({ button: 'right', position: { x: narrowPicture.width - 8, y: narrowPicture.height - 8 } });
  await menu.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const contextSettings = page.locator('.context-settings-menu:not([hidden])');
  await contextSettings.getByRole('menuitem', { name: 'Picture', exact: true }).click();
  const pictureSettings = contextSettings.getByRole('group', { name: 'Video fit' });
  await pictureSettings.waitFor();
  for (const popup of [menu, contextSettings]) {
    const box = await popup.boundingBox();
    assert.ok(box.x >= 8 && box.y >= 8 && box.x + box.width <= 752 && box.y + box.height <= 472);
  }
  const fit = pictureSettings.getByRole('button', { name: 'Fit', exact: true });
  const fill = pictureSettings.getByRole('button', { name: 'Fill', exact: true });
  const brightness = contextSettings.getByRole('slider', { name: 'Brightness' });
  const reset = contextSettings.getByRole('button', { name: 'Reset adjustments' });
  assert.equal(await fit.getAttribute('aria-pressed'), 'true');
  assert.equal(await brightness.evaluate(input => getComputedStyle(input).appearance), 'none');
  await fill.click();
  assert.equal(await fill.getAttribute('aria-pressed'), 'true');
  await contextSettings.getByRole('button', { name: 'Rotate clockwise', exact: true }).click();
  await brightness.press('ArrowRight');
  assert.equal(await brightness.getAttribute('aria-valuetext'), '101%');
  await reset.click();
  assert.equal(await fit.getAttribute('aria-pressed'), 'true');
  assert.equal(await brightness.getAttribute('aria-valuetext'), '100%');
  await contextSettings.getByRole('button', { name: 'Back to playback settings' }).click();
  await contextSettings.getByRole('menuitem', { name: 'Advanced', exact: true }).click();
  await contextSettings.getByRole('slider', { name: /Zoom/ }).waitFor();
  await contextSettings.getByLabel('Hardware decoding', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  console.log('PASS the shared Picture settings fit at the window edge and keep native adjustments available');
  await checkQueueAtViewport(original.width, original.height);
  await metrics.send('Emulation.clearDeviceMetricsOverride');
  await metrics.detach();
  console.log('PASS the open queue and playback controls fit when the window narrows and expands');
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
  await page.locator('.shell[data-collapsed=true]').waitFor();
  const pipWindow = page.context().waitForEvent('page', { timeout: 20000 });
  await page.getByRole('button', { name: 'Picture in Picture', exact: true }).click();
  const pip = await pipWindow;
  const pipPlayer = pip.locator('.pip-player');
  await pipPlayer.waitFor();
  const restore = pip.getByRole('button', { name: 'Restore player' });
  await pipPlayer.and(pip.locator('[data-controls-visible="false"]')).waitFor();
  assert.equal(await pip.locator('footer').count(), 0);
  assert.equal(await pipPlayer.locator('button').count(), 3);
  assert.ok(await pipPlayer.locator('button').evaluateAll(buttons =>
    buttons.every(button => getComputedStyle(button).backgroundColor === 'rgba(0, 0, 0, 0)')
  ));
  const viewport = () => pip.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const initialPip = await viewport();
  assert.ok(Math.abs(initialPip.width / initialPip.height - 16 / 9) < 0.02);
  await pip.mouse.move(18, 18);
  await pipPlayer.and(pip.locator('[data-controls-visible="true"]')).waitFor();
  await pip.keyboard.press('Tab');
  const corner = await pip.locator('.pip-resize').boundingBox();
  await pip.mouse.move(corner.x + 5, corner.y + 5);
  await pip.mouse.down();
  await pip.mouse.move(corner.x + 61, corner.y + 37, { steps: 7 });
  await pip.mouse.up();
  await pip.waitForFunction(width => innerWidth > width + 20, initialPip.width);
  const resizedPip = await viewport();
  assert.ok(Math.abs(resizedPip.width / resizedPip.height - 16 / 9) < 0.02);
  const [backBounds, closeBounds, playBounds] = await Promise.all([
    restore.boundingBox(),
    pip.getByRole('button', { name: 'Close', exact: true }).boundingBox(),
    pipPlayer.locator('.pip-play').boundingBox()
  ]);
  assert.ok(backBounds.x < 12 && backBounds.y < 12);
  assert.ok(closeBounds.y < 12 && closeBounds.x + closeBounds.width > resizedPip.width - 12);
  assert.ok(playBounds.y + playBounds.height > resizedPip.height - 12);
  await delay(700);
  execFileSync(
    'pwsh',
    [
      '-NoProfile',
      '-File',
      join(desktop, 'scripts/check-native-frame.ps1'),
      '-PlayerId',
      String(child.pid),
      '-OutputPath',
      join(root, 'pip.png'),
      '-Pip'
    ],
    { windowsHide: true, timeout: 25000, stdio: 'inherit' }
  );
  await pip.mouse.move(18, 18);
  await restore.click();
  await page.locator('.theater[data-pip=false]').waitFor();
  console.log('PASS separate native PiP, restore, sidebar and queue toggles');
  if (process.env.VIRELO_TEST_HOLD) await delay(Number(process.env.VIRELO_TEST_HOLD));
  await page.keyboard.press('Escape');
  await theater.waitFor({ state: 'detached' });
  await page.locator('.shell[data-collapsed=false]').waitFor();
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
    const { auditLibrary, auditServer, auditController, auditInvitations } = await import('./library-audit.mjs');
    const { auditLiveTv } = await import('./live-tv-audit.mjs');
    await auditLibrary(page, root, media, true);
    await auditLiveTv(page, root);
    await auditServer(page, root, media);
    await auditController(page, root);
    await auditInvitations(page, root);
  }
  await page.locator('.side-bottom').getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Startup and close', exact: true }).click();
  const startup = page.getByRole('switch', { name: 'Start Virelo with Windows' });
  const tray = page.getByRole('switch', { name: 'Close to the system tray' });
  await startup.waitFor();
  await page.waitForFunction(() => !document.querySelector('#settings-panel-startup input')?.disabled);
  // Startup changes the current user's account. Exercise registration only on a fresh hosted runner.
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted') {
    assert.equal(await startup.isChecked(), false);
    await startup.press('Space');
    await page.waitForFunction(() => document.querySelector('#settings-panel-startup input')?.checked);
    await startup.press('Space');
    await page.waitForFunction(() => !document.querySelector('#settings-panel-startup input')?.checked);
  }
  assert.equal(await tray.isChecked(), false);
  await tray.press('Space');
  await page.waitForFunction(() => localStorage.getItem('virelo.desktop.close-to-tray') === 'yes');
  await page.locator('.desktop-window-close').click();
  // A hidden player still has a visible single-instance message target.
  // Match the actual Virelo window instead of the process's first HWND.
  function waitForMainWindow(visible) {
    execFileSync('pwsh', ['-NoProfile', '-Command', `
      Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class PlayerVisibility {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint owner);
    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hwnd);
    public static bool Matches(uint pid, bool visible) {
        IntPtr window = IntPtr.Zero;
        while ((window = FindWindowEx(IntPtr.Zero, window, "Tauri Window", "Virelo")) != IntPtr.Zero) {
            uint owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner == pid) return IsWindowVisible(window) == visible;
        }
        return false;
    }
}
'@
      for ($i = 0; $i -lt 100; $i++) {
        if ([PlayerVisibility]::Matches(${child.pid}, $${visible})) { exit 0 }
        Start-Sleep -Milliseconds 100
      }
      throw 'Unexpected main window visibility'
    `], { windowsHide: true, timeout: 20000 });
  }
  waitForMainWindow(false);
  execFileSync(exe, [], { cwd: root, env, windowsHide: true, timeout: 15000 });
  waitForMainWindow(true);
  assert.equal(await tray.isChecked(), true);
  await tray.press('Space');
  await page.waitForFunction(() => localStorage.getItem('virelo.desktop.close-to-tray') === 'no');
  console.log('PASS startup settings, close to tray, single-instance restore and opt out');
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
