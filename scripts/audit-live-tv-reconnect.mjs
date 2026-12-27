import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const edition = process.argv[2];
assert.ok(edition === 'web' || edition === 'npm', 'Pass web or npm');
const web = edition === 'web';
const directory = await mkdtemp(join(tmpdir(),'virelo-reconnect-audit-'));
const webRoot = fileURLToPath(new URL('../apps/web/',import.meta.url));
const provider = 'https://reconnect-fixture.example';
const api = '/api/iptv';
const sessions = new Map(), released = new Set();
const playlist = '#EXTM3U\n#EXTINF:-1,Studio A\n'+provider+'/0/index.m3u8\n#EXTINF:-1,Studio B\n'+provider+'/1/index.m3u8\n';
const headers = { 'Access-Control-Allow-Origin':'*' };
let browser, child, app;
try {
  execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=160x90:r=20:d=12',
    '-c:v','libx264','-pix_fmt','yuv420p','-g','20','-hls_time','1','-hls_playlist_type','vod','index.m3u8'
  ], {cwd:directory,windowsHide:true,timeout:20000});
  const manifest = (await readFile(join(directory,'index.m3u8'),'utf8'))
    .replace(/^#EXT-X-(?:PLAYLIST-TYPE:VOD|ENDLIST)\r?\n/gm,'');
  let base;
  if (web) {
    const vite = fileURLToPath(new URL('bin/vite.js',import.meta.resolve('vite/package.json')));
    child = spawn(process.execPath,[vite,'preview','--host','127.0.0.1','--port','0'],
      {cwd:webRoot,stdio:['ignore','pipe','pipe'],windowsHide:true});
    base = await new Promise((resolve,reject) => {
      const timeout = setTimeout(()=>reject(new Error('Could not start Vite preview')),20000);
      child.once('error',error=>{clearTimeout(timeout);reject(error);});
      child.stdout.on('data',chunk=>{
        const url = String(chunk).replace(/\x1b\[[0-9;]*m/g,'').match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (url) { clearTimeout(timeout); resolve(url); }
      });
    });
  } else {
    process.env.VIRELO_LOG_LEVEL = 'silent';
    const { createVireloServer } = await import('../apps/server/dist/server.js');
    ({app} = await createVireloServer({dataDir:join(directory,'data'),mediaPaths:[],host:'127.0.0.1',port:0}));
    base = await app.listen({host:'127.0.0.1',port:0});
  }
  browser = await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM});
  const page = await browser.newPage({serviceWorkers:'block',reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(() => {
    const canPlayType = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function(type) {
      return type==='application/vnd.apple.mpegurl' ? '' : canPlayType.call(this,type);
    };
  });
  let aDown = false;
  let bBlocked = false;
  const requests = [0,0];
  const serve = async (route,channel,key) => {
    assert.ok(channel===0 || channel===1);
    if (key==='playlist' || key==='index.m3u8') {
      requests[channel]++;
      if(channel===1&&bBlocked)return route.fulfill({status:403,headers});
      if (channel===1 || aDown) return route.fulfill({status:404,headers});
      return route.fulfill({body:manifest,contentType:'application/vnd.apple.mpegurl',headers});
    }
    assert.match(key,/^index\d+\.ts$/);
    await route.fulfill({body:await readFile(join(directory,key)),contentType:'video/mp2t',headers});
  };
  if (web) {
    await page.route(provider+'/**',route=>{
      const path = new URL(route.request().url()).pathname;
      return serve(route,Number(path.split('/')[1]),basename(path));
    });
  } else {
    const h = {'X-Virelo-Request':'1'};
    assert.ok((await page.request.post(base+'/api/auth/setup',{headers:h,data:{username:'audit',password:'test-password'}})).ok());
    await page.goto(base+'/live-tv');
    assert.equal(await page.getByRole('textbox',{name:'Allowed Live TV sources',exact:true}).count(),0,'the watch page cannot edit server policy');
    await page.getByRole('link',{name:'Live TV settings',exact:true}).click();
    await page.waitForURL(base+'/settings#live-tv');
    await page.getByRole('textbox',{name:'Allowed Live TV sources',exact:true}).fill(provider);
    await page.getByRole('switch',{name:'Retry with DNS records for approved sources',exact:true}).press('Space');
    await page.getByRole('button',{name:'Save settings',exact:true}).click();
    await page.getByText('Saved',{exact:true}).waitFor();
    assert.deepEqual(await (await page.request.get(base+api+'/origins')).json(),{origins:[provider],dnsFallback:true});
    // Stub the provider, but leave account, playlist and relay session creation/deletion real.
    await page.route(base+api+'/check',route=>route.fulfill({json:{status:'responding',checkedAt:Date.now(),milliseconds:1}}));
    await page.route(base+api+'/sessions',async route=>{
      const response = await route.fetch();
      assert.equal(response.status(),201);
      sessions.set((await response.json()).id,route.request().postDataJSON().channel);
      await route.fulfill({response});
    });
    page.on('response',response=>{
      if (response.request().method()==='DELETE' && response.url().startsWith(base+api+'/sessions/') && response.ok()) {
        released.add(response.url().split('/').at(-1));
      }
    });
    await page.route(base+api+'/stream/**',route=>{
      const [id,key] = new URL(route.request().url()).pathname.split('/').slice(-2);
      return serve(route,sessions.get(id),key);
    });
    await page.route(base+api+'/sessions/*/status',route=>{
      const id=new URL(route.request().url()).pathname.split('/').at(-2);
      return bBlocked&&sessions.get(id)===1?route.fulfill({json:{policyBlock:'dns-blocked'}}):route.continue();
    });
  }
  await page.addInitScript(() => {
    if (window === top) localStorage.setItem('virelo-playback-volume:v1', JSON.stringify({ volume: .01, muted: false }));
  });
  await page.goto(base+(web?'/app':'')+'/live-tv');
  const screen = web ? page.frameLocator('.live-tv-frame') : page;
  await screen.locator('.content-heading').getByRole('button',{name:'Add playlist',exact:true}).click();
  const form = screen.getByRole('form',{name:'Add playlist',exact:true});
  await form.getByRole('button',{name:'Paste text',exact:true}).click();
  await form.getByLabel('Playlist name').fill('Reconnect test');
  await form.getByLabel('Playlist text').fill(playlist);
  await form.getByRole('button',{name:'Add playlist',exact:true}).click();
  await screen.locator('.live-tv-checked time').waitFor();
  const a = screen.getByRole('button',{name:'Studio A',exact:true}), b = screen.getByRole('button',{name:'Studio B',exact:true});
  const row=a.locator('..');
  const readHover=()=>row.evaluate(async element=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return {
      row:getComputedStyle(element).backgroundColor,
      buttons:[...element.querySelectorAll('button')].map(button=>getComputedStyle(button).backgroundColor)
    };
  });
  await a.hover();
  const playHover=await readHover();
  await row.locator('.live-channel-check').hover();
  const checkHover=await readHover();
  assert.notEqual(playHover.row,'rgba(0, 0, 0, 0)','hover highlights the channel row');
  assert.deepEqual(playHover,checkHover,'hover stays continuous across play and check');
  assert.ok(playHover.buttons.every(color=>color==='rgba(0, 0, 0, 0)'),'nested buttons do not cut off the hover');
  const video = screen.locator('.live-tv-player video');
  const frame = web ? page.frames().find(frame=>frame.url()===base+'/media/iptv/') : page.mainFrame();
  const waitForPlayback = () => frame.waitForFunction(()=> {
    const item = document.querySelector('.live-tv-player video');
    return !item?.paused && item?.currentTime > .15 && item.readyState >= 2;
  });
  const retrying = screen.getByText('Reconnecting to the stream…',{exact:true});
  await a.click();
  await waitForPlayback();
  await screen.getByRole('button',{name:'Check Studio A: Playing',exact:true}).waitFor();
  assert.equal(await video.evaluate(element => element.volume), .01, 'Live TV starts at the saved 1% volume');
  await video.hover();
  await screen.locator('.live-tv-player').getByRole('button', {name:'Volume',exact:true}).click();
  await screen.getByRole('dialog',{name:'Volume',exact:true}).getByRole('button',{name:'Mute',exact:true}).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('virelo-playback-volume:v1')).muted);
  await page.keyboard.press('Escape');
  const originalVideo = await video.elementHandle();
  assert.ok(originalVideo);
  const firstSession = sessions.keys().next().value;
  aDown = true;
  await retrying.waitFor({timeout:35000});
  aDown = false;
  await retrying.waitFor({state:'hidden'});
  await waitForPlayback();
  assert.ok(await video.evaluate(element => element.muted && element.volume === .01), 'Live TV keeps volume and mute after reconnect');
  assert.ok(await video.evaluate((element,previous)=>element===previous,originalVideo),'reconnect retains the player');
  if (!web) {
    assert.equal(sessions.size,2,'reconnection acquires a fresh relay session');
    assert.ok(released.has(firstSession),'the failed session is released');
  }
  await video.hover();
  await screen.locator('.live-tv-player').getByRole('button',{name:'Pause',exact:true}).click();
  aDown = true;
  await retrying.waitFor({timeout:35000});
  aDown = false;
  await retrying.waitFor({state:'hidden'});
  assert.equal(await video.evaluate(element=>element.paused),true,'reconnection does not undo a manual pause');
  await b.click();
  await retrying.waitFor();
  const beforeSwitch = requests[1];
  await a.click();
  await waitForPlayback();
  await new Promise(resolve=>setTimeout(resolve,2200));
  assert.equal(requests[1],beforeSwitch,'changing channels cancels the previous retry timer');
  const beforeOutage = requests[1];
  await b.click();
  await retrying.waitFor();
  await screen.getByRole('alert').getByText('Playback unavailable',{exact:true}).waitFor({timeout:40000});
  assert.equal(requests[1]-beforeOutage,4,'a permanent outage stops after the initial attempt and three reconnects');
  await screen.getByRole('button',{name:'Try again',exact:true}).click();
  await retrying.waitFor();
  assert.equal(requests[1]-beforeOutage,5,'manual retry resets the automatic retry budget');
  if (!web) {
    bBlocked=true;
    await a.click();
    await waitForPlayback();
    const beforePolicy=sessions.size;
    await b.click();
    await screen.getByRole('alert').getByText('The server DNS returned a non-public address for this Live TV source.',{exact:true}).waitFor();
    assert.ok(!await retrying.isVisible(),'a policy rejection is not treated as a temporary outage');
    assert.equal(sessions.size,beforePolicy+1,'a DNS block uses only one new session');
    console.log('PASS npm: policy moves to admin Settings and DNS errors stop without reconnecting.');
    await screen.locator('.content-heading').getByRole('button',{name:'Add playlist',exact:true}).click();
    await form.getByRole('button',{name:'Stream link',exact:true}).click();
    await form.getByLabel('Channel name').fill('Direct relay');
    await form.getByLabel('Stream link',{exact:true}).fill(provider+'/0/index.m3u8');
    await form.getByRole('button',{name:'Add stream',exact:true}).click();
    const direct=screen.getByRole('button',{name:'Direct relay',exact:true});
    await form.waitFor({state:'hidden'});
    await direct.click();
    await waitForPlayback();
    await direct.click({button:'right'});
    await screen.getByRole('menuitem',{name:'Edit stream',exact:true}).click();
    const editor=screen.getByRole('form',{name:'Edit stream',exact:true});
    const link=editor.getByLabel('Stream link',{exact:true});
    assert.equal(await link.inputValue(),provider+'/0/index.m3u8');
    const changed=provider+'/0/index.m3u8?edited=1';
    await link.fill(changed);
    await editor.getByLabel('Channel name').fill('Edited relay');
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await editor.waitFor({state:'hidden'});
    await screen.getByRole('button',{name:'Edited relay',exact:true}).waitFor();
    assert.equal(await video.count(),0,'saving a new stream address closes the old player');
    const sources=await (await page.request.get(base+api+'/sources')).json();
    const source=sources.find(source=>source.name==='Edited relay');
    assert.ok(source);
    assert.ok(!sources.some(source=>source.name==='Direct relay'));
    const saved=await (await page.request.get(base+api+'/sources/'+source.id+'/stream')).json();
    assert.equal(saved.streamUrl,changed);
    console.log('PASS npm: existing direct streams can be edited in place from the channel context menu.');
  }
  assert.deepEqual(errors,[]);
  console.log(`PASS ${edition}: Live TV reconnects after playback starts, cancels on channel change, and stops after three retries.`);
} finally {
  await browser?.close();
  child?.kill();
  await app?.close();
  assert.match(relative(resolve(tmpdir()),resolve(directory)),/^virelo-reconnect-audit-[^/\\]+$/);
  await rm(directory,{recursive:true,force:true});
}
