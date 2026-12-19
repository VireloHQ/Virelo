import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { sharedModuleBase } from './vite-audit-url.mjs';

const edition = process.argv[2] ?? 'web';
assert.ok(['web', 'server'].includes(edition), 'Choose web or server');
const cwd = fileURLToPath(new URL('../apps/' + edition + '/', import.meta.url));
const vite = fileURLToPath(new URL('bin/vite.js', import.meta.resolve('vite/package.json')));
const server = spawn(process.execPath, [vite, '--host', '127.0.0.1', '--port', '0'],
  { cwd, windowsHide:true, stdio:['ignore', 'pipe', 'pipe'] });
let browser;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Vite did not start')), 20000);
    server.once('error', reject);
    server.stderr.resume();
    server.stdout.on('data', data => {
      const url = String(data).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) { clearTimeout(timer); resolve(url); }
    });
  });
  browser = await chromium.launch({headless:true, executablePath:process.env.VIRELO_TEST_CHROMIUM});
  const context = await browser.newContext({viewport:{width:440,height:230}, hasTouch:true, reducedMotion:'reduce'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(base + '/__tooltip-audit', route => route.fulfill({
    contentType:'text/html', body:'<!doctype html><html lang="en"><body><main id="fixture" style="padding:48px 28px"></main></body></html>'
  }));
  await page.goto(base+'/__tooltip-audit');
  await page.evaluate(async moduleBase => {
    const refresh = (await import('/@react-refresh')).default;
    refresh.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => type => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    const main = await (await fetch('/src/main.tsx')).text();
    const imports = [...main.matchAll(/from ["']([^"']+)["']/g)].map(match => match[1]);
    const React = (await import(imports.find(url => url.includes('/react.js')))).default;
    const dom = await import(imports.find(url => url.includes('/react-dom_client.js')));
    const { QueryClient, QueryClientProvider } = await import(imports.find(url => url.includes('react-query')));
    const { FavoriteButton } = await import(moduleBase + 'components/FavoriteButton.tsx');
    const { api } = await import('/src/api.ts');
    const { setLocale } = await import('/src/i18n/index.ts');
    await import('/src/styles.css');
    await import('/src/streaming-ui.css');
    window.__tooltipLocale = setLocale;
    await setLocale('en', false);
    api.setLike = async (_id, liked) => ({liked});
    (dom.createRoot || dom.default.createRoot)(document.getElementById('fixture')).render(React.createElement(QueryClientProvider,
      {client:new QueryClient()}, React.createElement('div', {className:'detail-actions'},
        React.createElement('button', {type:'button', className:'button button--primary'}, 'Play'),
        React.createElement(FavoriteButton, {item:{id:1, liked:0}}))));
  }, sharedModuleBase);
  const favorite = page.locator('button.favorite-button');
  const tooltip = page.locator('.virelo-control-tooltip[role="tooltip"]');
  await favorite.waitFor();
  assert.equal(await favorite.getAttribute('title'), null);
  await page.mouse.move(2,2);
  await favorite.hover();
  await tooltip.filter({hasText:'Add to favorites'}).waitFor();
  assert.equal(await favorite.getAttribute('aria-describedby'), await tooltip.getAttribute('id'));
  assert.equal(await tooltip.getAttribute('data-placement'), 'bottom');
  assert.equal(await tooltip.evaluate(node=>getComputedStyle(node).animationName), 'none');
  if (process.env.VIRELO_TEST_TOOLTIP_SCREENSHOT) await page.screenshot({path:process.env.VIRELO_TEST_TOOLTIP_SCREENSHOT});
  await tooltip.hover();
  await page.waitForTimeout(220); // Longer than the trigger's close delay.
  assert.equal(await tooltip.isVisible(), true, 'tooltip remains visible under the pointer');
  await page.keyboard.press('Escape');
  await tooltip.waitFor({state:'hidden'});
  await page.mouse.move(0,0);

  await page.getByRole('button',{name:'Play',exact:true}).focus();
  await page.keyboard.press('Tab');
  await tooltip.filter({hasText:'Add to favorites'}).waitFor();
  assert.equal(await favorite.evaluate(node=>node===document.activeElement), true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('.favorite-button').getAttribute('aria-pressed')==='true');
  await tooltip.waitFor({state:'hidden'});

  await page.evaluate(()=>window.__tooltipLocale('ja', false));
  await page.mouse.move(2,2);
  await page.getByRole('button',{name:'お気に入りから削除'}).hover();
  await tooltip.filter({hasText:'お気に入りから削除'}).waitFor();
  await favorite.tap();
  await page.waitForFunction(()=>document.querySelector('.favorite-button').getAttribute('aria-pressed')==='false');
  await tooltip.waitFor({state:'hidden'});
  assert.deepEqual(errors, []);
  console.log('PASS '+edition+': hover, keyboard, Escape, touch, toggle, reduced motion and localized tooltip');
} finally {
  await browser?.close();
  server.kill();
}
