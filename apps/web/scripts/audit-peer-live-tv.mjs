import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { startWebHosting } from './helpers/hosting-policy.mjs';

const base=new URL(process.env.VIRELO_HOST_TEST || 'http://127.0.0.1:8873');
assert.ok(['localhost','127.0.0.1'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const tv=page=>page.frameLocator('.live-tv-frame');
const channel=(page,name)=>tv(page).locator('.live-channel-row').filter({hasText:name}).first();
const password=crypto.randomUUID();
const provider='https://live-fixture.example';
const requests=[];
const segment=execFileSync(process.env.FFMPEG_PATH || 'ffmpeg',[
  '-loglevel','error','-f','lavfi','-i','testsrc2=s=160x90:r=20:d=4',
  '-c:v','libx264','-pix_fmt','yuv420p','-g','20','-f','mpegts','pipe:1'
],{windowsHide:true});
async function profile(label) {
  const page=await browser.newPage({locale:'en-US',reducedMotion:'reduce',viewport:{width:1440,height:900}});
  page.setDefaultTimeout(15000);
  await page.route(provider+'/**',route=>{
    const path=new URL(route.request().url()).pathname;
    requests.push({label,path});
    if(path.endsWith('/example.ts'))return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'video/mp2t',body:segment});
    if (path==='/list.m3u') return route.fulfill({
      headers:{'Access-Control-Allow-Origin':'*'},contentType:'text/plain',
      body:'#EXTM3U\n#'+ 'x'.repeat(70000)+'\n#EXTINF:-1,Red\nred.m3u8\n#EXTINF:-1,Blue\nblue.m3u8\n'
    });
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/vnd.apple.mpegurl',
      body:'#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nexample.ts\n#EXT-X-ENDLIST\n'});
  });
  return page;
}
async function add(page,name) {
  const frame=tv(page);
  await button(frame.locator('.content-heading'),'Add playlist').click();
  const form=frame.getByRole('form',{name:'Add playlist',exact:true});
  await button(form,'Stream link').click();
  await form.getByLabel('Channel name').fill(name);
  await form.getByLabel('Stream link',{exact:true}).fill(provider+'/'+name+'/index.m3u8');
  await button(form,'Add stream').click();
  await channel(page,name).waitFor();
}
async function signIn(page,link,name) {
  await page.goto(link);
  await page.locator('[name=username]').fill(name);
  await page.locator('[name=password]').fill(password);
  await button(page,'Sign in').click();
  await page.getByRole('link',{name:'Live TV',exact:true}).last().click();
  await tv(page).getByRole('heading',{name:'Live TV',exact:true}).waitFor();
}
try {
  const host=await profile('host'), admin=await profile('admin'), viewer=await profile('viewer');
  await host.goto(base.origin+'/app/live-tv');
  await add(host,'HostOnly');
  await admin.goto(base.origin+'/app/live-tv');
  await add(admin,'LocalOnly');
  await host.goto(base.origin+'/app/settings');
  await button(host,'Add folder').waitFor();
  await host.evaluate(async()=>{
    const handle=await (await navigator.storage.getDirectory()).getDirectoryHandle('Shared',{create:true});
    const db=await new Promise(resolve=>{const req=indexedDB.open('virelo-web');req.onsuccess=()=>resolve(req.result);});
    const tx=db.transaction(['libraries','media'],'readwrite');
    tx.objectStore('libraries').add({id:1,created_at:123,label:'Shared',path:'Shared',handle,persistent:true});
    tx.objectStore('media').add({id:1,library_id:1,title:'Example',filename:'Example.mp4',folder:'',size:123,kind:'video',duration:30,container:'mp4',added_at:1,mtime:1});
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject;});
    db.close();
  });
  await host.reload();
  await host.locator('#settings-nav-sharing').click();
  await host.locator('.peer-host .switch').click();
  await host.locator('#host-password').fill(password);
  await host.locator('#host-confirm').fill(password);
  await button(host,'Create administrator').click();
  await button(host,'Library settings').click();
  await host.getByRole('switch',{name:'Share Shared'}).press('Space');
  await host.locator('#settings-nav-accounts').click();
  await button(host,'Add user').click();
  await host.locator('#managed-username').fill('viewer');
  await host.locator('#managed-password').fill(password);
  await host.locator('#managed-confirm-password').fill(password);
  await host.getByRole('tab',{name:'Libraries'}).click();
  await host.getByRole('switch',{name:/All libraries/}).press('Space');
  await button(host,'Create user').click();
  await button(host,'Add user').waitFor();
  await host.locator('#settings-nav-sharing').click();
  await startWebHosting(host);
  await button(host,'Share Virelo').click();
  const link=await host.getByLabel('Share link',{exact:true}).inputValue();
  await button(host,'Close share').click();
  await host.getByRole('link',{name:'Live TV',exact:true}).last().click();
  await channel(host,'HostOnly').waitFor();
  await signIn(viewer,link,'viewer');
  await tv(viewer).getByText('No playlists yet',{exact:true}).waitFor();
  await signIn(admin,link,'admin');
  await channel(admin,'HostOnly').waitFor();
  assert.equal(await channel(admin,'LocalOnly').count(),0);
  console.log('PASS host sources are available to admin only, not a viewer with all libraries');
  await button(tv(admin),'Edit stream').click();
  const editor=tv(admin).getByRole('form',{name:'Edit stream',exact:true});
  await editor.getByLabel('Channel name').fill('Renamed');
  await editor.getByLabel('Stream link',{exact:true}).fill(provider+'/updated/index.m3u8');
  await button(editor,'Save').click();
  await channel(host,'Renamed').waitFor();
  await channel(admin,'Renamed').waitFor();
  await add(admin,'FromRemote');
  await button(tv(host),'Playlist').click();
  await tv(host).getByRole('option',{name:'FromRemote',exact:true}).click();
  await channel(host,'FromRemote').waitFor();
  await button(tv(admin),'Remove playlist').click();
  await button(tv(admin).getByRole('alertdialog'),'Remove playlist').click();
  await channel(host,'Renamed').waitFor();
  await channel(admin,'Renamed').waitFor();
  await tv(viewer).getByText('No playlists yet',{exact:true}).waitFor();
  console.log('PASS connected admin can edit, add and delete without reloading the host');
  await add(host,'WhileConnected');
  await button(tv(admin),'Playlist').click();
  await tv(admin).getByRole('option',{name:'WhileConnected',exact:true}).click();
  await channel(admin,'WhileConnected').waitFor();
  await button(tv(admin),'WhileConnected').click();
  await admin.waitForFunction(()=>{
    const video=document.querySelector('.live-tv-frame')?.contentDocument?.querySelector('video');
    return video?.videoWidth===160 && video.currentTime>.1;
  });
  assert.ok(requests.some(r=>r.path==='/WhileConnected/example.ts' && r.label==='admin'));
  assert.ok(!requests.some(r=>r.path.endsWith('/example.ts') && r.label==='host'));
  console.log('PASS remote HLS playback reads the host link on the viewing device');
  await button(tv(admin).locator('.content-heading'),'Add playlist').click();
  const form=tv(admin).getByRole('form',{name:'Add playlist',exact:true});
  await form.getByLabel('Playlist name').fill('Stations');
  await form.getByLabel('Playlist link',{exact:true}).fill(provider+'/list.m3u');
  await button(form,'Add playlist').click();
  await channel(admin,'Red').waitFor();
  await channel(admin,'Blue').waitFor();
  await tv(admin).getByRole('button',{name:/^Check Blue: [1-9]\d* ms$/}).waitFor();
  await button(tv(host),'Playlist').click();
  await tv(host).getByRole('option',{name:'Stations',exact:true}).click();
  await channel(host,'Blue').waitFor();
  assert.deepEqual(requests.filter(r=>r.path==='/list.m3u').map(r=>r.label),['admin']);
  assert.ok(requests.some(r=>r.path==='/blue.m3u8' && r.label==='admin'));
  assert.ok(!requests.some(r=>r.label==='viewer'));
  console.log('PASS multi-chunk M3U, relative links and client-side provider requests');
  await admin.goto(base.origin+'/app/live-tv');
  await channel(admin,'LocalOnly').waitFor();
  assert.equal(await channel(admin,'Renamed').count(),0);
  console.log('PASS host changes propagate to the viewer and the local collection is preserved');
} finally {await browser.close();}
