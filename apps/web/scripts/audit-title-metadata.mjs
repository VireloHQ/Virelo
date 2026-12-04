import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { auditLibrarySettingsRow } from '../../../scripts/audit-library-settings-row.mjs';

const clip = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
  '-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=160x90:r=10:d=0.5',
  '-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'
], {windowsHide:true});
const cover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4nUAAAAASUVORK5CYII=','base64');
const snapshots = process.env.VIRELO_LIBRARY_UI_SNAPSHOTS ? await mkdtemp(join(tmpdir(),'virelo-web-library-ui-')) : null;
const vite=spawn(process.execPath,[fileURLToPath(new URL('bin/vite.js',import.meta.resolve('vite/package.json'))),'--host','127.0.0.1','--port','0'],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),windowsHide:true,stdio:['ignore','pipe','pipe']
});
let browser;
try {
  const base=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Vite did not start')),15000);
    vite.once('error',reject);
    vite.stdout.on('data',chunk=>{
      const url=String(chunk).replace(/\x1b\[[0-9;]*m/g,'').match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url) { clearTimeout(timer); resolve(url); }
    });
    vite.stderr.on('data',chunk=>process.stderr.write(chunk));
  });
  browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM});
  for (const [locale,width,copy] of [
    ['en-US',1440,['Online metadata for Public collection','Online metadata for Private collection','Enable online metadata?','Cancel','Enable for this library','Scan now']],
    ['ja-JP',320,['Public collectionのオンラインメタデータ','Private collectionのオンラインメタデータ','オンラインメタデータを取得しますか？','キャンセル','このライブラリで有効にする','今すぐスキャン']],
  ]) {
    const context=await browser.newContext({locale,viewport:{width,height:800}});
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    const requests=[], errors=[];
    let keyMissing = false;
    let completedSearches = 0, rateLimited = false;
    let releaseLate;
    const late = new Promise(resolve=>releaseLate=resolve);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/__metadata-fixture.mp4',route=>route.fulfill({contentType:'video/mp4',body:clip}));
    await page.route('**/api/metadata/*',async route=>{
      const data=route.request().postDataJSON();
      requests.push(data);
      if (keyMissing) { await route.fulfill({status:503,json:{error:'not-configured'}}); return; }
      if (!data.query) { await route.fulfill({contentType:'image/png',body:cover}); return; }
      if (completedSearches===1&&!rateLimited) {
        rateLimited = true;
        await route.fulfill({status:429,headers:{'Retry-After':'4'},json:{error:'rate-limited'}});
        return;
      }
      if (data.query==='Late Match') await late;
      const options = data.query==='Public Example'
        ? [{id:91,kind:'movie',title:'Localized Example',originalTitle:'Public Example',year:2024,overview:'Public plot summary',posterPath:'/cover.png'}]
        : data.query==='Public Series'
          ? [{id:92,kind:'tv',title:'Public Series',year:2023,overview:'Series summary',posterPath:null}]
          : data.query==='Late Match'
            ? [{id:93,kind:'movie',title:'Late Match',year:2024,overview:'Must not be saved',posterPath:null}]
            : [];
      completedSearches++;
      await route.fulfill({json:{results:options}}).catch(error=>{if(data.query!=='Late Match')throw error;});
    });
    await page.goto(base+'/app/settings?section=libraries');
    const original=await page.evaluate(async()=>{
      const app = await import('/src/local-library.ts');
      const root = await navigator.storage.getDirectory();
      const clips = await (await fetch('/__metadata-fixture.mp4')).blob();
      const create = async (dir,name) => {
        const handle = await dir.getFileHandle(name,{create:true}), writer = await handle.createWritable();
        await writer.write(clips);
        await writer.close();
      };
      for (const [label,names] of [
        ['Public collection',['Public.Example.2024.1080p.mp4','Public.Series.S01E01.mp4','Public.Series.S01E02.mp4']],
        ['Private collection',['Never Send This.mp4']]
      ]) {
        const folder = await root.getDirectoryHandle(label,{create:true});
        for (const name of names) await create(folder,name);
        window.showDirectoryPicker = async()=>folder;
        await app.addLocalLibrary();
      }
      const item = (await app.listStoredMedia()).find(row=>row.filename.startsWith('Public.Example'));
      await app.updateStoredMedia(item.id,row=>{row.liked=1;row.progress_position=0.2;});
      return {id:item.id,filename:item.filename,title:item.title};
    });
    await page.reload();
    const setting=page.getByRole('switch',{name:copy[0],exact:true});
    const privateSetting=page.getByRole('switch',{name:copy[1],exact:true});
    const dialog=page.getByRole('dialog',{name:copy[2],exact:true});
    await setting.waitFor();
    const row = page.locator('.library-settings-item').filter({has:setting});
    await auditLibrarySettingsRow(row,width<500);
    assert.equal(await setting.isChecked(),false);
    assert.equal(await privateSetting.isChecked(),false);
    const settingControl = page.locator('.library-metadata-switch').filter({has:setting}).locator('.switch__content');
    await settingControl.click();
    await dialog.waitFor();
    const panel=await dialog.boundingBox();assert.ok(panel && panel.x>=0 && panel.x+panel.width<=width);
    assert.match(await dialog.innerText(),/Public collection/);
    assert.doesNotMatch(await dialog.innerText(),/Private collection/);
    assert.equal(requests.length,0,'adding folders and opening the notice do not send anything');
    await dialog.getByRole('button',{name:copy[3],exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await setting.isChecked(),false);
    assert.equal(requests.length,0);
    await setting.focus();
    await page.keyboard.press('Space');
    await dialog.getByRole('button',{name:copy[4],exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await setting.isChecked(),true);
    const waiting = row.locator('.library-metadata-progress[data-phase="rate-limited"]');
    await waiting.waitFor();
    const progress = waiting.getByRole('progressbar');
    assert.equal(await progress.getAttribute('aria-valuenow'),'1','waiting retains the title already checked');
    assert.equal(await progress.getAttribute('aria-valuemax'),'2','two series episodes count as a single title');
    const countdown = waiting.locator('.library-metadata-progress-note');
    assert.match(await countdown.innerText(),locale==='ja-JP'?/約[1-4]秒後に自動再開/:/Resumes in about [1-4] s/);
    const earlierCountdown = await countdown.innerText();
    await page.waitForFunction(text=>document.querySelector('[data-phase="rate-limited"] .library-metadata-progress-note')?.textContent!==text,earlierCountdown);
    assert.equal(await progress.getAttribute('aria-valuenow'),'1','waiting never increments the bar');
    if (snapshots) {
      await row.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));
      await row.screenshot({path:join(snapshots,`web-library-progress-${width}.png`)});
    }
    await waiting.waitFor({state:'hidden'});
    const complete = row.locator('.library-metadata-progress[data-phase="complete"]');
    await complete.waitFor();
    assert.equal(await complete.getByRole('progressbar').getAttribute('aria-valuenow'),'2');
    assert.match(await complete.innerText(),locale==='ja-JP'?/一致した作品: 2件/:/Matches found: 2/);
    await page.evaluate(async()=>{
      const {listCatalogMedia}=await import('/src/local-library.ts');
      const deadline = Date.now()+8000;
      for (;;) {
        const items = await listCatalogMedia();
        if (items.some(item=>item.title==='Localized Example') && items.filter(item=>item.overview==='Series summary').length===2) return;
        if (Date.now()>=deadline) throw new Error('The matched movie and series have not reached the catalog.');
        await new Promise(resolve=>setTimeout(resolve,50));
      }
    });
    const language=locale.slice(0,2);
    const searches = requests.filter(request=>request.query);
    assert.equal(searches.length,3,'one throttled request was retried');
    assert.deepEqual([...new Map(searches.map(request=>[request.query,request])).values()].sort((a,b)=>a.query.localeCompare(b.query)),
      [{query:'Public Example',locale:language},{query:'Public Series',locale:language}]);
    assert.deepEqual(requests.filter(request=>request.path),[{path:'/cover.png'}]);
    await page.goto(base+'/app/library');
    await page.locator('.media-card').getByText('Localized Example',{exact:true}).waitFor();
    await page.goto(base+'/app/title/'+original.id);
    await page.getByRole('heading',{name:'Localized Example',exact:true}).waitFor();
    const removeTitleLabel=locale==='ja-JP'?'保存した作品情報を消去':'Remove saved title information';
    assert.equal(await page.getByRole('button',{name:removeTitleLabel,exact:true}).count(),0,'metadata is managed in settings, not from the title detail');
    const poster=page.locator('.detail-poster img');
    await poster.evaluate(element=>element.decode());
    assert.match(await poster.getAttribute('src'),/^blob:/,'the saved poster is a local blob');
    await page.reload();
    await page.getByRole('heading',{name:'Localized Example',exact:true}).waitFor();
    assert.equal(requests.length,4,'local artwork and reload do not call the provider');
    await page.goto(base+'/app/settings?section=libraries');
    await page.evaluate(async()=>{
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('Public collection');
      const handle = await folder.getFileHandle('Late Match.mp4',{create:true});
      const writer = await handle.createWritable();
      await writer.write(await (await fetch('/__metadata-fixture.mp4')).blob());
      await writer.close();
    });
    const lateRequest = page.waitForRequest(req=>req.url().endsWith('/search')&&req.postDataJSON()?.query==='Late Match');
    const scan = page.getByRole('button',{name:copy[5],exact:true});
    await scan.click();
    await lateRequest;
    // The scan button reflects IndexedDB indexing on a 400ms status poll; the provider is still held.
    await scan.and(page.locator(':not(:disabled)')).waitFor({timeout:5000});
    await settingControl.click();
    await setting.and(page.locator(':not(:checked)')).waitFor();
    await row.getByRole('progressbar').waitFor({state:'detached'});
    releaseLate();
    await page.goto(base+'/app/title/'+original.id);
    await page.getByRole('heading',{name:original.title,exact:true}).waitFor();
    const local=await page.evaluate(async id=>{
      const app=await import('/src/local-library.ts');
      const media=await app.getStoredMedia(id);
      const remaining=(await app.listCatalogMedia()).filter(row=>row.external_id?.startsWith('tmdb:')).length;
      const db=await app.openDatabase(), tx=db.transaction('titleMetadata'), request=tx.objectStore('titleMetadata').count();
      const cache=await new Promise(resolve=>request.onsuccess=()=>resolve(request.result));
      db.close();
      return {filename:media.filename,liked:media.liked,progress:media.progress_position,remaining,cache};
    },original.id);
    assert.deepEqual(local,{filename:original.filename,liked:1,progress:0.2,remaining:0,cache:0});
    assert.equal(requests.length,5,'only uncached titles from the allowed library were queried');
    keyMissing = true;
    await page.goto(base+'/app/settings?section=libraries');
    await settingControl.click();
    await dialog.getByRole('button',{name:copy[4],exact:true}).click();
    const unavailableCopy = locale==='ja-JP' ? 'このサイトではオンラインメタデータが設定されていません。' : 'Online metadata is not set up on this site.';
    await row.getByRole('status').filter({hasText:unavailableCopy}).waitFor();
    assert.ok(!/try scanning again|あとでもう一度スキャン/.test(await row.innerText()));
    if(locale==='en-US'){
      const markedId=await page.evaluate(async()=>{
        const app=await import('/src/local-library.ts');
        const late=(await app.listStoredMedia()).find(item=>item.title==='Late Match');
        await app.clearLocalMetadata(late.id);
        return late.id;
      });
      await page.goto(base+'/app/settings?section=metadata');
      await page.getByRole('button',{name:'Clear all metadata',exact:true}).click();
      const clear=page.getByRole('alertdialog',{name:'Clear all metadata?',exact:true});
      assert.ok(await clear.getByText('Libraries with online metadata enabled can match these videos again on a later scan.').isVisible());
      await clear.getByRole('button',{name:'Clear metadata',exact:true}).click();
      await clear.waitFor({state:'hidden'});
      const state=await page.evaluate(async({id,markedId})=>{
        const app=await import('/src/local-library.ts');
        const item=await app.getStoredMedia(id);
        const marked=await app.getStoredMedia(markedId);
        const candidates=(await app.libraryMetadataGroups(item.library_id)).flatMap(group=>group.videos.map(video=>video.id));
        return {candidate:candidates.includes(id),blocked:marked.metadata_blocked,excluded:!candidates.includes(markedId),liked:item.liked};
      },{id:original.id,markedId});
      assert.deepEqual(state,{candidate:true,blocked:1,excluded:true,liked:1},'bulk clear does not add exclusions or undo existing per-video choices');
      await page.goto(base+'/app/settings?section=libraries');
    }
    await auditLibrarySettingsRow(row,width<500);
    if (snapshots) {
      await row.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));
      await row.screenshot({path:join(snapshots,`web-library-${width}.png`)});
    }
    const privateRow=page.locator('.library-settings-item').filter({has:privateSetting});
    const removePrivate=privateRow.locator('.library-settings-item-actions').getByRole('button');
    await removePrivate.click();
    const removeDialog=page.getByRole('alertdialog');
    await removeDialog.getByText(locale==='ja-JP'
      ? 'このフォルダーの視聴履歴とお気に入りは、このブラウザーから消去されます。'
      : 'Watch progress and favorites for this folder will be cleared in this browser.',{exact:true}).waitFor();
    await removeDialog.getByRole('button',{name:copy[3],exact:true}).click();
    await removeDialog.waitFor({state:'hidden'});
    await removePrivate.and(page.locator(':focus')).waitFor();
    assert.equal(await privateRow.count(),1,'cancel does not remove the library');
    await removePrivate.click();
    await removeDialog.getByRole('button',{name:locale==='ja-JP'?'Vireloから外す':'Remove from Virelo',exact:true}).click();
    await privateRow.waitFor({state:'detached'});
    await page.locator('#settings-title-libraries:focus').waitFor();
    const originalBytes=await page.evaluate(async()=>{
      const storage=await navigator.storage.getDirectory();
      const folder=await storage.getDirectoryHandle('Private collection');
      return (await (await folder.getFileHandle('Never Send This.mp4')).getFile()).size;
    });
    assert.equal(originalBytes,clip.length,'removing a folder leaves its source video intact');
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('TMDB browser audit passed at desktop and 320px: scoped consent, scan, deduplication, retry countdown, completion, catalog, offline persistence and cancellation.');
  if (snapshots) console.log('Library screenshots:',snapshots);
} finally {
  await browser?.close();
  vite.kill();
}
