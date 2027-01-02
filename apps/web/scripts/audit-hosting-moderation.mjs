// Requires Wrangler local and the same test-only VIRELO_WEBRTC_MODERATION_TOKEN in both processes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startWebHosting } from './helpers/hosting-policy.mjs';

const target=new URL(process.env.VIRELO_HOST_TEST || 'http://127.0.0.1:8873');
assert.ok(target.protocol==='http:' && ['localhost','127.0.0.1'].includes(target.hostname));
const base=target.origin;
const token=process.env.VIRELO_WEBRTC_MODERATION_TOKEN;
assert.match(token ?? '',/^[a-f0-9]{64}$/,'Set a local-only moderation token');
const root=await mkdtemp(join(tmpdir(),'virelo-moderation-'));
const dir=join(root,'Sample');
await mkdir(dir);
execFileSync(process.env.FFMPEG_PATH || 'ffmpeg',[
  '-loglevel','error','-f','lavfi','-i','testsrc2=s=640x360:r=24:d=24',
  '-c:v','libvpx','-deadline','realtime','-cpu-used','8',join(dir,'Test.webm')
],{windowsHide:true});
const browser=await chromium.launch({executablePath:process.env.VIRELO_TEST_CHROMIUM,headless:true});
const host=await browser.newPage({locale:'en-US',reducedMotion:'reduce'});
const other=await browser.newPage({locale:'en-US',reducedMotion:'reduce'});
const guest=await browser.newPage({locale:'en-US',reducedMotion:'reduce',hasTouch:true,
  isMobile:true,viewport:{width:390,height:850}});
const errors=[];
for (const page of [host,other,guest]) {
  page.setDefaultTimeout(18000);
  page.on('pageerror',error=>errors.push(error.message));
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const password=crypto.randomUUID();
async function prepare(page) {
  await page.addInitScript(()=>{window.showDirectoryPicker=undefined;});
  await page.goto(base+'/app/settings');
  const addFolder=button(page,'Add folder');
  await addFolder.waitFor();
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),addFolder.click()]);
  await picker.setFiles(dir);
  await page.getByText('Sample',{exact:true}).first().waitFor();
  const sharing=page.locator('#settings-nav-sharing');
  await sharing.click();
  await page.locator('.peer-host .switch').click();
  await page.locator('#host-password').fill(password);
  await page.locator('#host-confirm').fill(password);
  await button(page,'Create administrator').click();
  await button(page,'Library settings').click();
  await page.getByRole('switch',{name:'Share Sample'}).press('Space');
  await sharing.click();
  await startWebHosting(page);
  return invitation(page);
}
async function invitation(page) {
  await button(page,'Share Virelo').click();
  const url=await page.getByLabel('Share link',{exact:true}).inputValue();
  await button(page,'Close share').click();
  return url;
}
async function watch(url) {
  if (url) await guest.goto(url);
  const passwordField=guest.locator('[name=password]');
  const library=guest.getByRole('link',{name:'Library',exact:true}).last();
  await passwordField.or(library).first().waitFor();
  if (await passwordField.isVisible()) {
    await guest.locator('[name=username]').fill('admin');
    await passwordField.fill(password);
    await button(guest,'Sign in').tap();
  }
  await library.tap();
  await guest.locator('.media-card-link').first().tap();
  await guest.locator('.detail-actions button').first().tap();
  await guest.waitForFunction(()=>document.querySelector('.player video')?.currentTime>0.2);
}
async function watchDesktop(url) {
  const page=await browser.newPage({locale:'en-US',reducedMotion:'reduce'});
  page.setDefaultTimeout(18000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript({path:fileURLToPath(new URL('../../desktop/src-tauri/src/full-view.js',import.meta.url))});
  await page.goto(url);
  // Use the actual Desktop click handler without launching external apps.
  await page.evaluate(()=>{
    window.links=[];
    window.__TAURI_INTERNALS__={invoke:async (command,{href})=>{
      window.links.push([command,href]);
      if(href.startsWith('mailto:'))throw 'invalid-action';
    }};
    // Only the decoder is simulated. Read the real viewer's WebM header.
    window.__vireloDesktop.inline=(options,update,read)=>{
      window.commands=[];
      let closed=false;
      read(options.selected,0,4).then(bytes=>{
        if (closed) return;
        window.header=Array.from(new Uint8Array(bytes));
        update({type:'player-ready',value:100});
        update({type:'player-time',value:{position:1,duration:24,paused:false,buffering:false,
          audio:0,subtitle:0,dropped:0,speed:1,volume:80,muted:false}});
      });
      return {async send(request){window.commands.push(request);},close(){closed=true;}};
    };
  });
  await button(page,'Web sharing terms').click();
  const terms=page.getByRole('dialog',{name:'Web sharing terms'});
  await terms.getByRole('link',{name:'Full terms of service'}).locator('svg').click();
  await terms.getByRole('link',{name:'Privacy policy'}).press('Enter');
  const report=terms.getByRole('link',{name:'Report a shared library'});
  await report.click();
  await terms.getByText('abuse@virelo.dev',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.links),[
    'https://virelo.dev/terms','https://virelo.dev/privacy',await report.getAttribute('href')
  ].map(href=>['plugin:viewer|external_link',href]));
  await button(terms,'Close').click();
  await page.locator('[name=username]').fill('admin');
  await page.locator('[name=password]').fill(password);
  await button(page,'Sign in').click();
  await page.getByRole('link',{name:'Library',exact:true}).last().click();
  await page.locator('.media-card-link').first().click();
  await page.locator('.detail-actions button').first().click();
  const player=page.locator('.player.native-playback[data-player-ready="true"]');
  await player.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.header),[0x1a,0x45,0xdf,0xa3]);
  assert.equal(await player.locator('video').count(),0);
  await player.hover();
  await button(player,'Pause').click();
  await page.waitForFunction(()=>window.commands.some(({type,action})=>
    type==='control' && action.type==='pause' && action.value===true));
  await button(player,'Playback settings').click();
  await page.getByRole('menuitem',{name:'Picture',exact:true}).click();
  await button(page,'Fit').waitFor();
  await page.close();
  console.log('PASS: WebRTC file blocks, Web controls and native pause on Desktop.');
}
const unavailable='WebRTC hosting is unavailable. You can still watch local files.';
let endpoint;
const headers={authorization:'Bearer '+token};
try {
  await host.clock.install();
  await host.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async value=>{window.copiedHostCode=value;}
    }});
  });
  await host.addInitScript(()=>{
    window.WebSocket=class extends WebSocket {
      constructor(...options) {
        super(...options);
        if (this.url.endsWith('/api/rtc/new')) window.hostSignal=this;
      }
    };
  });
  const url=await prepare(host);
  const otherUrl=await prepare(other);
  const actions=host.locator('.sharing-actions');
  const [share,connect]=await Promise.all(['Share Virelo','Connect to host'].map(name=>button(actions,name).boundingBox()));
  assert.equal(share.y,connect.y);
  assert.ok(share.x+share.width<=connect.x);
  assert.notEqual(url,otherUrl);
  await watchDesktop(otherUrl);
  await watch(url);
  const room=new URL(url).hash.slice('#share='.length);
  endpoint=base+'/api/rtc/moderation/'+room;
  assert.equal((await fetch(endpoint,{method:'POST'})).status,404);
  assert.equal((await fetch(endpoint,{method:'POST',headers})).status,204);
  await host.getByText(unavailable,{exact:true}).waitFor();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  assert.equal(await guest.locator('.player video').count(),0);
  await guest.goto(url);
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  assert.equal(await guest.locator('[name=password]').count(),0);
  assert.equal(await other.getByText('Hosting via WebRTC',{exact:true}).count(),1);
  assert.equal(await invitation(other),otherUrl);
  assert.equal((await fetch(endpoint,{method:'DELETE',headers})).status,204);
  await startWebHosting(host);
  assert.equal(await invitation(host),url);
  // Retry the blocked page with a new connection rather than a fragment navigation.
  await button(guest,'Try again').tap();
  await watch();
  await guest.goto('about:blank');
  await host.locator('#settings-nav-activity').click();
  const saved=host.getByRole('table',{name:'Saved logins on offline devices'});
  await saved.getByRole('columnheader',{name:'Last IP address'}).waitFor();
  await saved.locator('bdi').waitFor();
  assert.match(await saved.locator('bdi').innerText(),/^[a-f0-9:.]+$/i);
  await watch(url);
  const codePanel=host.locator('.host-code-settings');
  await codePanel.getByText('Show code').click();
  assert.equal(await codePanel.locator('bdi').innerText(),room);
  await codePanel.locator('bdi').click();
  await codePanel.getByText('Copied',{exact:true}).waitFor();
  assert.equal(await host.evaluate(()=>window.copiedHostCode),room);
  assert.equal(await codePanel.locator('bdi').innerText(),room);
  await button(codePanel,'Hide code').click();
  assert.ok(!(await codePanel.innerText()).includes(room));
  await button(codePanel,'Regenerate code').click();
  await button(host.getByRole('alertdialog'),'Cancel').click();
  assert.ok(await guest.locator('.player video').isVisible());
  await button(codePanel,'Regenerate code').click();
  await button(host.getByRole('alertdialog'),'Regenerate code').click();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  await host.locator('#settings-nav-sharing').click();
  await startWebHosting(host);
  const replacement=await invitation(host);
  assert.notEqual(replacement,url);
  await guest.reload();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  await guest.goto('about:blank');
  await watch(replacement);
  console.log('PASS: last IP, rotation confirmation, old URL retired and original account retained.');
  // Simulate loss of responses from the signaling service without breaking direct media.
  await host.evaluate(()=>{
    window.hostSignal.onmessage=null;
    window.hostSignal.onclose=null;
    window.hostSignal.onerror=null;
  });
  await host.clock.fastForward(15_000);
  assert.equal(await guest.locator('.player video').count(),1,'a brief signaling interruption preserves playback');
  await host.clock.fastForward(125_000);
  await host.getByText(unavailable,{exact:true}).waitFor();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: blocked an active invitation, kept another host live, restored the blocked invitation, and bounded disconnected hosting.');
} catch(error) {
  console.error('Fixture pages:',await Promise.all([host,other,guest].map(async page=>(await page.locator('body').innerText()).slice(-400))));
  throw error;
} finally {
  if (endpoint) await fetch(endpoint,{method:'DELETE',headers}).catch(()=>{});
  await browser.close();
  await rm(root,{force:true,recursive:true});
}
