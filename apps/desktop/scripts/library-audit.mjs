import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { copyFile, mkdir, link, stat, utimes } from 'node:fs/promises';
import { join, toNamespacedPath } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createVireloServer } from '../../server/dist/server.js';
import { execFileSync } from 'node:child_process';
import { manage } from '../manager.mjs';

export async function auditLibrary(page, root, media) {
  const dir = join(root, 'library');
  await mkdir(join(dir, 'Season 1'), { recursive: true });
  await link(media, join(dir, 'Season 1', 'Local sample.mkv'));
  const db = new DatabaseSync(join(root, 'profile', 'desktop.sqlite'));
  try {
    db.prepare('INSERT INTO folders(path,label) VALUES(?,?)').run(toNamespacedPath(dir), 'Test clips');
  } finally {
    db.close();
  }
  await page.locator('.sidebar nav button').nth(1).click();
  await page.locator('.toolbar>.icon').click();
  const local = page.getByRole('button', { name: 'Local sample', exact: true });
  await local.waitFor();
  await page.waitForFunction(() => document.querySelector('.open-video img')?.naturalWidth > 0);
  await page.screenshot({ path: join(root, 'library.png') });
  await local.hover();
  await page.waitForFunction(() => {
    const preview = document.querySelector('.hover-preview');
    return preview instanceof HTMLVideoElement
      ? preview.muted && preview.currentTime > 0.05
      : preview?.naturalWidth > 0;
  });
  await page.locator('.sidebar-middle nav button').first().click();
  await page.locator('.directories>div button').first().click();
  const breadcrumbs = page.locator('.directories nav');
  await breadcrumbs.getByRole('button', { name: 'Season 1', exact: true }).waitFor();
  const centers = await breadcrumbs.locator('button, svg').evaluateAll(elements =>
    elements.map(element => {
      const box = element.getBoundingClientRect();
      return box.top + box.height / 2;
    })
  );
  assert.equal(centers.length, 3);
  assert.ok(Math.max(...centers) - Math.min(...centers) < 1, 'the root, separator and folder are vertically aligned');
  await breadcrumbs.screenshot({ path: join(root, 'breadcrumbs.png') });
  await breadcrumbs.getByRole('button', { name: 'Test clips', exact: true }).click();
  await breadcrumbs.waitFor({ state: 'detached' });
  await page.locator('.directories > div').getByRole('button', { name: /Season 1/ }).click();
  await local.waitFor();
  await page.locator('.card-tools .heart').click({ force: true });
  await page.waitForFunction(() => document.querySelector('.heart')?.getAttribute('aria-pressed') === 'true');
  await local.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to playlist' }).click();
  await page.locator('.context-playlist-panel').getByRole('button', { name: 'New playlist' }).click();
  await page.locator('dialog input').fill('Saturday');
  await page.locator('dialog input').press('Enter');
  await page.locator('dialog').waitFor({ state: 'hidden' });
  await page.locator('.sidebar nav button').nth(3).click();
  await page.locator('.playlists button').first().click();
  await page.getByRole('button', { name: 'Play all', exact: true }).click();
  await page.locator('[data-player-ready=true]').waitFor();
  await page.locator('.playback-queue[data-layout="vertical"] .playback-queue-item').waitFor();
  await page.getByRole('button', { name: 'Use horizontal queue' }).click();
  await page.getByRole('button', { name: 'Use vertical queue' }).click();
  await page.locator('.playback-queue[data-layout="vertical"]').waitFor();
  await page.keyboard.press('5');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 14);
  await page.keyboard.press('Escape');
  await page.locator('.sidebar nav button').first().click();
  await page.locator('.continue-shelf img').waitFor();
  await page.waitForFunction(() => document.querySelector('.continue-shelf img')?.naturalWidth > 0);
  await page.screenshot({ path: join(root, 'resume.png') });
  await page.locator('.side-bottom button').last().click();
  const folder = page.locator('.sidebar-middle').getByRole('button', { name: 'Test clips' });
  await folder.waitFor();
  await folder.click();
  await page.locator('.directories>div button').first().waitFor();
  await page.locator('.side-bottom button').last().click();
  assert.equal(await page.locator('select').count(), 0);
  await page.locator('.prefs .choice').first().focus();
  await page.keyboard.press('ArrowDown');
  await page.getByRole('listbox').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('listbox').waitFor({ state: 'detached' });
  for (const language of ['ja', 'zh-CN', 'ru', 'ko']) {
    await page.locator('.prefs .choice').first().click();
    if (language === 'zh-CN')
      await page.screenshot({ path: join(root, 'language-menu.png'), animations: 'disabled' });
    await page.locator('.choice-menu [data-value="' + language + '"]').click();
    await page.waitForFunction(locale => document.documentElement.lang === locale, language);
    assert.ok(await page.locator('.prefs').evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    await page.screenshot({ path: join(root, 'settings-' + language + '.png') });
  }
  await page.locator('.prefs .choice').first().click();
  await page.locator('.choice-menu [data-value="' + 'en' + '"]').click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert.equal(await page.getByText(/Virelo Desktop · AGPL/).count(), 0);
  await page.locator('.prefs').getByRole('button', { name: 'About', exact: true }).click();
  const about = page.locator('#settings-panel-about');
  await about.getByRole('heading', { name: 'About', exact: true }).waitFor();
  assert.equal(await about.getByRole('link', { name: 'Source code' }).getAttribute('href'), 'https://github.com/VireloHQ/Virelo');
  assert.equal(await about.getByRole('link', { name: 'AGPL-3.0-only' }).getAttribute('href'), '/LICENSE.txt');
  assert.equal(await about.getByRole('link', { name: 'Support Virelo' }).getAttribute('href'), 'https://buymeacoffee.com/riyoway');
  await about.getByText('Virelo Desktop · AGPL-3.0-only · Tauri · libmpv · FFmpeg', { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('.settings-about-intro img')?.naturalWidth > 0);
  assert.ok(await about.locator('.settings-about-name').evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 28));
  assert.equal(await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke('open_about_link', { link: 'unlisted' }).catch(error => error)
  ), 'invalid-action');
  await page.screenshot({ path: join(root, 'about.png') });
  const sidebarPreference = page.getByRole('switch', { name: 'Hide sidebar when playback starts' });
  await page.locator('.prefs').getByRole('button', { name: 'Playback', exact: true }).click();
  assert.equal(await sidebarPreference.isChecked(), true);
  await sidebarPreference.press('Space');
  assert.equal(await sidebarPreference.isChecked(), false);
  const nextClip = 'Second sample';
  await link(media, join(dir, 'Season 1', nextClip + '.mkv'));
  await page.locator('.sidebar nav').getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Scan now', exact: true }).click();
  await page.getByRole('button', { name: nextClip, exact: true }).waitFor();
  await page.getByRole('button', { name: 'Play as Shorts', exact: true }).click();
  await page.locator('.theater[data-shorts=true][data-player-ready=true]').waitFor();
  await page.locator('.shell[data-collapsed=false] .sidebar').waitFor();
  await page.waitForFunction(() => Number(document.querySelector('.short-progress')?.value) > 0.5);
  const picture = page.locator('.short-player .video-surface');
  await picture.click();
  await page.locator('.short-player[data-paused=true]').waitFor();
  await picture.click();
  await page.locator('.short-player[data-paused=false]').waitFor();
  assert.equal(await page.locator('.short-player .player-toolbar,.theater .screen').count(), 0);
  await page.locator('.short-actions').getByRole('button', { name: 'Mute', exact: true }).waitFor();
  await page
    .locator('.short-actions')
    .getByRole('button', { name: 'Picture in Picture', exact: true })
    .waitFor();
  const title = page.locator('.short-info h2');
  const initial = await title.textContent();
  await page.getByRole('button', { name: 'Next short', exact: true }).click();
  await page.waitForFunction(previous => document.querySelector('.short-info h2')?.textContent !== previous, initial);
  await page.locator('.short-player[data-player-ready=true]').waitFor();
  await page.keyboard.press('5');
  await page.waitForFunction(() => Number(document.querySelector('.short-progress')?.value) > 14);
  await picture.click();
  await page.locator('.short-player[data-paused=true]').waitFor();
  const current = await title.textContent();
  const progress = page.locator('.short-progress');
  const position = Number(await progress.inputValue());
  const shuffle = page.getByRole('button', { name: 'Shuffle', exact: true });
  const activeSlot = page.locator('.short-slot[data-active=true]');
  assert.equal(await shuffle.getAttribute('aria-pressed'), 'false');
  await shuffle.click();
  assert.equal(await shuffle.getAttribute('aria-pressed'), 'true');
  assert.equal(await activeSlot.evaluate(el => !!el.previousElementSibling), false);
  assert.equal(await title.textContent(), current);
  assert.equal(await page.locator('.short-player').getAttribute('data-paused'), 'true');
  assert.ok(Math.abs(Number(await progress.inputValue()) - position) < 0.5);
  await page.screenshot({ path: join(root, 'shorts-shuffle.png') });
  await shuffle.click();
  assert.equal(await shuffle.getAttribute('aria-pressed'), 'false');
  assert.equal(await activeSlot.evaluate(el => !!el.previousElementSibling), true);
  assert.equal(await title.textContent(), current);
  assert.ok(Math.abs(Number(await progress.inputValue()) - position) < 0.5);
  await page.keyboard.press('Escape');
  await page.locator('.theater').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Live TV', exact: true }).click();
  const tv = page.frameLocator('.tv-frame');
  await tv.getByRole('button', { name: 'Add playlist', exact: true }).click();
  await tv.getByText('Paste text', { exact: true }).waitFor();
  const portrait = join(dir, 'Portrait 1.mkv');
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=180x320:r=5:d=8',
    '-c:v', 'libx264', '-preset', 'ultrafast', portrait
  ], { windowsHide: true });
  for (let i = 2; i <= 6; i++) await link(portrait, join(dir, `Portrait ${i}.mkv`));
  await page.locator('.sidebar nav').getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Scan now', exact: true }).click();
  await page.getByRole('button', { name: 'Portrait 6', exact: true }).waitFor();
  const libraryDb = new DatabaseSync(join(root, 'profile', 'desktop.sqlite'));
  try {
    libraryDb.prepare("UPDATE videos SET position=2, duration=8, played=? WHERE title LIKE 'Portrait %'")
      .run(Date.now());
  } finally {
    libraryDb.close();
  }
  await page.locator('.sidebar nav').getByRole('button', { name: 'Home', exact: true }).click();
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ ...size, width: 900 });
  for (const name of ['Continue watching', 'Shorts']) {
    const label = name + ' titles';
    const row = page.getByRole('region', { name: label });
    const waitForScroll = right => page.waitForFunction(({ label, right }) =>
      [...document.querySelectorAll('.shelf-row')].some(row =>
        row.getAttribute('aria-label') === label && (right ? row.scrollLeft > 10 : row.scrollLeft <= 2)),
      { label, right });
    await row.getByRole('button', { name: 'Portrait 6', exact: true }).waitFor();
    await row.hover();
    await page.mouse.wheel(0, 270);
    await waitForScroll(true);
    await page.getByRole('button', { name: 'Scroll ' + name + ' left' }).click();
    await waitForScroll(false);
    await row.press('ArrowRight');
    await waitForScroll(true);
  }
  await page.screenshot({ path: join(root, 'home-shelves.png'), animations: 'disabled' });
  await page.setViewportSize(size);
  assert.equal(await page.locator('.shelf').filter({ has: page.getByRole('heading', { name: 'Recently added' }) })
    .locator('.shelf-row').count(), 0);
  const recentlyAdded = page.locator('.shelf').filter({ has: page.getByRole('heading', { name: 'Recently added' }) });
  const archive = join(root, 'archive');
  const archivedVideo = join(archive, 'Archived clip.mkv');
  await mkdir(archive);
  await copyFile(media, archivedVideo);
  await utimes(archivedVideo, new Date('2001-01-01T00:00:00Z'), new Date('2001-01-01T00:00:00Z'));
  const archiveDb = new DatabaseSync(join(root, 'profile', 'desktop.sqlite'));
  try {
    archiveDb.prepare('INSERT INTO folders(path,label) VALUES(?,?)').run(toNamespacedPath(archive), 'Archive');
  } finally {
    archiveDb.close();
  }
  await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('rescan'));
  await recentlyAdded.locator('.open-video').first().and(page.getByRole('button', { name: 'Archived clip', exact: true })).waitFor();
  console.log('PASS Home updates Recently added when a folder contains an older file');
  console.log('PASS Continue watching and Shorts horizontal shelves, wheel, buttons and keyboard');
  console.log('PASS hover, Play all, queue layouts, Shorts and Live TV import');
  console.log('PASS local library scan, thumbnail, favorites, playlists, watch history, locale switch');
}

export async function auditServer(page, root, media) {
  const server = await createVireloServer({
    dataDir: join(root, 'remote'),
    host: '127.0.0.1',
    port: 0,
    mediaPaths: []
  });
  const { app, db } = server;
  const secret = randomUUID();
  db.updateSettings({ libraryWatchEnabled: false, externalMetadataEnabled: false });
  const ids = [];
  const thumb = join(root, 'remote', 'thumbnails', 'test.jpg');
  await mkdir(join(root, 'remote', 'thumbnails'), { recursive: true });
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-nostdin', '-i', media, '-frames:v', '1', '-vf', 'scale=320:-2', thumb],
    { windowsHide: true }
  );
  for (const title of ['Available', 'Restricted']) {
    const dir = join(root, 'remote-' + title);
    await mkdir(join(dir, 'Week 1'), { recursive: true });
    const file = join(dir, 'Week 1', 'video.mkv');
    await link(media, file);
    const folder = db.addLibrary(dir, title);
    ids.push(folder.id);
    db.upsertMedia({
      library_id: folder.id,
      path: file,
      filename: 'video.mkv',
      title,
      sort_title: title,
      kind: 'video',
      series_title: null,
      season: null,
      episode: null,
      year: null,
      duration: 30,
      width: 1280,
      height: 720,
      video_codec: 'h264',
      audio_codec: 'aac',
      container: 'mkv',
      folder: 'Week 1',
      size: (await stat(file)).size,
      mtime: 1,
      thumbnail_path: thumb,
      poster_path: null,
      backdrop_path: null,
      overview: null,
      genres: null,
      external_id: null
    });
  }
  const send = (method, url, payload, cookie) =>
    app.inject({
      method,
      url,
      payload,
      remoteAddress: '127.0.0.1',
      headers: { 'x-virelo-request': '1', ...(cookie ? { cookie } : {}) }
    });
  try {
    const setup = await send('POST', '/api/auth/setup', { username: 'owner', password: secret });
    assert.equal(setup.statusCode, 200);
    const cookie = setup.headers['set-cookie'].split(';')[0];
    const account = await send(
      'POST',
      '/api/accounts',
      {
        username: 'viewer',
        password: secret,
        libraryIds: [ids[0]],
        permissions: { play: true, download: false, transcode: false }
      },
      cookie
    );
    assert.equal(account.statusCode, 201);
    const origin = await app.listen({ host: '127.0.0.1', port: 0 });
    await page.locator('.side-bottom').getByRole('button', { name: 'Connect to server' }).click();
    await page.locator('.connect-view input').first().fill(origin);
    await page.locator('.connect-view form .primary').click();
    await page.locator('[name=username]').fill('viewer');
    await page.locator('[name=password]').fill(secret);
    await page.locator('.connect-view form .primary').click();

    await page.locator('.open-video').first().waitFor();
    await page.waitForFunction(() => document.querySelector('.open-video img')?.naturalWidth > 0);
    assert.equal(await page.locator('.open-video').count(), 1);
    assert.doesNotMatch(await page.locator('body').innerText(), /Restricted|Local sample/);
    assert(!(await page.evaluate(pass => JSON.stringify({ ...localStorage }).includes(pass), secret)));
    await page.locator('.side-bottom').getByRole('button', { name: 'Settings' }).click();
    await page.locator('.prefs').waitFor();
    await page.locator('.sidebar-middle').getByRole('button', { name: 'Available' }).waitFor();
    assert.doesNotMatch(await page.locator('.sidebar-middle').innerText(), /Test clips|Restricted/);
    await page.locator('.sidebar-middle nav button').first().click();
    await page.locator('.directories>div button').first().click();
    await page.locator('.directories nav').waitFor();
    assert.equal(await page.locator('.open-video').count(), 1);
    await page.locator('.open-video').first().click();
    await page.locator('[data-player-ready=true]').waitFor();
    await page.keyboard.press('5');
    await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 14);
    assert.equal(
      (await send('PATCH', '/api/accounts/' + account.json().id, { enabled: false }, cookie)).statusCode,
      200
    );
    await page.locator('.theater').waitFor({ state: 'detached' });
    await page.locator('.continue-shelf').waitFor();
    assert.doesNotMatch(await page.locator('.content').innerText(), /Available|Restricted/);
    const denied = await send(
      'POST',
      '/api/accounts',
      { username: 'browse', password: secret, libraryIds: [ids[0]], permissions: { play: false } },
      cookie
    );
    assert.equal(denied.statusCode, 201);
    await page.locator('.side-bottom').getByRole('button', { name: 'Connect to server' }).click();
    await page.locator('.connect-view input').first().fill(origin);
    await page.locator('.connect-view form .primary').click();
    await page.locator('[name=username]').fill('browse');
    await page.locator('[name=password]').fill(secret);
    await page.locator('.connect-view form .primary').click();
    await page.locator('.open-video').first().click();
    await page.getByText('The server did not allow this action.', { exact: false }).waitFor();
    assert.equal(await page.locator('.theater').count(), 0);
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await page.locator('.continue-shelf').waitFor();
    console.log('PASS server login, scoped library, native range playback, seek, revocation');
  } finally {
    await app.close();
  }
}

export async function auditController(page, root) {
  const data = join(root, 'profile', 'Server');
  const button = name => page.getByRole('button', { name, exact: true }).first();
  try {
    await button('Local server').click();
    const start = button('Start server');
    await start.waitFor();
    await start.click();
    await button('Connect').waitFor({ timeout: 30000 });
    const state = await manage(data, { action: 'status' });
    assert.equal(state.current?.host, '127.0.0.1');
    assert.equal(state.current?.libraries.length, 0);
    assert.equal(state.current?.addresses.length, 0);
    await page.screenshot({ path: join(root, 'local-server.png') });
    await button('Connect').click();
    await page.locator('[name=username]').fill('test-owner');
    const password = randomUUID();
    await page.locator('[name=password]').fill(password);
    await page.locator('[name=repeat]').fill(password);
    await page.locator('.connect-view form .primary').click();
    await button('Disconnect').waitFor();
    assert.doesNotMatch(await page.locator('.content').innerText(), /Local sample/);
    const scan = await page.evaluateHandle(() => {
      const fetch = window.fetch;
      const ipc = Object.fromEntries(['save_server_folder', 'remote_scan_running', 'sources']
        .map(name => [name, window.__TAURI_INTERNALS__.convertFileSrc(name, 'ipc')]));
      const response = data => Promise.resolve(new Response(JSON.stringify(data), {
        headers: { 'content-type': 'application/json', 'Tauri-Response': 'ok' }
      }));
      const state = { remote: 0, polls: 0, finished: false, refreshed: false, close: () => { window.fetch = fetch; } };
      window.fetch = (url, options) => {
        if (url === ipc.save_server_folder) {
          state.remote = JSON.parse(options.body).remote;
          return response(true);
        }
        if (url === ipc.remote_scan_running) {
          state.polls++;
          return response(!state.finished);
        }
        if (url === ipc.sources && state.finished) state.refreshed = true;
        return fetch(url, options);
      };
      return state;
    });
    let remoteId;
    try {
      await button('Add server folder').click();
      await page.waitForFunction(state => state.polls >= 3, scan);
      assert.equal(await scan.evaluate(state => state.refreshed), false);
      remoteId = await scan.evaluate(state => { state.finished = true; return state.remote; });
      await page.waitForFunction(state => state.refreshed, scan);
    } finally {
      await scan.evaluate(state => state.close());
      await scan.dispose();
    }
    assert.equal(await page.evaluate(remote => window.__TAURI_INTERNALS__.invoke('remote_scan_running', { remote }), remoteId), false);
    console.log('PASS connected Home refreshes after a server scan instead of a fixed delay');
    await button('Disconnect').click();
    await page.locator('.continue-shelf').waitFor();
    console.log('PASS isolated desktop server, first administrator, local-only bind, return to library');
    await button('Full Virelo').click();
    await button('Open full library').waitFor();
    assert.equal(
      await page.locator('.content').getByRole('button', { name: 'Connect to server' }).count(),
      0
    );
    await page.locator('.side-bottom').getByRole('button', { name: 'Connect to server' }).click();
    const destination = page
      .locator('.connect-view .destination')
      .filter({ hasText: new URL(state.current.url).host });
    await destination.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByLabel('Connection name', { exact: true }).fill('Studio server');
    await page.locator('.connect-view form.row').getByRole('button', { name: 'Save', exact: true }).click();
    await destination.getByText('Studio server').waitFor();
    await button('Home').click();
    await button('Connect to server').click();
    await destination.getByText('Studio server').waitFor();
    const address = page.locator('.connect-view input').first();
    await address.fill('a'.repeat(32));
    await button('Join via WebRTC').waitFor();
    await address.fill(state.current.url);
    await button('Continue').waitFor();
    await destination.getByRole('button', { name: 'Remove' }).click();
    await destination.waitFor({ state: 'detached' });
    console.log('PASS shared connection input, recent server, saved alias and removal');
    await button('Full Virelo').click();
    const opened = page.context().waitForEvent('page', { timeout: 30000 });
    await button('Open full library').click();
    const full = await opened;
    full.setDefaultTimeout(20000);
    await full.waitForURL(url => url.origin === state.current.url);
    await full.locator('.account-entry-form').waitFor();
    await full.locator('.splash-screen').waitFor({ state: 'hidden' });
    await full.bringToFront();
    await full.locator('input[autocomplete=username]').fill('test-owner');
    await full.locator('input[type=password]').fill(password);
    assert.equal(await full.locator('input[autocomplete=username]').inputValue(), 'test-owner');
    assert.ok(
      (await full.locator('input[type=password]').inputValue()) === password,
      'test password entered'
    );
    await full.getByRole('button', { name: 'Sign in', exact: true }).click();
    await full.locator('.account-entry-form').waitFor({ state: 'detached' });
    await full.locator('.topbar-inner').waitFor();
    // Grant only the temporary fixture to this isolated server. Desktop
    // playback must use its own login, without a native library ID lookup.
    const video = await full.evaluate(
      async path => {
        async function api(route, body) {
          const result = await fetch(
            '/api/' + route,
            body
              ? {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'X-Virelo-Request': '1' },
                  body: JSON.stringify(body)
                }
              : {}
          );
          if (!result.ok) throw new Error(route + ' ' + result.status);
          return result.json();
        }
        await api('settings', {
          externalMetadataEnabled: false,
          externalImagesEnabled: false,
          libraryWatchEnabled: false,
          shortsIncludeLandscapes: true
        });
        await api('libraries', { path, label: 'Full mode' });
        await api('scan', {});
        for (let i = 0; i < 150; i++) {
          const media = await api('media');
          const sample = media.find(item => item.filename === 'Local sample.mkv');
          if (sample && media.length >= 2) return sample.id;
          await new Promise(done => setTimeout(done, 200));
        }
        throw new Error('No test video');
      },
      join(root, 'library')
    );
    await full.goto(state.current.url + '/title/' + video);
    await full.locator('.detail-actions button').first().click();
    await page.locator('.theater[data-player-ready=true]').waitFor({ timeout: 30000 });
    assert.equal(await full.locator('.player video').count(), 0);
    await page.keyboard.press('5');
    await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.value) > 14);
    await page.keyboard.press('i');
    await page.locator('.player-panel').getByText('1280 × 720', { exact: true }).waitFor();
    await page.locator('.player-panel').getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('.screen > header').getByRole('button', { name: 'Back', exact: true }).click();
    await page.locator('.theater').waitFor({ state: 'detached' });
    await full.locator('.detail-actions button').first().waitFor();
    await full.waitForFunction(async id => {
      const response = await fetch('/api/media/' + id);
      return (await response.json()).progress_position > 14;
    }, video);
    console.log('PASS native libmpv from the full library, seek, progress and back');
    await full.goto(state.current.url + '/shorts?startId=' + video);
    await page.locator('.theater[data-shorts=true][data-player-ready=true]').waitFor({ timeout: 30000 });
    const shuffle = page.getByRole('button', { name: 'Shuffle', exact: true });
    await shuffle.click();
    assert.equal(await shuffle.getAttribute('aria-pressed'), 'true');
    await shuffle.click();
    assert.equal(await shuffle.getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('Escape');
    await page.locator('.theater').waitFor({ state: 'detached' });
    await full.waitForURL(url => url.pathname === '/title/' + video);
    await full.locator('.detail-actions button').first().waitFor();
    console.log('PASS native Shorts shuffle in Full Virelo');
    await full.goto(state.current.url + '/settings#appearance');
    const layout = full.getByRole('button', { name: 'Navigation layout' });
    for (const name of ['Sidebar', 'Header']) {
      await layout.click();
      await full.getByRole('option', { name, exact: true }).click();
    }
    await full.getByText('Header items', { exact: true }).waitFor();
    await full.getByText('Metadata', { exact: true }).first().click();
    await full.getByText('Fetch online metadata across libraries').waitFor();
    assert.equal(await full.getByText('← Back to player').count(), 0);
    const closed = full.waitForEvent('close');
    await full.getByRole('button', { name: 'Switch to desktop player' }).click();
    await closed;
    await button('Home').click();
    await page.locator('.continue-shelf').waitFor();
    console.log('PASS full Virelo, navigation layouts, metadata settings and return to player');
  } finally {
    const { current } = await manage(data, { action: 'status' });
    if (current) await manage(data, { action: 'stop', identity: current.identity });
  }
}
