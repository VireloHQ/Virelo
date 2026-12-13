// Run against a local production build served by wrangler dev --local.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = process.env.VIRELO_HOST_TEST || 'http://127.0.0.1:8873';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const root = await mkdtemp(join(tmpdir(),'virelo-hosting-'));
const browser = await chromium.launch({executablePath:process.env.VIRELO_TEST_CHROMIUM,headless:true});
const errors = [], frames = [];
const button = (page,name)=>page.getByRole('button',{name,exact:true});
const secret = 'testing-a-local-stream';
async function newPage(width) {
  const context = await browser.newContext({viewport:{width,height:850},locale:'en-US',reducedMotion:'reduce'});
  const page = await context.newPage();
  await page.addInitScript(()=>{
    const create=RTCPeerConnection.prototype.createDataChannel;
    window.channels=[];
    RTCPeerConnection.prototype.createDataChannel=function(...args) {
      const channel=create.apply(this,args);
      window.channels.push(channel);
      return channel;
    };
  });
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('websocket',socket=>{
    socket.on('framesent',({payload})=>frames.push(payload));
    socket.on('framereceived',({payload})=>frames.push(payload));
  });
  return page;
}
async function link(page,label='Share Virelo') {
  await button(page,label).click();
  const input = page.getByLabel('Share link',{exact:true});
  const url = await input.inputValue();
  await page.getByAltText('QR code for the share link').waitFor();
  await input.focus();
  assert.ok(await input.evaluate(el=>{
    const style = getComputedStyle(el);
    return style.boxShadow==='none' && style.outlineStyle==='solid' &&
      parseFloat(style.outlineOffset)<=-parseFloat(style.outlineWidth) &&
      el.selectionEnd-el.selectionStart===el.value.length;
  }),'one inset focus ring, full URL selected');
  await button(page,'Close share').click();
  return url;
}
async function signIn(page,name,password) {
  await page.locator('[name=username]').fill(name);
  const singleRing=el=>{
    const style=getComputedStyle(el);
    return style.boxShadow==='none' && style.outlineStyle==='solid' && parseFloat(style.outlineOffset)<=-parseFloat(style.outlineWidth);
  };
  assert.ok(await page.locator('[name=username]').evaluate(singleRing));
  await page.locator('[name=password]').fill(password);
  assert.ok(await page.locator('[name=password]').evaluate(singleRing));
  await button(page,'Sign in').click();
}
const host = await newPage(1280);
const guest = await newPage(390);
try {
  await host.addInitScript(()=>{
    window.showDirectoryPicker=undefined;
    window.WebSocket=class extends WebSocket {
      constructor(...args){super(...args);if(this.url.endsWith('/api/rtc/new')) window.signalSocket=this;}
    };
  });
  await host.goto(base+'/app/settings');
  await button(host,'Add folder').waitFor();
  for (const folder of ['Travel','Private']) {
    const dir = join(root,folder);
    await mkdir(dir);
    execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=s=640x360:r=24:d=15',
      '-c:v','libvpx','-deadline','realtime','-cpu-used','8','-b:v','2M',join(dir,folder+' Example.webm')],{windowsHide:true});
    const pick = host.waitForEvent('filechooser');
    await button(host,'Add folder').click();
    await (await pick).setFiles(dir);
    await host.getByText(folder,{exact:true}).first().waitFor();
  }
  await host.locator('#settings-nav-sharing').click();
  assert.equal(await link(host),base+'/app');
  const hosting = host.getByRole('switch',{name:'Host your library'});
  assert.equal(await hosting.isChecked(),false);
  assert.equal(await host.locator('#settings-nav-accounts').count(),0);
  await host.locator('.peer-host .switch').click();
  assert.equal(await button(host,'Start hosting').count(),0);
  await host.locator('[name=password]').fill(secret);
  await host.locator('[name=confirm]').fill(secret);
  await button(host,'Create administrator').click();
  await host.locator('.profile-trigger .profile-avatar').waitFor();
  assert.equal(await hosting.isChecked(),true);
  const toggleLibrary = name=>host.getByRole('switch',{name,exact:true}).press('Space');
  await button(host,'Library settings').click();
  assert.equal(await host.getByRole('switch',{name:'Share Travel'}).isChecked(),false);
  await toggleLibrary('Share Travel');
  await host.locator('#settings-nav-accounts').click();
  for (const width of [901,1280,1920]) {
    await host.setViewportSize({width,height:850});
    const nav = await host.locator('#settings-nav-accounts strong').evaluate(async label=>{
      await document.fonts.ready;
      return {width:label.closest('nav').clientWidth, height:label.offsetHeight, line:parseFloat(getComputedStyle(label).lineHeight),
        fits:label.scrollWidth<=label.clientWidth && document.documentElement.scrollWidth<=innerWidth};
    });
    assert.ok(nav.width>=240 && nav.width<=280 && nav.height<=nav.line+1 && nav.fits,'Account Manager fits one line at '+width);
  }
  await host.setViewportSize({width:1280,height:850});
  await button(host,'Add user').click();
  await host.locator('[name=username]').fill('guest');
  await button(host,'Edit profile picture').click();
  const avatar=await host.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=480;canvas.height=320;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#3b9972';ctx.fillRect(0,0,480,320);
    ctx.fillStyle='#ffcf30';ctx.fillRect(120,120,180,80);
    return canvas.toDataURL().split(',')[1];
  });
  await host.locator('.avatar-dialog input[type=file]').setInputFiles({name:'picture.png',mimeType:'image/png',buffer:Buffer.from(avatar,'base64')});
  await host.locator('.avatar-preview canvas').waitFor();
  await button(host,'Use this picture').click();
  const optimized=await host.locator('.avatar-edit img').getAttribute('src');
  assert.ok(optimized.length<=12288 && optimized.startsWith('data:image/jpeg;base64,'));
  await host.locator('[name=password]').fill(secret+'2');
  await host.locator('[name=confirm]').fill(secret+'2');
  await host.getByRole('tab',{name:'Libraries'}).click();
  await toggleLibrary('Private');
  await toggleLibrary('Travel');
  await button(host,'Create user').click();
  await button(host,'Edit guest').click();
  await host.getByRole('tab',{name:'Profile'}).press('ArrowRight');
  await host.getByLabel('Find a library').fill('Private');
  await toggleLibrary('Private');
  await button(host,'Save user').click();
  await host.locator('.account-users').getByText('1 selected').waitFor();
  await host.setViewportSize({width:320,height:820});
  await host.waitForFunction(()=>{
    const table = document.querySelector('.account-users');
    return table && table.parentElement.scrollWidth<=table.parentElement.clientWidth &&
      [...table.rows].every(row=>[...row.cells].filter(cell=>cell.offsetWidth>0).length===2);
  });
  await host.setViewportSize({width:1280,height:850});
  await host.locator('#settings-nav-libraries').click();
  assert.ok(await host.getByRole('switch',{name:'Share Travel'}).isChecked());
  await toggleLibrary('Share Private');
  await host.locator('#settings-nav-sharing').click();
  await button(host,'Start hosting').waitFor();
  assert.equal(await host.locator('.peer-host .account-permissions').count(),0);
  await button(host,'Start hosting').click();
  await host.getByText('Hosting via WebRTC',{exact:true}).waitFor();
  const url = await link(host);
  assert.match(url,/#share=[0-9a-f]{32}$/);
  assert.equal(await host.evaluate(s=>JSON.stringify(localStorage).includes(s),secret),false);
  const waiting = await newPage(360);
  await waiting.goto(url);
  await waiting.locator('[name=password]').waitFor();
  await guest.goto(url);
  await signIn(guest,'guest','incorrect');
  await guest.getByText('Username or password is incorrect.').waitFor();
  await button(host,'Online now (0)').waitFor();
  assert.equal(await guest.locator('.app-shell .topbar').count(),0);
  await signIn(guest,'guest',secret+'2');
  await guest.locator('.home-feature').waitFor();
  assert.equal(await guest.locator('.profile-trigger img').getAttribute('src'),optimized);
  const sibling=await guest.context().newPage();
  await sibling.goto(url);
  await sibling.locator('.home-feature').waitFor();
  await button(host,'Online now (1)').waitFor();
  assert.equal(await guest.evaluate(s=>JSON.stringify(localStorage).includes(s),secret),false);
  await guest.getByRole('link',{name:'Library',exact:true}).last().click();
  await guest.locator('.media-card-link').first().waitFor();
  assert.ok(guest.url().includes('#share='));
  await guest.reload();
  await guest.locator('.media-card-link').first().waitFor();
  assert.equal(await guest.locator('.media-card-link').count(),1);
  assert.doesNotMatch(await guest.locator('body').innerText(),/Private/);
  await guest.locator('.media-card img').first().waitFor();
  await guest.locator('.media-card-link').first().click();
  await guest.locator('.detail-actions .favorite-button').click();
  await guest.locator('.detail-actions .favorite-button[aria-pressed="true"]:not([disabled])').waitFor();
  await guest.reload();
  await guest.locator('.detail-actions .favorite-button[aria-pressed="true"]').waitFor();
  await guest.locator('.detail-actions button').first().click();
  await guest.locator('.player video').waitFor();
  await guest.evaluate(()=>window.channels.at(-1).close());
  await guest.waitForFunction(()=>window.channels.length>1 && window.channels.at(-1).readyState==='open');
  assert.equal(await guest.locator('[name=password]').count(),0);
  await host.evaluate(()=>window.signalSocket.close());
  await host.getByText('Reconnecting to the stream…',{exact:true}).waitFor();
  await host.getByText('Hosting via WebRTC',{exact:true}).waitFor();
  assert.equal(await link(host),url);
  await guest.waitForFunction(()=>document.querySelector('.player video')?.currentTime > 0.1);
  await guest.locator('.player video').evaluate(v=>{v.currentTime=12;});
  await guest.waitForFunction(()=>document.querySelector('.player video')?.currentTime > 12.1);
  assert.ok(await guest.evaluate(async()=>!(await (await caches.open('virelo-web-shell-public-1')).keys()).some(k=>k.url.includes('/media/peer/'))));
  const second = await newPage(1024);
  await second.goto(url);
  await signIn(second,'admin',secret);
  await second.locator('.home-feature').waitFor();
  // Changing the published set must update a connected viewer without touching
  // another account whose grants never included that library.
  await second.getByRole('link',{name:'Library',exact:true}).first().click();
  const privateCard=second.locator('.media-card-link').filter({hasText:'Private'});
  await privateCard.waitFor();
  await guest.evaluate(()=>{window.originalPlayer=document.querySelector('.player video');});
  await button(host,'Library settings').click();
  const extra=join(root,'Extra');
  await mkdir(extra);
  await copyFile(join(root,'Travel','Travel Example.webm'),join(extra,'Extra Example.webm'));
  const picker=host.waitForEvent('filechooser');
  await button(host,'Add folder').click();
  await (await picker).setFiles(extra);
  const extraSwitch=host.getByRole('switch',{name:'Share Extra',exact:true});
  assert.equal(await extraSwitch.isChecked(),false);
  const extraCard=second.locator('.media-card-link').filter({hasText:'Extra'});
  assert.equal(await extraCard.count(),0);
  await toggleLibrary('Share Extra');
  await extraCard.waitFor();
  await button(host,'Remove Extra').click();
  await host.getByRole('alertdialog').getByRole('button',{name:'Remove from Virelo'}).click();
  await extraCard.waitFor({state:'detached'});
  await extraSwitch.waitFor({state:'detached'});
  await toggleLibrary('Share Private');
  await privateCard.waitFor({state:'detached'});
  await second.locator('.media-card-link').filter({hasText:'Travel'}).waitFor();
  await toggleLibrary('Share Private');
  await privateCard.waitFor();
  await host.locator('#settings-nav-sharing').click();
  assert.equal(await link(host),url);
  assert.ok(await guest.evaluate(()=>window.originalPlayer===document.querySelector('.player video')));
  await button(host,'Online now (2)').click();
  const online = host.locator('.online-sessions');
  await online.getByText('Connected since').waitFor();
  await online.getByText('IP address',{exact:true}).waitFor();
  assert.ok(await online.locator('thead').evaluate(el=>el.offsetHeight>1),'desktop uses visible table headings');
  assert.ok(await online.locator('bdi').evaluateAll(nodes=>nodes.length===2&&nodes.every(node=>/^[0-9a-f:.]+$/i.test(node.textContent))));
  await online.getByRole('row').filter({hasText:'guest'}).waitFor();
  await online.getByText('admin',{exact:true}).waitFor();
  assert.equal(await online.locator('tbody tr').count(),2);
  await sibling.close();
  assert.equal(await online.locator('tbody tr').count(),2);
  await second.locator('.settings-button:visible').first().click();
  assert.equal(await second.locator('#settings-nav-activity').count(),0);
  await second.locator('#settings-nav-libraries').click();
  await second.locator('.library-settings-item').nth(1).waitFor();
  assert.equal(await second.locator('.library-settings-item').count(),2);
  assert.equal(await button(second,'Add folder').count(),0);
  assert.equal(await second.locator('.library-settings-item-actions').count(),0);
  await second.locator('#settings-nav-account').click();
  await button(second,'Sign out').click();
  await second.locator('[name=password]').waitFor();
  await online.getByText('admin',{exact:true}).waitFor({state:'detached'});
  assert.equal(await online.locator('tbody tr').count(),1);
  assert.equal(await second.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('virelo-viewer:'))),false);
  // Add and edit a viewer during a live publication. Saving invalidates that
  // account's active and remembered logins, including on other tabs.
  await host.locator('#settings-nav-accounts').click();
  await button(host,'Add user').click();
  await host.locator('[name=username]').fill('during');
  await host.getByLabel('Display name',{exact:true}).fill('New Viewer');
  await host.locator('[name=password]').fill(secret+'3');
  await host.locator('[name=confirm]').fill(secret+'3');
  await host.getByRole('tab',{name:'Libraries'}).click();
  await toggleLibrary('All libraries, including future additions');
  await button(host,'Create user').click();
  await button(host,'Edit New Viewer').waitFor();
  await second.goto(url);
  await signIn(second,'during',secret+'3');
  await second.locator('.home-feature').waitFor();
  await button(host,'Edit New Viewer').click();
  await host.getByRole('tab',{name:'Libraries'}).click();
  await toggleLibrary('All libraries, including future additions');
  await toggleLibrary('Private');
  await button(host,'Save user').click();
  await second.locator('[name=password]').waitFor();
  await signIn(second,'during',secret+'3');
  await second.getByRole('link',{name:'Library',exact:true}).first().click();
  await privateCard.waitFor();
  assert.equal(await second.locator('.media-card-link').count(),1);
  await privateCard.click();
  await second.locator('.detail-actions button').first().click();
  await second.locator('.player video').waitFor();
  await host.locator('#settings-nav-libraries').click();
  await toggleLibrary('Share Private');
  await second.locator('.player video').waitFor({state:'detached'});
  await toggleLibrary('Share Private');
  await host.locator('#settings-nav-accounts').click();
  await button(host,'Edit New Viewer').click();
  await toggleLibrary('Account enabled');
  await button(host,'Save user').click();
  await second.locator('[name=password]').waitFor();
  await signIn(second,'during',secret+'3');
  await second.getByText('Username or password is incorrect.').waitFor();
  await button(host,'Edit New Viewer').click();
  await button(host,'Delete user').click();
  await host.getByRole('alertdialog').getByRole('button',{name:'Delete user'}).click();
  await host.locator('.account-users').waitFor();
  assert.equal(await button(host,'Edit New Viewer').count(),0);
  assert.ok(await guest.evaluate(()=>window.originalPlayer===document.querySelector('.player video')));
  await host.locator('#settings-nav-sharing').click();
  assert.equal(await link(host),url);
  await host.locator('a[href="/app/library"]:visible').first().click();
  await host.locator('.media-card-link').filter({hasText:'Travel'}).first().click();
  await host.locator('.detail-actions .favorite-button[aria-pressed="false"]').waitFor();
  const direct = await link(host,'Share page');
  assert.equal(direct,url+'/'+new URL(host.url()).pathname.split('/').pop());
  await second.goto(direct);
  await signIn(second,'guest',secret+'2');
  await second.locator('.player video').waitFor();
  const otherTab=await second.context().newPage();
  await otherTab.goto(url);
  await otherTab.locator('.home-feature').waitFor();
  await host.locator('.settings-button:visible').first().click();
  await host.locator('#settings-nav-sharing').click();
  await button(host,'Online now (2)').click();
  await host.locator('.profile-trigger').click();
  await button(host.locator('.profile-menu'),'Sign out').click();
  await host.locator('.profile-trigger').click();
  await host.locator('.host-sign-in [name=password]').fill(secret);
  await button(host.locator('.host-sign-in'),'Sign in').click();
  await online.locator('tbody tr').nth(1).waitFor();
  assert.equal(await online.getByRole('row').filter({hasText:'guest'}).count(),2);
  await online.getByRole('button',{name:'Sign out session'}).last().click();
  await host.getByRole('alertdialog').getByRole('button',{name:'Sign out session'}).click();
  await otherTab.locator('[name=password]').waitFor();
  await otherTab.close();
  await second.locator('[name=password]').waitFor();
  assert.equal(await online.getByRole('row').filter({hasText:'guest'}).count(),1);
  assert.equal(await guest.locator('.player video').count(),1);
  await second.reload();
  await second.locator('[name=password]').waitFor();
  await signIn(second,'guest',secret+'2');
  await second.locator('.player video').waitFor();
  await host.locator('#settings-nav-sharing').click();
  await button(host,'Stop hosting').click();
  await host.locator('#settings-nav-activity').click();
  await online.getByText('No viewers are connected.').waitFor();
  await host.locator('#settings-nav-sharing').click();
  for (const page of [guest,second,waiting]) {
    await page.getByText('Hosting has stopped or this link is unavailable.').waitFor();
    assert.equal(await page.locator('video,[name=password]').count(),0);
  }
  await guest.reload();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  assert.equal(await link(host),base+'/app');
  await host.locator('#settings-nav-libraries').click();
  assert.ok(await host.getByRole('switch',{name:'Share Travel'}).isChecked());
  await toggleLibrary('Share Private');
  await host.locator('#settings-nav-sharing').click();
  await button(host,'Start hosting').click();
  await host.getByText('Hosting via WebRTC',{exact:true}).waitFor();
  const republished = await link(host);
  assert.equal(republished,url);
  await guest.goto(url);
  await guest.locator('.home-feature').waitFor();
  await second.goto(direct);
  await second.locator('.player video').waitFor();
  await button(waiting,'Try again').click();
  await waiting.locator('[name=password]').waitFor();
  await host.reload();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  assert.ok(frames.length && frames.every(f=>typeof f==='string' && !/testing-a-local-stream|Travel|Private|guest|password|verifier|thumbnail/.test(f)));
  assert.deepEqual(errors,[]);
  console.log('PASS: live library and user changes, targeted revocation, session restoration, recovery, playback, seek, QR, stop and stable restart.');
} catch(error) {
  for(const page of [host,guest]) console.log((await page.locator('body').innerText()).slice(-600));
  console.log(errors,frames.map(f=>f.startsWith('{')?Object.keys(JSON.parse(f)):f));
  throw error;
} finally {
  await browser.close();
  await rm(root,{recursive:true,force:true});
}
