import assert from 'node:assert/strict';
import { auditPlaylistPlayAll, auditQueueResume } from '../../../scripts/audit-queue-resume.mjs';
import { auditPlaylistShorts } from '../../../scripts/audit-playlist-shorts.mjs';
import { auditPlaylistField } from './helpers/playlist-field-audit.mjs';
import { auditPlaylistListLayout } from './helpers/compact-library-audit.mjs';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
const repo = fileURLToPath(new URL('../', import.meta.url));
const { chromium } = createRequire(process.env.VIRELO_TEST_NODE_PACKAGE || import.meta.url)('playwright');
const root = await mkdtemp(join(tmpdir(), 'virelo-playlists-audit-')), media = join(root, 'media');
await mkdir(media);
const clip = join(media, 'sample.mp4');
execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x354356:s=320x180:r=10','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','120','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',clip], { windowsHide:true });
const bytes = await readFile(clip), items = [];
const thumbnail=execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-hide_banner','-loglevel','error','-i',clip,'-frames:v','1','-f','image2pipe','-c:v','png','pipe:1'],{windowsHide:true});
for (let index = 0; index < 4; index++) {
  const folder=index===3?'Shows/Season 1':'';
  const directory=join(media,folder);if(folder)await mkdir(directory,{recursive:true});
  const path = join(directory, 'Clip-' + (index + 1) + '.mp4'); await writeFile(path, bytes);
  items.push({ id:index+1,library_id:1,path,source_path:path,filename:'Clip-'+(index+1)+'.mp4',title:'Clip '+(index+1),sort_title:'Clip '+(index+1),kind:'video',
    duration:120,width:320,height:180,video_codec:'h264',audio_codec:'aac',container:'mp4',folder,size:bytes.length,mtime:1,
    thumbnail_path:null,poster_path:null,backdrop_path:null,overview:null,genres:null,external_id:null,series_title:null,season:null,episode:null,year:null,
    added_at:1,updated_at:1,liked:index===0?1:0,progress_position:index===0?12:0 });
}
const children = [], modes = [];
let server, browser, lastPage, checks = 0;
const check = (value, label) => { assert.ok(value,label); checks++; console.log('PASS',label); };
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function auditWatchActions(page, label) {
  const bar=page.locator('.watch-info-actions'), queue=page.locator('.playback-queue');
  check(await bar.getByRole('button',{name:'Add to playlist',exact:true}).count()===1,label+' the video has its own Add to playlist action');
  check(await bar.getByText(/Save current order|Save queue as playlist/).count()===0,label+' queue-wide saves do not crowd the video action bar');
  check(await bar.locator('button').evaluateAll(buttons=>{
    const rows=new Set(buttons.map(button=>Math.round(button.getBoundingClientRect().top)));
    return rows.size<=2 && buttons.every(button=>{
      const rect=button.getBoundingClientRect();return rect.height===48 && rect.left>=0 && rect.right<=innerWidth;
    });
  }),label+' video actions have equal heights and fit in at most two rows');
  check(await queue.locator('h2 a').count()===1,label+' the playlist link belongs to the queue heading');
  check(await queue.locator('h2 a').evaluate(link=>{
    const rect=link.getBoundingClientRect(),parent=link.closest('.playback-queue-head').getBoundingClientRect();
    return rect.left>=parent.left && rect.right<=parent.right && rect.width>0;
  }),label+' the playlist heading fits beside the queue controls');
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' watch layout has no horizontal overflow');
}
async function serveWeb(directory) {
  const child=spawn(process.execPath,[fileURLToPath(new URL('bin/vite.js',import.meta.resolve('vite/package.json'))),'--host','127.0.0.1','--port','0'],{cwd:directory,windowsHide:true,stdio:['ignore','pipe','pipe']}); children.push(child);
  return new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(new Error(log)),20000);child.once('error',reject);child.stderr.on('data',data=>{log+=data;});child.stdout.on('data',data=>{log+=String(data).replace(/\x1b\[[0-9;]*m/g,'');const url=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(url){clearTimeout(timer);resolve(url);}});});
}
async function call(page, mode, method, ...args) {
  return page.evaluate(async ({mode,method,args}) => {
    if (mode==='web') return (await import('/src/api.ts')).api[method](...args);
    const urls={libraries:['GET','/api/libraries'],mediaById:['GET','/api/media/'+args[0]],renameLibrary:['PATCH','/api/libraries/'+args[0],{label:args[1],folder:args[2]??''}],playlists:['GET','/api/playlists'],playlist:['GET','/api/playlists/'+args[0]],
      createPlaylist:['POST','/api/playlists',args[0]],updatePlaylist:['PATCH','/api/playlists/'+args[0],args[1]],deletePlaylist:['DELETE','/api/playlists/'+args[0],{revision:args[1]}]};
    const [verb,url,body]=urls[method], response=await fetch(url,{method:verb,headers:{'content-type':'application/json','x-virelo-request':'1'},...(body?{body:JSON.stringify(body)}:{})});
    if(!response.ok)throw new Error(await response.text());return response.json();
  },{mode,method,args});
}
async function auditLibraryNames(page,mode,base,prefix,label) {
  await call(page,mode,'renameLibrary',1,'Test clips');
  await call(page,mode,'renameLibrary',1,'Shows','Shows');
  await call(page,mode,'renameLibrary',1,'Season 1','Shows/Season 1');
  const before=await call(page,mode,'mediaById',4);
  await page.goto(base+prefix+'/library');
  const library=page.getByRole('navigation',{name:'Library selection',exact:true}).locator('.folder-control').first();
  await library.locator('.folder-chip').click({button:'right'});await page.getByRole('menuitem',{name:'Rename',exact:true}).waitFor();
  check(await page.getByRole('menu').evaluate(menu=>{const row=menu.querySelector('button'),icon=row.querySelector('svg');return row.offsetHeight>=44&&getComputedStyle(row).display==='flex'&&parseFloat(getComputedStyle(icon).width)>=16;}),label+' folder context actions retain player-menu styling on a direct Library load');
  await page.getByRole('menu').screenshot({path:join(root,mode+'-'+label.split(' ').at(-1)+'-folder-context.png')});
  await page.keyboard.press('Escape');
  check(await library.locator('.folder-chip').evaluate(element=>element===document.activeElement),label+' folder context menu restores focus on Escape');
  await library.locator('.folder-chip').click({button:'right'});await page.getByRole('menuitem',{name:'Rename',exact:true}).click();
  let dialog=page.getByRole('dialog',{name:'Rename library',exact:true});await dialog.waitFor();
  await auditPlaylistField(page,dialog.getByRole('textbox',{name:'Display name',exact:true}),label+' library name',check);
  await dialog.getByRole('textbox',{name:'Display name',exact:true}).fill('');await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await dialog.getByText('Enter a name with 1–200 characters.',{exact:true}).waitFor();
  const rootName='Library '+label;
  await dialog.getByRole('textbox',{name:'Display name',exact:true}).fill(rootName);await dialog.getByRole('button',{name:'Save',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.getByRole('heading',{name:rootName,exact:true}).waitFor();
  check(true,label+' a single registered library can be renamed from its context menu');
  const folders=page.getByRole('navigation',{name:'Folder navigation',exact:true});
  let child=folders.locator('.folder-control').filter({hasText:'Shows'}).first();
  await child.locator('.folder-chip').click({button:'right'});await page.getByRole('menuitem',{name:'Rename',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Rename folder',exact:true});await dialog.waitFor();
  const series='Series '+label;
  await dialog.getByRole('textbox',{name:'Display name',exact:true}).fill(series);await dialog.getByRole('button',{name:'Save',exact:true}).click();await dialog.waitFor({state:'hidden'});
  child=folders.locator('.folder-control').filter({hasText:series}).first();await child.locator('.folder-chip').click();await page.getByRole('heading',{name:series,exact:true}).waitFor();
  const seasonButton=folders.locator('.folder-control').filter({hasText:'Season 1'}).first().locator('.folder-chip');
  await seasonButton.waitFor();
  check(await seasonButton.isVisible(),label+' renamed parent folders retain their nested directory');
  await seasonButton.focus();await page.keyboard.press('Shift+F10');await page.getByRole('menuitem',{name:'Rename',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Rename folder',exact:true});await dialog.waitFor();
  check(await dialog.evaluate(element=>element.closest('.virelo-confirm-backdrop').dataset.animate==='false'),label+' keyboard folder rename uses the shared dialog without pointer animation');
  const season='Season '+label;
  await dialog.getByRole('textbox',{name:'Display name',exact:true}).fill(season);await dialog.getByRole('button',{name:'Save',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await folders.locator('.folder-control').filter({hasText:season}).first().locator('.folder-chip').click();await page.getByRole('heading',{name:season,exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.media-card').length===1);
  check(await page.locator('.media-card').count()===1,label+' renamed leaf folders retain their physical filter and video membership');
  check(await folders.locator('.crumb').filter({hasText:series}).count()===1,label+' breadcrumb labels retain physical folder identity');
  await page.reload();await page.getByRole('heading',{name:rootName,exact:true}).waitFor();
  check(await folders.locator('.folder-control').filter({hasText:series}).count()===1,label+' display names persist after reload');
  const renamed=(await call(page,mode,'libraries')).find(library=>library.id===1);
  check(renamed.folderLabels.Shows===series&&renamed.folderLabels['Shows/Season 1']===season,label+' nested labels are stored per library and original relative path');
  const after=await call(page,mode,'mediaById',4);
  check(['id','path','folder','liked','progress_position','progress_duration'].every(key=>before[key]===after[key]),label+' rename preserves video IDs, paths, favorites and progress');
  check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' folder controls fit the viewport');
  await page.locator('.splash-screen').waitFor({state:'hidden'});await page.screenshot({path:join(root,mode+'-'+label.split(' ').at(-1)+'-library-names.png')});
}
async function addFromDetails(page, base, prefix, title, id, label) {
  await page.goto(base+prefix+'/title/'+id);
  const detail=page.locator('.detail-main');await detail.waitFor();
  check(await detail.evaluate(element=>{
    const copy=element.querySelector('.detail-copy');
    return innerWidth<=900||Math.abs(element.getBoundingClientRect().right-copy.getBoundingClientRect().right)<1;
  }),label+' detail copy uses the available horizontal space');
  check(await detail.locator('h1').evaluate(element=>getComputedStyle(element).textWrapStyle!=='balance'),label+' title wraps naturally instead of balancing into short lines');
  const trigger=page.getByRole('button',{name:'Add to playlist',exact:true});
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const before = await page.locator('.save-playlist').boundingBox();
  const dialog=page.getByRole('dialog',{name:'Save to playlist'});
  await dialog.getByRole('radio',{name:title,exact:true}).check();
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await page.getByText('Saved to '+title+'.',{exact:true}).waitFor();
  check(await page.locator('.playlist-save-notice').evaluate(element => getComputedStyle(element).position === 'fixed' && !element.closest('.save-playlist')), label+' saved feedback is outside the action row');
  const after = await page.locator('.save-playlist').boundingBox();
  check(Math.abs(before.width-after.width)<1 && Math.abs(before.height-after.height)<1, label+' saving does not change the action button layout');
  await page.locator('.playlist-save-notice').waitFor({state:'hidden',timeout:5000});
  check(true,label+' playlist save feedback dismisses automatically');
}
async function auditLongPlaylistPicker(page,mode,base,prefix,label) {
  const names=Array.from({length:16},(_,i)=>'Picker test '+String(i+1).padStart(2,'0'));
  const created=[];
  for(const name of names) created.push(await call(page,mode,'createPlaylist',{name,mediaIds:[1]}));
  await page.goto(base+prefix+'/title/1');
  const anchor=page.getByRole('button',{name:'Add to playlist',exact:true});
  await anchor.waitFor();
  await page.locator('.splash-screen').waitFor({state:'hidden'});
  await anchor.scrollIntoViewIfNeeded();
  await anchor.click();
  const dialog=page.getByRole('dialog',{name:'Save to playlist',exact:true});
  const list=dialog.locator('.playlist-picker-scroll');
  const last=dialog.getByRole('radio',{name:names.at(-1),exact:true});
  await last.waitFor();
  const layout=await dialog.evaluate((element,buttonBounds)=>{
    const bounds=element.getBoundingClientRect(), area=element.querySelector('.playlist-picker-scroll');
    const gap=Math.min(Math.abs(bounds.top-buttonBounds.y-buttonBounds.height),Math.abs(bounds.bottom-buttonBounds.y));
    return {anchored:!!element.closest('.playlist-picker-popover')&&gap<20,
      modal:!!element.closest('.virelo-confirm-backdrop')&&Math.abs(bounds.x+bounds.width/2-innerWidth/2)<2,
      scrollable:area.scrollHeight>area.clientHeight&&getComputedStyle(area).overflowY==='auto',
      fits:bounds.top>=0&&bounds.bottom<=innerHeight&&bounds.left>=0&&bounds.right<=innerWidth};
  },await anchor.boundingBox());
  check((page.viewportSize().width>640?layout.anchored:layout.modal)&&layout.scrollable&&layout.fits,
    label+' the picker opens in the right place with a capped scroll area: '+JSON.stringify(layout));
  await page.screenshot({path:join(root,label.replaceAll(' ','-')+'-playlist-picker.png')});
  const footer=dialog.getByRole('button',{name:'Save',exact:true});
  const footerBefore=await footer.boundingBox();
  await last.scrollIntoViewIfNeeded();
  await last.check();
  check(await last.isChecked()&&Math.abs((await footer.boundingBox()).y-footerBefore.y)<1,label+' scrolling reaches the last playlist without moving Save');
  const search=dialog.getByRole('textbox',{name:'Search playlists',exact:true});
  await search.fill(names.at(-1));
  check(await dialog.getByRole('radio').count()===1&&await last.isChecked(),label+' search filters the list and preserves the selection');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(button=>document.activeElement===button,await anchor.elementHandle());
  await anchor.click();await dialog.waitFor();
  if(page.viewportSize().width>640) {
    await page.locator('.topbar').click({position:{x:12,y:12}});
    await dialog.waitFor({state:'hidden'});
  } else {
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  }
  await page.goto(base+prefix+'/library');
  await page.locator('.media-card').filter({hasText:'Clip 4'}).first().click({button:'right'});
  const contextMenu=page.getByRole('menu',{name:'Clip 4 actions',exact:true});
  const menuBefore=await contextMenu.boundingBox();
  await contextMenu.getByRole('menuitem',{name:'Add to playlist',exact:true}).click();
  const expanded=page.getByRole('region',{name:'Save to playlist',exact:true});
  await expanded.getByRole('radio',{name:names.at(-1),exact:true}).waitFor();
  const lastOption=expanded.getByRole('radio').last();
  check(await expanded.evaluate(element=>{
    const box=element.parentElement.getBoundingClientRect();
    const list=element.querySelector('.playlist-picker-scroll');
    return box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth&&list.scrollHeight>list.clientHeight;
  }),label+' the expanded context menu fits the viewport and caps a long playlist list');
  const menuAfter=await contextMenu.boundingBox();
  const submenu=await expanded.evaluate(element=>element.closest('.media-context-menu').dataset.playlistSide);
  if(page.viewportSize().width>=1000) {
    const panel=await expanded.boundingBox();
    const row=await contextMenu.getByRole('menuitem',{name:'Add to playlist',exact:true}).boundingBox();
    check(submenu!=='bottom'&&Math.abs(menuBefore.y-menuAfter.y)<2&&
      (submenu==='right'?panel.x>=menuAfter.x+menuAfter.width:panel.x+panel.width<=menuAfter.x),label+' desktop submenu opens beside the menu without moving it');
    check(Math.min(Math.abs(panel.y-row.y),Math.abs(panel.y+panel.height-row.y-row.height))<2,
      label+' the submenu stays attached to its row near screen edges');
  } else if(page.viewportSize().width<=390)check(submenu==='bottom',label+' phone submenu falls back below the menu');
  const contextSave=expanded.getByRole('button',{name:'Save',exact:true});
  const contextSaveY=(await contextSave.boundingBox()).y;
  await lastOption.scrollIntoViewIfNeeded();
  await lastOption.check();
  check(await expanded.locator('.playlist-picker-scroll').evaluate(list=>list.scrollTop>0)
    &&await lastOption.isChecked()&&Math.abs((await contextSave.boundingBox()).y-contextSaveY)<1,label+' scrolling the in-menu list keeps Save in place');
  await page.screenshot({path:join(root,label.replaceAll(' ','-')+'-context-playlist.png')});
  if(page.viewportSize().width>=1000) {
    const contextTrigger=contextMenu.getByRole('menuitem',{name:'Add to playlist',exact:true});
    const panel=page.locator('.context-playlist-panel');
    check(await panel.evaluate(element=>{
      const pane=getComputedStyle(element), menu=getComputedStyle(element.parentElement);
      return pane.backgroundColor===menu.backgroundColor&&pane.borderRadius===menu.borderRadius&&pane.boxShadow===menu.boxShadow&&pane.borderTopWidth==='0px';
    }),label+' the submenu uses the parent menu surface instead of a separate card');
    check(await panel.evaluate(element=>parseFloat(getComputedStyle(element).transitionDuration)<.02),label+' reduced motion makes submenu switches immediate');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await panel.evaluate(element=>{
      element.addEventListener('transitionrun',event=>{
        if(event.target===element&&event.propertyName==='opacity')element.dataset.fades=(Number(element.dataset.fades??0)+1).toString();
      });
    });
    await contextTrigger.click();
    await expanded.waitFor({state:'hidden'});
    await panel.and(page.locator('[data-fades="1"]')).waitFor({state:'attached'});
    check(await panel.evaluate(element=>element.inert&&element.dataset.fades==='1'),label+' pointer close fades without leaving an interactive submenu');
    await contextTrigger.click();
    await panel.and(page.locator('[data-fades="2"]')).waitFor();
    await expanded.getByRole('button',{name:'New playlist',exact:true}).click();
    check(await expanded.locator('.playlist-picker-fields').getAttribute('data-animate')==='true',label+' pointer creation uses the submenu motion');
    await expanded.getByRole('textbox',{name:'Playlist name',exact:true}).fill('Example playlist');
    check(await contextSave.isEnabled(),label+' a typed playlist name enables Save');
    check(await contextSave.evaluate(button=>{
      const row=button.closest('.media-context-menu').querySelector('[aria-expanded="true"]');
      const save=getComputedStyle(button), menuRow=getComputedStyle(row);
      return save.borderRadius===menuRow.borderRadius&&save.fontSize===menuRow.fontSize
        &&save.getPropertyValue('--button-bg').trim()===menuRow.getPropertyValue('--control-pressed').trim();
    }),label+' save uses the menu control shape and emphasis');
    await page.screenshot({path:join(root,label.replaceAll(' ','-')+'-context-playlist-new.png'),animations:'disabled'});
    await expanded.getByRole('button',{name:'Back',exact:true}).press('Enter');
    check(await expanded.locator('.playlist-picker-fields').getAttribute('data-animate')==='false',label+' keyboard return skips the animation');
    await page.emulateMedia({reducedMotion:'reduce'});
  }
  await page.locator('.topbar').click({position:{x:12,y:12}});
  await contextMenu.waitFor({state:'hidden'});
  for(const playlist of created) {
    const current=await call(page,mode,'playlist',playlist.id);
    await call(page,mode,'deletePlaylist',playlist.id,current.revision);
  }
}
async function removeItem(page, title) {
  await page.getByRole('button',{name:'Options for '+title,exact:true}).click();
  await page.getByRole('menuitem',{name:'Remove from playlist',exact:true}).click();
}
async function addFromContext(page,mode,base,prefix,label) {
  await page.goto(base+prefix+'/library');
  const card=page.locator('.media-card').filter({hasText:'Clip 4'}).first();
  const open=async()=>{
    await card.click({button:'right'});
    const menu=page.getByRole('menu',{name:'Clip 4 actions',exact:true});
    await menu.waitFor();return menu;
  };
  const menu=await open();
  const trigger=menu.getByRole('menuitem',{name:'Add to playlist',exact:true});
  const picker=page.getByRole('region',{name:'Save to playlist',exact:true});
  check(await trigger.locator('.media-context-menu-icon svg').count()===1,label+' card context has a playlist action with an icon');
  await trigger.click();
  await picker.waitFor();
  check(await trigger.getAttribute('aria-expanded')==='true'&&await trigger.getAttribute('aria-controls')===await picker.getAttribute('id'),label+' the original menu expands beneath its playlist action');
  check(await picker.evaluate(element=>Boolean(element.closest('.media-context-menu')))&&await page.getByRole('dialog',{name:'Save to playlist',exact:true}).count()===0,label+' the context picker is not a separate dialog');
  check(new URL(page.url()).pathname===prefix+'/library',label+' context controls do not follow the enclosing video-card link');
  await page.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
  check(await trigger.evaluate(element=>element===document.activeElement&&element.getAttribute('aria-expanded')==='false'),label+' Escape collapses only the picker and focuses its row');
  await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.classList.contains('media-card-link'));
  check(await card.locator('.media-card-link').evaluate(element=>element===document.activeElement),label+' Escape restores focus to the originating video');
  await open();await menu.press('End');await page.keyboard.press('Enter');
  await picker.waitFor();
  check(await picker.evaluate(element=>element.contains(document.activeElement)),label+' keyboard activation moves focus into the expanded picker');
  const title='Context '+label;
  await picker.getByRole('textbox',{name:'Playlist name',exact:true}).fill(title);
  await picker.getByRole('button',{name:'Save',exact:true}).click();await menu.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.classList.contains('media-card-link'));
  const saved=(await call(page,mode,'playlists')).find(row=>row.name===title);
  check(Boolean(saved)&&(await call(page,mode,'playlist',saved.id)).items.map(item=>item.id).join(',')==='4',label+' context action creates a playlist containing the selected video');
  await open();await trigger.click();
  await picker.getByRole('radio',{name:title,exact:true}).check();
  await picker.getByRole('button',{name:'Save',exact:true}).click();await picker.waitFor({state:'hidden'});
  const existing=await call(page,mode,'playlist',saved.id);
  check(existing.itemCount===1,label+' context action appends to an existing playlist without duplicating a video');
  const renamed=title+' updated';
  await call(page,mode,'updatePlaylist',existing.id,{revision:existing.revision,name:renamed});
  await page.locator('.media-card').filter({hasText:'Clip 3'}).first().click({button:'right'});
  await page.getByRole('menu',{name:'Clip 3 actions',exact:true}).getByRole('menuitem',{name:'Add to playlist',exact:true}).click();
  await picker.getByRole('radio',{name:renamed,exact:true}).check();
  await picker.getByRole('button',{name:'Save',exact:true}).click();await picker.waitFor({state:'hidden'});
  const appended=await call(page,mode,'playlist',saved.id);
  check(appended.name===renamed,label+' context picker refreshes a recently cached playlist changed elsewhere');
  check(appended.items.map(item=>item.id).join(',')==='4,3',label+' a different card adds its own video to the existing playlist');
  check(new URL(page.url()).pathname===prefix+'/library',label+' saving from context leaves the library open');
  await call(page,mode,'deletePlaylist',appended.id,appended.revision);
}
try {
  if(existsSync(join(repo,'dist/server.js'))) {
    process.env.VIRELO_LOG_LEVEL='silent';
    const {createVireloServer}=await import(pathToFileURL(join(repo,'dist/server.js')).href);
    server=await createVireloServer({dataDir:join(root,'data'),mediaPaths:[],host:'127.0.0.1',port:0});
    server.db.updateSettings({libraryWatchEnabled:false,externalMetadataEnabled:false});
    server.db.addLibrary(media,'Test clips');
    for(const item of items) { const {id,source_path,liked,progress_position,added_at,updated_at,...input}=item; server.db.upsertMedia(input); }
    const artwork=join(root,'data','thumbnails','fixture.png');await writeFile(artwork,thumbnail);
    for(const id of [1,2])server.db.updateTechnicalMetadata(id,{thumbnail_path:artwork});
    await server.app.listen({host:'127.0.0.1',port:0});modes.push(['npm','http://127.0.0.1:'+server.app.server.address().port]);
  }
  const webRepo=process.env.VIRELO_TEST_WEB_REPO || (!modes.length?repo:null);
  if(webRepo)modes.push(['web',await serveWeb(resolve(webRepo))]);
  browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM,args:['--autoplay-policy=no-user-gesture-required','--no-proxy-server']});
  for(const [mode,base] of modes) for(const [name,width,height] of [['desktop',1440,900],['mobile',390,844],['small',320,780]].filter(size=>!process.env.VIRELO_TEST_PLAYLIST_SCENARIO||size[0]===process.env.VIRELO_TEST_PLAYLIST_SCENARIO)) {
    const label=mode+' '+name, prefix=mode==='web'?'/app':'', title='Evening '+name;
    const context=await browser.newContext({serviceWorkers:'block',viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:'reduce'});
    const page=lastPage=await context.newPage(), errors=[];page.setDefaultTimeout(30000);page.on('pageerror',error=>errors.push(error.stack||error.message));
    if(mode==='npm') {
      const status=await(await page.request.get(base+'/api/auth/status')).json();
      const auth=await page.request.post(base+(status.setupRequired?'/api/auth/setup':'/api/auth/login'),{headers:{'X-Virelo-Request':'1'},data:{username:'audit',password:'1'}});
      assert.equal(auth.status(),200,await auth.text());
      await page.goto(base+'/settings');
      for(const row of await call(page,mode,'playlists'))await call(page,mode,'deletePlaylist',row.id,row.revision);
    } else {
      await page.route(base+'/__playlist-seed',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}));
      await page.goto(base+'/__playlist-seed');
      await page.route(base+'/__playlist-thumbnail.png',route=>route.fulfill({body:thumbnail,contentType:'image/png'}));
      await page.evaluate(async()=>{window.__playlistThumbnail=await(await fetch('/__playlist-thumbnail.png')).blob();});
      await page.evaluate(async items=>new Promise((resolve,reject)=>{
        const request=indexedDB.open('virelo-web',1);request.onupgradeneeded=()=>{for(const name of ['libraries','media','thumbnails'])request.result.createObjectStore(name,{keyPath:'id'});request.result.createObjectStore('settings');};
        request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction(['media','libraries','thumbnails'],'readwrite');items.forEach(item=>tx.objectStore('media').put(item));for(const id of [1,2])tx.objectStore('thumbnails').put({id,blob:window.__playlistThumbnail});tx.objectStore('libraries').put({id:1,label:'Test clips',path:'Test clips',created_at:1,persistent:false});tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>reject(tx.error);};
      }),items);
      await page.route(base+'/__playlist-fixture.mp4',route=>route.fulfill({body:bytes,contentType:'video/mp4'}));
      await page.route(url=>url.pathname==='/src/api.ts'&&!url.search,async route=>{
        const response=await route.fetch({maxRetries:2});await route.fulfill({response,body:await response.text()+`
const files=new Map(),urls=new Map();
api.mediaFile=async id=>{if(!files.has(id))files.set(id,fetch('/__playlist-fixture.mp4').then(r=>r.blob()).then(b=>new File([b],'clip-'+id+'.mp4',{type:'video/mp4',lastModified:1})));return files.get(id);};
api.mediaSource=async id=>{if(!urls.has(id))urls.set(id,URL.createObjectURL(await api.mediaFile(id)));return urls.get(id);};
`});
      });
    }
    await auditLibraryNames(page,mode,base,prefix,label);
    await addFromContext(page,mode,base,prefix,label);
    if(name!=='small')await auditLongPlaylistPicker(page,mode,base,prefix,label);
    await page.goto(base+prefix+'/library');
    if(mode==='web') check(await page.evaluate(async()=>{const item=await(await import('/src/local-library.ts')).getStoredMedia(1);return item.liked===1&&item.progress_position===12;}),label+' upgrading browser storage preserves existing favorites and progress');
    const playlistEntry=page.locator('.heading-controls').getByRole('link',{name:'Playlists',exact:true});
    if(name==='desktop'){
      await page.locator('.library-actions').waitFor();
      check(!await playlistEntry.isVisible()&&!await page.locator('.library-actions').getByRole('link',{name:'Live TV',exact:true}).isVisible(),label+' Library does not repeat links available in desktop navigation');
      await page.setViewportSize({width:900,height});
    }
    await playlistEntry.waitFor();await page.evaluate(()=>document.fonts.ready);
    const entryStyle=await playlistEntry.evaluate(element=>{
      const style=getComputedStyle(element),rect=element.getBoundingClientRect();
      return {background:style.backgroundColor,border:parseFloat(style.borderTopWidth),width:rect.width,height:rect.height,left:rect.left,right:rect.right,viewport:innerWidth,icons:element.querySelectorAll('svg[aria-hidden="true"]').length};
    });
    check(entryStyle.height>=44&&entryStyle.width>=120&&entryStyle.border>=1&&entryStyle.background!=='rgba(0, 0, 0, 0)',label+' playlist entry is a filled button-sized control, not plain text');
    check(entryStyle.icons===2,label+' playlist entry includes a list icon and navigation arrow');
    check(entryStyle.left>=0&&entryStyle.right<=entryStyle.viewport&&await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' playlist navigation fits beside sorting on narrow screens');
    await page.screenshot({path:join(root,mode+'-'+name+'-library-navigation.png')});
    await playlistEntry.focus();
    check(await playlistEntry.evaluate(element=>element===document.activeElement&&getComputedStyle(element).outlineStyle!=='none'),label+' playlist navigation has a visible keyboard focus indicator');
    await page.keyboard.press('Enter');await page.getByRole('heading',{name:'Playlists',exact:true}).waitFor();
    check(true,label+' playlist navigation works with the keyboard');
    await page.goBack();await playlistEntry.waitFor();await playlistEntry.click();
    await page.getByRole('heading',{name:'Playlists',exact:true}).waitFor();
    if(name==='desktop')await page.setViewportSize({width,height});
    check(true,label+' playlists remain reachable from Library when desktop navigation is unavailable');
    await auditPlaylistField(page,page.getByRole('textbox',{name:'New playlist name',exact:true}),label+' create',check);
    const fieldBox=await page.getByRole('textbox',{name:'New playlist name',exact:true}).boundingBox(),createBox=await page.getByRole('button',{name:'Create playlist',exact:true}).boundingBox();
    check(Math.abs(fieldBox.height-createBox.height)<1,label+' create button and name field have the same height');
    await page.getByRole('textbox',{name:'New playlist name',exact:true}).fill('Weekend');
    await page.getByRole('button',{name:'Create playlist',exact:true}).click();
    await page.getByRole('heading',{name:'Weekend',exact:true}).waitFor();
    await page.waitForURL(/\/playlists\/\d+$/);
    const id=Number(new URL(page.url()).pathname.split('/').pop());
    const empty=await call(page,mode,'playlist',id);
    check(empty.itemCount===0&&empty.cover===null,label+' creates an empty named playlist without artwork');
    check(await page.getByRole('button',{name:'Play as Shorts',exact:true}).isDisabled(),label+' empty playlists cannot open as Shorts');
    await page.goto(base+prefix+'/playlists');
    const emptyRow=page.locator('.playlist-collection a').filter({hasText:'Weekend'});
    await emptyRow.waitFor();
    check(await emptyRow.locator('.playlist-artwork svg').isVisible()&&await emptyRow.locator('img').count()===0,label+' empty playlists use a playlist-specific fallback icon');
    await page.goto(base+prefix+'/playlists/'+id);await page.getByRole('heading',{name:'Weekend',exact:true}).waitFor();
    await auditPlaylistField(page,page.getByRole('textbox',{name:'Playlist name',exact:true}),label+' rename',check);
    await page.getByRole('textbox',{name:'Playlist name',exact:true}).fill(title);
    await page.getByRole('button',{name:'Save changes',exact:true}).click();
    await page.getByRole('heading',{name:title,exact:true}).waitFor();
    check((await call(page,mode,'playlist',id)).name===title,label+' renames a saved playlist');
    await addFromDetails(page,base,prefix,title,1,label);
    let stored=await call(page,mode,'playlist',id);
    check(stored.itemCount===1,label+' adds a video through the real save dialog');
    await page.goto(base+prefix+'/playlists/'+id);await page.reload();
    const picker=page.getByRole('dialog',{name:'Add videos',exact:true});
    const search=picker.getByRole('textbox',{name:'Search library',exact:true});
    const openPicker=page.getByRole('button',{name:'Add videos',exact:true});
    const row=page.locator('.playback-queue-tile').first();
    await openPicker.scrollIntoViewIfNeeded();
    await row.waitFor();
    const top=await row.evaluate(element=>element.getBoundingClientRect().top+scrollY);
    if(name==='desktop')await page.emulateMedia({reducedMotion:'no-preference'});
    await openPicker.click();
    await picker.waitFor();
    const bubble=page.locator('.playlist-video-popover');
    if(name==='desktop'){
      check(await bubble.evaluate(el=>el.dataset.animate==='true'&&getComputedStyle(el).transitionProperty.includes('opacity')),
        label+' Add videos has a pointer-open transition');
      await bubble.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
      const arrow=await bubble.locator('.anchored-menu-pointer').boundingBox(), anchor=await openPicker.boundingBox();
      check(arrow&&anchor&&arrow.width>0&&Math.abs(arrow.x+arrow.width/2-anchor.x-anchor.width/2)<2,
        label+' Add videos points to the center of its button');
      const gap=await bubble.getAttribute('data-placement')==='bottom'?arrow.y-anchor.y-anchor.height:anchor.y-arrow.y-arrow.height;
      check(gap>=4&&gap<=10&&await bubble.evaluate(el=>
        getComputedStyle(el.querySelector('.anchored-menu-pointer path')).stroke===getComputedStyle(el).borderTopColor),
        label+' Add videos pointer clears the button and matches the panel outline');
    }
    check(await row.evaluate((element,top)=>Math.abs(element.getBoundingClientRect().top+scrollY-top)<2,top),
      label+' opening Add videos does not push the playlist down');
    await page.keyboard.press('Escape');
    await picker.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.getElementById('playlist-add-videos')===document.activeElement,undefined,{timeout:5000});
    check(true,label+' closing Add videos restores focus');
    if(name==='desktop'){
      await openPicker.press('Enter');
      await picker.waitFor();
      check(await bubble.evaluate(el=>el.dataset.animate==='false'&&getComputedStyle(el).transitionDuration==='0s'),
        label+' Add videos opens immediately from the keyboard');
      await page.emulateMedia({reducedMotion:'reduce'});
    }else await openPicker.click();
    check(await picker.getByRole('checkbox',{name:'Clip 1',exact:true}).isDisabled(),label+' picker disables videos already in this playlist');
    if(name!=='desktop')check(await picker.evaluate(element=>element.getBoundingClientRect().bottom<=document.querySelector('.mobile-nav').getBoundingClientRect().top),
      label+' the open picker keeps its actions above the navigation dock');
    await auditPlaylistField(page,search,label+' add videos search',check);
    await search.fill('Clip 4');
    await picker.getByRole('checkbox',{name:'Clip 4',exact:true}).check();
    check(!await picker.getByRole('checkbox',{name:'Clip 1',exact:true}).isVisible(),label+' picker searches the library without leaving the playlist');
    await picker.getByRole('button',{name:'Add to playlist',exact:true}).click();
    await page.getByRole('button',{name:'Reorder Clip 4',exact:true}).waitFor();
    check(new URL(page.url()).pathname===prefix+'/playlists/'+id,label+' Add videos appends to this playlist without navigating away');
    await page.getByRole('textbox',{name:'Playlist name',exact:true}).fill(title+' draft');
    await openPicker.click();await search.fill('Clip 2');
    await picker.getByRole('checkbox',{name:'Clip 2',exact:true}).check();
    await picker.getByRole('button',{name:'Save changes and add videos',exact:true}).click();
    await page.getByRole('heading',{name:title+' draft',exact:true}).waitFor();
    stored=await call(page,mode,'playlist',id);
    check(JSON.stringify(stored.items.map(item=>item.id))==='[1,4,2]',label+' explicit combined save keeps both the name and the added video');
    await call(page,mode,'updatePlaylist',id,{revision:stored.revision,name:title,mediaIds:[1,2,3]});
    await page.reload();
    await page.getByRole('button',{name:'Reorder Clip 1',exact:true}).waitFor();
    const ids=()=>page.locator('.playback-queue-tile').evaluateAll(rows=>rows.map(row=>Number(row.dataset.queueId)));
    check(JSON.stringify(await ids())==='[1,2,3]',label+' reopening and reloading retain order without duplicates');
    check(await page.locator('video').count()===0,label+' editing does not start video playback');
    const panel=page.locator('.playback-queue[data-editing]');
    await auditPlaylistListLayout(panel,label,check);
    const reset=panel.getByRole('button',{name:'Reset changes',exact:true});
    check(await panel.evaluate(element=>{const style=getComputedStyle(element);return style.borderTopStyle==='solid'&&parseFloat(style.borderTopWidth)>=1&&parseFloat(style.borderRadius)>0;}),label+' playlist videos are grouped inside a bordered panel');
    check(await panel.getByRole('heading',{name:'Playlist videos',exact:true}).isVisible(),label+' the list has its own visible heading');
    check(await panel.locator('.playback-queue-tile').evaluateAll(rows=>rows.every(row=>{const style=getComputedStyle(row);return parseFloat(style.borderTopWidth)===0&&parseFloat(style.borderBottomWidth)===0&&parseFloat(style.paddingTop)===0&&parseFloat(style.paddingBottom)===0;})),label+' video rows are compact without separator lines');
    check(await reset.isDisabled()&&await panel.getByRole('button',{name:'Playlist options',exact:true}).count()===0,label+' whole-list reset is explicit, disabled when unchanged, and not another ellipsis');
    check(await panel.getByRole('button',{name:'Add videos',exact:true}).evaluate(button=>{
      const bounds=button.getBoundingClientRect(), icon=button.querySelector('svg').getBoundingClientRect(), text=button.querySelector('span').getBoundingClientRect();
      return text.left>=icon.right&&text.right<=bounds.right&&text.top>=bounds.top&&text.bottom<=bounds.bottom;
    }),label+' Add videos keeps its icon and label in one button without clipping');
    check(await panel.locator('.queue-item-menu').evaluateAll(buttons=>buttons.length===3&&buttons.every(button=>{const rect=button.getBoundingClientRect();return rect.width>=44&&rect.height>=44;})),label+' each video retains its own touch-sized options button');
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' playlist header and rows fit without horizontal page overflow');
    await page.locator('.splash-screen').waitFor({state:'hidden'});
    await panel.screenshot({path:join(root,mode+'-'+name+'-playlist-video-list.png')});
    const handle=page.getByRole('button',{name:'Reorder Clip 1',exact:true});await handle.focus();await page.keyboard.press('Space');await settle(page);await page.keyboard.press('ArrowDown');await settle(page);await page.keyboard.press('Space');await settle(page);
    check(JSON.stringify(await ids())==='[2,1,3]',label+' keyboard sorting works in the playlist editor');
    check(await page.getByRole('button',{name:'Play as Shorts',exact:true}).isDisabled(),label+' unsaved order cannot open as Shorts');
    check(JSON.stringify((await call(page,mode,'playlist',id)).items.map(item=>item.id))==='[1,2,3]',label+' draft edits do not silently overwrite saved order');
    check(await reset.isEnabled(),label+' reordering enables the list-level reset');
    await reset.click();
    check(JSON.stringify(await ids())==='[1,2,3]'&&await reset.isDisabled(),label+' explicit reset restores the original video list');
    await page.getByRole('button',{name:'Undo playlist change',exact:true}).click();
    check(JSON.stringify(await ids())==='[2,1,3]',label+' resetting the video list remains undoable');
    await removeItem(page,'Clip 3');
    await page.getByRole('button',{name:'Undo playlist change',exact:true}).click();
    check(JSON.stringify(await ids())==='[2,1,3]',label+' queue-style bubble removal and undo work without changing the library');
    await page.getByRole('button',{name:'Save changes',exact:true}).click();
    await page.getByRole('button',{name:'Save changes',exact:true}).waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('.playlist-management')?.textContent.includes('All changes saved'));
    check(JSON.stringify((await call(page,mode,'playlist',id)).items.map(item=>item.id))==='[2,1,3]',label+' explicitly saves the custom order');
    const ordered=await call(page,mode,'playlist',id),listed=(await call(page,mode,'playlists')).find(row=>row.id===id);
    check(ordered.cover.mediaId===2&&listed.cover.mediaId===2,label+' collection artwork follows the first video after reordering');
    await page.goto(base+prefix+'/playlists');
    const collectionRow=page.locator('.playlist-collection a').filter({hasText:title}),image=collectionRow.locator('.playlist-artwork img');
    await image.waitFor();await image.evaluate(element=>element.decode());
    check(await image.isVisible(),label+' first-video thumbnail remains visible on desktop and mobile');
    await page.locator('.splash-screen').waitFor({state:'hidden'});
    await page.screenshot({path:join(root,mode+'-'+name+'-playlist-covers.png')});
    await image.evaluate(element=>{element.src='/__missing-playlist-cover.png';});
    await image.waitFor({state:'detached'});
    check(await collectionRow.locator('.playlist-artwork svg').isVisible(),label+' a failed image falls back to the playlist icon');
    await page.goto(base+prefix+'/playlists/'+id);await page.getByRole('heading',{name:title,exact:true}).waitFor();
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' editor fits the viewport');
    await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
    await page.screenshot({path:join(root,mode+'-'+name+'-editor.png')});
    await auditPlaylistShorts(page,mode,id,title,label,check);
    await page.goto(base+prefix+'/playlists/'+id);
    await page.getByRole('heading',{name:title,exact:true}).waitFor();
    await page.evaluate(()=>{Math.random=()=>.7;});
    await page.getByRole('button',{name:'Shuffle',exact:true}).click();
    await page.waitForFunction(()=>{const video=document.querySelector('.player video');return video&&!video.paused&&document.querySelector('.watch-copy h1')?.textContent==='Clip 3';});
    check(new URL(page.url()).searchParams.get('sort')==='random',label+' shuffle starts from a random selected video, not always the first');
    check(JSON.stringify((await call(page,mode,'playlist',id)).items.map(item=>item.id))==='[2,1,3]',label+' shuffle does not overwrite the saved custom order');
    await page.goto(base+prefix+'/playlists/'+id);
    if(name==='desktop')await auditPlaylistPlayAll(page,mode,base,prefix,id,label,check);
    else {
      await page.getByRole('button',{name:'Play all',exact:true}).click();
      await page.waitForFunction(()=>{const video=document.querySelector('.player video');return video&&!video.paused&&video.currentTime>.2;});
      check(new URL(page.url()).searchParams.get('playlistId')===String(id),label+' Play all opens this playlist rather than the full library');
    }
    await auditQueueResume(page,mode,base,prefix,id,label,check);
    await auditWatchActions(page,label+' horizontal');
    await page.getByRole('button',{name:'Queue options',exact:true}).click();
    check(await page.getByRole('menuitem',{name:'Save current order',exact:true}).isDisabled(),label+' an unchanged order cannot be saved again');
    await page.keyboard.press('Escape');
    await page.locator('.watch-info-actions').getByRole('button',{name:'Add to playlist',exact:true}).click();
    const singleDialog=page.getByRole('dialog',{name:'Save to playlist',exact:true});
    await singleDialog.getByRole('button',{name:'New playlist',exact:true}).click();
    await singleDialog.getByRole('textbox',{name:'Playlist name',exact:true}).fill('Single video');
    await singleDialog.getByRole('button',{name:'Save',exact:true}).click();await singleDialog.waitFor({state:'hidden'});
    const single=(await call(page,mode,'playlists')).find(row=>row.name==='Single video');
    check(single?.itemCount===1&&(await call(page,mode,'playlist',single.id)).items[0].id===2,label+' Add to playlist saves only the current video, not the whole queue');
    await call(page,mode,'deletePlaylist',single.id,single.revision);
    await page.getByRole('button',{name:'Use vertical queue',exact:true}).click();
    await auditWatchActions(page,label+' vertical');
    await page.screenshot({path:join(root,mode+'-'+name+'-watch-actions.png')});
    if(name==='desktop'){
      for(const index of [0,1]){
        const row=page.locator('.playback-queue-tile').nth(index);await row.locator('.playback-queue-item').hover();
        const colors=await row.evaluate(element=>({row:getComputedStyle(element).backgroundColor,button:getComputedStyle(element.querySelector('.playback-queue-item')).backgroundColor}));
        check(colors.row!=='rgba(0, 0, 0, 0)'&&colors.button==='rgba(0, 0, 0, 0)',label+' current/upcoming hover fills the entire row without an inner block: '+JSON.stringify(colors));
      }
    }
    await page.getByRole('button',{name:'Use horizontal queue',exact:true}).click();
    await page.locator('.player video').evaluate(video=>{window.__playlistVideo=video;window.__playlistSource=video.currentSrc;});
    await page.getByRole('button',{name:'Options for Clip 3',exact:true}).click();await page.getByRole('menuitem',{name:'Remove from queue',exact:true}).click();
    await page.getByRole('button',{name:'Queue options',exact:true}).click();
    await page.getByRole('menuitem',{name:'Save current order',exact:true}).click();
    await page.waitForFunction(()=>[...document.querySelectorAll('.playback-queue [role="status"]')].some(status=>status.textContent==='Saved'));
    check(await page.locator('.player video').evaluate(video=>video===window.__playlistVideo&&video.currentSrc===window.__playlistSource&&!video.paused),label+' saving a changed playback queue does not reload the current video');
    check((await call(page,mode,'playlist',id)).itemCount===2,label+' saving queue edits updates only this playlist');
    const queueOptions=page.getByRole('button',{name:'Queue options',exact:true});
    await queueOptions.focus();await page.keyboard.press('Enter');
    const saveCopy=page.getByRole('menuitem',{name:'Save queue as playlist',exact:true});
    await saveCopy.focus();await page.keyboard.press('Enter');
    const copyDialog=page.getByRole('dialog',{name:'Save to playlist'});
    if(name==='desktop')check(await copyDialog.evaluate(element=>{
      const layer=element.closest('.playlist-picker-viewport');
      return layer && getComputedStyle(layer).position==='fixed' && layer.getBoundingClientRect().top===0;
    }),label+' the queue picker is isolated from the scrolled watch page');
    const scrollBeforeCreate=await page.evaluate(()=>window.scrollY);
    await copyDialog.getByRole('button',{name:'New playlist',exact:true}).click();
    const copyName=copyDialog.getByRole('textbox',{name:'Playlist name',exact:true});
    check(await copyName.evaluate(input=>input===document.activeElement),label+' new playlist focuses the name in place');
    if(name==='desktop'){
      const scrollAfterCreate=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(window.scrollY)))));
      check(scrollAfterCreate===scrollBeforeCreate,label+' switching to the name field does not scroll the watch page: '+scrollBeforeCreate+' -> '+scrollAfterCreate);
    }
    await auditPlaylistField(page,copyName,label+' save dialog',check);
    await copyName.fill('Travel');
    await copyName.press('Enter');await copyDialog.waitFor({state:'hidden'});
    const copy=(await call(page,mode,'playlists')).find(row=>row.name==='Travel');
    check(copy?.itemCount===2,label+' saves the current queue as a separate named playlist');
    await queueOptions.and(page.locator(':focus')).waitFor();
    check(await queueOptions.evaluate(button=>button===document.activeElement),label+' saving from Queue options returns keyboard focus to the queue');
    await page.goto(base+prefix+'/playlists/'+id);
    await page.getByRole('textbox',{name:'Playlist name',exact:true}).fill('Local draft');
    stored=await call(page,mode,'playlist',id);await call(page,mode,'updatePlaylist',id,{revision:stored.revision,name:'Changed elsewhere'});
    await page.getByRole('button',{name:'Save changes',exact:true}).click();
    await page.getByText(/This playlist changed elsewhere/).waitFor();
    check(await page.getByRole('textbox',{name:'Playlist name',exact:true}).inputValue()==='Local draft',label+' conflicting saves keep the unsaved draft and refuse to overwrite');
    await page.getByRole('button',{name:'Reload playlist',exact:true}).click();
    const reload=page.getByRole('alertdialog',{name:'Reload playlist?'});await reload.getByRole('button',{name:'Reload',exact:true}).click();await reload.waitFor({state:'hidden'});
    await page.getByRole('heading',{name:'Changed elsewhere',exact:true}).waitFor();
    for(const clipTitle of ['Clip 2','Clip 1'])await removeItem(page,clipTitle);
    await page.getByRole('button',{name:'Save changes',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.playlist-management')?.textContent.includes('All changes saved'));
    check((await call(page,mode,'playlist',id)).itemCount===0,label+' the last playlist item can be removed without deleting its video');
    await page.getByRole('button',{name:'Delete playlist',exact:true}).click();
    let dialog=page.getByRole('alertdialog',{name:'Delete playlist?'});await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.waitFor({state:'hidden'});
    check((await call(page,mode,'playlist',id)).id===id,label+' deletion can be cancelled');
    await page.getByRole('button',{name:'Delete playlist',exact:true}).click();dialog=page.getByRole('alertdialog',{name:'Delete playlist?'});await dialog.getByRole('button',{name:'Delete playlist',exact:true}).click();
    await page.getByRole('heading',{name:'Playlists',exact:true}).waitFor();
    check(!(await call(page,mode,'playlists')).some(row=>row.id===id),label+' confirmation deletes only the selected playlist');
    check((await call(page,mode,'playlist',copy.id)).itemCount===2,label+' another playlist remains intact');
    if(mode==='web') {
      check(await page.evaluate(async()=>{
        const {api}=await import('/src/api.ts');const item=await api.createPlaylist({name:'Concurrent',mediaIds:[1]});
        const results=await Promise.allSettled([api.updatePlaylist(item.id,{revision:item.revision,name:'First'}),api.updatePlaylist(item.id,{revision:item.revision,name:'Second'})]);
        const current=await api.playlist(item.id);await api.deletePlaylist(item.id,current.revision);
        return results.filter(result=>result.status==='fulfilled').length===1&&results.filter(result=>result.status==='rejected').length===1;
      }),label+' browser transactions serialize competing playlist saves');
      check(await page.evaluate(async fixture=>{
        const {api}=await import('/src/api.ts'),local=await import('/src/local-library.ts');
        let saved=await api.createPlaylist({name:'Unavailable',mediaIds:[4,1]});
        const db=await local.openDatabase();await new Promise((resolve,reject)=>{const tx=db.transaction('media','readwrite');tx.objectStore('media').delete(4);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
        const missing=await api.playlist(saved.id);saved=await api.updatePlaylist(saved.id,{revision:saved.revision,mediaIds:[]});
        await local.saveStoredMedia(fixture);const restored=await api.playlist(saved.id);await api.deletePlaylist(saved.id,restored.revision);
        return missing.unavailableCount===1&&missing.cover?.mediaId===1&&saved.unavailableCount===1&&saved.cover===null&&restored.items.length===1&&restored.items[0].id===4&&restored.cover?.mediaId===4&&restored.cover.url===null;
      },items[3]),label+' temporarily unavailable browser references survive edits and reappear after restoration');
    }
    check(errors.length===0,label+' no browser exceptions: '+errors.join('; '));
    await page.unrouteAll({behavior:'wait'});
    await context.close();
  }
  for(const item of items)assert.deepEqual(await readFile(item.path),bytes,'original fixture file stays unchanged');
  console.log(JSON.stringify({checks,root,result:'passed'}));
} catch(error) {
  if(lastPage&&!lastPage.isClosed()){console.error(await lastPage.locator('body').innerText());await lastPage.screenshot({path:join(root,'failure.png')}).catch(()=>{});}
  console.error('Playlist audit artifacts:',root);throw error;
} finally { await browser?.close();await server?.app.close();children.forEach(child=>child.kill()); }
