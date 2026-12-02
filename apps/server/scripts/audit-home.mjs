import {createRequire} from 'node:module';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {buildHome} from '../../../packages/core/src/utils/home-catalog.ts';
const require=createRequire(process.env.VIRELO_TEST_NODE_PACKAGE||import.meta.url);
const {chromium}=require('playwright');
const emptyStatesOnly=process.argv.includes('--empty-states-only');
const screenshots=await mkdtemp(join(tmpdir(),'virelo-home-audit-'));
const art=await readFile(process.env.VIRELO_TEST_ART||new URL('../web/public/virelo-og.png',import.meta.url)).catch(()=>null);
const browser=await chromium.launch({headless:true,...(process.env.VIRELO_TEST_CHROMIUM?{executablePath:process.env.VIRELO_TEST_CHROMIUM}:{})});
let checks=0;const check=(condition,name)=>{assert.ok(condition,name);checks++;};
const authStatus={setupRequired:false,localAccess:true,user:{id:1,username:'audit',displayName:'Audit',isAdmin:false,enabled:true,allLibraries:true,libraryIds:[],revision:1,createdAt:1,
  permissions:{manageLibraries:true,scanLibraries:true,manageMetadata:true,play:true,transcode:true}}};
const fixture=(id,patch={})=>({id,library_id:1,path:'Film '+id+'.mp4',source_path:'Film '+id+'.mp4',filename:'Film '+id+'.mp4',title:'Film '+id,sort_title:'film '+id,kind:'movie',series_title:null,season:null,episode:null,year:2020,
  duration:4800,width:1920,height:1080,video_codec:'h264',audio_codec:'aac',container:'mp4',folder:'',size:100,mtime:1,added_at:id,updated_at:id,
  thumbnail_path:null,poster_path:'/__art?id='+id,backdrop_path:'/__art?id='+id,overview:'A journey through a collection of stories, waiting to be discovered in your own library.',
  genres:'["Drama","Adventure"]',external_id:'test'+id,liked:0,...patch});
const fixtures=Array.from({length:35},(_,i)=>fixture(i+1,{duration:i%3===0?7200:4800,liked:i===3?1:0,progress_position:i===0?500:0}));
for(let i=1;i<=4;i++)fixtures.push(fixture(100+i,{kind:'series',series_title:'Northbound',season:1,episode:i,title:'Northbound episode '+i,progress_completed:i===1?1:0}));
for(let i=1;i<=4;i++)fixtures.push(fixture(200+i,{kind:'series',series_title:'The long way home',season:1,episode:i,title:'Long way episode '+i,progress_position:i===2?300:0}));
for(let i=1;i<=4;i++)fixtures.push(fixture(300+i,{kind:'series',series_title:'New horizons',season:1,episode:i,title:'Horizons episode '+i}));
fixtures.push(fixture(400,{width:720,height:1280,duration:45}));
try{
 for(const mode of ['npm','web']){
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});const page=await context.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const base=mode==='npm'?(process.env.VIRELO_TEST_NPM_URL||'http://127.0.0.1:5198'):(process.env.VIRELO_TEST_WEB_URL||'http://127.0.0.1:5199');
  const prefix=mode==='npm'?'':'/app';
  let empty=true,includeLandscapes=false;
  await page.route('**/__art?*',route=>route.fulfill(art?{body:art,contentType:'image/png'}:{body:'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><rect width="1200" height="700" fill="#324c65"/><circle cx="850" cy="280" r="180" fill="#739799"/></svg>',contentType:'image/svg+xml'}));
  if(mode==='npm')await page.route('**/api/**',route=>{
   const path=new URL(route.request().url()).pathname;
   const shorts=empty?[]:fixtures.filter(i=>i.id===400||(includeLandscapes&&i.id===2));
   const body=path==='/api/auth/status'?authStatus:path==='/api/home'?buildHome(empty?[]:fixtures,86400000):path==='/api/shorts'?{total:shorts.length,items:shorts}:['/api/libraries','/api/folders','/api/media','/api/playlists','/api/queue-sessions','/api/iptv/sources'].includes(path)?[]:path==='/api/settings'?{shortsIncludeLandscapes:includeLandscapes}:path==='/api/scan/status'?{running:false}:{};
   if(path.includes('/artwork'))return route.fulfill(art?{body:art,contentType:'image/webp'}:{body:'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><rect width="1200" height="700" fill="#324c65"/></svg>',contentType:'image/svg+xml'});
   return route.fulfill({json:body});
  });
  const emptyState=async(kind,title)=>{
   const scope = kind==='live-tv' && mode==='web' ? page.frameLocator('.live-tv-frame[data-empty]') : page;
   const state=scope.locator('.media-empty[data-empty-kind="'+kind+'"][data-fill]');
   await state.getByRole('heading',{name:title,exact:true}).waitFor();
   await page.locator('.splash-screen').waitFor({state:'hidden'});
   await state.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const viewport = page.viewportSize(), main = await page.locator('.page-shell').boundingBox();
   const dock = await page.locator('.mobile-nav').boundingBox();
   const region = await state.boundingBox(), body = await state.locator('.media-empty__body').boundingBox();
   const mark = await state.locator('.media-empty__icon').boundingBox();
   assert.ok(main&&region&&body&&mark,mode+' '+kind+' is fully rendered');
   check(mark.width>=32&&mark.width<=54&&await state.locator('img').count()===0,mode+' '+kind+' keeps the plain icon');
   check(Math.abs((body.x+body.width/2)-(main.x+main.width/2))<2,mode+' '+kind+' centers horizontally');
   check(Math.abs((body.y+body.height/2)-(region.y+region.height/2))<2
    && Math.abs(region.y+region.height-(dock?.y??viewport.height))<3
    && await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),
   mode+' '+kind+' centers in the remaining page without crossing the dock');
   return state;
  };
  for(const [width,height] of [[1440,900],[320,720]]){
   await page.setViewportSize({width,height});
   for(const [path,kind,title] of [
    ['', 'folder','Choose your video folder'],
    ['/favorites','favorites','No favorites yet'],
    ['/playlists','playlists','No playlists yet'],
    ['/shorts','shorts','No Shorts yet'],
    ['/library','folder','No videos found'],
    ['/live-tv','live-tv','No playlists yet']
   ]){
    await page.goto(base+prefix+path);
    const state=await emptyState(kind,title);
    if(path==='/playlists')check(await state.getByRole('textbox',{name:'New playlist name'}).isVisible(),mode+' empty playlists groups the creation form with the message');
    if(path==='/live-tv'){
     const scope=mode==='web'?page.frameLocator('.live-tv-frame'):page;
     check(await scope.getByRole('button',{name:'Add playlist',exact:true}).isVisible(),mode+' empty Live TV keeps the import action');
    }
    if(path==='/favorites')check(await page.getByRole('button',{name:'Sort favorites'}).count()===0,mode+' empty favorites has no sort control');
    if(path==='/library'){
     check(await state.getByText('Videos will appear here after you add a folder.').isVisible(),mode+' empty library explains how to add videos');
     check(await page.getByRole('navigation',{name:'Folder navigation'}).count()===0&&await page.getByRole('button',{name:'Sort',exact:true}).count()===0,mode+' empty library does not show unused controls');
     if(mode==='web'){
      const choose=state.getByRole('button',{name:'Choose folder'});
      await choose.waitFor();
      if(width===1440){
       await page.evaluate(()=>{
        window.showDirectoryPicker=()=>{
         window.__auditFolderPickerOpened=true;
         return Promise.reject(new DOMException('Cancelled by audit','AbortError'));
        };
       });
       await choose.click();
       await page.waitForFunction(()=>window.__auditFolderPickerOpened===true);
       check(await state.getByRole('alert').count()===0,'Web opens the folder picker directly and cancellation is silent');
       await page.mouse.move(0,0);
      }
     }else{
      check(await state.getByRole('link',{name:'Add folder'}).getAttribute('href')==='/settings#libraries','npm manager can open the library folder form');
     }
     await page.screenshot({path:join(screenshots,mode+'-empty-library-'+width+'.png')});
    }
    if(path!=='/library')await page.screenshot({path:join(screenshots,mode+'-empty-'+kind+'-'+width+'.png')});
   }
   await page.goto(base+prefix+'/library');
   await emptyState('folder','No videos found');
   await page.getByRole('button',{name:'Search',exact:true}).first().click();
   const input=page.getByRole('textbox',{name:'Search library'});
   await input.fill('no such film');
   const result=await emptyState('search','No matches');
   await result.getByRole('button',{name:'Clear search',exact:true}).click();
   await emptyState('folder','No videos found');
   check((await input.inputValue())==='',mode+' clears the search '+width);
   await page.goto(base+prefix+'/settings');
   await page.locator('.splash-screen').waitFor({state:'hidden'});
   const libraries=page.getByRole('button',{name:'Libraries',exact:true});
   if(width===320){
    await libraries.waitFor();
    check(await libraries.evaluate(row=>{
     const bounds=row.getBoundingClientRect(), icon=row.querySelector('.settings-nav-icon').getBoundingClientRect(), caret=row.querySelector('.settings-nav-chevron').getBoundingClientRect();
     const start=icon.left-bounds.left,end=bounds.right-caret.right;
     return start>=12&&Math.abs(start-end)<1&&Math.abs(icon.top+icon.height/2-caret.top-caret.height/2)<1;
    }),mode+' settings row has equal horizontal insets and centered icons');
    await page.screenshot({path:join(screenshots,mode+'-settings-'+width+'.png')});
   }
   await page.getByRole('button',{name:'About',exact:true}).press('Enter');
   const about=page.getByRole('region',{name:'About',exact:true});
   await about.waitFor();
   check(await about.getByRole('link',{name:'Source code'}).isVisible()&&await about.getByRole('link',{name:'AGPL-3.0-only'}).isVisible(),mode+' About is available to all users');
   await about.locator('img').evaluate(image=>image.decode());
   await page.screenshot({path:join(screenshots,mode+'-about-'+width+'.png')});
   if(width===320){
    await page.getByRole('button',{name:'All settings'}).press('Enter');
    await page.getByRole('button',{name:'About',exact:true}).waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==='settings-nav-about');
    check(await page.locator('#settings-nav-about').evaluate(row=>getComputedStyle(row).outlineStyle==='none'
     && getComputedStyle(row.querySelector('strong')).textDecorationLine==='underline'),mode+' Settings return focus uses the underline');
   }
  }
  await page.setViewportSize({width:1440,height:900});
  for(const layout of ['header','sidebar']){
   await page.evaluate(value=>localStorage.setItem('virelo.navigation-layout',value),layout);
   await page.goto(base+prefix+'/settings');
   await page.locator('.app-shell[data-navigation="'+layout+'"] .desktop-nav').waitFor();
   await page.locator('.splash-screen').waitFor({state:'hidden'});
   await page.locator('.topbar .brand').focus();
   for(const name of ['Home','Movies']){
    await page.keyboard.press('Tab');
    check(await page.locator('.desktop-nav').getByText(name,{exact:true}).evaluate(label=>{
     const control=label.closest('a,button'),style=getComputedStyle(control);
     return document.activeElement===control&&control.matches(':focus-visible')&&style.outlineStyle==='none'
      &&style.boxShadow==='none'&&style.textDecorationLine==='underline';
    }),mode+' '+layout+' '+name+' retains a visible underline without a Tab box');
    if(name==='Home'&&layout==='header')await page.screenshot({path:join(screenshots,mode+'-nav-focus.png')});
   }
  }
  await page.evaluate(()=>localStorage.removeItem('virelo.navigation-layout'));
  if(emptyStatesOnly){
   check(errors.length===0,mode+' empty states and settings have no browser exceptions '+errors.join('|'));
   await context.close();
   continue;
  }
  empty=false;
  await page.setViewportSize({width:1440,height:900});
  await page.goto(base+prefix+'/settings');await page.locator('.settings-heading').waitFor();await page.locator('.splash-screen').waitFor({state:'hidden'});
  if(mode==='web')await page.evaluate(async items=>{const {saveStoredMedia}=await import('/src/local-library.ts');for(const item of items)await saveStoredMedia(item);},fixtures);
  await page.getByRole('link',{name:'Home',exact:true}).first().click();await page.locator('.home-feature').waitFor();
  await page.waitForFunction(()=>document.querySelector('.home-feature .hero-backdrop')?.naturalWidth>1);
  check(true,mode+' feature artwork renders');
  for(const title of ['Continue watching','Up next','Not watched yet','Your favorites','Recently added','Movies','A movie in 90 minutes','Your series','Adventure','Shorts']){
   check(await page.getByRole('heading',{name:title,exact:true}).count()===1,mode+' shelf '+title);
  }
  const shortsRow=page.getByRole('region',{name:'Shorts titles',exact:true});
  const portraitFrames=()=>shortsRow.locator('.media-card-art').evaluateAll(items=>items.length>0&&items.every(item=>{
   const {width,height}=item.getBoundingClientRect();
   return height>width&&Math.abs(width/height-9/16)<0.01;
  }));
  await shortsRow.locator('.art-portrait').first().waitFor();
  check(await portraitFrames()&&await shortsRow.locator('.art-landscape').count()===0,mode+' default Home Shorts are portrait cards');
  includeLandscapes=true;
  if(mode==='web')await page.evaluate(async()=>{const {api}=await import('/src/api.ts');await api.saveSettings({shortsIncludeLandscapes:true});});
  await page.reload();
  const landscapeShort=shortsRow.locator('.art-landscape').first();
  await landscapeShort.waitFor();
  for(const [width,height] of [[1440,900],[320,720]]){
   await page.setViewportSize({width,height});
   check(await portraitFrames(),mode+' allowing landscape videos keeps every Shorts card 9:16 at '+width);
  }
  const shortsHref=await landscapeShort.locator('.media-card-link').getAttribute('href');
  const shortsUrl=new URL(shortsHref,base);
  check(shortsUrl.pathname===prefix+'/shorts'&&Number(shortsUrl.searchParams.get('startId'))>0,mode+' the landscape card still opens its video in Shorts');
  await page.setViewportSize({width:1440,height:900});
  await shortsRow.locator('..').screenshot({path:join(screenshots,mode+'-portrait-shorts.png')});
  includeLandscapes=false;
  if(mode==='web')await page.evaluate(async()=>{const {api}=await import('/src/api.ts');await api.saveSettings({shortsIncludeLandscapes:false});});
  await page.reload();
  await page.locator('.home-feature').waitFor();
  check(await page.getByRole('heading',{name:'Drama',exact:true}).count()===0,mode+' identical genre collection omitted');
  check(await page.locator('.media-card').evaluateAll(cards=>cards.length>0&&cards.every(card=>{
    const link=card.querySelector(':scope > a.media-card-link');
    return card.tagName!=='A'&&link?.textContent.trim()&&!link.querySelector('button');
  })),mode+' cards expose named navigation links separate from preview controls');
  const homeData=mode==='web'?await page.evaluate(async()=>{const {api}=await import('/src/api.ts');return api.home();}):buildHome(fixtures);
  check(homeData.nextEpisodes.length===1&&homeData.nextEpisodes[0].id===102,mode+' next episode');
  check(homeData.series.length===3,mode+' unique shows');
  check(homeData.series.some(i=>i.id===301),mode+' new show starts at E1');
  const rowIds=title=>page.getByRole('region',{name:title+' titles',exact:true}).locator('.media-card > a.media-card-link')
    .evaluateAll(cards=>cards.map(card=>Number(new URL(card.href).pathname.split('/').at(-1))));
  const recentIds=new Set(await rowIds('Recently added'));
  const movieIds=await rowIds('Movies');
  check(movieIds.length>0&&movieIds.every(id=>!recentIds.has(id)),mode+' movies complement Recent');
  check(movieIds.includes(1),mode+' older movies remain reachable before payload limit');
  const hero=await page.locator('.home-feature h1').innerText();
  await page.locator('.home-feature-dots button').nth(1).click();check((await page.locator('.home-feature h1').innerText())!==hero,mode+' feature dot selection');
  await page.getByRole('button',{name:'Movies',exact:true}).click();check(await page.getByRole('heading',{name:'Up next',exact:true}).count()===0,mode+' movies filter');
  check(await page.getByRole('heading',{name:'Your series',exact:true}).count()===0,mode+' series excluded from movies');
  check((await rowIds('Movies')).every(id=>!recentIds.has(id)),mode+' movie filter retains complementary shelf');
  await page.getByRole('button',{name:'Series',exact:true}).click();check(await page.getByRole('heading',{name:'A movie in 90 minutes',exact:true}).count()===0,mode+' series filter');
  check(await page.getByRole('heading',{name:'Up next',exact:true}).count()===1,mode+' episode shelf survives filter');
  await page.getByRole('link',{name:'Home',exact:true}).first().click();
  const row=page.getByRole('region',{name:'Not watched yet titles'});await row.scrollIntoViewIfNeeded();await row.focus();await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);check(await row.evaluate(e=>e.scrollLeft)>0,mode+' keyboard shelf scroll');
  const play=page.locator('.home-feature').getByRole('button',{name:/^(Play|Resume)$/});
  await play.click();await page.waitForURL('**/watch/*');check(page.url().includes('/watch/'),mode+' hero play destination');await page.goBack();await page.locator('.home-feature').waitFor();
  await page.setViewportSize({width:1440,height:900});
  check(await page.locator('.topbar').getByRole('button',{name:/Switch to (sidebar|header)/}).count()===0,mode+' no layout switch in the header');
  const openAppearance=async()=>{
    await page.locator('.topbar').getByRole('button',{name:'Settings',exact:true}).click();
    await page.locator('#settings-nav-appearance').click();
  };
  await openAppearance();
  const layout=page.getByRole('button',{name:'Navigation layout',exact:true});
  await layout.waitFor();
  await page.evaluate(()=>{window.fixturePage=document.getElementById('settings-panel-appearance');});
  await layout.focus();await page.keyboard.press('Enter');
  const sidebarOption=page.getByRole('option',{name:'Sidebar',exact:true});
  await sidebarOption.waitFor();
  await page.keyboard.press('End');await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('.app-shell')?.dataset.navigation==='sidebar'&&document.activeElement?.getAttribute('aria-label')==='Navigation layout');
  check(true,mode+' keyboard selection applies Sidebar and restores focus to its setting');
  check(await page.evaluate(()=>window.fixturePage===document.getElementById('settings-panel-appearance')),mode+' changing navigation does not remount the settings view');
  await page.waitForFunction(()=>{
    const rail=document.querySelector('.topbar').getBoundingClientRect(),main=document.querySelector('main').getBoundingClientRect();
    return rail.x===0&&rail.width<250&&main.x>=rail.width-1;
  });
  check(true,mode+' Sidebar fits beside the content');
  check(await page.getByRole('group',{name:'Browse videos',exact:true}).isVisible()&&await page.getByRole('group',{name:'Saved items',exact:true}).isVisible(),mode+' Sidebar uses labelled link groups');
  check(await page.locator('.topbar').getByRole('button',{name:/Switch to (sidebar|header)/}).count()===0,mode+' no layout switch in the sidebar');
  await page.locator('.desktop-nav').getByRole('link',{name:'Home',exact:true}).click();await page.locator('.home-feature').waitFor();
  await page.screenshot({path:join(screenshots,mode+'-sidebar.png')});
  check(await page.getByRole('link',{name:'Account',exact:true}).count()===(mode==='npm'?1:0),mode+' only the self-hosted sidebar has an account link');
  await page.reload();await page.locator('.app-shell[data-navigation="sidebar"]').waitFor();
  await page.setViewportSize({width:390,height:844});
  check(await page.locator('.mobile-nav a:visible').count()===5,mode+' mobile keeps its five navigation links');
  await page.setViewportSize({width:901,height:540});
  check(await page.locator('body').evaluate(e=>e.scrollWidth<=innerWidth+1),mode+' narrow desktop does not overflow with the sidebar');
  await openAppearance();
  await layout.click();
  await page.getByRole('option',{name:'Header',exact:true}).click();
  await page.locator('.app-shell[data-navigation="header"]').waitFor();
  check(true,mode+' Header is restored from Settings on a short desktop viewport');
  await page.getByRole('link',{name:'Home',exact:true}).first().click();await page.locator('.home-feature').waitFor();
  for(const [w,h] of [[1440,1000],[320,720],[375,812],[844,390],[3440,1440]]){
   await page.setViewportSize({width:w,height:h});await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(180);
   check(await page.locator('body').evaluate(e=>e.scrollWidth<=innerWidth+1),mode+' no page overflow '+w);
   const box=await page.locator('.home-feature .hero-actions').boundingBox();check(box.x>=0&&box.x+box.width<=w+1,mode+' hero controls fit '+w);
   await page.screenshot({path:join(screenshots,mode+'-'+w+'.png')});
   const heading=page.locator('.home-feature h1'),original=await heading.innerText();
   await heading.evaluate(e=>{e.textContent='A very long movie title '.repeat(20);});
   const featureBox=await page.locator('.home-feature').boundingBox(),actionsBox=await page.locator('.home-feature .hero-actions').boundingBox();
   check(actionsBox.y>=featureBox.y&&actionsBox.y+actionsBox.height<=featureBox.y+featureBox.height,mode+' long title preserves Play '+w);
   await heading.evaluate((e,text)=>{e.textContent=text;},original);
  }
  check(errors.length===0,mode+' no runtime errors '+errors.join('|'));
  if(mode==='web'){
   await page.setViewportSize({width:390,height:844});
   await page.evaluate(async visible=>{
    const {openDatabase,saveStoredMedia}=await import('/src/local-library.ts'),{api}=await import('/src/api.ts');
    const db=await openDatabase();
    try{
     await new Promise((resolve,reject)=>{
      const tx=db.transaction('libraries','readwrite');
      tx.objectStore('libraries').put({id:1,path:'Fixture',label:'Fixture',persistent:true,created_at:1});
      tx.objectStore('libraries').put({id:2,path:'Second',label:'Second',persistent:true,created_at:2});
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
     });
    }finally{db.close();}
    await saveStoredMedia(visible);
    const ids=[1,2];
    await api.saveQueueSession({key:'queue-hide-test',state:{ids,manualIds:ids,sourceIds:ids,selectedId:1,shuffled:false},updatedAt:1});
   },fixture(500,{library_id:2,title:'Other library film'}));
   await page.goto(base+'/app/settings?section=libraries');
   const toggle=page.getByRole('switch',{name:'Show Fixture on Home'});
   await toggle.waitFor();
   check(await toggle.isChecked(),'Web Home visibility defaults on');
   await toggle.focus();await page.keyboard.press('Space');
   await page.waitForFunction(()=>document.querySelector('[aria-label="Show Fixture on Home"]')?.checked===false);
   await page.goto(base+'/app');
   await page.getByRole('heading',{name:'Other library film',exact:true}).first().waitFor();
   check(await page.getByRole('heading',{name:'Continue watching',exact:true}).count()===0,'hidden queue has no Home card when other libraries are visible');
   await page.goto(base+'/app/settings?section=libraries');
   await page.getByRole('switch',{name:'Show Second on Home'}).focus();
   await page.keyboard.press('Space');
   await page.waitForFunction(()=>document.querySelector('[aria-label="Show Second on Home"]')?.checked===false);
   await page.goto(base+'/app');
   await page.getByRole('heading',{name:'Nothing to show on Home'}).waitFor();
   await emptyState('home','Nothing to show on Home');
   await page.screenshot({path:join(screenshots,'web-empty-hidden-home-390.png')});
   check(await page.locator('.home-rows,.home-feature').count()===0,'hidden library removes all Home surfaces');
   const untouched=await page.evaluate(async()=>{
     const {api}=await import('/src/api.ts');
     return (await api.media()).length>0&&(await api.shorts()).total===1&&
       (await api.shorts({home:1})).total===0&&(await api.queueSession('queue-hide-test')).state.selectedId===1;
   });
   check(untouched,'visibility does not change normal Library, Shorts or queue data');
   await page.getByRole('link',{name:'Library settings',exact:true}).click();
   await toggle.waitFor();
   check(!(await toggle.isChecked()),'Home visibility persisted across reload');
   await toggle.focus();await page.keyboard.press('Space');
   await page.waitForFunction(()=>document.querySelector('[aria-label="Show Fixture on Home"]')?.checked===true);
   await page.goto(base+'/app');
   await page.locator('.home-feature').waitFor();
   check(true,'restoring visibility brings Home back without a scan');
  }
  await context.close();
  // A fresh browser context owns this small fixture database; never alter user data.
  const smallContext=await browser.newContext({serviceWorkers:'block'});
  const smallPage=await smallContext.newPage(),smallErrors=[];
  smallPage.on('pageerror',e=>smallErrors.push(e.message));
  const smallItems=Array.from({length:6},(_,i)=>fixture(i+1,{genres:null,poster_path:null,backdrop_path:null,duration:7200}));
  if(mode==='npm')await smallPage.route('**/api/**',route=>{
   const path=new URL(route.request().url()).pathname;
   return route.fulfill({json:path==='/api/auth/status'?authStatus:path==='/api/home'?buildHome(smallItems):path==='/api/shorts'?{total:0,items:[]}:path==='/api/libraries'||path==='/api/queue-sessions'?[]:path==='/api/scan/status'?{running:false}:{}});
  });
  await smallPage.goto(base+prefix+'/settings');await smallPage.locator('.settings-heading').waitFor();
  await smallPage.locator('.splash-screen').waitFor({state:'hidden'});
  if(mode==='web')await smallPage.evaluate(async items=>{
    const {saveStoredMedia}=await import('/src/local-library.ts');for(const item of items)await saveStoredMedia(item);
  },smallItems);
  await smallPage.getByRole('link',{name:'Home',exact:true}).first().click();
  await smallPage.getByRole('heading',{name:'Recently added',exact:true}).waitFor();
  check(await smallPage.getByRole('heading',{name:'Movies',exact:true}).count()===0,mode+' small library hides duplicate Movies row');
  check(await smallPage.getByRole('heading',{name:'Not watched yet',exact:true}).count()===0,mode+' reordered duplicate discovery row omitted');
  check(await smallPage.getByRole('region',{name:'Recently added titles'}).locator('.media-card > a.media-card-link').count()===6,mode+' small library keeps all recent titles');
  await smallPage.getByRole('button',{name:'Movies',exact:true}).click();
  check(await smallPage.locator('.home-feature .hero-actions').count()===1,mode+' small library keeps movie-category Play');
  check(await smallPage.locator('.home-category-empty').count()===0,mode+' small movie category is not falsely empty');
  check(await smallPage.getByRole('link',{name:'Library',exact:true}).first().isVisible(),mode+' full library remains available in header');
  await smallPage.screenshot({path:join(screenshots,mode+'-small-library.png')});
  await smallPage.reload();await smallPage.getByRole('heading',{name:'Recently added',exact:true}).waitFor();
  check(await smallPage.getByRole('heading',{name:'Movies',exact:true}).count()===0,mode+' refreshed small library stays deduplicated');
  const newerShows=Array.from({length:24},(_,i)=>fixture(1001+i,{kind:'series',series_title:'New show '+i,season:1,episode:1}));
  smallItems.push(...newerShows);
  if(mode==='web')await smallPage.evaluate(async items=>{
    const {saveStoredMedia}=await import('/src/local-library.ts');for(const item of items)await saveStoredMedia(item);
  },newerShows);
  await smallPage.reload();await smallPage.getByRole('heading',{name:'Recently added',exact:true}).waitFor();
  await smallPage.getByRole('button',{name:'Movies',exact:true}).click();
  await smallPage.getByRole('heading',{name:'Movies',exact:true}).waitFor();
  check(await smallPage.getByRole('region',{name:'Movies titles'}).locator('.media-card > a.media-card-link').count()===6,mode+' older movies remain after only-series Recent');
  check(await smallPage.locator('.home-category-empty').count()===0,mode+' absent-from-Recent does not mean empty category');
  check(smallErrors.length===0,mode+' small library no runtime errors '+smallErrors.join('|'));
  await smallContext.close();
  const rotationContext=await browser.newContext({serviceWorkers:'block',reducedMotion:'no-preference',viewport:{width:1440,height:900}});
  const rotationPage=await rotationContext.newPage(),rotationErrors=[];
  rotationPage.on('pageerror',e=>rotationErrors.push(e.message));
  await rotationPage.route('**/__art?*',route=>route.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><rect width="1200" height="700" fill="#324c65"/></svg>',contentType:'image/svg+xml'}));
  if(mode==='npm')await rotationPage.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    return route.fulfill({json:path==='/api/auth/status'?authStatus:path==='/api/home'?buildHome(fixtures,86400000):path==='/api/shorts'?{total:0,items:[]}:path==='/api/libraries'||path==='/api/queue-sessions'?[]:path==='/api/scan/status'?{running:false}:{}});
  });
  await rotationPage.goto(base+prefix+'/settings');await rotationPage.locator('.settings-heading').waitFor();
  await rotationPage.locator('.splash-screen').waitFor({state:'hidden'});
  if(mode==='web')await rotationPage.evaluate(async items=>{const {saveStoredMedia}=await import('/src/local-library.ts');for(const item of items)await saveStoredMedia(item);},fixtures);
  await rotationPage.clock.install({time:new Date('2026-10-06T00:00:00Z')});
  await rotationPage.getByRole('link',{name:'Home',exact:true}).first().click();await rotationPage.locator('.home-feature').waitFor();
  await rotationPage.clock.fastForward(0);
  await rotationPage.mouse.move(1400,10);await rotationPage.clock.runFor(100);
  const current=()=>rotationPage.locator('.home-feature-dots button[aria-pressed="true"]').getAttribute('aria-label');
  const settleBannerVisibility=async visible=>{
    // The virtual clock does not deliver native IntersectionObserver callbacks.
    let deadline;
    try{
      await Promise.race([
        rotationPage.locator('.home-feature').evaluate((hero,visible)=>new Promise(resolve=>{
          const observer=new IntersectionObserver(([entry])=>{
            if((entry.isIntersecting&&entry.intersectionRatio>=.5)!==visible)return;
            observer.disconnect();resolve();
          },{threshold:[0,.5]});
          observer.observe(hero);
        }),visible),
        new Promise((_,reject)=>{deadline=setTimeout(()=>reject(new Error(mode+' banner visibility did not settle: '+visible)),5000);})
      ]);
    }finally{clearTimeout(deadline);}
  };
  const tick=async(visible=true)=>{await settleBannerVisibility(visible);await rotationPage.clock.fastForward(8100);await rotationPage.clock.runFor(50);};
  check(await rotationPage.locator('.home-browse,.home-feature-previews,.home-feature-navigation').count()===0,mode+' no secondary band, preview cards or counter');
  const headerBox=await rotationPage.locator('.topbar').boundingBox(),filterBox=await rotationPage.getByRole('button',{name:'Movies',exact:true}).boundingBox();
  check(filterBox.y>=headerBox.y&&filterBox.y+filterBox.height<=headerBox.y+headerBox.height,mode+' categories share the header');
  check((await rotationPage.locator('.home-feature').boundingBox()).y<=1,mode+' artwork starts behind the header without a second band');
  check(await rotationPage.locator('.home-feature-dots button span').evaluateAll(es=>es.every(e=>getComputedStyle(e).width==='7px'&&getComputedStyle(e).borderRadius==='50%')),mode+' compact round dots');
  const first=await current();await tick();check(await current()!==first,mode+' rotates after mouse navigation Home');
  await rotationPage.locator('.home-feature').hover();const hovered=await current();await tick();check(await current()===hovered,mode+' hover pauses rotation');
  await rotationPage.mouse.move(1400,10);await tick();check(await current()!==hovered,mode+' leaving hover resumes rotation');
  await rotationPage.keyboard.press('Tab');const focused=await current();await tick();check(await current()===focused,mode+' keyboard focus pauses rotation');
  await rotationPage.evaluate(()=>document.activeElement?.blur());await rotationPage.clock.runFor(50);await tick();check(await current()!==focused,mode+' keyboard blur resumes rotation');
  await rotationPage.getByRole('button',{name:'Pause banner rotation',exact:true}).click();await rotationPage.mouse.move(1400,10);
  const paused=await current();await tick();check(await current()===paused,mode+' explicit pause is respected');
  await rotationPage.getByRole('button',{name:'Resume banner rotation',exact:true}).click();await rotationPage.mouse.move(1400,10);await tick();check(await current()!==paused,mode+' explicit resume rotates');
  const dot=rotationPage.locator('.home-feature-dots button').first();await dot.click();await rotationPage.mouse.move(1400,10);
  const manual=await current();await rotationPage.clock.fastForward(7000);check(await current()===manual,mode+' dot selection receives a full reading interval');
  await rotationPage.clock.fastForward(1200);await rotationPage.clock.runFor(50);check(await current()!==manual,mode+' dot selection then returns to auto');
  const inView=await current();await rotationPage.evaluate(()=>scrollTo(0,900));await rotationPage.clock.runFor(100);await tick(false);check(await current()===inView,mode+' offscreen banner does not rotate');
  await rotationPage.evaluate(()=>scrollTo(0,0));await rotationPage.clock.runFor(100);await tick();check(await current()!==inView,mode+' returning to the banner restarts rotation');
  await rotationPage.emulateMedia({reducedMotion:'reduce'});await rotationPage.clock.runFor(100);const reduced=await current();await tick();
  check(await current()===reduced&&await rotationPage.getByRole('button',{name:'Pause banner rotation'}).count()===0,mode+' reduced motion disables automatic rotation');
  await rotationPage.locator('.home-feature-dots button[aria-pressed="false"]').first().click();check(await current()!==reduced,mode+' reduced motion retains manual dot controls');
  await rotationPage.emulateMedia({reducedMotion:'no-preference'});await rotationPage.mouse.move(1400,10);await rotationPage.clock.runFor(100);
  const hid=await current();
  await rotationPage.evaluate(()=>{window.__hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__hidden});document.dispatchEvent(new Event('visibilitychange'));});
  await tick();check(await current()===hid,mode+' hidden document does not rotate');
  await rotationPage.evaluate(()=>{window.__hidden=false;document.dispatchEvent(new Event('visibilitychange'));});await tick();check(await current()!==hid,mode+' visible document restarts without catch-up');
  await rotationPage.getByRole('button',{name:'Movies',exact:true}).click();check(await rotationPage.getByRole('link',{name:'Home',exact:true}).first().getAttribute('class')!=='active',mode+' only the chosen header category is active');
  await rotationPage.setViewportSize({width:375,height:812});await rotationPage.clock.runFor(100);
  check(await rotationPage.getByRole('navigation',{name:'Home categories'}).isVisible(),mode+' mobile categories remain accessible over the artwork');
  await rotationPage.getByRole('button',{name:'Series',exact:true}).click();check(await rotationPage.getByRole('button',{name:'Series',exact:true}).getAttribute('aria-pressed')==='true',mode+' mobile filter stays functional');
  await rotationPage.getByRole('link',{name:'Home',exact:true}).first().click();check(await rotationPage.getByRole('button',{name:'For you',exact:true}).getAttribute('aria-pressed')==='true',mode+' mobile Home resets category');
  check(rotationErrors.length===0,mode+' rotation has no browser exceptions '+rotationErrors.join('|'));
  await rotationContext.close();console.log('PASS Home',mode,checks);
 }
 console.log(JSON.stringify({checks,result:'passed',screenshots}));
}finally{await browser.close();}
