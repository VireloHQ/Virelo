// The shared playlist fixture has four landscape videos but only three in this saved order.
export async function auditPlaylistShorts(page, mode, id, title, label, check) {
  const actions = page.locator('.playlist-playback-actions');
  check(await actions.locator('button').evaluateAll(buttons => {
    const rects = buttons.map(button => button.getBoundingClientRect());
    return rects.length === 3 && rects.every(rect =>
      rect.left >= 0 && rect.right <= innerWidth + 1 && rect.height >= 44 && Math.abs(rect.top - rects[0].top) < 1);
  }), label + ' playlist playback modes fit together in one row');

  const setPosition = () => page.evaluate(async mode => {
    if (mode === 'web') return (await import('/src/api.ts')).api.progress(2,32,120);
    const response=await fetch('/api/media/2/progress',{method:'POST',
      headers:{'content-type':'application/json','x-virelo-request':'1'},body:JSON.stringify({position:32,duration:120})});
    if(!response.ok)throw new Error(await response.text());
  },mode);
  await setPosition();
  await actions.getByRole('button', {name:'Play as Shorts'}).click();
  const active = page.locator('.short-slot[data-active] .short-player video');
  const waitForClip = (title, position) => page.waitForFunction(({title,position}) => {
    const player = document.querySelector('.short-slot[data-active] .short-player video');
    return player && !player.paused && player.currentTime > 0 &&
      document.querySelector('.short-info h2')?.textContent === title &&
      document.querySelector('.short-playlist-link small')?.textContent === position;
  }, {title,position});
  await waitForClip('Clip 2', '1 / 3');
  check(await active.evaluate(video=>video.currentTime<5), label + ' Shorts ignores a saved position by default');
  const url = new URL(page.url());
  check(url.pathname.endsWith('/shorts') && url.searchParams.get('playlistId') === String(id),
    label + ' playlist Shorts open the first saved clip even with landscape discovery off');
  const next = page.getByRole('button', {name:'Next short', exact:true});
  await next.click();
  await waitForClip('Clip 1', '2 / 3');
  await page.locator('.shorts-scroller').evaluate(el => el.scrollBy({top:el.clientHeight,behavior:'instant'}));
  await waitForClip('Clip 3', '3 / 3');
  check(await next.isDisabled(), label + ' saved order ends without mixing in unrelated Shorts');
  const link = page.locator('.short-playlist-link');
  check(await link.locator('span').textContent() === title, label + ' playlist name stays visible with current position');
  await link.click();
  await page.locator('.playlist-editor').waitFor();
  check(new URL(page.url()).pathname.endsWith('/playlists/' + id), label + ' the feed links back to its playlist');
  await page.getByRole('button',{name:'Expand player',exact:true}).press('Enter');
  await waitForClip('Clip 3', '3 / 3');
  check(new URL(page.url()).searchParams.get('playlistId') === String(id),
    label + ' restoring the miniplayer preserves the playlist and active clip');
  if (label.endsWith('desktop')) {
    const shortsSettings=mode==='web'?'/app/settings?section=shorts':'/settings#shorts';
    const openSettings=async()=>{
      await page.goto(url.origin+shortsSettings);
      await page.getByRole('switch',{name:'Resume videos in Shorts',exact:true}).waitFor();
    };
    const toggle=page.getByRole('switch',{name:'Resume videos in Shorts',exact:true});
    const save=async()=>{if(mode==='npm')await page.getByRole('button',{name:'Save settings',exact:true}).click();};
    await openSettings();
    check(!await toggle.isChecked(),label+' Shorts resume is off in Settings');
    await toggle.press('Space');await save();
    await page.waitForFunction(async mode=>{
      const settings=mode==='web'?await (await import('/src/api.ts')).api.settings():await (await fetch('/api/settings')).json();
      return settings.shortsResumePosition===true;
    },mode);
    await openSettings();
    check(await toggle.isChecked(),label+' Shorts resume preference survives reload');
    await setPosition();
    await page.goto(url.href);
    await waitForClip('Clip 2','1 / 3');
    check(await active.evaluate(video=>video.currentTime>=32 && video.currentTime<35),label+' Shorts can resume from the saved position');
    await openSettings();
    await toggle.press('Space');await save();
    await page.waitForFunction(async mode=>{
      const settings=mode==='web'?await (await import('/src/api.ts')).api.settings():await (await fetch('/api/settings')).json();
      return settings.shortsResumePosition===false;
    },mode);
    await page.goto(url.origin+(mode==='web'?'/app/settings?section=about':'/settings#about'));
    const support=page.getByRole('link',{name:'Support Virelo',exact:true});
    check(await support.getAttribute('href')==='https://buymeacoffee.com/riyoway',label+' About links to the same verified support page');
    check(await support.getByText('Your support helps cover hosting and ongoing maintenance.',{exact:true}).isVisible(),
      label+' About explains what development support helps pay for');
  }
}
