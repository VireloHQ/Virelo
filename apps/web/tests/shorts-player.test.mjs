import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Shorts use the normal playback pipeline instead of a separate player', async () => {
  const shorts = await readFile(new URL('../web/src/views/ShortsView.tsx', import.meta.url), 'utf8');
  const player = await readFile(new URL('../web/src/components/Player.tsx', import.meta.url), 'utf8');
  assert.match(shorts, /<Player item=\{item\} autoPlay resumeFromHistory=\{resumeFromHistory\} repeatMode="one" shorts=/);
  const viewport = await readFile(new URL('../../../packages/web-ui/src/components/ShortsViewport.tsx', import.meta.url), 'utf8');
  assert.match(viewport, /i===activeIndex\s*\? clip\(item,i,goTo\)\s*: <div className="short-frame" aria-hidden="true"\s*\/>/);
  assert.doesNotMatch(shorts, /useHlsFallback|startFallback|togglePlay|shorts-back/);
  assert.match(player, /<ShortsPlayerControls[\s\S]*?\{playbackSettings\(\)\}/);
  assert.equal((player.match(/<PlaybackSettingsMenu\b/g) || []).length, 1);
  assert.match(player, /<HiddenSubtitleTrack/);
});

test('Shorts retain accessible seeking, favorites, PiP and context actions', async () => {
  const controls = await readFile(new URL('../../../packages/web-ui/src/components/ShortsPlayerControls.tsx', import.meta.url), 'utf8');
  const transport = await readFile(new URL('../../../packages/web-ui/src/components/ShortsTransport.tsx', import.meta.url), 'utf8');
  assert.match(controls, /<ShortsTransport/);
  assert.match(transport, /aria-label=\{t\(["']Seek video["']\)\}/);
  assert.match(transport, /event.shiftKey \? 30 : 5/);
  assert.match(transport, /onPointerUp=.*commitSeek/);
  assert.match(controls, /<FavoriteButton item=\{item\} short/);
  assert.match(transport, /Picture in Picture/);
  assert.match(controls, /<MediaContextMenu/);
  assert.match(transport, /aria-label=\{t\(["']Next short["']\)\}/);
});

test('Shorts have no back overlay or opaque icon discs', async () => {
  const css = await readFile(new URL('../web/src/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.shorts-back\b/);
  assert.match(css, /@virelo\/web-ui\/shorts-stage\.css/);
  const stage=await readFile(new URL('../../../packages/web-ui/src/shorts-stage.css',import.meta.url),'utf8');
  assert.match(stage, /\.short-actions button svg \{[^}]*padding:0;[^}]*border:0;[^}]*background:transparent;/);
});

test('Japanese Shorts captions stay concise while accessible picture-in-picture names remain descriptive', async () => {
  const ja = JSON.parse(await readFile(new URL('../web/src/i18n/messages/ja.json', import.meta.url), 'utf8'));
  assert.equal(ja.PiP, 'PiP');
  assert.equal(ja.Original, '元の画質');
  for (const key of ['Mute','Unmute','Favorites','Saved','Original','Audio','Subtitles','PiP','Next'])
    assert.ok([...ja[key]].length <= 5, key + ' must fit the compact action rail');
  assert.notEqual(ja['Picture in Picture'], ja.PiP);
});
