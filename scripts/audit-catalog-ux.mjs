// Exercise the real Web catalog and the built npm server with disposable profiles.
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {createVireloServer} from '../apps/server/dist/server.js';

const root=await mkdtemp(join(tmpdir(),'virelo-catalog-'));
const fixture=Array.from({length:205},(_,i)=>{
  const title=['Alpha','Bravo','Charlie'][i]??'Test '+String(i+1).padStart(3,'0');
  const path='Trips/'+title+'.mp4';
  return {id:i+1,library_id:1,title,sort_title:title.toLowerCase(),filename:title+'.mp4',path,folder:'Trips',
    source_path:path,kind:'video',duration:40+i,mtime:[200,300,100][i]??i,size:1024,width:320,height:180,
    added_at:i+1,updated_at:i+1,container:'mp4',liked:0};
});
let server,web,browser;
try {
  process.env.VIRELO_LOG_LEVEL='silent';
  server=await createVireloServer({dataDir:root,mediaPaths:[],host:'127.0.0.1',port:0});
  server.db.updateSettings({libraryWatchEnabled:false,externalMetadataEnabled:false});
  const videos=join(root,'Test');
  await mkdir(videos);
  const lib=server.db.addLibrary(videos,'Test');
  const insert=server.db.db.prepare('INSERT INTO media(id,library_id,path,filename,title,sort_title,folder,kind,size,mtime,added_at,updated_at,width,height,duration) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for(const x of fixture)insert.run(x.id,lib.id,join(videos,x.path),x.filename,x.title,x.sort_title,x.folder,x.kind,x.size,x.mtime,x.added_at,x.updated_at,x.width,x.height,x.duration);
  await server.app.listen({host:'127.0.0.1',port:0});
  const npm='http://127.0.0.1:'+server.app.server.address().port;
  web=spawn(process.execPath,[fileURLToPath(new URL('bin/vite.js',import.meta.resolve('vite/package.json'))),'--host','127.0.0.1','--port','0'],
    {cwd:fileURLToPath(new URL('../apps/web/',import.meta.url)),windowsHide:true,stdio:['ignore','pipe','inherit']});
  const webUrl=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Vite startup')),30000);
    web.stdout.on('data',chunk=>{
      const url=chunk.toString().replace(/\x1b\[[0-9;]*m/g,'').match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if(url){clearTimeout(timer);resolve(url);}
    });
  });
  browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM});
  for(const [edition,base,prefix] of [['npm',npm,''],['Web',webUrl,'/app']]){
    const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
    await page.goto(base+prefix+'/library');
    const results=await page.evaluate(async({edition,fixture})=>{
      let media,setLike,home;
      if(edition==='npm'){
        const json=async(path,body)=>{
          const res=await fetch('/api/'+path,body?{method:'POST',headers:{'content-type':'application/json','x-virelo-request':'1'},body:JSON.stringify(body)}:{});
          if(!res.ok)throw Error(path+' '+res.status);
          return res.json();
        };
        await json('auth/setup',{username:'owner',password:crypto.randomUUID()});
        media=q=>json('media?'+new URLSearchParams(q));
        setLike=(id,liked)=>json('media/'+id+'/like',{liked});
        home=()=>json('home');
      }else{
        const lib=await import('/src/local-library.ts');
        const db=await lib.openDatabase();
        const tx=db.transaction(['libraries','media'],'readwrite');
        tx.objectStore('libraries').put({id:1,label:'Test',path:'Test',created_at:1,persistent:false});
        for(const row of fixture)tx.objectStore('media').put(row);
        await new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=rej;});
        db.close();
        ({media,setLike,home}=(await import('/src/api.ts')).api);
      }
      const ids=async params=>(await media({liked:1,...params})).map(item=>item.id);
      for(const id of [3,2,1]){
        await setLike(id,true);
        await new Promise(resolve=>setTimeout(resolve,12));
      }
      const newest=await ids({sort:'newest'}),oldest=await ids({sort:'oldest'});
      await setLike(3,false);await setLike(3,true);
      const readded=await ids({sort:'newest'});
      const folder=await ids({search:'Trips'}),percent=await ids({search:'%'}),underscore=await ids({search:'_'});
      for(let id=4;id<=25;id++)await setLike(id,true);
      await setLike(1,false);await new Promise(resolve=>setTimeout(resolve,12));await setLike(1,true);
      return {newest,oldest,readded,folder,percent,underscore,first:(await home()).favorites[0].id};
    },{edition,fixture});
    assert.deepEqual(results,{newest:[1,2,3],oldest:[3,2,1],readded:[3,1,2],folder:[1,2,3],percent:[],underscore:[],first:1});
    console.log('PASS',edition,'favorite timestamps, re-add, Home, folder and literal search');
    await page.goto(base+prefix+'/favorites');
    const sort=page.locator('.favorites-view .picker-trigger');
    await sort.click();
    await page.getByRole('option',{name:'Oldest',exact:true}).click();
    await page.locator('.favorites-view .media-card-link').first().click();
    await page.waitForURL('**/title/*');
    await page.goBack();
    assert.equal((await sort.innerText()).trim(),'Oldest');
    await page.locator('.header-search-toggle').click();
    await page.getByLabel('Search favorites',{exact:true}).fill('Alpha');
    await page.waitForFunction(()=>document.querySelectorAll('.favorites-view .media-card').length===1);
    await page.getByRole('link',{name:'Library',exact:true}).last().click();
    await page.locator('.library-view').waitFor();
    assert.equal(await page.locator('.header-search-input').inputValue(),'');
    await page.locator('.header-search-toggle').click();
    await page.getByLabel('Search library',{exact:true}).fill('Test');
    await page.waitForFunction(()=>document.querySelectorAll('.library-view .media-card').length===200);
    assert.equal(await page.locator('.library-view .content-heading p').innerText(),'202 items');
    await page.locator('.library-view .picker-trigger').click();
    await page.getByRole('option',{name:'Random',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.library-view .picker-value')?.textContent==='Random' && document.querySelectorAll('.library-view .media-card').length===200);
    await page.getByRole('button',{name:'Load more',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.library-view .media-card').length===202);
    const grid=await page.locator('.library-view .media-card-link strong').allTextContents();
    await page.locator('.library-view .play-all-btn').click();
    await page.waitForFunction(()=>document.querySelectorAll('.playback-queue-copy strong').length===202);
    assert.deepEqual(await page.locator('.playback-queue-copy strong').allTextContents(),grid);
    console.log('PASS',edition,'Back, scoped search, total count and 202-item random playback order');
    await page.close();
  }
}finally{
  await browser?.close();web?.kill();await server?.app.close();await rm(root,{recursive:true,force:true});
}
