// Runs against the real edition adapters using the playlist audit's isolated libraries.
export async function auditQueueResume(page, mode, base, prefix, playlistId, label, check) {
  const stored = async (key, selectedId) => page.waitForFunction(async ({ mode, key, selectedId }) => {
    const api = mode === 'web' ? (await import('/src/api.ts')).api : null;
    const rows = api ? await api.queueSessions() : await (await fetch('/api/queue-sessions')).json();
    return rows.some(row => (key ? row.key === key : row.key.startsWith('queue-')) && row.item.id === selectedId);
  }, { mode, key, selectedId });
  const ids = () => page.locator('.playback-queue-tile').evaluateAll(rows => rows.map(row => Number(row.dataset.queueId)));
  const selected = id => page.locator('[data-queue-id="' + id + '"] .playback-queue-item[aria-current="true"]').waitFor();
  const play = async id => { await page.locator('[data-queue-id="' + id + '"] .playback-queue-item').click(); await selected(id); };
  const roundTrip = async (key, current, order) => {
    await stored(key, current);
    await page.getByRole('link', { name: 'Home', exact: true }).first().click();
    const row = page.getByRole('region', { name: 'Continue watching titles', exact: true });
    const link = row.locator('.media-card-link[href*="resumeSession=' + key + '"]');
    await link.waitFor();
    check(await link.textContent().then(text => /Queue|Playlist/.test(text)), label + ' Continue watching distinguishes queue and playlist resumes');
    await link.click(); await selected(current);
    check(JSON.stringify(await ids()) === JSON.stringify(order), label + ' Continue watching restores the saved queue order and selection');
    await page.reload(); await selected(current);
    check(JSON.stringify(await ids()) === JSON.stringify(order), label + ' queue context survives a full page reload');
  };

  await page.goto(base + prefix + '/watch/1?queue=true');
  await play(3);
  await page.getByRole('button', { name: 'Options for Clip 4', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Remove from queue', exact: true }).click();
  await page.locator('.playback-queue').getByRole('button', { name: 'Shuffle queue', exact: true }).click();
  await stored(null, 3);
  const key = await page.evaluate(async mode => {
    const rows = mode === 'web' ? await (await import('/src/api.ts')).api.queueSessions() : await (await fetch('/api/queue-sessions')).json();
    return rows.find(row => row.key.startsWith('queue-') && row.item.id === 3).key;
  }, mode);
  const order = await ids();
  await roundTrip(key, 3, order);
  await play(order[1]);
  await roundTrip(key, order[1], order);
  check(await page.locator('.playback-queue').getByRole('button', { name: 'Shuffle queue', exact: true }).getAttribute('aria-pressed') === 'true', label + ' restores shuffle without reintroducing removed videos');
  await play(order.at(-1));
  await page.locator('.player video').evaluate(video => video.dispatchEvent(new Event('ended')));
  await page.waitForFunction(async ({ mode, key }) => {
    const rows = mode === 'web' ? await (await import('/src/api.ts')).api.queueSessions() : await (await fetch('/api/queue-sessions')).json();
    return !rows.some(row => row.key === key);
  }, { mode, key });
  check(true, label + ' finishing the final video removes the completed queue resume');

  await page.goto(base + prefix + '/watch/2?playlistId=' + playlistId);
  await play(1);
  await roundTrip('playlist-' + playlistId, 1, [2, 1, 3]);
  check(await page.locator('.playback-queue h2 a').getAttribute('href') === prefix + '/playlists/' + playlistId, label + ' resumed playlists retain their named playlist link');
  await play(2);
  await roundTrip('playlist-' + playlistId, 2, [2, 1, 3]);
}

// The saved session remains resumable even though every clip begins at zero during Play all.
export async function auditPlaylistPlayAll(page, mode, base, prefix, playlistId, label, check) {
  const updateSettings = data => page.evaluate(async ({mode,data}) => {
    if(mode==='web') {
      const {api}=await import('/src/api.ts');
      return data ? api.saveSettings(data) : api.settings();
    }
    const response=await fetch('/api/settings',data ? {method:'POST',
      headers:{'content-type':'application/json','x-virelo-request':'1'},body:JSON.stringify(data)} : undefined);
    if(!response.ok)throw new Error(await response.text());
    return response.json();
  },{mode,data});
  const previous=await updateSettings();
  try {
    await updateSettings({queueBehavior:'auto',queueResumePosition:true});
    await page.evaluate(async mode=>{
      for(const [id,position] of [[2,32],[1,41],[3,58]]) {
        if(mode==='web')await (await import('/src/api.ts')).api.progress(id,position,120);
        else {
          const response=await fetch('/api/media/'+id+'/progress',{method:'POST',
            headers:{'content-type':'application/json','x-virelo-request':'1'},body:JSON.stringify({position,duration:120})});
          if(!response.ok)throw new Error(await response.text());
        }
      }
    },mode);
    // The initial playlist query may have been cached before the fixture positions were written.
    await page.reload();
    const position=async (clip,previousSrc)=>{
      const handle=await page.waitForFunction(({clip,previousSrc})=>{
        const video=document.querySelector('.watch-view .player video');
        return document.querySelector('.watch-copy h1')?.textContent===clip&&video&&video.currentSrc!==previousSrc&&!video.paused&&video.currentTime>.1
          ? video.currentTime : false;
      },{clip,previousSrc});
      return handle.jsonValue();
    };
    const player=page.locator('.watch-view .player video');
    await page.getByRole('button',{name:'Play all',exact:true}).click();
    for(const [index,clip] of ['Clip 2','Clip 1','Clip 3'].entries()){
      const previousSrc=index>0?await player.evaluate(video=>{
        const src=video.currentSrc;
        video.dispatchEvent(new Event('ended'));
        return src;
      }):undefined;
      const start=await position(clip,previousSrc);
      check(start<5,label+' Play all starts '+clip+' from the beginning (position: '+start+')');
    }
    check(new URL(page.url()).searchParams.get('playlistId')===String(playlistId),label+' Play all opens this playlist rather than the full library');
    // Let Chromium complete the seek and flush the pause before document navigation.
    await player.evaluate(async video=>{
      await new Promise(resolve=>{
        video.addEventListener('seeked',resolve,{once:true});
        video.currentTime=37;
      });
      if(!video.paused) await new Promise(resolve=>{
        video.addEventListener('pause',resolve,{once:true});
        video.pause();
      });
    });
    await page.waitForFunction(async ({mode,playlistId})=>{
      const api=mode==='web'?(await import('/src/api.ts')).api:null;
      const key='playlist-'+playlistId;
      const session=api?await api.queueSession(key):await(await fetch('/api/queue-sessions/'+key)).json();
      const saved=session.items?.find(item=>item.id===3)?.progress_position;
      return session.state?.selectedId===3&&saved>=36&&saved<50;
    },{mode,playlistId});
    await page.goto(base+prefix+'/');
    const link=page.getByRole('region',{name:'Continue watching titles',exact:true})
      .locator('.media-card-link[href*="resumeSession=playlist-'+playlistId+'"]');
    await link.click();
    const resumed=await position('Clip 3');
    check(resumed>=36&&resumed<50,label+' Continue Watching resumes progress made during Play all (position: '+resumed+')');
  } finally {
    await updateSettings({queueBehavior:previous.queueBehavior,queueResumePosition:previous.queueResumePosition});
  }
}
