import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const root = new URL('../../../', import.meta.url);
const readme = await readFile(new URL('README.md', root), 'utf8');

test('README bundles artwork, allows only declared live badges and uses GitHub-compatible markup', async () => {
  assert.doesNotMatch(readme, /<style\b|\sstyle\s*=|virelo\.riyo\.me/);
  const images = [...readme.matchAll(/<img\b[^>]*>/g)].map(match => match[0]);
  assert.equal(images.length, 10);
  const badges = new Set(['/npm/v/virelo', '/npm/dm/virelo', '/npm/l/virelo', '/github/actions/workflow/status/VireloHQ/Virelo/ci.yml']);
  for (const image of images) {
    const path = image.match(/\bsrc="([^"]+)"/)?.[1];
    assert.match(image, /\balt="[^"]*"/);
    if (path?.startsWith('https://img.shields.io/')) {
      const url = new URL(path.replaceAll('&amp;', '&'));
      assert.ok(badges.delete(url.pathname), 'Only declared live badges may use an external image host');
      assert.equal(url.searchParams.get('style'), 'flat', 'Badges must keep rounded corners');
      assert.match(image, /\balt="[^"]+"/);
      if (url.pathname.includes('/github/actions/')) {
        assert.equal(url.searchParams.get('branch'), 'main');
        assert.equal(url.searchParams.get('event'), 'push');
      }
      continue;
    }
    assert.ok(path && !path.includes('..') && !path.includes('://'), 'Images must not depend on an external image host');
    await access(new URL(path, root));
  }
  assert.equal(badges.size, 0, 'All four live badges must be present');
  assert.doesNotMatch(readme.split('</div>')[0], /<code>/, 'Product badges must be images, not code-styled tags');
  for (const url of ['https://app.virelo.dev/', 'https://virelo.dev/setup', 'https://github.com/VireloHQ/Virelo/issues', 'https://github.com/VireloHQ/Virelo/discussions']) assert.ok(readme.includes(url));
  assert.ok(readme.includes('npx virelo --here') && readme.includes('localhost') && readme.includes('Self-hosted demo library'));
});

test('README screenshots carry transparency and stay within their size budget', async () => {
  for (const name of ['library.webp', 'player.webp']) {
    const image = await readFile(new URL('docs/images/readme/' + name, root));
    assert.equal(image.toString('ascii', 0, 4), 'RIFF');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    assert.equal(image.toString('ascii', 12, 16), 'VP8X');
    assert.ok(image[20] & 0x10, 'Rounded corners need a real alpha channel, not stripped README CSS');
    assert.ok(image.length > 1000 && image.length < 500_000);
  }
});

test('README action images have rounded backgrounds and no active or remote content', async () => {
  for (const name of ['open-browser.svg', 'download-desktop.svg', 'self-host.svg']) {
    const svg = await readFile(new URL('docs/images/readme/' + name, root), 'utf8');
    assert.match(svg, /<rect[^>]+rx="1[12](?:\.5)?"/);
    assert.doesNotMatch(svg, /<script|foreignObject|<image|\bon\w+=|\bhref=/i);
  }
});

test('README translations link to every language and retain the shared assets and setup steps', async () => {
  const editions = {
    en: ['README.md', 'English'],
    ja: ['docs/readme/ja.md', '日本語'],
    'zh-CN': ['docs/readme/zh-CN.md', '简体中文'],
    ko: ['docs/readme/ko.md', '한국어'],
    ru: ['docs/readme/ru.md', 'Русский'],
  };
  for (const [locale, [path, name]] of Object.entries(editions)) {
    const url = new URL(path, root);
    const markdown = await readFile(url, 'utf8');
    const header = markdown.split('</div>')[0];
    const links = [...markdown.matchAll(/\b(?:href|src)="([^"]+)"|\]\(([^)\s]+)\)/g)].map(([,html,md]) => html ?? md);
    assert.ok(header.includes(`<strong>${name}</strong>`), path + ': current language');
    for (const [other, [target, label]] of Object.entries(editions)) {
      if (locale === other) continue;
      assert.ok([...header.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)]
        .some(([,link,text]) => text === label && new URL(link, url).href === new URL(target, root).href), path + ': link to ' + label);
    }
    const site = 'https://virelo.dev/' + (locale === 'en' ? '' : locale + '/');
    for (const target of ['https://app.virelo.dev/', site + 'desktop#downloads', site + 'setup', site + 'blog']) {
      assert.ok(header.includes(`href="${target}"`), path + ': ' + target);
    }
    for (const app of ['web', 'desktop', 'server']) {
      const guide = new URL(`apps/${app}/README.md`, root);
      assert.ok(links.some(link => new URL(link, url).href === guide.href), path + ': ' + app);
    }
    assert.match(markdown, /\blibmpv\b/);
    assert.match(markdown, /apps\/web\/README\.md#webrtc-hosting/);
    const downloads = [...header.matchAll(/<a href="([^"]+)"><img src="(https:\/\/img\.shields\.io\/npm\/dm\/virelo\?[^"]+)"[^>]*alt="[^"]+"[^>]*height="20"/g)];
    assert.equal(downloads.length, 1, path + ': one accessible, live monthly download badge');
    assert.equal(downloads[0][1], 'https://www.npmjs.com/package/virelo');
    const badge = new URL(downloads[0][2].replaceAll('&amp;', '&'));
    for (const [key, value] of Object.entries({ style:'flat', logo:'npm', logoColor:'white', color:'cb3837' })) {
      assert.equal(badge.searchParams.get(key), value, path + ': downloads badge matches the npm version badge');
    }
    for (const link of links.filter(link => !link.startsWith('https://'))) await access(new URL(link, url));
    for (const name of ['library.webp', 'player.webp']) {
      assert.ok(links.some(link => new URL(link, url).href === new URL(`docs/images/readme/${name}`, root).href), path + ': ' + name);
    }
    assert.match(markdown, /\bnpx virelo --here\b/);
    assert.match(markdown, /\blocalhost\b/);
    assert.ok(markdown.indexOf('npx virelo --here') < markdown.indexOf('player.webp'), path + ': setup before the second screenshot');
  }
});
