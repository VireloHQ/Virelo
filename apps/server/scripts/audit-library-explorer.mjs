import assert from 'node:assert/strict';
import {auditHeaderNavigation} from '../../../scripts/audit-header-navigation.mjs';
import {auditShortsLibrarySelection} from '../../../scripts/audit-shorts-library-selection.mjs';
import {auditDropdownJoin,auditExplorerLayout} from './helpers/compact-library-audit.mjs';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync,spawn} from 'node:child_process';
const repo=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(process.env.VIRELO_TEST_NODE_PACKAGE||import.meta.url)('playwright');
const root=await mkdtemp(join(tmpdir(),'virelo-explorer-audit-')),media=join(root,'media'),otherMedia=join(root,'archive');
const clip=execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x354356:s=320x180:r=10:d=2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{windowsHide:true});
await mkdir(join(media,'Shows','Season 1'),{recursive:true});await mkdir(join(media,'Shots'),{recursive:true});
await mkdir(otherMedia);
const items=[];
for(let i=1;i<=204;i++){
 const libraryId=i===204?2:1,folder=i===202?'Shows/Season 1':i===203?'Shots':'',filename='Clip '+String(i).padStart(3,'0')+'.mp4',source=folder?folder+'/'+filename:filename,path=join(libraryId===2?otherMedia:media,source);
 await writeFile(path,clip);
 items.push({id:i,library_id:libraryId,path,source_path:source,filename,title:'Clip '+String(i).padStart(3,'0'),sort_title:'clip '+String(i).padStart(3,'0'),kind:'video',series_title:null,season:null,episode:null,year:null,duration:2,width:320,height:180,video_codec:'h264',audio_codec:null,container:'mp4',folder,size:clip.length,mtime:1,thumbnail_path:null,poster_path:null,backdrop_path:null,overview:null,genres:null,external_id:null,added_at:1,updated_at:1,liked:0,progress_position:0});
 if(i===202||i===204)Object.assign(items.at(-1),{width:180,height:320});
}
const modes=[],children=[];let server,browser,page;let checks=0;
const check=(value,message)=>{assert.ok(value,message);checks++;console.log('PASS',message);};
async function auditFolderPress(page,context,label,width) {
 const folder=page.locator('.explorer-folder-grid .folder-chip').filter({hasText:'Shows'}).first();
 if(width>=760){
  await folder.click({button:'right'});await page.getByRole('menuitem',{name:'Rename',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  check(await folder.evaluate(element=>element===document.activeElement),label+' right-click menu restores focus without opening the folder');
  return;
 }
 const client=await context.newCDPSession(page);
 const start=async()=>{
  await folder.scrollIntoViewIfNeeded();const box=await folder.boundingBox();assert.ok(box);
  const point={x:box.x+box.width/2,y:box.y+box.height/2,id:1,radiusX:8,radiusY:8,force:1};
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});return point;
 };
 const end=()=>client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 const waitPastHold=()=>page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,600)));
 await start();
 check(await folder.getAttribute('data-holding')==='true',label+' touch immediately indicates a held folder');
 if(width===390)await page.waitForFunction(()=>[...document.querySelectorAll('.folder-chip[data-holding]')].some(element=>parseFloat(getComputedStyle(element).scale)<1));
 else check(await folder.evaluate(element=>getComputedStyle(element).scale)==='1',label+' reduced motion keeps feedback without scaling');
 await page.getByRole('menuitem',{name:'Rename',exact:true}).waitFor();await end();
 check(await page.getByRole('heading',{name:'Clips',exact:true}).isVisible(),label+' releasing a long press never navigates');
 await page.getByRole('menuitem',{name:'Rename',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Rename folder',exact:true});await dialog.waitFor();
 check(await dialog.getByRole('textbox',{name:'Display name',exact:true}).inputValue()==='Shows',label+' touch opens the same folder rename dialog');
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.waitFor({state:'hidden'});
 let point=await start();
 await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y+24}]});await end();await waitPastHold();
 check(await page.getByRole('menu').count()===0&&await page.getByRole('heading',{name:'Clips',exact:true}).isVisible(),label+' dragging cancels the hold and its trailing click');
 await start();await page.evaluate(()=>window.dispatchEvent(new Event('scroll')));await end();await waitPastHold();
 check(await page.getByRole('menu').count()===0,label+' scrolling cancels pending folder menus');
 point=await start();
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point,{...point,id:2,x:point.x+28}]});await end();await waitPastHold();
 check(await page.getByRole('menu').count()===0,label+' multi-touch cancels the hold');
 await folder.tap();await page.getByRole('heading',{name:'Shows',exact:true}).waitFor();
 check(await page.getByRole('menu').count()===0,label+' a short tap still opens the folder');
 await page.waitForFunction(()=>document.querySelector('input[role="combobox"]')?.value==='/Clips/Shows');
 const input=page.getByRole('combobox',{name:'Path',exact:true});await input.fill('/Clips');await input.press('Enter');
 await page.getByRole('heading',{name:'Clips',exact:true}).waitFor();
 await client.detach();
}
async function serveWeb(directory){
 const child=spawn(process.execPath,[fileURLToPath(new URL('bin/vite.js',import.meta.resolve('vite/package.json'))),'--host','127.0.0.1','--port','0'],{cwd:directory,windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(child);
 return new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(new Error(log)),20000);child.once('error',reject);child.stderr.on('data',data=>log+=data);child.stdout.on('data',data=>{log+=String(data).replace(/\x1b\[[0-9;]*m/g,'');const url=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(url){clearTimeout(timer);resolve(url);}});});
}
try {
 if(existsSync(join(repo,'dist/server.js'))){
  process.env.VIRELO_LOG_LEVEL='silent';
  const {createVireloServer}=await import(pathToFileURL(join(repo,'dist/server.js')).href);
  server=await createVireloServer({dataDir:join(root,'data'),mediaPaths:[],host:'127.0.0.1',port:0});
  server.db.updateSettings({libraryWatchEnabled:false,externalMetadataEnabled:false});
  server.db.addLibrary(media,'Clips');
  server.db.addLibrary(otherMedia,'Archive');
  for(const item of items){const {id,source_path,added_at,updated_at,liked,progress_position,...record}=item;server.db.upsertMedia(record);}
  await server.app.listen({host:'127.0.0.1',port:0});modes.push(['npm','http://127.0.0.1:'+server.app.server.address().port]);
 }
 const web=process.env.VIRELO_TEST_WEB_REPO||(!modes.length?repo:null);
 if(web)modes.push(['web',await serveWeb(resolve(web))]);
 browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM,args:['--autoplay-policy=no-user-gesture-required']});
 for(const [mode,base] of modes)for(const width of [1440,390,320]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',locale:'en-US',reducedMotion:width===390?'no-preference':'reduce',isMobile:width<760,hasTouch:width<760});
  page=await context.newPage();page.setDefaultTimeout(20000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const prefix=mode==='npm'?'':'/app',label=mode+' '+width;
  if(mode==='npm'){
   const status=await(await page.request.get(base+'/api/auth/status')).json();
   const response=await page.request.post(base+(status.setupRequired?'/api/auth/setup':'/api/auth/login'),{headers:{'X-Virelo-Request':'1'},data:{username:'audit',password:'1'}});
   assert.equal(response.status(),200,await response.text());
  }else{
   await page.route(base+'/__explorer-seed',route=>route.fulfill({body:'<!doctype html><body></body>',contentType:'text/html'}));
   await page.route(base+'/__explorer-clip',route=>route.fulfill({body:clip,contentType:'video/mp4'}));
   await page.goto(base+'/__explorer-seed');
   await page.evaluate(async items=>{
    const storage=await navigator.storage.getDirectory(),directories=[await storage.getDirectoryHandle('Clips',{create:true}),await storage.getDirectoryHandle('Archive',{create:true})],blob=await(await fetch('/__explorer-clip')).blob();
    for(const item of items){
     let folder=directories[item.library_id-1];for(const segment of item.folder.split('/').filter(Boolean))folder=await folder.getDirectoryHandle(segment,{create:true});
     const writer=await(await folder.getFileHandle(item.filename,{create:true})).createWritable();await writer.write(blob);await writer.close();
    }
    await new Promise((resolve,reject)=>{
     const r=indexedDB.open('virelo-web',2);r.onupgradeneeded=()=>{for(const name of ['media','libraries','thumbnails'])r.result.createObjectStore(name,{keyPath:'id'});r.result.createObjectStore('settings');r.result.createObjectStore('playlists',{keyPath:'id',autoIncrement:true});};
     r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction(['media','libraries'],'readwrite');items.forEach(item=>tx.objectStore('media').put(item));directories.forEach((handle,index)=>tx.objectStore('libraries').put({id:index+1,label:handle.name,path:handle.name,created_at:1,persistent:true,handle}));tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>reject(tx.error);};
    });
   },items);
  }
  const setLayout=async name=>{
    await page.goto(base+prefix+'/settings');
    await page.locator('#settings-nav-appearance').click();
    await page.getByRole('button',{name:'Library view',exact:true}).click();
    await page.getByRole('option',{name,exact:true}).click();
  };
  await setLayout('Explorer view');
  await page.goto(base+prefix+'/library');
  const input=page.getByRole('combobox',{name:'Path',exact:true});
  await input.waitFor();await page.locator('.splash-screen').waitFor({state:'hidden'});
  if(width===1440){
    const headerNav=page.locator('.desktop-nav');
    await auditHeaderNavigation(page);
    for(const [section,category] of [['library','Movies'],['favorites','Series']]){
      const sectionLabel=section==='library'?'Library':'Favorites';
      const more=headerNav.getByRole('button',{name:'More',exact:true});
      if(section==='favorites')await more.click();
      const navigation=section==='favorites'?page.getByRole('dialog',{name:'More',exact:true}):headerNav;
      await navigation.getByRole('link',{name:sectionLabel,exact:true}).click();
      await page.waitForURL(base+prefix+'/'+section);
      if(section==='favorites')check(await more.evaluate(el=>el.classList.contains('active')),label+' Favorites highlights More');
      const movies=headerNav.getByRole('button',{name:'Movies',exact:true});
      const series=headerNav.getByRole('button',{name:'Series',exact:true});
      check(await movies.isVisible()&&await series.isVisible(),label+' '+section+' keeps Home categories visible');
      check(await movies.getAttribute('aria-pressed')==='false'&&await series.getAttribute('aria-pressed')==='false',label+' '+section+' has no active Home category');
      await headerNav.getByRole('button',{name:category,exact:true}).click();
      await page.waitForFunction(home=>location.pathname===home||location.pathname===home+'/',prefix||'/');
      check(await headerNav.getByRole('button',{name:category,exact:true}).getAttribute('aria-pressed')==='true',label+' '+category+' navigates Home with its filter selected');
    }
    await headerNav.getByRole('link',{name:'Library',exact:true}).click();
    await page.waitForURL(base+prefix+'/library');
    await input.waitFor();
  }
  check(await page.locator('.library-layout-switch,.folder-options').count()===0,label+' layout and folder option controls are absent from the library');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const search=page.getByRole('textbox',{name:'Search library',exact:true});
  await search.fill('Clip 202');
  await page.getByRole('heading',{name:'Search',exact:true}).waitFor();
  await page.locator('.media-card').filter({hasText:'Clip 202'}).waitFor();
  check(await page.locator('.media-card').count()===1&&await page.locator('.explorer-folder-grid').count()===0,label+' search from All libraries finds nested videos, without folder tiles');
  if(width===1440){
   await search.fill('Clip');
   await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===200);
   await page.getByRole('button',{name:'Load more',exact:true}).click();
   await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===204);
   check(true,label+' global search paginates across libraries and nested folders');
   await page.getByRole('button',{name:'Play all',exact:true}).click();
   await page.waitForFunction(()=>document.querySelectorAll('.playback-queue-tile').length===204);
   check(true,label+' search Play all uses the same global scope');
   await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.playback-queue-tile').length===204);
   check(true,label+' global search queue retains its scope after reload');
   await page.goto(base+prefix+'/library');
   await page.getByRole('button',{name:'Search',exact:true}).click();
  }
  await page.getByRole('button',{name:'Close search',exact:true}).click();
  await page.locator('.explorer-folder-grid').waitFor();
  check(await page.locator('.header-search-input').inputValue()==='',label+' close search clears both the field and global filter');
  await page.locator('.explorer-folder-grid .folder-chip').filter({hasText:'Clips'}).click();
  await page.waitForFunction(()=>document.querySelector('input[role="combobox"]')?.value==='/Clips');
  check(await input.inputValue()==='/Clips',label+' settings-selected Explorer opens the registered root');
  await auditFolderPress(page,context,label,width);
  await auditExplorerLayout(page,label,width,check);
  await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===200);
  check(await page.locator('.media-card').count()===200,label+' first page excludes nested videos');
  await page.getByRole('button',{name:'Load more',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===201);
  check(true,label+' videos beyond the first page remain available');
  await page.getByRole('button',{name:'Sort',exact:true}).click();
  await auditDropdownJoin(page,page.locator('.picker').filter({has:page.getByRole('button',{name:'Sort',exact:true})}),label,check);
  await page.getByRole('option',{name:'Random',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===200);
  await page.getByRole('button',{name:'Load more',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===201);
  check(await page.locator('.media-card-link').evaluateAll(cards=>new Set(cards.map(card=>card.getAttribute('href'))).size===cards.length),label+' random pagination never repeats a video');
  await page.getByRole('button',{name:'Sort',exact:true}).click();await page.getByRole('option',{name:'Title',exact:true}).click();
  await input.fill('/Clips/Sh');await input.press('Tab');
  check(await input.evaluate(element=>getComputedStyle(element).outlineStyle==='none'),label+' address focus uses one neutral field boundary');
  const first=await input.inputValue();check(first==='/Clips/Shots/'||first==='/Clips/Shows/',label+' Tab completes a matching folder');
  check(await input.evaluate(element=>element.selectionStart===element.value.length),label+' completion leaves the caret ready for the next segment');
  await input.press('Tab');check(await input.inputValue()!==first,label+' repeated Tab cycles matches');
  await input.press('Shift+Tab');check(await input.inputValue()===first,label+' Shift+Tab reverses completion');
  await input.press('Escape');check(await input.inputValue()==='/Clips',label+' Escape restores the current path');
  await input.fill('/Clips/Shows/');await input.press('ArrowDown');await input.press('Enter');
  await page.getByRole('heading',{name:'Season 1',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===1);
  check(await page.locator('.media-card').count()===1,label+' suggestions navigate to exactly one physical directory');
  if(width===1440){
   await page.getByRole('button',{name:'Play all',exact:true}).click();
   await page.locator('.playback-queue').waitFor();
   await page.goBack();
   await page.getByRole('heading',{name:'Season 1',exact:true}).waitFor();
   await page.locator('.media-card').filter({hasText:'Clip 202'}).waitFor();
   check(await input.inputValue()==='/Clips/Shows/Season 1',label+' browser Back returns from playback to the same folder');
   const nav=page.locator('.desktop-nav');
   await nav.getByRole('link',{name:'Home',exact:true}).click();
   await page.locator('.library-view').waitFor({state:'detached'});
   await nav.getByRole('link',{name:'Library',exact:true}).click();
   await page.getByRole('heading',{name:'Season 1',exact:true}).waitFor();
   check(await input.inputValue()==='/Clips/Shows/Season 1',label+' Library navigation restores the folder after visiting Home');
  }
  await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('heading',{name:'Clips',exact:true}).waitFor();
  await page.getByRole('button',{name:'Forward',exact:true}).click();await page.getByRole('heading',{name:'Season 1',exact:true}).waitFor();
  await input.focus();await input.press('Alt+ArrowUp');await page.getByRole('heading',{name:'Shows',exact:true}).waitFor();
  check(await page.locator('.media-card').count()===0,label+' parent folders do not mix in descendants');
  if (width===1440) {
    const setDescendants = async checked => {
      await page.goto(base+prefix+'/settings');
      await page.locator('#settings-nav-libraries').click();
      const control = page.getByRole('switch',{name:'Include videos from subfolders',exact:true,checked:!checked});
      await control.press('Space');
      await page.getByRole('switch',{name:'Include videos from subfolders',exact:true,checked}).waitFor();
      await page.goto(base+prefix+'/library');
    };
    await setDescendants(true);
    await input.fill('/Clips/Shows');await input.press('Enter');
    await page.locator('.media-card').filter({hasText:'Clip 202'}).waitFor();
    check(await page.locator('.media-card').count()===1,label+' folder setting includes its descendants without siblings');
    await input.fill('/Clips');await input.press('Enter');
    await page.getByRole('button',{name:'Load more',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===203);
    check(await page.locator('.media-card').filter({hasText:'Clip 204'}).count()===0,label+' the selected root includes only its own descendants');
    await setDescendants(false);
    await input.fill('/Clips/Shows');await input.press('Enter');
    await page.getByRole('heading',{name:'Shows',exact:true}).waitFor();
  }
  await input.fill('../Shots');await input.press('Enter');await page.getByRole('heading',{name:'Shots',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===1);
  check(await page.locator('.media-card').count()===1,label+' relative paths retain the current library');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await search.fill('Clip 202');
  await page.locator('.media-card').filter({hasText:'Clip 202'}).waitFor();
  check(await input.inputValue()==='/Clips/Shots',label+' searching another folder preserves the browsing location');
  await search.fill('Clip 204');
  await page.locator('.media-card').filter({hasText:'Clip 204'}).waitFor();
  check(await page.locator('.media-card').count()===1,label+' a selected library does not restrict global search');
  await search.fill('not-a-matching-video');
  await page.getByRole('heading',{name:'No matches',exact:true}).waitFor();
  check(await page.locator('.media-card').count()===0,label+' unmatched global searches show an empty state');
  await search.fill('   ');
  await page.getByRole('heading',{name:'Shots',exact:true}).waitFor();
  await page.locator('.media-card').filter({hasText:'Clip 203'}).waitFor();
  check(true,label+' whitespace restores the current folder instead of an empty search');
  await search.fill('Clip 202');
  await page.getByRole('button',{name:'Close search',exact:true}).click();
  await page.locator('.media-card').filter({hasText:'Clip 203'}).waitFor();
  await page.getByRole('button',{name:'Search',exact:true}).click();
  check(await search.inputValue()==='',label+' reopening search never restores cancelled text');
  await search.fill('Clip 204');await search.press('Escape');
  await page.locator('.media-card').filter({hasText:'Clip 203'}).waitFor();
  check(await page.locator('.header-search-input').inputValue()===''&&await page.getByRole('button',{name:'Search',exact:true}).evaluate(element=>element===document.activeElement),label+' Escape clears search, restores the folder and returns keyboard focus');
  await input.fill('/Not registered/private');await input.press('Enter');await page.getByRole('alert').filter({hasText:'Folder not found.'}).waitFor();
  check(await page.getByRole('heading',{name:'Shots',exact:true}).isVisible(),label+' unknown paths do not change the current folder');
  await input.press('Escape');
  if(width<760){
   check(!await page.locator('.explorer-sidebar').isVisible(),label+' mobile leaves full width for videos');
   await page.getByRole('button',{name:'Folders',exact:true}).click();
   check(await page.locator('.explorer-sidebar').isVisible(),label+' folder tree is available on mobile');
  }
  const tree=page.getByRole('navigation',{name:'Folders',exact:true});
  await tree.locator('.folder-control').filter({hasText:'Clips'}).first().locator('.folder-chip').click();
  await page.getByRole('heading',{name:'Clips',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.media-card').length>=200);
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  await page.screenshot({path:join(root,mode+'-'+width+'-current.png')});
  if(width===1440){
   await page.getByRole('button',{name:'Play all',exact:true}).click();await page.locator('.playback-queue').waitFor();
   await page.waitForFunction(()=>document.querySelectorAll('.playback-queue-tile').length===201);
   check(true,label+' Play all preserves exact root filtering across pagination');
   await page.reload();await page.locator('.playback-queue').waitFor();
   check(await page.locator('.playback-queue-tile').count()===201,label+' root queue survives a reload without nested videos');
   await page.goto(base+prefix+'/library');
  }else await page.reload();
  await input.waitFor();
  check(await page.locator('.library-view').getAttribute('data-layout')==='explorer',label+' layout preference persists');
  check(await input.inputValue()==='/',label+' a reload starts a new folder history');
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' panels fit the viewport');
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  await page.screenshot({path:join(root,mode+'-'+width+'.png')});
  await setLayout('Grid view');
  await page.goto(base+prefix+'/library');
  await page.getByRole('navigation',{name:'Library selection',exact:true}).waitFor();
  check(await page.getByRole('navigation',{name:'Library selection',exact:true}).isVisible(),label+' original library layout remains available');
  if(width===1440){
   await page.getByRole('navigation',{name:'Library selection',exact:true}).getByRole('button',{name:'Clips',exact:true}).click();
   const folders=page.getByRole('navigation',{name:'Folder navigation',exact:true});
   await folders.getByRole('button',{name:/^Shows/}).click();
   await folders.getByRole('button',{name:/^Season 1/}).click();
   await page.getByRole('heading',{name:'Season 1',exact:true}).waitFor();
   await page.getByRole('button',{name:'Play all',exact:true}).click();
   await page.locator('.playback-queue').waitFor();
   await page.goBack();
   await page.getByRole('heading',{name:'Season 1',exact:true}).waitFor();
   check(await folders.getByRole('button',{name:'Season 1',exact:true}).isVisible(),label+' grid folder breadcrumbs survive playback');
  }
  await page.getByRole('button',{name:'Search',exact:true}).click();await search.fill('Clip 204');
  await page.locator('.media-card').filter({hasText:'Clip 204'}).waitFor();
  check(await page.locator('.media-card').count()===1,label+' grid and Explorer share global search semantics');
  if(width===1440)await auditShortsLibrarySelection(page,base,prefix,label,check);
  check(errors.length===0,label+' no browser exceptions: '+errors.join('; '));
  await context.close();
 }
 if(server){
  const base=modes.find(([mode])=>mode==='npm')[1],context=await browser.newContext({locale:'en-US',reducedMotion:'reduce'});
  const headers={'X-Virelo-Request':'1'};
  await context.request.post(base+'/api/auth/login',{headers,data:{username:'audit',password:'1'}});
  const created=await context.request.post(base+'/api/accounts',{headers,data:{username:'search-viewer',password:'1',allLibraries:false,libraryIds:[1]}});
  assert.ok(created.ok(),await created.text());
  const login=await context.request.post(base+'/api/auth/login',{headers,data:{username:'search-viewer',password:'1'}});
  assert.ok(login.ok(),await login.text());
  const shortsVisibility=await context.request.put(base+'/api/shorts/libraries/1',{headers,data:{hidden:false}});
  check(shortsVisibility.status()===403,'npm non-admin cannot change Shorts library visibility');
  page=await context.newPage();await page.goto(base+'/library');
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const search=page.getByRole('textbox',{name:'Search library',exact:true});
  await search.fill('Clip 204');await page.getByRole('heading',{name:'No matches',exact:true}).waitFor();
  check(await page.locator('.media-card').count()===0,'npm global search never exposes an inaccessible library');
  await search.fill('Clip 202');await page.locator('.media-card').filter({hasText:'Clip 202'}).waitFor();
  check(await page.locator('.media-card').count()===1,'npm restricted users can search accessible nested videos');
  await context.close();
 }
 for(const item of items)assert.deepEqual(await readFile(item.path),clip);
 console.log(JSON.stringify({checks,root,result:'passed'}));
}catch(error){console.error('Artifacts:',root);if(page&&!page.isClosed()){console.error((await page.locator('body').innerText()).slice(-3000));await page.screenshot({path:join(root,'failure.png')}).catch(()=>{});}throw error;}
finally{await browser?.close();await server?.app.close();children.forEach(child=>child.kill());}
