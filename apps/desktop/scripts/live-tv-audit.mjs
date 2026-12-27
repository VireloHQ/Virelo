import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

export async function auditLiveTv(page, root) {
  const stream = join(root, 'channel');
  await mkdir(stream);
  execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=320x180:r=20:d=30',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'ultrafast',
      '-g',
      '20',
      '-hls_time',
      '1',
      '-hls_playlist_type',
      'vod',
      'index.m3u8'
    ],
    { cwd: stream, windowsHide: true, timeout: 20000 }
  );
  const origin = 'https://fixture.example';
  await page.context().route(origin + '/**', async route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!/^index(?:[0-9]+\.ts|\.m3u8)$/.test(name)) return route.abort();
    return route.fulfill({
      contentType: name.endsWith('.ts') ? 'video/mp2t' : 'application/vnd.apple.mpegurl',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: await readFile(join(stream, name))
    });
  });
  const open = name => page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
  // The TV document has a separate origin. Seed a low player volume to
  // catch a fallback to the frame's own default, including on first play.
  await page.evaluate(() => {
    const key = 'virelo-playback-volume:v1';
    localStorage.setItem(key, JSON.stringify({ volume: 0.01, muted: false }));
    dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
  });
  await open('Live TV');
  const tv = page.frameLocator('.tv-frame');
  const addPlaylist = tv.getByRole('button', { name: 'Add playlist', exact: true });
  assert.equal(await addPlaylist.evaluate(button => getComputedStyle(button).borderTopLeftRadius), '10px');
  await addPlaylist.hover();
  const tooltip = tv.getByRole('tooltip', { name: 'Add playlist', exact: true });
  await tooltip.locator('[data-slot="overlay-arrow"]').waitFor();
  const [buttonBox, tipBox] = await Promise.all([addPlaylist.boundingBox(), tooltip.boundingBox()]);
  assert.ok(tipBox.x < buttonBox.x + buttonBox.width && tipBox.x + tipBox.width > buttonBox.x);
  assert.ok(tipBox.y + tipBox.height <= buttonBox.y + 1 || tipBox.y >= buttonBox.y + buttonBox.height - 1);
  await addPlaylist.click();
  const add = tv.getByRole('form', { name: 'Add playlist', exact: true });
  await add.getByRole('button', { name: 'Paste text', exact: true }).click();
  await add.getByLabel('Playlist name').fill('Fixture');
  await add.getByLabel('Playlist text').fill('#EXTM3U\n#EXTINF:-1,Station One\n' + origin + '/index.m3u8');
  await add.getByRole('button', { name: 'Add playlist' }).click();
  const channel = tv.getByRole('button', { name: 'Station One', exact: true });
  await channel.waitFor();
  await channel.click();
  const video = tv.locator('.live-tv-player video');
  await video.waitFor();
  const original = await video.elementHandle();
  const frame = await original.ownerFrame();
  const waitPlaying = async (time = 0) =>
    frame.waitForFunction(
      ({ node, time }) =>
        node.isConnected && !node.paused && node.readyState >= 2 && node.currentTime > time + 0.3,
      { node: original, time },
      { timeout: 15000 }
    );
  await waitPlaying();
  assert.equal(await video.evaluate(node => node.volume), 0.01);
  await video.hover();
  await tv.getByRole('button', { name: 'Volume', exact: true }).press('Enter');
  await tv.getByRole('dialog', { name: 'Volume', exact: true }).getByRole('button', { name: 'Mute', exact: true }).press('Space');
  await frame.waitForFunction(node => node.muted, original);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('virelo-playback-volume:v1')).muted);
  await page.keyboard.press('Escape');
  console.log('PASS local 1% volume reaches Live TV and mute returns to the local player');
  const source = await video.evaluate(node => {
    window.mediaResets = 0;
    for (const type of ['loadstart', 'emptied']) node.addEventListener(type, () => window.mediaResets++);
    return node.currentSrc;
  });
  const position = await video.evaluate(node => node.currentTime);
  await open('Library');
  const mini = tv.getByRole('group', { name: 'Miniplayer', exact: true });
  await mini.waitFor();
  await waitPlaying(position);
  await open('Settings');
  await page.locator('.prefs').waitFor();
  assert.equal(await video.evaluate((current, before) => current === before, original), true);
  assert.equal(await video.evaluate(node => node.currentSrc), source);
  assert.equal(await frame.evaluate(() => window.mediaResets), 0);
  await page.screenshot({ path: join(root, 'tv-mini.png') });
  await mini.press('ArrowLeft');
  await page.locator('.desktop-tv-dock[data-corner=bottom-left]').waitFor();
  await mini.press('ArrowRight');
  await page.locator('.desktop-tv-dock[data-corner=bottom-right]').waitFor();
  const iframe = await page.locator('.tv-frame').boundingBox();
  const bounds = await video.boundingBox();
  assert.ok(bounds.height > 90 && bounds.height < iframe.height);
  assert.ok(bounds.x >= iframe.x - 1 && bounds.x + bounds.width <= iframe.x + iframe.width + 1);
  await mini.hover();
  await mini.getByRole('button', { name: 'Pause', exact: true }).click();
  assert.equal(await video.evaluate(node => node.paused), true);
  await mini.getByRole('button', { name: 'Play', exact: true }).click();
  await waitPlaying();
  await mini.getByRole('button', { name: 'Expand player', exact: true }).click();
  await channel.waitFor();
  await waitPlaying();
  assert.equal(await frame.evaluate(() => window.mediaResets), 0);
  await open('Home');
  await mini.waitFor();
  await page
    .locator('.desktop-tv-dock')
    .evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)));
  await mini.hover();
  await mini.getByRole('button', { name: 'Close miniplayer' }).click();
  await page.locator('.tv-frame').waitFor({ state: 'detached' });
  console.log('PASS HLS playback continues through navigation, mini, pause, restore and close');
}
