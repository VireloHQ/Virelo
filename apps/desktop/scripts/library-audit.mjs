import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { copyFile, mkdir, link, stat, utimes } from 'node:fs/promises';
import { join, toNamespacedPath } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createVireloServer } from '../../server/dist/server.js';
import { execFileSync } from 'node:child_process';
import { manage } from '../manager.mjs';

export async function auditLibrary(page, root, media, checkTrackPreferences = false) {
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
  const folderNavigation = page.getByRole('navigation', { name: 'Folder navigation', exact: true });
  const seasonFolder = folderNavigation.locator('.folder-row:not(.crumbs)')
    .getByRole('button', { name: /Season 1/ });
  await seasonFolder.click();
  const breadcrumbs = folderNavigation.locator('.crumbs');
  await breadcrumbs.getByRole('button', { name: 'Season 1', exact: true }).waitFor();
  const centers = await breadcrumbs.locator('button').evaluateAll(elements =>
    elements.map(element => {
      const box = element.getBoundingClientRect();
      return box.top + box.height / 2;
    })
  );
  assert.equal(centers.length, 2);
  assert.ok(
    Math.max(...centers) - Math.min(...centers) < 1,
    'the root and active folder chips are vertically aligned'
  );
  await breadcrumbs.screenshot({ path: join(root, 'breadcrumbs.png') });
  await breadcrumbs.getByRole('button', { name: 'All folders', exact: true }).click();
  await seasonFolder.click();
  await local.waitFor();
  await page.locator('.card-tools .heart').click({ force: true });
  await page.waitForFunction(() => document.querySelector('.heart')?.getAttribute('aria-pressed') === 'true');
  await local.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open file location', exact: true }).waitFor();
  const cardMenu = page.locator('.media-context-menu').getByRole('menuitem');
  assert.match((await cardMenu.first().innerText()).trim(), /^(Play now|Resume playback)$/);
  assert.equal((await cardMenu.nth(1).innerText()).trim(), 'Play from beginning');
  await page.getByRole('menuitem', { name: 'Add to playlist' }).click();
  await page.locator('.context-playlist-panel').getByRole('button', { name: 'New playlist' }).click();
  await page.locator('dialog input').fill('Saturday');
  await page.locator('dialog input').press('Enter');
  await page.locator('dialog').waitFor({ state: 'hidden' });
  await page.locator('.sidebar nav button').nth(3).click();
  await page.locator('.playlists button').first().click();
  await page.getByRole('button', { name: 'Play all', exact: true }).click();
  await page.locator('[data-player-ready=true]').waitFor();
  if (checkTrackPreferences) {
    const settings = page.locator('.screen').getByRole('button', { name: 'Playback settings' });
    await settings.click();
    await page.getByRole('menuitem', { name: 'Audio', exact: true }).click();
    await page.getByRole('dialog', { name: 'Audio' }).getByRole('button', { name: /Japanese/, pressed: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('menuitem', { name: 'Subtitles', exact: true }).click();
    await page.getByRole('dialog', { name: 'Subtitles' }).locator('button[aria-pressed="true"]').filter({ hasNotText: 'Off' }).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('.screen .video-surface').focus();
    console.log('PASS audio and subtitle choices carry over to a file with the same track layout');
  }
  await page.locator('.playback-queue[data-layout="vertical"] .playback-queue-item').waitFor();
  await page.locator('.playback-queue-item').first().click({ button: 'right' });
  const location = page.getByRole('menuitem', { name: 'Open file location', exact: true });
  await location.waitFor();
  assert.match(await location.evaluate(item => item.nextElementSibling?.textContent ?? ''), /^Remove/);
  await page.keyboard.press('Escape');
  await location.waitFor({ state: 'detached' });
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
  // A local miniplayer must not subtract a second dock height from the TV guide.
  await page.locator('.continue-shelf .open-video').first().click();
  await page.locator('.theater[data-player-ready=true]').waitFor();
  await page.keyboard.press('d');
  await page.locator('.theater.mini').waitFor();
  await page.getByRole('button', { name: 'Live TV', exact: true }).click();
  await page.frameLocator('.tv-frame').getByRole('heading', { name: 'Live TV', exact: true }).waitFor();
  const frameHeight = await page.locator('.tv-frame').evaluate(frame => frame.clientHeight);
  await page.locator('.theater.mini .miniplayer-controls').hover();
  await page.locator('.theater.mini .miniplayer-close').click();
  await page.locator('.theater').waitFor({ state: 'detached' });
  assert.equal(await page.locator('.tv-frame').evaluate(frame => frame.clientHeight), frameHeight);
  await page.locator('.sidebar nav button').first().click();
  await page.locator('.side-bottom button').last().click();
  const folder = page.locator('.sidebar-middle').getByRole('button', { name: 'Test clips' });
  await folder.waitFor();
  await folder.click();
  await seasonFolder.waitFor();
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
  assert.equal(
    await about.getByRole('link', { name: 'Source code' }).getAttribute('href'),
    'https://github.com/VireloHQ/Virelo'
  );
  assert.equal(await about.getByRole('link', { name: 'AGPL-3.0-only' }).getAttribute('href'), '/LICENSE.txt');
  assert.equal(
    await about.getByRole('link', { name: 'Support Virelo' }).getAttribute('href'),
    'https://buymeacoffee.com/riyoway'
  );
  await about
    .getByText('Virelo Desktop · AGPL-3.0-only · Tauri · libmpv · FFmpeg', { exact: true })
    .waitFor();
  await page.waitForFunction(() => document.querySelector('.settings-about-intro img')?.naturalWidth > 0);
  assert.ok(
    await about
      .locator('.settings-about-name')
      .evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 28)
  );
  assert.equal(
    await page.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke('open_about_link', { link: 'unlisted' }).catch(error => error)
    ),
    'invalid-action'
  );
  await page.screenshot({ path: join(root, 'about.png') });
  const sidebarPreference = page.getByRole('switch', { name: 'Hide sidebar when playback starts' });
  await page.locator('.prefs').getByRole('button', { name: 'Playback', exact: true }).click();
  assert.equal(await sidebarPreference.isChecked(), true);
  await sidebarPreference.press('Space');
  assert.equal(await sidebarPreference.isChecked(), false);
  const nextClip = 'Second sample';
  await link(media, join(dir, 'Season 1', nextClip + '.mkv'));
  await page.locator('.sidebar nav').getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: nextClip, exact: true }).waitFor();
  await page.locator('.sidebar nav').getByRole('button', { name: 'Home', exact: true }).click();
  const latest = page.locator('.shelf').filter({ has: page.getByRole('heading', { name: 'Recently added' }) });
  await latest.locator('.open-video').first().and(page.getByRole('button', { name: nextClip, exact: true })).waitFor();
  console.log('PASS a new file in a watched folder appears in Library and Recently added');
  await page.locator('.sidebar nav').getByRole('button', { name: 'Library', exact: true }).click();
  const shortPreview = await page.evaluateHandle(() => {
    let found = false;
    const selector = '.short-slot .art, .short-slot video';
    const check = () => { found ||= Boolean(document.querySelector(selector)); };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return { finish() { observer.disconnect(); return found; } };
  });
  await page.getByRole('button', { name: 'Play as Shorts', exact: true }).click();
  await page.locator('.theater[data-shorts=true][data-player-ready=true]').waitFor();
  await page.locator('.shell[data-collapsed=false] .sidebar').waitFor();
  await page.waitForFunction(() => Number(document.querySelector('.short-progress')?.value) > 0.5);
  const picture = page.locator('.short-player .video-surface');
  await picture.click({ button: 'right' });
  const shortLocation = page.getByRole('menuitem', { name: 'Open file location', exact: true });
  await shortLocation.waitFor();
  await page.keyboard.press('Escape');
  await shortLocation.waitFor({ state: 'detached' });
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
  await page.waitForFunction(
    previous => document.querySelector('.short-info h2')?.textContent !== previous,
    initial
  );
  await page.locator('.short-player[data-player-ready=true]').waitFor();
  assert.equal(await shortPreview.evaluate(audit => audit.finish()), false,
    'opening and switching Shorts keep thumbnail elements out of the playback stage');
  await shortPreview.dispose();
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
  execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=180x320:r=5:d=8',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      portrait
    ],
    { windowsHide: true }
  );
  for (let i = 2; i <= 6; i++) await link(portrait, join(dir, `Portrait ${i}.mkv`));
  await page.locator('.sidebar nav').getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Portrait 6', exact: true }).waitFor();
  const libraryDb = new DatabaseSync(join(root, 'profile', 'desktop.sqlite'));
  try {
    libraryDb
      .prepare("UPDATE videos SET position=2, duration=8, played=? WHERE title LIKE 'Portrait %'")
      .run(Date.now());
  } finally {
    libraryDb.close();
  }
  await page.locator('.sidebar nav').getByRole('button', { name: 'Home', exact: true }).click();
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const metrics = await page.context().newCDPSession(page);
  await metrics.send('Emulation.setDeviceMetricsOverride', {
    width: 900, height: size.height, mobile: false, deviceScaleFactor: 0
  });
  for (const name of ['Continue watching', 'Shorts']) {
    const label = name + ' titles';
    const row = page.getByRole('region', { name: label });
    const waitForScroll = right =>
      page.waitForFunction(
        ({ label, right }) =>
          [...document.querySelectorAll('.shelf-row')].some(
            row =>
              row.getAttribute('aria-label') === label && (right ? row.scrollLeft > 10 : row.scrollLeft <= 2)
          ),
        { label, right }
      );
    await row.getByRole('button', { name: 'Portrait 6', exact: true }).waitFor();
    // Wait for the Home entrance and shelf layout before the first wheel event.
    await row.evaluate(async el => {
      const grid = el.querySelector('.movie-grid');
      await Promise.all(grid.getAnimations().map(animation => animation.finished.catch(() => {})));
    });
    await page.getByRole('button', { name: 'Scroll ' + name + ' right' }).waitFor();
    await row.hover();
    await page.mouse.wheel(0, 270);
    await waitForScroll(true);
    await page.getByRole('button', { name: 'Scroll ' + name + ' left' }).click();
    await waitForScroll(false);
    await row.press('ArrowRight');
    await waitForScroll(true);
  }
  await page.screenshot({ path: join(root, 'home-shelves.png'), animations: 'disabled' });
  await metrics.send('Emulation.clearDeviceMetricsOverride');
  await metrics.detach();
  await page.waitForFunction(({ width, height }) => innerWidth === width && innerHeight === height, size);
  assert.equal(
    await page
      .locator('.shelf')
      .filter({ has: page.getByRole('heading', { name: 'Recently added' }) })
      .locator('.shelf-row')
      .count(),
    0
  );
  const recentlyAdded = page
    .locator('.shelf')
    .filter({ has: page.getByRole('heading', { name: 'Recently added' }) });
  const archive = join(root, 'archive');
  const archivedVideo = join(archive, 'Archived clip.mkv');
  await mkdir(archive);
  await copyFile(media, archivedVideo);
  await utimes(archivedVideo, new Date('2001-01-01T00:00:00Z'), new Date('2001-01-01T00:00:00Z'));
  const archiveDb = new DatabaseSync(join(root, 'profile', 'desktop.sqlite'));
  try {
    archiveDb
      .prepare('INSERT INTO folders(path,label) VALUES(?,?)')
      .run(toNamespacedPath(archive), 'Archive');
  } finally {
    archiveDb.close();
  }
  await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('rescan'));
  await recentlyAdded
    .locator('.open-video')
    .first()
    .and(page.getByRole('button', { name: 'Archived clip', exact: true }))
    .waitFor();
  await auditLibraryPreferences(page);
  await auditFolderNavigation(page);
  console.log('PASS Home updates Recently added when a folder contains an older file');
  console.log('PASS Continue watching and Shorts horizontal shelves, wheel, buttons and keyboard');
  console.log('PASS hover, Play all, queue layouts, Shorts and Live TV import');
  console.log('PASS local library scan, thumbnail, favorites, playlists, watch history, locale switch');
}

async function auditLibraryPreferences(page) {
  const nav = page.locator('#desktop-sidebar > nav').first();
  const prefs = page.locator('.prefs');
  const navigate = name => nav.getByRole('button', { name, exact: true }).click();
  const settings = async section => {
    await page.locator('.side-bottom').getByRole('button', { name: 'Settings', exact: true }).click();
    await prefs.getByRole('button', { name: section, exact: true }).click();
  };
  const toggle = async (name, before) => {
    const control = prefs.getByRole('switch', { name, exact: true, checked: before });
    await control.press('Space');
    await prefs.getByRole('switch', { name, exact: true, checked: !before }).waitFor();
  };
  await settings('Local folders');
  await toggle('Show Test clips on Home', true);
  await navigate('Home');
  await page.getByRole('button', { name: 'Archived clip', exact: true }).waitFor();
  await page.getByRole('region', { name: 'Continue watching titles' }).waitFor({ state: 'detached' });
  const shortsShelf = page.getByRole('region', { name: 'Shorts titles' });
  await shortsShelf.waitFor({ state: 'detached' });
  const switchColor = name => prefs.getByRole('switch', { name, exact: true }).evaluate(async input => {
    const control = input.closest('.switch').querySelector('.switch__control');
    getComputedStyle(control).backgroundColor;
    await Promise.all(control.getAnimations().map(animation => animation.finished));
    return getComputedStyle(control).backgroundColor;
  });
  await settings('Shorts');
  const unselectedSwitchColor = await switchColor('Include landscape videos');
  await toggle('Include landscape videos', false);
  const selectedSwitchColor = await switchColor('Include landscape videos');
  assert.notEqual(selectedSwitchColor, unselectedSwitchColor);
  await navigate('Home');
  const landscape = shortsShelf.locator('.video-item').filter({
    has: page.getByRole('button', { name: 'Archived clip', exact: true })
  }).locator('.poster');
  await landscape.waitFor();
  const box = await landscape.boundingBox();
  assert.ok(Math.abs(box.width / box.height - 9 / 16) < 0.02);
  const image = landscape.locator('img');
  await image.waitFor();
  const source = await image.getAttribute('src');
  assert.ok(source?.startsWith('blob:'));
  const shelfNames = () => shortsShelf.locator('.open-video').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label')));
  const before = await shelfNames();
  await navigate('Library');
  await navigate('Home');
  await image.waitFor();
  assert.equal(await image.getAttribute('src'), source);
  assert.deepEqual(await shelfNames(), before);
  await settings('Shorts');
  await toggle('Include landscape videos', true);
  await navigate('Home');
  await shortsShelf.waitFor({ state: 'detached' });
  await navigate('Library');
  const portrait = page.getByRole('button', { name: 'Portrait 6', exact: true });
  await portrait.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await portrait.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Play from beginning', exact: true }).waitFor();
  assert.equal(await page.getByRole('menuitem', { name: /^(Hide from|Show (on|in)) (Home|Shorts)$/ }).count(), 0);
  await page.keyboard.press('Escape');
  await settings('Shorts');
  await toggle('Show Test clips in Shorts', true);
  await navigate('Shorts');
  await page.getByRole('heading', { name: 'No Shorts yet', exact: true }).waitFor();
  await page.locator('.workspace .content').getByRole('button', { name: 'Settings', exact: true }).click();
  await toggle('Show Test clips in Shorts', false);
  await settings('Sidebar');
  assert.equal(await switchColor('Show folders'), selectedSwitchColor);
  assert.equal(await switchColor('Show Favorites'), selectedSwitchColor);
  await prefs.getByRole('button', { name: 'Reorder Favorites', exact: true }).focus();
  await page.keyboard.press('Space');
  await prefs.locator('[data-header-item="favorites"][data-dragging="true"]').waitFor();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.keyboard.press('ArrowUp');
  await page.getByText('Position 2 of 7.', { exact: true }).waitFor({ state: 'attached' });
  await page.keyboard.press('Space');
  await prefs.locator('.header-setup-items li:nth-child(2)[data-header-item="favorites"]').waitFor();
  assert.deepEqual((await nav.getByRole('button').allTextContents()).slice(0, 3), ['Home', 'Favorites', 'Library']);
  await toggle('Show Favorites', true);
  await toggle('Show folders', true);
  await page.reload();
  await nav.getByRole('button', { name: 'Home', exact: true }).waitFor();
  assert.equal(await nav.getByRole('button', { name: 'Favorites', exact: true }).count(), 0);
  assert.equal(await page.locator('.sidebar-middle').isVisible(), false);
  await settings('Sidebar');
  await toggle('Show Favorites', false);
  assert.deepEqual((await nav.getByRole('button').allTextContents()).slice(0, 3), ['Home', 'Favorites', 'Library']);
  await prefs.getByRole('button', { name: 'Reset to default', exact: true }).click();
  await settings('Local folders');
  await toggle('Show Test clips on Home', false);
  await navigate('Home');
  await page.getByRole('region', { name: 'Shorts titles' }).getByRole('button', { name: 'Portrait 6', exact: true }).waitFor();
  console.log('PASS local feed visibility, folder controls and saved sidebar preferences');
}

async function auditFolderNavigation(page) {
  const sidebar = page.locator('#desktop-sidebar');
  const folderToggle = sidebar.getByRole('button', { name: 'Folders', exact: true });
  await folderToggle.click();
  await page.locator('#desktop-sidebar-folders').waitFor({ state: 'hidden' });
  await folderToggle.click();
  await page.locator('#desktop-sidebar-folders').waitFor({ state: 'visible' });
  const library = () => sidebar.getByRole('button', { name: 'Library', exact: true }).click();
  const folder = page.getByRole('navigation', { name: 'Library selection', exact: true })
    .getByRole('button', { name: 'Test clips', exact: true });
  const folders = page.getByRole('navigation', { name: 'Folder navigation', exact: true });
  const sample = page.getByRole('button', { name: 'Local sample', exact: true });
  const headingStyle = name => page.getByRole('heading', { name, level: 1, exact: true }).evaluate(heading => {
    const style = getComputedStyle(heading);
    const moving = document.getAnimations().some(animation =>
      animation.effect?.target?.contains(heading) && animation.effect.getKeyframes().some(frame =>
        'translate' in frame || 'transform' in frame || 'opacity' in frame));
    return { size: style.fontSize, lineHeight: style.lineHeight, moving };
  });
  await sidebar.getByRole('button', { name: 'Favorites', exact: true }).click();
  const favorites = await headingStyle('Favorites');
  assert.equal(favorites.moving, false);
  await library();
  assert.deepEqual(await headingStyle('Library'), favorites);
  await folder.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open folder', exact: true }).click();
  const season = folders.getByRole('button', { name: /^Season 1/ });
  await season.waitFor();
  await sample.waitFor({ state: 'detached' });
  await season.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const rename = page.getByRole('dialog', { name: 'Rename folder', exact: true });
  await rename.getByRole('textbox', { name: 'Display name' }).fill('First season');
  await rename.getByRole('button', { name: 'Save' }).click();
  const renamed = folders.getByRole('button', { name: /^First season/ });
  await renamed.waitFor();
  await renamed.click();
  await sample.waitFor();
  await folders.locator('.crumbs').getByRole('button', { name: 'First season', exact: true }).waitFor();
  const toggle = async () => {
    await sidebar.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.prefs').getByRole('button', { name: 'Local folders', exact: true }).click();
    await page.getByRole('switch', { name: 'Include videos from subfolders' }).press('Space');
  };
  await toggle();
  await library();
  await folder.click();
  await sample.waitFor();
  await toggle();
  const changeView = async name => {
    await sidebar.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.prefs').getByRole('button', { name: 'Appearance', exact: true }).click();
    const picker = page.getByRole('combobox', { name: 'Library view', exact: true });
    const menu = page.getByRole('listbox', { name: 'Library view', exact: true });
    assert.equal(await menu.count(), 0);
    await picker.click();
    await menu.waitFor();
    const [anchor, bounds] = await Promise.all([picker.boundingBox(), menu.boundingBox()]);
    assert.ok(anchor && bounds && Math.abs(anchor.x - bounds.x) < 2 && Math.abs(anchor.width - bounds.width) < 2);
    assert.ok(bounds.y >= anchor.y + anchor.height - 1 || bounds.y + bounds.height <= anchor.y + 1);
    await menu.getByRole('option', { name, exact: true }).click();
    await menu.waitFor({ state: 'detached' });
  };
  await changeView('Explorer view');
  await library();
  const explorer = page.getByRole('region', { name: 'Explorer view', exact: true });
  assert.ok(await explorer.getByRole('button', { name: 'All libraries', exact: true }).evaluate(button => {
    const icon = button.querySelector('svg')?.getBoundingClientRect();
    return !!icon && icon.left - button.getBoundingClientRect().left < 18;
  }));
  const address = explorer.getByRole('combobox', { name: 'Path', exact: true });
  await explorer.getByRole('button', { name: 'Expand Test clips', exact: true }).waitFor();
  await address.fill('/Test clips/Season 1');
  await address.press('Enter');
  await sample.waitFor();
  await page.getByRole('heading', { name: 'First season', exact: true }).waitFor();
  await explorer.getByRole('button', { name: 'Parent folder', exact: true }).click();
  await sample.waitFor({ state: 'detached' });
  await explorer.getByRole('button', { name: 'Back', exact: true }).click();
  await sample.waitFor();
  await changeView('Grid view');
  await library();
  await folder.waitFor();
  await sidebar.getByRole('button', { name: 'Home', exact: true }).click();
  await page.locator('.continue-shelf').waitFor();
  console.log('PASS shared Grid navigation, Explorer address/history, folder context actions, and descendant filter');
}

async function auditInlinePlayer(page, full) {
  const player = full.locator('.player.native-playback');
  await full.locator('.player.native-playback[data-player-ready="true"]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('.theater').count(), 0);
  assert.equal(await player.locator('video').count(), 0);
  const stage = player.locator('.video-stage');
  await stage.waitFor();
  await player.focus();
  const controls = player.locator('.player-controls .player-transport');
  await controls.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  await full.keyboard.press('Space');
  await controls.getByRole('button', { name: 'Play', exact: true }).waitFor();
  // Exercise the web handler directly, independently of OS mouse routing to libmpv.
  const box = await stage.boundingBox();
  await stage.dispatchEvent('contextmenu', {
    button: 2, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2
  });
  const menu = full.getByRole('menu', { name: 'Video actions' });
  await menu.getByRole('menuitem', { name: 'Rewind 10 seconds' }).waitFor();
  assert.equal(await menu.getByRole('menuitem', { name: 'Open file location' }).count(), 0);
  await full.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  const seek = player.locator('.player-seek');
  const before = Number(await seek.inputValue());
  await full.keyboard.press('ArrowRight');
  await full.waitForFunction(position =>
    Number(document.querySelector('.native-playback .player-seek')?.value) > position + 4, before);
  await full.keyboard.press('5');
  await full.waitForFunction(() => Number(document.querySelector('.native-playback .player-seek')?.value) > 14);
  return player;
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
    const connect = page.locator('.server-address');
    await connect.locator('input').first().fill(origin);
    await page.waitForFunction(() => {
      const row = document.querySelector('.server-address-entry');
      const address = row?.querySelector('input')?.getBoundingClientRect();
      const submit = row?.querySelector('button')?.getBoundingClientRect();
      return address && submit && address.right <= submit.left && Math.abs(address.top - submit.top) < 2;
    });
    await connect.getByLabel('Connection name').fill('test');
    const opening = page.context().waitForEvent('page');
    await connect.getByRole('button', { name: 'Connect', exact: true }).click();
    const full = await opening;
    full.setDefaultTimeout(15000);
    await full.waitForURL(url => url.origin === origin);
    await full.locator('.splash-screen').waitFor({ state: 'hidden' });
    await full.bringToFront();
    const signIn = async name => {
      await full.locator('input[autocomplete=username]').fill(name);
      await full.locator('input[type=password]').fill(secret);
      await full.getByRole('button', { name: 'Sign in', exact: true }).click();
      await full.locator('.topbar-inner').waitFor();
    };
    const local = full.locator('[data-local-player]');
    await local.waitFor();
    assert.deepEqual(
      await local.evaluate(button => {
        const style = getComputedStyle(button);
        const iconStyle = getComputedStyle(button.querySelector('svg'));
        return [
          style.appearance,
          style.borderTopWidth,
          style.boxShadow,
          style.justifyContent,
          style.alignItems,
          iconStyle.width,
          iconStyle.height
        ];
      }),
      ['none', '0px', 'none', 'center', 'center', '28px', '28px']
    );
    await signIn('viewer');
    await full.goto(origin + '/library');
    await full.locator('.topbar-inner').waitFor();
    assert.doesNotMatch(await full.locator('body').innerText(), /Restricted|Local sample/);
    const available = await full.evaluate(async () => (await fetch('/api/media')).json());
    assert.deepEqual(
      available.map(item => item.title),
      ['Available']
    );
    const deniedCommand = await full.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke('sources').then(
        () => false,
        () => true
      )
    );
    assert.equal(deniedCommand, true, 'server windows cannot access the local library');
    assert.equal(await page.locator('.connect-view [name=password],.online-dot').count(), 0);
    assert(!(await page.evaluate(pass => JSON.stringify({ ...localStorage }).includes(pass), secret)));
    await full.locator('.splash-screen').waitFor({ state: 'hidden' });
    const headerChrome = button => {
      const style = getComputedStyle(button);
      return [style.borderRadius, style.borderTopWidth, style.boxShadow, style.justifyContent];
    };
    assert.deepEqual(
      await local.evaluate(headerChrome),
      await full.locator('.topbar-actions .settings-button').evaluate(headerChrome)
    );
    await full.locator('.folder-nav').getByRole('button', { name: /Week 1/ }).click();
    await full.locator('.media-card').first().click({ button: 'right' });
    await full.getByRole('menuitem', { name: 'Open details' }).waitFor();
    await full.getByRole('menuitem', { name: 'Add to playlist' }).waitFor();
    await full.screenshot({ path: join(root, 'server-library.png'), animations: 'disabled' });
    await full.keyboard.press('Escape');
    await full.evaluate(() => {
      window.sameDocument = true;
    });
    const watchSplash = (view, selector) => view.evaluate(selector => {
      delete document.body.dataset.seenDesktopSplash;
      const observer = new MutationObserver(() => {
        if (document.querySelector(selector)) {
          document.body.dataset.seenDesktopSplash = 'true';
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }, selector);
    await watchSplash(page, '.desktop-switch-splash');
    await watchSplash(full, '[data-desktop-mode-splash]');
    await local.click();
    await page.locator('body[data-seen-desktop-splash]').waitFor();
    await page.locator('.continue-shelf').waitFor();
    await page.locator('.sidebar').getByRole('button', { name: 'Connect to server' }).click();
    const active = page.locator('.active-server .destination');
    await active.getByText('test', { exact: true }).waitFor();
    const card = await active.evaluate(node => ({
      width: node.getBoundingClientRect().width,
      border: getComputedStyle(node).borderTopWidth
    }));
    assert.ok(card.width <= 440 && card.border === '1px');
    const input = page.getByRole('textbox', { name: 'Server address or WebRTC invitation' });
    await input.focus();
    assert.equal(await input.evaluate(node => getComputedStyle(node).outlineOffset), '-2px');
    await page.screenshot({ path: join(root, 'connected-server.png'), animations: 'disabled' });
    await active.locator('button.link').click();
    await full.locator('body[data-seen-desktop-splash]').waitFor();
    await full.waitForFunction(() => document.visibilityState === 'visible');
    assert.equal(await full.evaluate(() => window.sameDocument), true);
    assert.equal(new URL(full.url()).pathname, '/library');
    assert.equal(await full.locator('.account-entry-form').count(), 0);
    await local.click();
    await page.locator('.continue-shelf').waitFor();
    await page.locator('.sidebar').getByRole('button', { name: 'Connect to server' }).click();
    await connect
      .locator('input')
      .first()
      .fill(origin + '/');
    await connect.getByRole('button', { name: 'Connect', exact: true }).click();
    await full.waitForFunction(() => document.visibilityState === 'visible');
    assert.equal(await full.evaluate(() => window.sameDocument), true);
    await full.goto(origin + '/title/' + available[0].id);
    await full.locator('.detail-actions button').first().click();
    const player = await auditInlinePlayer(page, full);
    assert.equal(
      (await send('PATCH', '/api/accounts/' + account.json().id, { enabled: false }, cookie)).statusCode,
      200
    );
    await player.waitFor({ state: 'detached' });
    await full.waitForURL(url => !url.pathname.startsWith('/watch/'));
    await full.goto(origin);
    await full.locator('.account-entry-form').waitFor();
    const denied = await send(
      'POST',
      '/api/accounts',
      { username: 'browse', password: secret, libraryIds: [ids[0]], permissions: { play: false } },
      cookie
    );
    assert.equal(denied.statusCode, 201);
    await signIn('browse');
    await full.goto(origin + '/watch/' + available[0].id);
    await full.getByRole('heading', { name: 'Playback is disabled' }).waitFor();
    assert.equal(await player.count(), 0);
    assert.equal(await page.locator('.theater').count(), 0);
    await local.click();
    await page.locator('.continue-shelf').waitFor();
    await page.getByRole('button', { name: 'Connect to server', exact: true }).click();
    const closed = full.waitForEvent('close');
    await active.getByRole('button', { name: 'Disconnect' }).click();
    await closed;
    await page.locator('.top .resume-server').waitFor({ state: 'detached' });
    await page
      .locator('.destination')
      .filter({ hasText: 'test' })
      .getByRole('button', { name: 'Remove' })
      .click();
    console.log(
      'PASS real server library, active saved and typed connection reuse, access revocation and local switch'
    );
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
    const opened = page.context().waitForEvent('page', { timeout: 30000 });
    await button('Connect').click();
    const full = await opened;
    full.setDefaultTimeout(20000);
    await full.waitForURL(url => url.origin === state.current.url);
    await full.locator('.account-entry-form').waitFor();
    await full.locator('.splash-screen').waitFor({ state: 'hidden' });
    await full.bringToFront();
    await full.getByRole('heading', { name: 'Create administrator' }).waitFor();
    await full.getByRole('button', { name: 'Edit profile picture' }).waitFor();
    const password = randomUUID();
    await full.locator('input[autocomplete=username]').fill('test-owner');
    await full.locator('#sign-in-password').fill(password);
    await full.locator('#sign-in-confirm').fill(password);
    await full.getByRole('button', { name: 'Create administrator', exact: true }).click();
    await full.locator('.topbar-inner').waitFor();
    assert.doesNotMatch(await full.locator('body').innerText(), /Local sample/);
    console.log('PASS isolated local server, original Virelo administrator form and private libraries');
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
    const player = await auditInlinePlayer(page, full);
    // The timeline moves optimistically. Wait for libmpv to report the seek.
    await full.waitForFunction(async id => {
      const response = await fetch('/api/media/' + id);
      return (await response.json()).progress_position > 14;
    }, video);
    await full.keyboard.press('Escape');
    await player.waitFor({ state: 'detached' });
    await full.waitForURL(url => url.pathname === '/title/' + video);
    await full.locator('.detail-actions button').first().waitFor();
    console.log('PASS native libmpv from the full library, seek, progress and back');
    await full.goto(state.current.url + '/shorts?startId=' + video);
    await full.locator('.short-stage .player.native-playback[data-player-ready="true"]').waitFor({ timeout: 30000 });
    await player.locator('.short-player-controls').getByRole('button', { name: 'Next short' }).waitFor();
    assert.equal(await player.locator('video').count(), 0);
    assert.equal(await page.locator('.theater').count(), 0);
    await full.keyboard.press('Escape');
    await player.waitFor({ state: 'detached' });
    await full.waitForURL(url => url.pathname === '/title/' + video);
    await full.locator('.detail-actions button').first().waitFor();
    console.log('PASS native playback with server Shorts controls');
    await full.goto(state.current.url + '/settings#appearance');
    const layout = full.getByRole('button', { name: 'Navigation layout' });
    for (const name of ['Sidebar', 'Header']) {
      await layout.click();
      await full.getByRole('option', { name, exact: true }).click();
      if (name === 'Sidebar' && await full.evaluate(() => innerWidth >= 901)) {
        const rail = full.locator('.app-shell[data-navigation="sidebar"] .topbar-actions');
        const settings = await rail.locator('.settings-button').boundingBox();
        const search = await rail.locator('.header-search-shell').boundingBox();
        const buttons = await rail.locator('[data-local-player],.communication-trigger,.profile-trigger')
          .evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
        assert.ok(settings.width === search.width && settings.y >= search.y + search.height);
        assert.equal(buttons.length, 3);
        assert.ok(buttons.every(top => top === buttons[0] && top >= settings.y + settings.height));
      }
    }
    await full.getByText('Header items', { exact: true }).waitFor();
    await full.getByText('Metadata', { exact: true }).first().click();
    await full.getByText('Fetch online metadata across libraries').waitFor();
    assert.equal(await full.getByText('← Back to player').count(), 0);
    assert.equal(await full.locator('.settings-sidebar [data-switch-mode]').count(), 0);
    await full.locator('[data-local-player]').click();
    await page.locator('.continue-shelf').waitFor();
    await button('Connect to server').click();
    const destination = page.locator('.destination').filter({ hasText: new URL(state.current.url).host });
    await destination.getByRole('button', { name: 'Save', exact: true }).click();
    await page.locator('.destination-editor input').fill('Studio server');
    await page.locator('.destination-editor').getByRole('button', { name: 'Save' }).click();
    await page.locator('.top .resume-server').getByText('Studio server').waitFor();
    await page.locator('.top .resume-server').click();
    await full.waitForFunction(() => document.visibilityState === 'visible');
    await full.getByText('Fetch online metadata across libraries').waitFor();
    await full.locator('[data-local-player]').click();
    await page.locator('.continue-shelf').waitFor();
    await button('Connect to server').click();
    const closed = full.waitForEvent('close');
    await destination.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await closed;
    await page.locator('.top .resume-server').waitFor({ state: 'detached' });
    await destination.getByRole('button', { name: 'Remove' }).click();
    await destination.waitFor({ state: 'detached' });
    console.log('PASS resume via header, navigation layouts, metadata settings and return to desktop');
    await button('Local server').click();
    const stop = page.locator('.server-view').getByRole('button', { name: 'Stop server', exact: true });
    const confirmation = page.getByRole('alertdialog', { name: 'Stop server', exact: true });
    await stop.click();
    await confirmation.getByText('Stop the server and interrupt playback?').waitFor();
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    await confirmation.waitFor({ state: 'detached' });
    assert.equal((await manage(data, { action: 'status' })).current?.identity, state.current.identity);
    await stop.click();
    await confirmation.getByRole('button', { name: 'Stop server', exact: true }).click();
    await page.getByRole('heading', { name: 'Server stopped', exact: true }).waitFor();
    console.log('PASS in-app server confirmation cancels safely and stops on approval');
  } finally {
    const { current } = await manage(data, { action: 'status' });
    if (current) await manage(data, { action: 'stop', identity: current.identity });
  }
}

// Only stub the outbound invitation launch. No fixture should contact a real
// signalling room or share a library in CI.
export async function auditInvitations(page, root) {
  const connect = () =>
    page.locator('.side-bottom').getByRole('button', { name: 'Connect to server' }).click();
  const input = page.locator('.server-address input').first();
  const joinRoom = page.getByRole('button', { name: 'Join via WebRTC', exact: true });
  const row = page.locator('.destination').filter({ hasText: 'Studio WebRTC' });
  const room = '0123456789abcdef'.repeat(2);
  const base = 'https://app.virelo.dev/#share=' + room;
  const history = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('virelo.desktop.servers.v2') || '[]'));
  const intercept = () =>
    page.evaluateHandle(() => {
      const calls = [];
      const original = window.fetch;
      const target = window.__TAURI_INTERNALS__.convertFileSrc('full_ui', 'ipc');
      window.fetch = (url, options) => {
        if (url !== target) return original(url, options);
        const { share } = JSON.parse(options.body);
        calls.push(share);
        return Promise.resolve(
          new Response(JSON.stringify(share), {
            headers: { 'content-type': 'application/json', 'Tauri-Response': 'ok' }
          })
        );
      };
      return {
        calls,
        close() {
          window.fetch = original;
        }
      };
    });
  await connect();
  const first = await intercept();
  await input.fill(room);
  const save = page.getByLabel('Save this invitation on this device');
  assert.ok(await save.isChecked());
  await page.getByLabel('Connection name', { exact: true }).fill('Studio WebRTC');
  await joinRoom.click();
  await row.waitFor();
  await page.locator('.resume-server').getByText('Studio WebRTC', { exact: true }).waitFor();
  assert.deepEqual(await first.evaluate(state => state.calls), [base]);
  await first.evaluate(state => state.close());
  await first.dispose();
  await page.reload();
  await page.locator('.shell').waitFor();
  const showSidebar = page.locator('.desktop-window-bar').getByRole('button', { name: 'Show sidebar', exact: true });
  if (await showSidebar.isVisible()) await showSidebar.click();
  await connect();
  await row.getByText('Studio WebRTC', { exact: true }).waitFor();
  assert.doesNotMatch(await row.innerText(), new RegExp(room));
  const second = await intercept();
  try {
    await page.screenshot({ path: join(root, 'saved-webrtc.png'), animations: 'disabled' });
    await row.locator('.link').click();
    await page.locator('.active-server .destination').waitFor();
    await input.fill(base + '/27');
    await joinRoom.click();
    await page.waitForFunction(state => state.calls.length === 2, second);
    assert.deepEqual(await second.evaluate(state => state.calls), [base, base + '/27']);
    assert.equal((await history()).filter(item => item.address === base).length, 1);
    await row.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.locator('.destination-editor input').fill('Living room');
    await page.locator('.destination-editor').getByRole('button', { name: 'Save' }).click();
    const renamed = page.locator('.destination').filter({ hasText: 'Living room' });
    await renamed.waitFor();
    assert.equal((await history()).find(item => item.address === base).label, 'Living room');
    await renamed.getByRole('button', { name: 'Remove' }).click();
    await renamed.waitFor({ state: 'detached' });
    await input.fill('b'.repeat(32));
    await save.uncheck();
    await joinRoom.click();
    await page.waitForFunction(state => state.calls.length === 3, second);
    const shortcut = page.locator('.resume-server');
    await shortcut.getByText('WebRTC', { exact: true }).waitFor();
    assert.doesNotMatch(await shortcut.innerText(), /bbbbbbbb/);
    assert.equal(
      (await history()).some(item => item.address.includes('#share=')),
      false
    );
  } finally {
    await second.evaluate(state => state.close());
    await second.dispose();
  }
  console.log('PASS named WebRTC host, reload, direct reconnect, video invitation, removal and opt-out');
}
