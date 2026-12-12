// The shared playlist fixture has four landscape videos but only three in this saved order.
export async function auditPlaylistShorts(page, id, title, label, check) {
  const actions = page.locator('.playlist-playback-actions');
  check(await actions.locator('button').evaluateAll(buttons => {
    const rects = buttons.map(button => button.getBoundingClientRect());
    return rects.length === 3 && rects.every(rect =>
      rect.left >= 0 && rect.right <= innerWidth + 1 && rect.height >= 44 && Math.abs(rect.top - rects[0].top) < 1);
  }), label + ' playlist playback modes fit together in one row');

  await actions.getByRole('button', {name:'Play as Shorts'}).click();
  const waitForClip = (title, position) => page.waitForFunction(({title,position}) => {
    const player = document.querySelector('.short-slot[data-active] .short-player video');
    return player && !player.paused && player.currentTime > 0 &&
      document.querySelector('.short-info h2')?.textContent === title &&
      document.querySelector('.short-playlist-link small')?.textContent === position;
  }, {title,position});
  await waitForClip('Clip 2', '1 / 3');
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
}
