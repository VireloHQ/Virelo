// Fault injection against production builds; no access to the user's real library.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, readdir } from 'node:fs/promises';
import { join, resolve, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const require = createRequire(process.env.VIRELO_TEST_NODE_PACKAGE || import.meta.url);
const packageName = JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).name;
const npmBuild = process.env.VIRELO_NPM_BUILD || fileURLToPath(new URL(packageName === 'virelo' ? '../dist/web/' : '../../server/dist/web/',import.meta.url));
const webBuild = process.env.VIRELO_WEB_BUILD || fileURLToPath(new URL(packageName === 'virelo-web' ? '../dist/' : '../../web/dist/',import.meta.url));
const { chromium } = require('playwright');
const folder = await mkdtemp(join(tmpdir(), 'virelo-route-recovery-'));
execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x180:r=15:d=40','-f','lavfi','-i','sine=frequency=440:duration=40','-c:v','libx264','-preset','ultrafast','-c:a','aac','-pix_fmt','yuv420p','-movflags','+faststart','-shortest',join(folder,'clip.mp4')]);
const clip = await readFile(join(folder, 'clip.mp4'));
const item = {id:1,library_id:1,path:'clip.mp4',source_path:'clip.mp4',filename:'clip.mp4',title:'Recovery audit video',sort_title:'recovery audit video',kind:'movie',series_title:null,season:null,episode:null,year:2026,duration:40,width:320,height:180,video_codec:'h264',audio_codec:'aac',container:'mp4',folder:'',size:clip.length,mtime:100,thumbnail_path:null,poster_path:null,backdrop_path:null,overview:null,genres:null,external_id:null,added_at:100,updated_at:100};
const settings = {queueBehavior:'auto',shortsIncludeLandscapes:false,tmdbApiKeyConfigured:false};
const browser = await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required'],...(process.env.VIRELO_TEST_CHROMIUM ? {executablePath:process.env.VIRELO_TEST_CHROMIUM} : {})});
const servers = [];
const unavailableAssets = new Set();
let checks = 0;
const check = (value, name) => { assert.ok(value, name); checks++; console.log('PASS', name); };
async function serve(root, deployment) {
  const server = createServer(async (request,response) => {
    const url = new URL(request.url,'http://127.0.0.1');
    response.setHeader('Cache-Control','no-cache');
    const update = deployment.current;
    if (update && url.pathname === update.newEntry) {
      response.writeHead(update.ready ? 200 : 404, {'Content-Type':'text/javascript'});
      response.end(update.ready ? `import ${JSON.stringify(update.oldEntry)};` : '');
      return;
    }
    if (unavailableAssets.has(url.pathname)) { response.writeHead(404,{'Content-Type':'text/html'}); response.end('<html>Asset removed after deployment</html>'); return; }
    if (url.pathname === '/__audit/clip.mp4' || url.pathname === '/api/media/1/stream') { response.setHeader('Content-Type','video/mp4'); response.end(clip); return; }
    if (url.pathname.startsWith('/api/')) {
      let value = {};
      if (url.pathname === '/api/auth/status') value = {setupRequired:false,localAccess:true,user:{id:1,revision:1,username:'audit',displayName:'Audit',enabled:true,isAdmin:true,allLibraries:true,libraryIds:[],permissions:{play:true,transcode:true,manageLibraries:true,scanLibraries:true,manageMetadata:true}}};
      else if (url.pathname === '/api/settings') value = settings;
      else if (url.pathname === '/api/home') value = {recent:[item],featured:[item],continueWatching:[],liked:[],favorites:[],series:[],shorts:[],movies:[item],nextEpisodes:[],unwatched:[],shortMovies:[],quickWatches:[],genres:[],total:1};
      else if (url.pathname === '/api/media/1') value = item;
      else if (url.pathname === '/api/media') value = [item];
      else if (url.pathname === '/api/queue-sessions' && request.method === 'GET') value = [];
      else if (url.pathname === '/api/libraries') value = [{id:1,path:'audit',label:'Audit',created_at:100}];
      else if (url.pathname === '/api/folders') value = [{library_id:1,folder:'',count:1}];
      else if (url.pathname === '/api/media/1/playback') value = {videoCodec:'h264',width:320,height:180,qualityOptions:[{height:180,label:'180p',bitrate:500000}],audioTracks:[{index:1,typeIndex:0,codec:'aac',language:'eng',channels:1,default:true,supported:true}],subtitleTracks:[],defaultAudioStream:1,requiresTranscode:false,requiresVideoTranscode:false,requiresAudioTranscode:false};
      else if (url.pathname.includes('/artwork/')) { response.writeHead(404); response.end(); return; }
      response.setHeader('Content-Type','application/json'); response.end(JSON.stringify(value)); return;
    }
    const assetPath = update && url.pathname === update.newLibrary ? update.oldLibrary : url.pathname;
    const path = resolve(root, '.' + decodeURIComponent(assetPath));
    if (!path.startsWith(resolve(root) + '/'.replace('/', process.platform === 'win32' ? '\\' : '/')) && path !== resolve(root)) { response.writeHead(403); response.end(); return; }
    let data, extension = extname(path);
    try { data = await readFile(path); }
    catch { if (url.pathname.startsWith('/assets/')) { response.writeHead(404); response.end(); return; } data = await readFile(join(root,root === webBuild && url.pathname.startsWith('/app') ? 'app.html' : 'index.html')); extension = '.html'; }
    if (update && extension === '.html') data = data.toString().replace(update.oldEntry, update.newEntry);
    if (update && url.pathname === update.oldEntry) {
      data = data.toString().replaceAll(update.oldLibrary.split('/').at(-1), update.newLibrary.split('/').at(-1));
    }
    response.setHeader('Content-Type', {'.html':'text/html','.js':'text/javascript','.css':'text/css','.txt':'text/plain','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2','.webmanifest':'application/manifest+json'}[extension] || 'application/octet-stream');
    response.end(data);
  });
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  servers.push(server);
  return 'http://127.0.0.1:' + server.address().port;
}
async function newPage(mode, base, serviceWorkers = 'block') {
  const context = await browser.newContext({serviceWorkers,viewport:{width:1280,height:900}});
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.addInitScript(() => { window.__documentId = Math.random(); });
  if (mode === 'web') {
    await page.goto(base + '/app/settings');
    await page.locator('.settings-heading').waitFor();
    await page.evaluate(async ({item,settings}) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle('clip.mp4',{create:true});
      const writable = await handle.createWritable();
      await writable.write(await (await fetch('/__audit/clip.mp4')).blob()); await writable.close();
      const db = await new Promise((resolve,reject) => { const request = indexedDB.open('virelo-web'); request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error); });
      await new Promise((resolve,reject) => {
        const tx = db.transaction(['libraries','media','settings'],'readwrite');
        tx.objectStore('libraries').put({id:1,label:'Audit',path:'audit',created_at:100,persistent:true,handle:root});
        tx.objectStore('media').put(item);
        tx.objectStore('settings').put(settings,'current');
        tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);
      });
      db.close();
    }, {item,settings});
  }
  await page.goto(base + (mode === 'web' ? '/app' : '') + '/watch/1');
  await page.locator('.player video').waitFor();
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  await page.waitForFunction(() => { const video = document.querySelector('.player video'); return video && !video.paused && video.currentTime > 0.5; });
  await page.evaluate(() => { window.__playingVideo = document.querySelector('.player video'); window.__pauseCount=0; window.__playingVideo.addEventListener('pause',()=>window.__pauseCount++); window.__playingVideo.volume = 0.37; });
  return {context,page};
}
const clickLibrary = page => page.getByRole('link',{name:'Library',exact:true}).first().evaluate(link => link.click());
async function nextDeployment(root, oldEntry, ready) {
  const oldLibrary = '/assets/' + (await readdir(join(root,'assets'))).find(name => /^LibraryView-.*\.js$/.test(name));
  return {
    oldEntry, newEntry: oldEntry.replace('.js','-next.js'),
    oldLibrary, newLibrary: oldLibrary.replace('.js','-next.js'), ready
  };
}

async function auditWebAppSettings(base, root, deployment) {
  const context = await browser.newContext({serviceWorkers:'block', locale:'en-US', viewport:{width:1280,height:900}});
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.addInitScript(() => {
    window.__documentId = Math.random();
    window.__installCalls = 0;
    window.addEventListener('beforeinstallprompt', event => { if (event.isTrusted) event.stopImmediatePropagation(); });
    window.__offerInstall = outcome => {
      const event = new Event('beforeinstallprompt',{cancelable:true});
      event.prompt = async () => {
        window.__installCalls++;
        window.__installHadActivation = navigator.userActivation.isActive;
        return {outcome};
      };
      return !dispatchEvent(event);
    };
  });
  await page.goto(base + '/app');
  const settingsButton = page.locator('.topbar').getByRole('button',{name:'Settings',exact:true});
  await settingsButton.waitFor();
  check(await page.evaluate(() => window.__offerInstall('dismissed')), 'Web app remembers an install offer before Settings is opened');
  await settingsButton.click();
  await page.getByRole('button',{name:'App',exact:true}).click();
  const panel = page.getByRole('region',{name:'App',exact:true});
  await panel.getByRole('button',{name:'Install Virelo',exact:true}).click();
  const help = panel.getByRole('button',{name:'How to install',exact:true});
  await help.click();
  check(await panel.getByText('Look for an option to install this site', {exact:false}).isVisible()
    && await page.evaluate(() => window.__installCalls === 1 && window.__installHadActivation),
    'Web app opens the install prompt on a user gesture and offers instructions after dismissal');
  await page.evaluate(() => window.__offerInstall('accepted'));
  await panel.getByRole('button',{name:'Install Virelo',exact:true}).click();
  await panel.getByText('Virelo is installed.',{exact:true}).waitFor();
  check(await panel.getByRole('button',{name:'Install Virelo',exact:true}).count() === 0, 'Web app hides install after acceptance');
  const update = panel.getByRole('button',{name:'Check for updates',exact:true});
  const doc = await page.evaluate(() => window.__documentId);
  await update.click();
  await panel.getByText('Virelo is up to date.',{exact:true}).waitFor();
  check(await page.evaluate(() => window.__documentId) === doc, 'Web app current-version check does not reload');
  await context.setOffline(true);
  await update.click();
  await panel.getByText('Couldn’t check for updates. Try again in a moment.',{exact:true}).waitFor();
  check(await panel.getByRole('button',{name:'Reload to update',exact:true}).count() === 0, 'Web app shows a retryable failure when offline');
  await context.setOffline(false);
  const entry = await page.evaluate(() => new URL(document.querySelector('script[type="module"][src]').src).pathname);
  deployment.current = await nextDeployment(root, entry, true);
  await update.click();
  const reload = panel.getByRole('button',{name:'Reload to update',exact:true});
  await reload.waitFor();
  check(await page.evaluate(() => window.__documentId) === doc, 'Web app detects the newer build without forcing an update');
  await reload.click();
  await page.waitForURL(base + '/app/settings?section=web-app');
  await panel.getByRole('button',{name:'Check for updates',exact:true}).waitFor();
  check(await page.evaluate(() => window.__documentId) !== doc, 'Web app reloads into the new build with the same settings section open');
  deployment.current = null;
  await context.close();

  const mobile = await browser.newContext({
    serviceWorkers:'block', locale:'en-US', viewport:{width:320,height:640}, isMobile:true, hasTouch:true,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'
  });
  const phone = await mobile.newPage();
  await phone.addInitScript(() => window.addEventListener('beforeinstallprompt', event => event.stopImmediatePropagation()));
  await phone.goto(base + '/app/settings?section=web-app');
  await phone.getByRole('button',{name:'How to install',exact:true}).click();
  check(await phone.getByText('In Safari, open Share', {exact:false}).isVisible()
    && await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Web app offers Safari instructions without overflowing at 320px');
  await phone.addInitScript(() => Object.defineProperty(navigator,'standalone',{value:true}));
  await phone.reload();
  await phone.getByText('Virelo is installed.',{exact:true}).waitFor();
  check(await phone.getByRole('button',{name:'How to install',exact:true}).count() === 0, 'Web app recognizes standalone mode on iOS');
  await mobile.close();
}

async function continuity(page, before, label) {
  const actual = await page.evaluate(() => ({same:window.__playingVideo === document.querySelector('.player video'),playing:!window.__playingVideo.paused,time:window.__playingVideo.currentTime,volume:window.__playingVideo.volume,doc:window.__documentId,pauseCount:window.__pauseCount}));
  check(actual.same && actual.playing && actual.time > before.time, label + ' same video element keeps advancing');
  check(actual.doc === before.doc && actual.pauseCount === 0, label + ' no document reload or pause');
  check(Math.abs(actual.volume - 0.37) < 0.001, label + ' volume retained');
}
try {
  for (const [mode,root] of [['npm',npmBuild],['web',webBuild]].filter(([mode]) => !process.env.VIRELO_AUDIT_MODE || process.env.VIRELO_AUDIT_MODE === mode)) {
    const deployment = {current: null};
    const base = await serve(root, deployment), prefix = mode === 'web' ? '/app' : '';
    const legalContext = await browser.newContext({serviceWorkers:'block'});
    const legalPage = await legalContext.newPage();
    const licenseResponse = await legalPage.request.get(base + '/LICENSE.txt');
    check(licenseResponse.status() === 200 && (await licenseResponse.text()).includes('13. Remote Network Interaction'), mode + ' built web distribution includes the full AGPL');
    for (const width of [1440,320]) {
      await legalPage.setViewportSize({width,height:900});
      await legalPage.goto(base + prefix + '/settings');
      const aboutButton = legalPage.getByRole('button',{name:'About',exact:true});
      await aboutButton.waitFor();
      const panel = legalPage.getByRole('region',{name:'About',exact:true});
      check(await legalPage.getByRole('link',{name:'Source code',exact:true}).count() === 0, mode + ' source and license are not in a global footer');
      await aboutButton.press('Enter');
      const source = panel.getByRole('link',{name:'Source code',exact:true});
      await source.focus();
      check(await source.getAttribute('href') === 'https://github.com/VireloHQ/Virelo', mode + ' About offers the current project source');
      check(await panel.getByRole('link',{name:'AGPL-3.0-only',exact:true}).getAttribute('href') === '/LICENSE.txt', mode + ' About offers the full local license');
      check(await panel.isVisible() && await legalPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), mode + ' About fits at ' + width);
    }
    await legalContext.close();
    if (mode === 'web') await auditWebAppSettings(base, root, deployment);
    const permanent = await newPage(mode,base);
    const page = permanent.page;
    let blocked = true, requests = [];
    await page.route(/\/assets\/LibraryView-[^/?]+\.js/, async route => { requests.push(route.request().url()); if (blocked) await route.fulfill({status:404,body:'Missing old deployment chunk',contentType:'text/plain'}); else await route.continue(); });
    const before = await page.evaluate(() => ({time:window.__playingVideo.currentTime,doc:window.__documentId,url:location.href}));
    await clickLibrary(page);
    await page.locator('.route-recovery-notice').waitFor();
    const contrast=await page.locator('.route-recovery-notice p').evaluate(element=>{
      const luminance=color=>{
        const context=document.createElement('canvas').getContext('2d');context.fillStyle=color;context.fillRect(0,0,1,1);
        const rgb=Array.from(context.getImageData(0,0,1,1).data).slice(0,3).map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
        return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
      };
      const text=luminance(getComputedStyle(element).color),background=luminance(getComputedStyle(element.closest('.route-recovery-notice')).backgroundColor);
      return (Math.max(text,background)+.05)/(Math.min(text,background)+.05);
    });
    check(contrast>=4.5,mode+' recovery description meets text contrast requirements');
    check(page.url() === before.url, mode + ' failed navigation leaves the URL and current screen unchanged');
    // Chromium may fetch the initial URL twice (modulepreload and import).
    // The application must still make exactly two distinct cache-busting retries.
    check(requests.length >= 3 && requests.length <= 4
      && JSON.stringify(requests.filter(url => url.includes('virelo-retry=')).map(url => new URL(url).searchParams.get('virelo-retry'))) === '["1","2"]',
    mode + ' bounded cache-busting retries');
    await continuity(page,before,mode + ' persistent chunk failure');
    check(!(await page.locator('body').innerText()).includes('Something went wrong!'), mode + ' no default debug error page');
    await page.locator('.route-recovery-notice').getByRole('button',{name:'Dismiss message'}).click();
    await page.waitForTimeout(350);
    await continuity(page,before,mode + ' dismissed message');
    await clickLibrary(page); await page.locator('.route-recovery-notice').waitFor();
    check(requests.length >= 5 && requests.length <= 8
      && JSON.stringify(requests.filter(url => url.includes('virelo-retry=')).map(url => new URL(url).searchParams.get('virelo-retry'))) === '["1","2","3","4"]',
    mode + ' repeated failed navigation is bounded (browser may retry modulepreload as well as import)');
    blocked = false;
    const secondDoc = await page.evaluate(() => window.__documentId);
    await page.locator('.route-recovery-notice').getByRole('button',{name:'Try again',exact:true}).click();
    await page.waitForURL(base + prefix + '/library');
    await page.locator('.media-card').first().waitFor();
    check(await page.evaluate(() => window.__documentId) === secondDoc, mode + ' manual retry recovers without full reload');
    check(await page.locator('.route-recovery-notice').count() === 0, mode + ' recovery message clears after successful navigation');
    await permanent.context.close();

    const stale = await newPage(mode,base,'allow'), stalePage = stale.page;
    await stalePage.waitForFunction(() => !!navigator.serviceWorker.controller);
    const staleBefore = await stalePage.evaluate(() => ({
      time: window.__playingVideo.currentTime, doc: window.__documentId, url: location.href,
      entry: new URL(document.querySelector('script[type="module"][src]').src).pathname
    }));
    deployment.current = await nextDeployment(root, staleBefore.entry, false);
    const {oldLibrary} = deployment.current;
    unavailableAssets.add(oldLibrary);
    const staleNotice = stalePage.locator('.route-recovery-notice');
    await clickLibrary(stalePage);
    await staleNotice.getByRole('button',{name:'Try again',exact:true}).waitFor();
    check((await staleNotice.innerText()).includes('Couldn’t open that page'), mode + ' incomplete rollout does not announce an update');
    deployment.current.ready = true;
    await staleNotice.getByRole('button',{name:'Try again',exact:true}).click();
    await staleNotice.getByText('Virelo was updated',{exact:true}).waitFor();
    check(await staleNotice.getByRole('button',{name:'Try again',exact:true}).count() === 0, mode + ' stale build offers reload instead of retrying a removed chunk');
    check(stalePage.url() === staleBefore.url, mode + ' confirmed update leaves the original route in place until requested');
    await continuity(stalePage,staleBefore,mode + ' confirmed update');
    const loadedNewChunk = stalePage.waitForResponse(response => new URL(response.url()).pathname === deployment.current.newLibrary && response.ok());
    await staleNotice.getByRole('button',{name:'Reload app',exact:true}).click();
    await stalePage.waitForURL(base + prefix + '/library');
    await loadedNewChunk;
    await stalePage.locator('.media-card').first().waitFor();
    check(await stalePage.evaluate(() => window.__documentId) !== staleBefore.doc, mode + ' reload loads the new build directly at the selected route');
    unavailableAssets.delete(oldLibrary);
    deployment.current = null;
    await stale.context.close();

    const transient = await newPage(mode,base), transientPage = transient.page;
    let attempts = 0;
    await transientPage.route(/\/assets\/LibraryView-[^/?]+\.js/, async route => {
      attempts++;
      if (attempts === 1) await route.abort('failed');
      else { await new Promise(resolve => setTimeout(resolve,1000)); await route.continue(); }
    });
    const transientBefore = await transientPage.evaluate(() => ({time:window.__playingVideo.currentTime,doc:window.__documentId}));
    await clickLibrary(transientPage);
    await transientPage.waitForTimeout(600);
    await continuity(transientPage,transientBefore,mode + ' temporary chunk failure');
    await transientPage.waitForURL(base + prefix + '/library');
    check(attempts === 2 && await transientPage.locator('.route-error-view,.route-recovery-notice').count() === 0, mode + ' one-off failure automatically recovers silently');
    await transient.context.close();

    const stylesheet = await newPage(mode,base), stylesheetPage = stylesheet.page;
    let cssAttempts = 0;
    await stylesheetPage.route(/\/assets\/HomeView-[^/?]+\.css/, async route => {
      cssAttempts++;
      if (cssAttempts === 1) await route.abort('failed');
      else { await new Promise(resolve => setTimeout(resolve,1000)); await route.continue(); }
    });
    const cssBefore = await stylesheetPage.evaluate(() => ({time:window.__playingVideo.currentTime,doc:window.__documentId}));
    await stylesheetPage.getByRole('link',{name:'Home',exact:true}).first().evaluate(link => link.click());
    await stylesheetPage.waitForTimeout(600);
    await continuity(stylesheetPage,cssBefore,mode + ' temporary stylesheet failure');
    await stylesheetPage.waitForURL(url => url.pathname === (prefix || '/'));
    await stylesheetPage.locator('.home-view').waitFor();
    await stylesheetPage.waitForFunction(() => [...document.styleSheets].some(sheet => {
      try { return sheet.href?.includes('/HomeView-') && sheet.cssRules.length > 0; } catch { return false; }
    }));
    check(cssAttempts >= 2 && cssAttempts <= 3 && await stylesheetPage.locator('.route-recovery-notice,.route-error-view').count() === 0,
      mode + ' stylesheet retry restores real styles without a recovery notice (' + cssAttempts + ' requests)');
    await stylesheet.context.close();

    const initialContext = await browser.newContext({serviceWorkers:'block'});
    const initialPage = await initialContext.newPage();
    let initialBlocked = true;
    await initialPage.addInitScript(() => { window.__documentId = Math.random(); });
    await initialPage.route(/\/assets\/LibraryView-[^/?]+\.js/, async route => { if (initialBlocked) await route.abort('failed'); else await route.continue(); });
    await initialPage.goto(base + prefix + '/library');
    await initialPage.locator('.loading-library').waitFor();
    check(true, mode + ' first entry keeps its page-specific loading skeleton');
    await initialPage.locator('.route-error-view').waitFor();
    check(await initialPage.getByRole('link',{name:'Library',exact:true}).count() > 0, mode + ' direct-open failure keeps app navigation available');
    const initialDocument = await initialPage.evaluate(() => window.__documentId);
    initialBlocked = false;
    await initialPage.locator('.route-error-view').getByRole('button',{name:'Try again',exact:true}).click();
    await initialPage.locator('.route-error-view').waitFor({state:'hidden'});
    check(await initialPage.evaluate(() => window.__documentId) === initialDocument, mode + ' initial route failure can retry without reload');
    await initialContext.close();

    const cached = await newPage(mode,base,'allow'), cachedPage = cached.page;
    await cachedPage.waitForFunction(() => !!navigator.serviceWorker.controller);
    const cachedPath = '/assets/' + (await readdir(join(root,'assets'))).find(name => /^LibraryView-.*\.js$/.test(name));
    const expectedScript = await cachedPage.evaluate(async path => (await fetch(path)).text(), cachedPath);
    await cachedPage.waitForFunction(async path => (await Promise.all((await caches.keys()).map(async name => !!await (await caches.open(name)).match(path)))).some(Boolean), cachedPath);
    unavailableAssets.add(cachedPath);
    const oldScript = await cachedPage.evaluate(async path => { const response = await fetch(path + '?virelo-retry=777'); return {status:response.status,mime:response.headers.get('Content-Type'),text:await response.text()}; }, cachedPath);
    check(oldScript.status === 200 && /javascript/.test(oldScript.mime) && oldScript.text === expectedScript, mode + ' actual service worker recovers the exact old hashed script after deployment');
    await clickLibrary(cachedPage); await cachedPage.waitForURL(base + prefix + '/library');
    check(await cachedPage.locator('.route-recovery-notice,.route-error-view').count() === 0, mode + ' cached deployment fallback allows normal navigation');
    const keys = await cachedPage.evaluate(async () => (await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname)))).flat());
    check(keys.every(path => !/^\/(?:api|audio|hls|playback)(?:\/|$)/.test(path) && !path.endsWith('.mp4')), mode + ' actual worker never caches video, audio or API responses');
    unavailableAssets.delete(cachedPath);
    await cached.context.close();
  }
  console.log('Route recovery audit passed: ' + checks + ' checks.');
} finally {
  await browser.close();
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  assert.ok(folder.startsWith(join(tmpdir(),'virelo-route-recovery-')));
  await rm(folder,{recursive:true,force:true});
}
