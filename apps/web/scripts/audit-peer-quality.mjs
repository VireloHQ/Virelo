// Run against a Wrangler local production build with an AVC-capable Chromium.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {openPlaybackSetting} from './helpers/playback-settings.mjs';
import {startWebHosting} from './helpers/hosting-policy.mjs';

const base=process.env.VIRELO_HOST_TEST || 'http://127.0.0.1:8873';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const originalOnly=process.env.VIRELO_TEST_ORIGINAL==='1';
const browser=await chromium.launch({executablePath:process.env.VIRELO_TEST_CHROMIUM,headless:true});
const root=await mkdtemp(join(tmpdir(),'virelo-peer-video-'));
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const host=await browser.newPage({locale:'en-US',reducedMotion:'reduce'});
const guest=await browser.newPage({locale:'en-US',reducedMotion:'reduce',viewport:{width:390,height:850}});
const errors=[];
for (const page of [host,guest]) {
  page.setDefaultTimeout(18000);
  page.on('pageerror',error=>errors.push(error.message));
}
try {
  const dir=join(root,'Travel');
  const nested=join(dir,'Europe','Paris');
  const file=join(nested,'Example.mp4');
  await mkdir(nested,{recursive:true});
  execFileSync(process.env.FFMPEG_PATH || 'ffmpeg',[
    '-loglevel','error','-f','lavfi','-i','testsrc2=size=1920x1080:rate=24',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','36',
    '-c:v','libx264','-preset','ultrafast','-g','48','-b:v','8M','-pix_fmt','yuv420p',
    '-c:a','aac','-movflags','+faststart',file
  ],{windowsHide:true});
  const size=(await stat(file)).size;
  const password=crypto.randomUUID();
  await host.addInitScript(disable=>{
    window.showDirectoryPicker=undefined;
    if (disable) Object.defineProperty(window,'VideoEncoder',{value:undefined});
  },originalOnly);
  if (originalOnly) await guest.addInitScript(()=>localStorage.setItem('virelo.library-layout','explorer'));
  await guest.addInitScript(()=>{
    const create=RTCPeerConnection.prototype.createDataChannel;
    window.stats={quality:0,original:0,bytes:0,starts:[],progress:[]};
    RTCPeerConnection.prototype.createDataChannel=function(...args) {
      const channel=create.apply(this,args);
      const send=channel.send.bind(channel);
      channel.send=message=>{
        const {type,start,part,last}=JSON.parse(message);
        if (type==='quality' && start!==undefined) window.stats.starts.push(start);
        if (type==='collection' && last && part?.includes('"op":"progress"')) window.stats.progress.push(JSON.parse(part).position);
        if (type==='quality') window.stats.quality++;
        if (type==='read') window.stats.original++;
        send(message);
      };
      channel.addEventListener('message',event=>{
        if (event.data instanceof ArrayBuffer) window.stats.bytes+=event.data.byteLength;
      });
      return channel;
    };
  });
  await host.goto(base+'/app/settings');
  const chooser=host.waitForEvent('filechooser');
  await button(host,'Add folder').click();
  await (await chooser).setFiles(dir);
  await host.getByText('Travel',{exact:true}).first().waitFor();
  await host.locator('#settings-nav-sharing').click();
  await host.locator('.peer-host .switch').click();
  await host.locator('#host-password').fill(password);
  await host.locator('#host-confirm').fill(password);
  await button(host,'Create administrator').click();
  await button(host,'Library settings').click();
  await host.getByRole('switch',{name:'Share Travel'}).press('Space');
  await host.locator('#settings-nav-sharing').click();
  await startWebHosting(host);
  await button(host,'Share Virelo').click();
  const link=await host.getByLabel('Share link',{exact:true}).inputValue();
  await button(host,'Close share').click();
  await guest.goto(link);
  await guest.locator('[name=username]').fill('admin');
  await guest.locator('[name=password]').fill(password);
  await button(guest,'Sign in').click();
  await guest.getByRole('link',{name:'Library',exact:true}).last().click();
  if (originalOnly) {
    const folders=guest.locator('.explorer-folder-grid .folder-chip');
    for (const name of ['Travel','Europe','Paris']) await folders.filter({hasText:name}).first().click();
  } else {
    const folders=guest.getByRole('navigation',{name:'Folder navigation'});
    for (const name of ['Europe','Paris']) await folders.getByText(name,{exact:true}).first().click();
  }
  await guest.locator('.media-card-link').first().click();
  await guest.locator('.detail-actions button').first().click();
  const video=guest.locator('.player video');
  const playing=height=>guest.waitForFunction(height=>{
    const v=document.querySelector('.player video');
    return v?.videoHeight===height && !v.paused && v.currentTime>.4;
  },height);
  if (originalOnly) {
    await playing(1080);
    const stats=await guest.evaluate(()=>window.stats);
    assert.ok(stats.original>0 && stats.quality===0);
    console.log('PASS Explorer and original playback without an encoder');
  } else {
    await playing(480);
    assert.equal(await guest.evaluate(()=>window.stats.original),0);
    assert.ok(await video.evaluate(v=>v.captureStream().getAudioTracks().length>0),'audio track present');
    await video.evaluate(v=>{v.playbackRate=4;});
    await guest.waitForFunction(()=>{
      const v=document.querySelector('.player video');
      return v.buffered.length && v.buffered.end(v.buffered.length-1)>35.7;
    },undefined,{timeout:45000});
    const transfer=await guest.evaluate(()=>window.stats);
    assert.ok(transfer.quality>0 && transfer.original===0 && transfer.bytes<size/2);
    console.log('Complete auto 480p transfer',{size,transfer});
    await video.evaluate(v=>{v.playbackRate=1;v.currentTime=2;});
    await guest.waitForFunction(()=>{const v=document.querySelector('.player video');return v.currentTime>2.2 && v.currentTime<5;});
    await video.evaluate(v=>{v.currentTime=26;});
    await guest.waitForFunction(()=>document.querySelector('.player video')?.currentTime>26.3);
    await playing(480);
    const stats=await guest.evaluate(()=>window.stats);
    assert.ok(stats.quality>transfer.quality && stats.original===0);
    console.log('Auto 480p and seek passed', {size,stats});
  }
  // Pause at a known point so repeated button clicks have an exact target.
  // The 30 second jump is beyond the normal 12 second conversion window.
  const settle=position=>guest.waitForFunction(position=>{
    const v=document.querySelector('.player video');
    return v.paused && !v.seeking && v.readyState>=2 && Math.abs(v.currentTime-position)<.2
      && Math.abs(Number(document.querySelector('.player-seek').value)-position)<.2;
  },position,{timeout:15000});
  const setPosition=position=>guest.locator('.player-seek').evaluate((slider,position)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,String(position));
    slider.dispatchEvent(new Event('input',{bubbles:true}));
  },position);
  await video.evaluate(v=>v.pause());
  await setPosition(2);
  await settle(2);
  await video.evaluate(v=>{
    window.stats.progress=[];
    window.stats.resets=0;
    v.addEventListener('emptied',()=>window.stats.resets++);
    v.addEventListener('timeupdate',()=>{if (v.currentTime===0) window.stats.resets++;});
  });
  const skip=label=>button(guest,label).evaluate(b=>b.click());
  await skip('Fast-forward 30 seconds');
  await settle(32);
  await skip('Rewind 10 seconds');
  await settle(22);
  await setPosition(2);
  await settle(2);
  const beforeBurst=await guest.evaluate(()=>window.stats.starts.length);
  await guest.evaluate(()=>{
    document.querySelector('[aria-label="Fast-forward 30 seconds"]').click();
    document.querySelector('[aria-label="Rewind 10 seconds"]').click();
    document.querySelector('[aria-label="Rewind 10 seconds"]').click();
  });
  await settle(12);
  const bursts=await guest.evaluate(()=>window.stats);
  assert.ok(bursts.starts.length-beforeBurst<=1,'rapid skips must not queue stale host conversions');
  await setPosition(29);
  if (!originalOnly) await guest.waitForFunction(()=>window.stats.starts.at(-1)===29);
  await setPosition(7.5);
  await settle(7.5);
  // Repeat on a desktop viewport during playback, including a jump to a
  // region that is not yet available on the guest.
  await guest.setViewportSize({width:1280,height:800});
  await setPosition(1);
  await settle(1);
  await guest.locator('.player-play-button').evaluate(b=>b.click());
  const playingAt=target=>guest.waitForFunction(target=>{
    const v=document.querySelector('.player video');
    return !v.paused && !v.seeking && v.readyState>=2 && v.currentTime>target && v.currentTime<target+3;
  },target,{timeout:15000});
  await playingAt(1.1);
  await skip('Fast-forward 30 seconds');
  await playingAt(31.2);
  await skip('Rewind 10 seconds');
  await playingAt(21.3);
  const after=await guest.evaluate(()=>window.stats);
  assert.equal(after.resets,0,'seeking must not detach the source or reset the media clock');
  assert.ok(after.progress.some(value=>Math.abs(value-32)<.2) && after.progress.every(value=>value>0),
    'never publish a transient zero to the host: '+JSON.stringify(after.progress));
  await playing(originalOnly?1080:480);
  await guest.setViewportSize({width:390,height:850});
  console.log('PASS 30s skip, 10s rewind, rapid input, paused and interrupted seeks',after);
  if (!originalOnly) {
    for (const [label,height] of [[/^360p/,360],[/^Original Quality/,1080],[/^720p/,720]]) {
      await guest.locator('.player').hover();
      await openPlaybackSetting(guest,'Quality');
      const before=await video.evaluate(v=>v.currentTime);
      await guest.getByRole('menu',{name:'Quality'}).getByRole('menuitemradio',{name:label}).click();
      await playing(height);
      assert.ok(await video.evaluate((v,time)=>v.currentTime>=time-.5,before));
      assert.ok(await guest.evaluate(()=>window.stats.progress.every(position=>position>0)),
        'switching quality must not overwrite the saved position with zero');
    }
    // Force the reattach fallback and issue another skip while the replacement
    // is loading. The latest target must win over the original pending seek.
    await video.evaluate(v=>{
      v.pause();
      const abort=SourceBuffer.prototype.abort;
      SourceBuffer.prototype.abort=function(){
        SourceBuffer.prototype.abort=abort;
        throw new DOMException('Cannot reset this buffer','InvalidStateError');
      };
      v.addEventListener('emptied',()=>{
        document.querySelector('[aria-label="Fast-forward 30 seconds"]').click();
      },{once:true});
    });
    await setPosition(1);
    await settle(31);
    assert.ok(await guest.evaluate(()=>window.stats.progress.every(position=>position>0)),
      'reattaching a source never sends artificial zero progress');
  }
  await button(host,'Library settings').click();
  await host.getByRole('switch',{name:'Share Travel'}).press('Space');
  await video.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('PASS nested folders, quality menu, timeline and live unshare');
} catch (error) {
  console.log(errors,await guest.evaluate(()=>[window.stats,document.querySelector('video')?.videoHeight,document.body.innerText.slice(0,350)]));
  throw error;
} finally {
  await browser.close();
  await rm(root,{recursive:true,force:true});
}
