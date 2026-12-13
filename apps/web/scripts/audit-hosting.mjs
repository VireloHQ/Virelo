// Run against a local production build served by wrangler dev --local.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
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
  const page = await browser.newPage({viewport:{width,height:850},locale:'en-US',reducedMotion:'reduce'});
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
  await page.locator('[name=password]').fill(password);
  await button(page,'Sign in').click();
}
const host = await newPage(1280);
const guest = await newPage(390);
try {
  await host.addInitScript(()=>{window.showDirectoryPicker=undefined;});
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
  assert.equal(await hosting.isChecked(),true);
  assert.equal(await button(host,'Start hosting').count(),0);
  await host.locator('[name=password]').fill(secret);
  await host.locator('[name=confirm]').fill(secret);
  await button(host,'Create administrator').click();
  const toggleLibrary = name=>host.getByRole('switch',{name,exact:true}).press('Space');
  await toggleLibrary('Travel');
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
  await host.locator('#settings-nav-sharing').click();
  await button(host,'Start hosting').waitFor();
  assert.ok(await host.getByRole('switch',{name:'Travel'}).isChecked());
  await toggleLibrary('Private');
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
  assert.equal(await guest.locator('.peer-grid').count(),0);
  await signIn(guest,'guest',secret+'2');
  await guest.locator('.peer-grid button').first().waitFor();
  assert.equal(await guest.locator('.peer-grid button').count(),1);
  assert.doesNotMatch(await guest.locator('body').innerText(),/Private/);
  await guest.locator('.peer-grid img').first().waitFor();
  await guest.locator('.peer-grid button').first().click();
  await guest.waitForFunction(()=>document.querySelector('video')?.currentTime > 0.1);
  await guest.locator('video').evaluate(v=>{v.currentTime=12;});
  await guest.waitForFunction(()=>document.querySelector('video')?.currentTime > 12.1);
  assert.ok(await guest.evaluate(async()=>!(await (await caches.open('virelo-web-shell-public-1')).keys()).some(k=>k.url.includes('/media/peer/'))));
  const second = await newPage(1024);
  await second.goto(url);
  await signIn(second,'admin',secret);
  await second.waitForFunction(()=>document.querySelectorAll('.peer-grid button').length===2);
  await host.locator('a[href="/app/library"]:visible').first().click();
  await host.locator('.media-card-link').filter({hasText:'Travel'}).first().click();
  const direct = await link(host,'Share page');
  assert.equal(direct,url+'/'+new URL(host.url()).pathname.split('/').pop());
  await second.goto(direct);
  await signIn(second,'guest',secret+'2');
  await second.locator('video').waitFor();
  await host.locator('.settings-button:visible').first().click();
  await host.locator('#settings-nav-sharing').click();
  await button(host,'Stop hosting').click();
  for (const page of [guest,second,waiting]) {
    await page.getByText('Hosting has stopped or this link is unavailable.').waitFor();
    assert.equal(await page.locator('video,[name=password]').count(),0);
  }
  await guest.reload();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  assert.equal(await link(host),base+'/app');
  await host.locator('[name=password]').fill(secret);
  await button(host,'Sign in').click();
  await toggleLibrary('Travel');
  await button(host,'Start hosting').click();
  await host.getByText('Hosting via WebRTC',{exact:true}).waitFor();
  const republished = await link(host);
  assert.notEqual(republished,url);
  await guest.goto(republished);
  await guest.locator('[name=password]').waitFor();
  await host.reload();
  await guest.getByText('Hosting has stopped or this link is unavailable.').waitFor();
  assert.ok(frames.length && frames.every(f=>typeof f==='string' && !/testing-a-local-stream|Travel|Private|guest|password|verifier|thumbnail/.test(f)));
  assert.deepEqual(errors,[]);
  console.log('PASS: opt-in, accounts, QR, real WebRTC, library access, playback and seek, stop, expired link, no media in signaling or cache.');
} catch(error) {
  for(const page of [host,guest]) console.log((await page.locator('body').innerText()).slice(-600));
  console.log(errors,frames.map(f=>Object.keys(JSON.parse(f))));
  throw error;
} finally {
  await browser.close();
  await rm(root,{recursive:true,force:true});
}
