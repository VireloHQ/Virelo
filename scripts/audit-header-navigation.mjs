import assert from 'node:assert/strict';

export async function auditHeaderNavigation(page) {
  const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});
  const more=nav.getByRole('button',{name:'More',exact:true});
  const panel=page.getByRole('dialog',{name:'More',exact:true});
  for(const [role,name] of [['link','Home'],['button','Movies'],['button','Series'],['link','Library'],['link','Shorts'],['link','Live TV']]){
    const item=nav.getByRole(role,{name,exact:true});
    await item.waitFor();
    assert.equal(await item.locator('.header-nav-icon').isVisible(),false,name+' is text-only in the header');
  }
  assert.equal(await nav.getByRole('link',{name:'Favorites',exact:true}).count(),0);
  const viewport=page.viewportSize();
  for(const width of [1040,920]){
    await page.setViewportSize({width,height:viewport.height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.ok(await nav.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'All header entries fit at '+width+'px');
    const trigger=await more.boundingBox(),actions=await page.locator('.topbar-actions').boundingBox();
    assert.ok(trigger&&actions&&trigger.x+trigger.width<=actions.x,'Header actions do not cover More at '+width+'px');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No page overflow at '+width+'px');
  }
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const search=page.getByRole('textbox',{name:'Search library',exact:true});
  await search.and(page.locator(':focus')).waitFor();
  const navBox=await nav.boundingBox(),searchBox=await page.locator('.header-search-motion').boundingBox();
  assert.ok(navBox&&searchBox&&navBox.x+navBox.width<=searchBox.x+1,'Compact search does not overlap the header links');
  await search.press('Escape');
  await page.getByRole('button',{name:'Search',exact:true}).and(page.locator(':focus')).waitFor();

  await more.focus();
  await page.keyboard.press('Enter');
  await panel.getByRole('link',{name:'Favorites',exact:true}).waitFor();
  assert.equal(await panel.getByRole('link',{name:'Playlists',exact:true}).locator('svg[aria-hidden="true"]').isVisible(),false);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  await more.and(page.locator(':focus')).waitFor();

  await more.click();
  await panel.and(page.locator(':focus-within')).waitFor();
  await more.locator('svg').click();
  await more.and(page.locator('[aria-expanded="false"]')).waitFor({timeout:3000});
  await panel.waitFor({state:'hidden'});

  await more.click();
  await panel.waitFor();
  await page.locator('.topbar-inner').click({position:{x:6,y:20}});
  await panel.waitFor({state:'hidden'});

  await more.press('Space');
  await panel.waitFor();
  await more.focus();
  await more.press('Escape');
  await panel.waitFor({state:'hidden'});

  await more.click();
  await panel.waitFor();
  await page.setViewportSize({width:390,height:844});
  await panel.waitFor({state:'hidden'});
  await page.locator('.mobile-nav').getByRole('link',{name:'Favorites',exact:true}).waitFor();
  await page.setViewportSize(viewport);
  await more.waitFor();
  assert.equal(await more.getAttribute('aria-expanded'),'false');

  const original = page.url();
  const settings=page.locator('.topbar').getByRole('button',{name:'Settings',exact:true});
  await settings.click();
  await page.locator('#settings-nav-appearance').click();
  const customize=page.getByRole('button',{name:'Customize',exact:true});
  await customize.click();
  const items=page.getByRole('list',{name:'Header items',exact:true});
  const row=id=>items.locator('[data-header-item="'+id+'"]');
  const show=name=>items.getByRole('switch',{name:'Show '+name,exact:true});
  const inMenu=name=>items.getByRole('checkbox',{name:'Put '+name+' in the menu',exact:true});
  assert.equal(await row('movies').locator('.header-nav-icon').count(),0);
  const checkBox=await row('movies').locator('.checkbox__control').boundingBox();
  assert.ok(checkBox&&checkBox.width>=16&&checkBox.height>=16,'Menu checkbox has a visible control');
  await row('movies').locator('.checkbox__content').click();
  assert.equal(await inMenu('Movies').isChecked(),true);
  await show('Movies').press('Space');
  assert.equal(await inMenu('Movies').isDisabled(),true);
  const disabledBox=await row('movies').locator('.checkbox__content').boundingBox();
  assert.ok(disabledBox);
  await page.mouse.click(disabledBox.x+disabledBox.width/2,disabledBox.y+disabledBox.height/2);
  assert.equal(await inMenu('Movies').isChecked(),true,'Hiding retains Menu without allowing edits');
  await show('Movies').press('Space');
  assert.equal(await inMenu('Movies').isDisabled(),false);
  assert.equal(await inMenu('Movies').isChecked(),true);
  await show('Shorts').press('Space');
  assert.equal(await inMenu('Shorts').isDisabled(),true);
  await inMenu('Favorites').press('Space');

  const grip=items.getByRole('button',{name:'Reorder Favorites',exact:true});
  // A visible last row can still be in the drag sensor's auto-scroll zone.
  // Center it before measuring so scrolling cannot move the list out from under the pointer.
  await row('playlists').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const start=await grip.boundingBox(),end=await row('playlists').boundingBox();
  assert.ok(start&&end);
  const x=start.x+start.width/2;
  await page.mouse.move(x,start.y+start.height/2);await page.mouse.down();
  await page.mouse.move(x,end.y+end.height/2,{steps:10});
  await page.getByText('Position 7 of 7.',{exact:true}).waitFor({state:'attached'});
  await page.mouse.up();
  await items.locator('li:last-child[data-header-item="favorites"]').waitFor();

  const move=items.getByRole('button',{name:'Reorder Series',exact:true});
  await move.focus();await page.keyboard.press('Space');
  await row('series').and(page.locator('[data-dragging="true"]')).waitFor();
  // The keyboard sensor subscribes to subsequent key presses after starting the drag.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.keyboard.press('ArrowDown');
  await page.getByText('Position 3 of 7.',{exact:true}).waitFor({state:'attached'});
  await page.keyboard.press('Space');
  await items.locator('li:nth-child(3)[data-header-item="series"]').waitFor();
  await move.and(page.locator(':focus')).waitFor();
  assert.deepEqual(await nav.getByRole('link').allTextContents(),['Home','Library','Live TV','Favorites']);
  assert.deepEqual(await nav.getByRole('button').allTextContents(),['Series','More']);
  assert.deepEqual(await nav.locator('a,button').allTextContents(),['Home','Library','Series','Live TV','Favorites','More']);
  const icons=page.getByRole('switch',{name:'Show navigation icons',exact:true});
  await icons.press('Space');
  await row('movies').locator('.header-nav-icon').waitFor();
  await nav.getByRole('link',{name:'Favorites',exact:true}).locator('.header-nav-icon').waitFor();
  await page.reload();
  await more.click();
  const movies=panel.getByRole('button',{name:'Movies',exact:true});
  await movies.locator('.header-nav-icon').waitFor();
  assert.equal(await nav.getByRole('link',{name:'Shorts',exact:true}).count(),0);
  await movies.click();
  await panel.waitFor({state:'hidden'});
  await more.click();
  await movies.and(page.locator('[aria-pressed="true"]')).waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  await settings.click();
  await page.locator('#settings-nav-appearance').click();
  if (await customize.getAttribute('aria-expanded')==='false') await customize.click();
  await page.getByRole('button',{name:'Reset header',exact:true}).click();
  await more.waitFor();
  assert.equal(await icons.isChecked(),false);
  assert.equal(await row('movies').locator('.header-nav-icon').count(),0);
  await page.goto(original);
}
