import { openPlaybackSetting } from './helpers/playback-settings.mjs';
import { auditLibrarySettingsRow } from '../../../scripts/audit-library-settings-row.mjs';
import { checkDialogFocus } from '../../../scripts/audit-dialog-focus.mjs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVireloServer } from '../dist/server.js';

const repo=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(process.env.VIRELO_TEST_NODE_PACKAGE||join(repo,'package.json'))('playwright');
const root=await mkdtemp(join(tmpdir(),'virelo-account-ui-'));
const password='1234';
async function checkEntryScreen(browser,base) {
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:574,height:346}});
  const page=await context.newPage();page.setDefaultTimeout(12000);
  let receive;
  const nextRequest=()=>new Promise(resolve=>{receive=resolve;});
  await context.route('**/api/auth/status',route=>receive(route));
  const initial=nextRequest();await page.goto(base);
  const request=await initial;await page.getByRole('status').filter({hasText:'Connecting to your server'}).waitFor();
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  await page.evaluate(()=>document.fonts.ready);
  const brand=page.locator('.account-brand');
  const initialPosition=await brand.boundingBox();
  await request.fulfill({status:503,json:{error:'Unavailable'}});
  const title=page.getByRole('heading',{name:'Cannot reach your server',exact:true});await title.waitFor();
  assert.ok(Math.abs((await brand.boundingBox()).y-initialPosition.y)<2,'loading and error keep the logo in place');
  for(const viewport of [{width:574,height:346},{width:390,height:844},{width:320,height:568},{width:844,height:320}]) {
    await page.setViewportSize(viewport);
    const layout=await page.evaluate(()=>{
      const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {center:r.x+r.width/2,top:r.top,bottom:r.bottom,height:r.height,left:r.left,right:r.right};};
      return {header:rect('.account-entry-header'),brand:rect('.account-brand'),language:rect('.language-select'),title:rect('.account-status h1'),copy:rect('.account-status p'),button:rect('.account-status button'),overflow:document.documentElement.scrollWidth>innerWidth};
    });
    for(const item of [layout.header,layout.title,layout.copy,layout.button])assert.ok(Math.abs(item.center-viewport.width/2)<1,'connection content is centered');
    assert.ok(layout.copy.top-layout.title.bottom>=15,'description has breathing room');
    assert.ok(layout.button.top-layout.copy.bottom>=23,'retry is separated from the explanation');
    assert.ok(layout.button.height>=44,'retry has a touch-friendly target');
    assert.ok(layout.brand.right+8<=layout.language.left,'language control sits to the right of the logo');
    assert.ok(Math.abs((layout.brand.top+layout.brand.height/2)-(layout.language.top+layout.language.height/2))<2,'brand and language picker align');
    assert.ok(layout.title.top>=layout.header.bottom+12,'status stays below the header without overlapping it');
    assert.ok(layout.button.bottom<=viewport.height,'retry stays in view: '+JSON.stringify({viewport,layout}));assert.equal(layout.overflow,false);
    await page.screenshot({path:join(repo,`node_modules/.cache/account-connection-${viewport.width}.png`)});
  }
  const retry=nextRequest();const before=await title.boundingBox();
  await page.getByRole('button',{name:'Try again',exact:true}).click();const retryRoute=await retry;
  await page.getByRole('button',{name:'Connecting…',exact:true}).waitFor();
  assert.deepEqual(await title.boundingBox(),before,'retry keeps the error layout stable');
  await retryRoute.fulfill({status:503,json:{error:'Unavailable'}});await page.getByRole('button',{name:'Try again',exact:true}).waitFor();
  const recovered=nextRequest();await page.getByRole('button',{name:'Try again',exact:true}).click();await (await recovered).continue();
  await page.getByRole('heading',{name:'Create administrator',exact:true}).waitFor();
  await context.close();console.log('accounts: balanced responsive connection screen, stable retry and successful recovery');
}
async function checkFieldFocus(page,label) {
  const input=page.getByLabel(label,{exact:true});
  await input.click();
  assert.equal(await input.evaluate(element=>getComputedStyle(element).boxShadow),'none',label+' has no outer mouse-focus ring');
  await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  const focus=await input.evaluate(element=>({visible:element.matches(':focus-visible'),outline:getComputedStyle(element).outlineStyle,width:getComputedStyle(element).outlineWidth,offset:getComputedStyle(element).outlineOffset,shadow:getComputedStyle(element).boxShadow}));
  assert.equal(focus.visible,true,label+' remains keyboard-focusable');
  assert.equal(focus.shadow,'none',label+' has no outer keyboard-focus ring');
  assert.equal(focus.outline,'solid',label+' retains a visible focus indicator');
  assert.equal(focus.width,'2px');assert.equal(focus.offset,'-2px',label+' focus indicator stays inside the field');
}
async function checkRestrictedMessaging(browser,base,server) {
  const admin=server.accounts.list().find(user=>user.enabled&&user.isAdmin);
  for(const mode of ['constructor','postMessage']) {
    const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'}),errors=[];
    try {
      await context.addCookies([{name:'virelo_session',value:server.accounts.createSession(admin),url:base,httpOnly:true,sameSite:'Strict'}]);
      await context.addInitScript(mode=>{
        const NativeChannel=window.BroadcastChannel;
        window.BroadcastChannel=mode==='constructor'?class {constructor(){throw new DOMException('Blocked','SecurityError');}}:class extends NativeChannel {postMessage(){throw new DOMException('Blocked','SecurityError');}};
      },mode);
      const pages=await Promise.all([context.newPage(),context.newPage()]);
      for(const page of pages)page.on('pageerror',error=>errors.push(error.message));
      await Promise.all(pages.map(async page=>{
        await page.goto(base+'/settings#account');
        await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
      }));
      await pages[0].getByRole('button',{name:'Sign out',exact:true}).click();
      await Promise.all(pages.map(page=>page.getByRole('heading',{name:'Welcome back',exact:true}).waitFor({timeout:12000})));
      assert.deepEqual(errors,[],mode+' failure must not break the app or cross-tab logout');
      for(const page of pages)assert.equal(await page.locator('.media-card,.account-users').count(),0);
    } finally {await context.close();}
  }
  console.log('accounts: blocked messaging falls back to storage without breaking sign-in or cross-tab logout');
}
process.env.VIRELO_LOG_LEVEL='silent';
let browser,server,diagnosticPage;
let chosenFolder=null,pickCalls=0,pickError=false;
try {
  const temporary=join(root,'Temporary'),previous=join(root,'Previous');
  await mkdir(temporary);await mkdir(previous);
  server=await createVireloServer({dataDir:root,mediaPaths:[temporary],host:'127.0.0.1',port:0},async()=>{
    pickCalls++;if(pickError)throw Object.assign(new Error('Folder chooser unavailable. Enter the path manually.'),{statusCode:503});
    return chosenFolder;
  });
  server.db.updateSettings({libraryWatchEnabled:false,externalMetadataEnabled:false});
  const archived=server.db.addLibrary(previous,'Previous',false);server.db.removeLibrary(archived.id);
  const clip=execFileSync(process.env.VIRELO_TEST_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x334455:s=640x360:r=5:d=60',
    '-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{windowsHide:true});
  const ids=[];
  for(const label of ['Shared','Hidden']){
    const folder=join(root,label);await mkdir(folder);const file=join(folder,label+'.mp4');await writeFile(file,clip);
    const library=server.db.addLibrary(folder,label);
    ids.push(server.db.upsertMedia({library_id:library.id,path:file,filename:label+'.mp4',title:label,sort_title:label.toLowerCase(),kind:'movie',series_title:null,season:null,episode:null,
      year:null,duration:60,width:640,height:360,video_codec:'h264',audio_codec:'aac',container:'mp4',folder:'',size:clip.length,mtime:1,
      thumbnail_path:null,poster_path:null,backdrop_path:null,overview:null,genres:null,external_id:null}).id);
  }
  await server.app.listen({host:'127.0.0.1',port:0});const base='http://127.0.0.1:'+server.app.server.address().port;
  browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM,args:['--autoplay-policy=no-user-gesture-required']});
  await checkEntryScreen(browser,base);
  const owner=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const page=await owner.newPage(), errors=[];
  diagnosticPage=page;page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  const beforeSetup=[];page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/'))beforeSetup.push(request.url());});
  await page.goto(base);
  await page.getByRole('heading',{name:'Create administrator'}).waitFor();
  assert.equal(beforeSetup.some(url=>/\/api\/(?:home|media|libraries)/.test(url)),false,'catalog must not load before sign-in');
  const avatarButton=page.getByRole('button',{name:'Edit profile picture'});
  for(const width of [320,374,1440]) {
    await page.setViewportSize({width,height:1000});
    await avatarButton.hover();
    const row=await avatarButton.boundingBox(), form=await page.locator('.account-entry-form').boundingBox();
    assert.ok(Math.abs(row.x-form.x)<1 && Math.abs(row.width-form.width)<1,'profile picture spans the setup form');
    const avatar=await avatarButton.locator('.profile-avatar').boundingBox();
    assert.ok(Math.abs(avatar.x-row.x-6)<1,'avatar stays at the leading edge');
    assert.equal(await avatarButton.evaluate(el=>getComputedStyle(el).borderRadius),'12px');
  }
  const row=await avatarButton.boundingBox();
  await avatarButton.click({position:{x:row.width-12,y:row.height/2}});
  const avatarDialog=page.locator('.avatar-dialog');
  await avatarDialog.locator('.avatar-upload').waitFor();
  await checkDialogFocus(page,avatarDialog);
  await page.keyboard.press('Escape');
  await avatarDialog.waitFor({state:'hidden'});
  await checkFieldFocus(page,'Username');await checkFieldFocus(page,'Password');
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-focus-setup.png')});
  await page.getByLabel('Username',{exact:true}).fill('owner');await page.getByLabel('Display name',{exact:true}).fill('Owner');
  await page.getByLabel('Password',{exact:true}).fill(password);await page.getByLabel('Confirm password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Create administrator',exact:true}).click();
  await page.locator('.desktop-nav').getByRole('link',{name:'Home',exact:true}).waitFor();
  const settings=async current=>{await current.goto(base+'/settings');await current.getByRole('heading',{name:'Settings',exact:true}).waitFor();};
  const section=(current,name)=>current.locator('.settings-sidebar').getByRole('button',{name,exact:true}).click();
  await owner.route('**/api/home',async route=>{
    const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),total:0}});
  });
  await owner.route('**/api/libraries',route=>route.fulfill({json:[]}));
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]) {
    await page.setViewportSize(viewport);await page.goto(base);
    await page.getByRole('heading',{name:'Choose your video folder',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Scan again',exact:true}).count(),0,'first run has no rescan action');
    await page.getByRole('button',{name:'Add video folder',exact:true}).click();
    await page.getByRole('heading',{name:'Libraries',exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'#libraries','empty-state Add folder links directly to Libraries');
    assert.equal(await page.getByRole('textbox',{name:'Media folder path',exact:true}).isVisible(),true);
    assert.equal(await page.locator('#settings-panel-account').count(),0,'Account never replaces the requested section');
    await page.reload();await page.getByRole('heading',{name:'Libraries',exact:true}).waitFor();
    await page.goBack();await page.getByRole('heading',{name:'Choose your video folder',exact:true}).waitFor();
    await page.goForward();await page.getByRole('heading',{name:'Libraries',exact:true}).waitFor();
  }
  await owner.unroute('**/api/libraries');
  await page.goto(base);
  await page.getByRole('button',{name:'Open library',exact:true}).click();
  await page.waitForURL('**/library');
  await owner.unroute('**/api/home');await page.setViewportSize({width:1440,height:1000});
  await owner.route('**/api/scan/status',route=>route.fulfill({json:{running:true,total:10,scanned:4,message:'Restoring thumbnail · Shared.mp4'}}));
  await page.goto(base+'/settings#libraries');await page.locator('.library-scan .scan-progress').waitFor();
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  assert.equal(await page.locator('.library-scan .loading-spinner').count(),1,'scan uses one loading indicator');
  assert.equal(await page.locator('.library-scan').getByText('Restoring thumbnail · Shared.mp4',{exact:true}).count(),1,'scan message is not duplicated');
  for(const [selector,expected] of [['.library-previous summary','none'],['.scan-strip button','none'],['#library-folder-path','text'],['.library-settings-item-path','text']]) {
    assert.equal(await page.locator(selector).first().evaluate(element=>getComputedStyle(element).userSelect),expected,selector+' selection behavior');
  }
  assert.equal(await page.locator('.loading-spinner').evaluate(element=>getComputedStyle(element).animationName),'none','reduced motion stops spinner rotation');
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await page.locator('.loading-spinner').evaluate(element=>getComputedStyle(element).animationName),'loading-spin');
  assert.match(await page.locator('.loading-spinner').evaluate(element=>getComputedStyle(element).backgroundImage),/conic-gradient/,'spinner has a fading tail');
  await page.emulateMedia({reducedMotion:'reduce'});
  const sharedLibrary = page.locator('.library-settings-item').filter({has:page.getByRole('switch',{name:'Online metadata for Shared',exact:true})});
  await auditLibrarySettingsRow(sharedLibrary,false);
  const removeShared=sharedLibrary.getByRole('button',{name:'Remove Shared',exact:true});
  await removeShared.click();
  const removeDialog=page.getByRole('alertdialog',{name:'Remove Shared',exact:true});
  assert.match(await removeDialog.innerText(),/video files will not be deleted/);
  await removeDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await removeDialog.waitFor({state:'hidden'});
  await removeShared.and(page.locator(':focus')).waitFor();
  await page.screenshot({path:join(repo,'node_modules/.cache/libraries-ui-desktop.png')});
  if (process.env.VIRELO_LIBRARY_UI_SNAPSHOTS) await sharedLibrary.screenshot({path:join(repo,'node_modules/.cache/npm-library-row-desktop.png')});
  await page.locator('.library-scan').screenshot({path:join(repo,'node_modules/.cache/libraries-scan-ui.png')});
  await page.setViewportSize({width:390,height:844});
  await auditLibrarySettingsRow(sharedLibrary,true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:join(repo,'node_modules/.cache/libraries-ui-mobile.png')});
  await page.setViewportSize({width:320,height:900});
  await auditLibrarySettingsRow(sharedLibrary,true);
  assert.equal(await sharedLibrary.locator('.library-settings-item-path').evaluate(element=>getComputedStyle(element).whiteSpace),
    'nowrap','a long path does not push switches down on a phone');
  if (process.env.VIRELO_LIBRARY_UI_SNAPSHOTS) {
    await sharedLibrary.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));
    await sharedLibrary.screenshot({path:join(repo,'node_modules/.cache/npm-library-row-mobile.png')});
  }
  await owner.unroute('**/api/scan/status');await page.setViewportSize({width:1440,height:1000});
  console.log('accounts: single tail spinner, reduced motion, copyable paths and inputs, unselectable controls, responsive library groups');
  await settings(page);await page.locator('#settings-panel-account').waitFor();
  await page.goto(base+'/settings#not-a-section');await page.locator('#settings-panel-account').waitFor();
  console.log('accounts: empty-state Add folder opens Libraries on desktop and mobile, including reload and history navigation');
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  for(const width of [901,1024,1440,1920,2560]){
    await page.setViewportSize({width,height:1000});
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
    const layout=await page.evaluate(()=>{
      const sidebar=document.querySelector('.settings-sidebar'),heading=document.querySelector('.settings-heading h1'),brand=document.querySelector('.brand');
      const description=document.querySelector('#settings-nav-account small');
      const manager=document.querySelector('#settings-nav-accounts strong');
      if (manager.scrollWidth>manager.clientWidth || manager.offsetHeight>parseFloat(getComputedStyle(manager).lineHeight)+1)
        throw new Error('Account Manager should fit on one line at '+innerWidth);
      return {sidebar:sidebar.getBoundingClientRect().width,heading:heading.getBoundingClientRect().left,brand:brand.getBoundingClientRect().left,
        description:description.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(description).lineHeight),overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.ok(layout.sidebar>=240&&layout.sidebar<=280,'settings navigation has room for descriptions at '+width);
    assert.ok(Math.abs(layout.heading-layout.brand)<1,'settings stay aligned to the app gutter at '+width);
    assert.equal(layout.overflow,false,'settings fit the viewport at '+width);
    if(width>=1440)assert.ok(layout.description<=layout.lineHeight+1,'account description fits on one line at '+width+': '+JSON.stringify(layout));
    if([1440,1920].includes(width))await page.screenshot({path:join(repo,`node_modules/.cache/settings-layout-${width}.png`)});
  }
  await page.setViewportSize({width:1440,height:1000});
  console.log('accounts: settings stay left-aligned with wider descriptions from small desktop to ultrawide');
  const cached=join(root,'cache','hls','segment-0.ts');await writeFile(cached,'cache fixture');
  await page.goto(base+'/settings#data');
  await page.getByRole('heading',{name:'Data management',exact:true}).waitFor();
  await page.getByText('Data directory on the server',{exact:true}).waitFor();
  assert.equal(await page.locator('.data-location code').textContent(),root);
  await page.getByRole('button',{name:'Clear cache',exact:true}).click();
  await page.getByRole('alertdialog',{name:'Clear unused playback cache?'}).waitFor();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await readFile(cached,'utf8'),'cache fixture','cancel leaves all data intact');
  await owner.route('**/api/data/cache',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Cache is temporarily unavailable.'})}));
  await page.getByRole('button',{name:'Clear cache',exact:true}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Clear cache',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Cache is temporarily unavailable.'}).waitFor();
  assert.equal(await readFile(cached,'utf8'),'cache fixture','failed cleanup keeps files');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();await owner.unroute('**/api/data/cache');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'data management fits mobile');
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-data-mobile.png')});
  await page.getByRole('button',{name:'Clear cache',exact:true}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Clear cache',exact:true}).click();
  await page.locator('.data-result').filter({hasText:'1 file removed'}).waitFor();
  await assert.rejects(readFile(cached),{code:'ENOENT'});
  assert.equal(await readFile(join(root,'Shared','Shared.mp4')).then(file=>file.equals(clip)),true,'cache cleanup never changes source videos');
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-data-desktop.png')});
  console.log('accounts: admin data usage, desktop/mobile cache confirmation, cancel, failure and cleanup preserve originals');
  await settings(page);await section(page,'Account Manager');
  await page.getByRole('button',{name:'Add user',exact:true}).click();
  await checkFieldFocus(page,'Username');await checkFieldFocus(page,'Password');
  await page.getByLabel('Username',{exact:true}).fill('viewer');await page.getByLabel('Display name',{exact:true}).fill('Viewer');
  await page.getByLabel('Password',{exact:true}).fill(password);await page.getByLabel('Confirm password',{exact:true}).fill(password);
  await page.getByRole('tab',{name:'Libraries',exact:true}).click();
  await page.getByRole('switch',{name:'Shared',exact:true}).focus();await page.keyboard.press('Space');
  await page.getByRole('button',{name:'Create user',exact:true}).click();
  await page.getByRole('button',{name:'Save user',exact:true}).waitFor();
  assert.equal(await page.getByRole('switch',{name:'Shared',exact:true}).isChecked(),true);
  assert.equal(await page.getByRole('switch',{name:'Hidden',exact:true}).isChecked(),false);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-desktop.png')});
  assert.equal(await page.getByRole('switch',{name:'Previous',exact:true}).count(),0,'Account Manager excludes previous folders');
  assert.equal(await page.getByRole('tab',{name:'Profile',exact:true}).count(),1);
  assert.equal(await page.getByRole('group',{name:'Library access',exact:true}).count(),1);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-mobile.png')});
  await page.setViewportSize({width:1440,height:1000});
  await section(page,'Libraries');
  const libraryLayout=await owner.newPage();
  await libraryLayout.route('**/api/libraries',route=>route.fulfill({json:[]}));
  await libraryLayout.goto(base+'/settings#libraries');
  await libraryLayout.getByText('No saved libraries yet.',{exact:true}).waitFor();
  await libraryLayout.locator('.splash-screen').waitFor({state:'hidden'});
  for(const width of [1440,1920,390]){
    await libraryLayout.setViewportSize({width,height:1000});
    const spacing=await libraryLayout.evaluate(()=>{
      const panel=document.querySelector('#settings-panel-libraries');
      const scan=panel.querySelector('.library-scan');
      const descriptions=[panel.querySelector('.library-group>p'),scan.querySelector('p'),panel.querySelector('.setting-copy p')];
      return {widths:descriptions.map(element=>element.getBoundingClientRect().width),fonts:descriptions.map(element=>getComputedStyle(element).fontSize),
        scanPadding:getComputedStyle(scan).paddingTop,savedPadding:getComputedStyle(panel.querySelector('.library-group')).paddingTop,
        overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.equal(spacing.scanPadding,'24px');assert.equal(spacing.savedPadding,'20px');
    assert.equal(await libraryLayout.locator('.library-group').first().evaluate(element=>getComputedStyle(element).borderTopStyle),'solid','library groups have a visible outer boundary');
    assert.deepEqual(spacing.fonts,['14px','14px','14px'],'library descriptions have a consistent type scale');
    if(width>900)assert.ok(Math.max(...spacing.widths)-Math.min(...spacing.widths)<1,'library descriptions share one readable width');
    assert.equal(spacing.overflow,false,'library sections fit the viewport at '+width);
    await libraryLayout.screenshot({path:join(repo,`node_modules/.cache/libraries-spacing-${width}.png`)});
  }
  await libraryLayout.locator('.library-previous summary').click();
  await libraryLayout.getByText('Folders from earlier runs are not active.',{exact:false}).waitFor();
  assert.equal(await libraryLayout.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'expanded previous folders keep the same alignment');
  await libraryLayout.close();
  console.log('accounts: library descriptions, section spacing and empty/expanded states stay consistent on desktop and mobile');
  const addedFolder=join(root,'Added folder');await mkdir(addedFolder);
  const browse=page.getByRole('button',{name:'Browse',exact:true});
  const pathInput=page.getByRole('textbox',{name:'Media folder path',exact:true});
  const addFolder=page.getByRole('button',{name:'Add folder',exact:true});
  assert.equal(await addFolder.isDisabled(),true);
  assert.equal(await browse.isEnabled(),true,'localhost can browse even with an empty path');
  await pathInput.fill(addedFolder);
  await browse.click();await browse.waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('.add-library button')?.getAttribute('aria-busy')!=='true');
  assert.equal(await pathInput.inputValue(),addedFolder,'cancelling does not erase a typed path');
  pickError=true;await browse.click();await page.getByRole('alert').filter({hasText:'Folder chooser unavailable'}).waitFor();
  assert.equal(await pathInput.inputValue(),addedFolder,'chooser failures retain manual input');pickError=false;
  await pathInput.fill('');await page.getByRole('alert').filter({hasText:'Folder chooser unavailable'}).waitFor({state:'hidden'});
  chosenFolder=addedFolder;await browse.click();
  await page.waitForFunction(expected=>document.querySelector('.add-library input')?.value===expected,addedFolder);
  assert.equal(pickCalls,3);
  assert.equal(await addFolder.isEnabled(),true,'a server folder path enables Add folder');
  await addFolder.click();
  await page.waitForFunction(()=>{const input=document.querySelector('.add-library input');return input?.value===''&&!input.disabled;});
  assert.equal(server.db.visibleLibraries().find(l=>l.path===addedFolder)?.persistent,1,'Add folder saves a new library outside the startup path');
  const librariesPanel=page.locator('#settings-panel-libraries');
  await librariesPanel.getByRole('region',{name:'Saved libraries'}).getByText('Added folder',{exact:true}).waitFor();
  assert.equal(await librariesPanel.getByRole('button',{name:'Open library',exact:true}).count(),0,'adding a folder keeps Libraries settings free of a redundant shortcut');
  assert.equal(await page.locator('.desktop-nav').getByRole('link',{name:'Library',exact:true}).isVisible(),true,'the main Library navigation is still available');
  await owner.route('**/api/auth/status',async route=>{
    const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),localAccess:false}});
  });
  await page.reload();await section(page,'Libraries');
  assert.equal(await browse.isDisabled(),true,'remote sessions cannot open a chooser on the host PC');
  await page.getByText('Browsing is only available on localhost. Enter the folder path on the PC running Virelo, not on this device.',{exact:true}).waitFor();
  const remoteFolder=join(root,'Remote addition');await mkdir(remoteFolder);await pathInput.fill(remoteFolder);
  await addFolder.click();await page.waitForFunction(()=>document.querySelector('.add-library input')?.value==='');
  assert.equal(server.db.visibleLibraries().find(l=>l.path===remoteFolder)?.persistent,1,'remote sessions can still add a host path');
  assert.equal(pickCalls,3,'remote path entry never invokes the native chooser');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'folder entry fits a mobile screen');
  assert.equal(await page.locator('.library-settings-item .button,.library-previous .library-list .button').evaluateAll(buttons=>buttons.every(button=>button.getBoundingClientRect().right<=innerWidth)),true,'library actions stay inside the mobile viewport');
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-library-remote.png')});
  await page.setViewportSize({width:1440,height:1000});
  await owner.unroute('**/api/auth/status');await page.reload();await section(page,'Libraries');
  await checkFieldFocus(page,'Media folder path');
  await page.getByRole('heading',{name:'Temporary folders',exact:true}).waitFor();
  await page.getByRole('button',{name:'Save library',exact:true}).click();
  await page.getByRole('heading',{name:'Temporary folders',exact:true}).waitFor({state:'hidden'});
  assert.equal(server.db.visibleLibraries().find(l=>l.path===temporary).persistent,1);
  await page.locator('.library-previous summary').click();
  await page.locator('.library-previous').getByRole('button',{name:'Save library',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.library-previous .library-list button'));
  assert.equal(server.db.visibleLibraries().find(l=>l.path===previous).persistent,1);
  await librariesPanel.getByRole('region',{name:'Saved libraries'}).getByText('Previous',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.add-library input')?.disabled===false);
  assert.equal(await librariesPanel.getByRole('button',{name:'Open library',exact:true}).count(),0,'restoring a saved folder does not add the shortcut either');
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-libraries.png')});
  await section(page,'Account Manager');
  await page.getByRole('button',{name:'Edit Viewer',exact:true}).click();
  await page.getByRole('tab',{name:'Permissions',exact:true}).click();
  console.log('accounts: production bootstrap and Account Manager create a restricted viewer');

  const viewer=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const view=await viewer.newPage();view.on('pageerror',error=>errors.push(error.message));
  const signIn=async(current,name)=>{
    await current.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
    await checkFieldFocus(current,'Username');await checkFieldFocus(current,'Password');
    await current.getByLabel('Username',{exact:true}).fill(name);await current.getByLabel('Password',{exact:true}).fill(password);
    await current.getByRole('button',{name:'Sign in',exact:true}).click();await current.locator('.desktop-nav').getByRole('link',{name:'Home',exact:true}).waitFor();
  };
  await view.goto(base);await signIn(view,'viewer');
  await view.locator('.media-card').first().waitFor();assert.equal(await view.getByText('Hidden',{exact:true}).count(),0);
  assert.equal((await viewer.request.get(base+'/api/media/'+ids[1])).status(),404);
  assert.equal((await viewer.request.get(base+'/api/accounts')).status(),403);
  await settings(view);assert.equal(await view.locator('.settings-sidebar').getByRole('button',{name:/^Account Manager/}).count(),0);
  await section(view,'Libraries');assert.equal(await view.getByRole('button',{name:'Add folder',exact:true}).count(),0);
  assert.equal(await view.locator('.settings-sidebar').getByRole('button',{name:'Data management',exact:true}).count(),0);
  assert.equal((await viewer.request.get(base+'/api/data')).status(),403);
  assert.equal((await viewer.request.delete(base+'/api/data/cache',{headers:{'x-virelo-request':'1'}})).status(),403);
  await view.goto(base+'/watch/'+ids[0]);
  await view.waitForFunction(()=>{const video=document.querySelector('.player video');return video&&!video.paused&&video.currentTime>0;});
  console.log('accounts: authenticated video playback works; hidden libraries and admin controls stay inaccessible');

  await page.getByRole('switch',{name:'Play videos',exact:true}).locator('xpath=ancestor::label').click();
  await page.getByRole('switch',{name:'Convert audio and video',exact:true}).locator('xpath=ancestor::label').click();
  await page.getByRole('button',{name:'Save user',exact:true}).click();await page.getByRole('button',{name:'Save user',exact:true}).waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('.account-editor button[type="submit"]')?.getAttribute('aria-busy')!=='true');
  await view.reload();await signIn(view,'viewer');await view.getByRole('heading',{name:'Playback is disabled',exact:true}).waitFor();
  console.log('accounts: revoking playback signs out the viewer and prevents player mounting');
  await page.getByRole('switch',{name:'Play videos',exact:true}).locator('xpath=ancestor::label').click();await page.getByRole('button',{name:'Save user',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.account-editor button[type="submit"]')?.getAttribute('aria-busy')!=='true');
  await view.evaluate(()=>localStorage.setItem('virelo-playback-quality:v1','90'));
  await view.reload();await signIn(view,'viewer');
  await view.waitForFunction(()=>{const video=document.querySelector('.player video');return video&&!video.paused&&video.currentTime>0;});
  await view.locator('.player').hover();await openPlaybackSetting(view, 'Quality');
  await view.getByText('Video conversion is disabled for this account.',{exact:true}).waitFor();
  assert.equal(await view.getByRole('menu',{name:'Quality',exact:true}).getByRole('menuitemradio').count(),1);
  assert.equal(await view.evaluate(()=>localStorage.getItem('virelo-playback-quality:v1')),'90','policy must not overwrite the saved preference');
  await view.keyboard.press('Escape');await view.evaluate(()=>localStorage.removeItem('virelo-playback-quality:v1'));
  console.log('accounts: conversion-disabled viewers play the original despite a saved lower quality');
  await page.getByRole('tab',{name:'Profile',exact:true}).click();
  await page.getByRole('switch',{name:'Administrator',exact:true}).locator('xpath=ancestor::label').click();await page.getByRole('button',{name:'Save user',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.account-editor button[type="submit"]')?.getAttribute('aria-busy')!=='true');
  await view.reload();await signIn(view,'viewer');await settings(view);await section(view,'Account Manager');
  assert.equal((await viewer.request.get(base+'/api/home')).ok(),true);
  assert.equal((await viewer.request.get(base+'/api/media/'+ids[1])).status(),404);
  console.log('accounts: a promoted administrator keeps their restricted library browsing');

  await section(page,'Admin');
  await page.getByRole('switch',{name:'Administrators can only access from localhost',exact:true}).locator('xpath=ancestor::label').click();
  await page.getByText('Network access updated. Other administrator sessions have been signed out.',{exact:true}).waitFor();
  assert.equal((await viewer.request.get(base+'/api/home')).status(),401);
  await page.setViewportSize({width:375,height:812});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-mobile.png')});
  await page.setViewportSize({width:1440,height:1000});

  // Same-browser tabs must drop private state as soon as one tab signs out or switches account.
  const other=await owner.newPage();await settings(other);await section(page,'Account');
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();await other.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
  assert.equal(await other.locator('.media-card,.account-users').count(),0);
  await signIn(page,'viewer');await other.locator('.desktop-nav').getByRole('link',{name:'Home',exact:true}).waitFor();
  assert.equal((await owner.request.get(base+'/api/auth/status')).ok(),true);
  assert.equal((await owner.request.get(base+'/api/media/'+ids[1])).status(),404);
  console.log('accounts: logout and account switching invalidate other tabs without exposing the old query cache');
  await settings(page);
  await checkFieldFocus(page,'Display name');await checkFieldFocus(page,'Current password');
  await page.screenshot({path:join(repo,'node_modules/.cache/accounts-focus-profile.png')});
  await page.getByLabel('Display name',{exact:true}).fill('My renamed account');
  await page.getByLabel('Username',{exact:true}).fill('viewer-renamed');
  await page.getByLabel('Current password',{exact:true}).fill('wrong');
  await page.getByLabel('New password',{exact:true}).fill('An updated browser test passphrase');
  await page.getByLabel('Confirm new password',{exact:true}).fill('An updated browser test passphrase');
  await page.getByRole('button',{name:'Save account',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Current password is incorrect.'}).waitFor();
  await page.getByLabel('Current password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Save account',exact:true}).click();
  await page.getByRole('heading',{name:'My renamed account',exact:true}).waitFor();
  assert.equal((await owner.request.get(base+'/api/auth/status')).ok(),true);
  console.log('accounts: profile username, display name and password changes keep the current session usable');
  assert.deepEqual(errors,[]);
  await owner.close();await viewer.close();
  await checkRestrictedMessaging(browser,base,server);
} catch(error) {
  if(diagnosticPage&&!diagnosticPage.isClosed())await diagnosticPage.screenshot({path:join(repo,'node_modules/.cache/accounts-failure.png')}).catch(()=>undefined);
  throw error;
} finally {
  if(browser)await browser.close();if(server)await server.app.close();
  const target=relative(resolve(tmpdir()),resolve(root));assert.ok(target.startsWith('virelo-account-ui-')&&!target.includes('..'));
  await rm(root,{recursive:true,force:true});
}
