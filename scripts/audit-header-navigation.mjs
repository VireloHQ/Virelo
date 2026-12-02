import assert from 'node:assert/strict';

export async function auditHeaderNavigation(page) {
  const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});
  const saved=nav.getByRole('button',{name:'Saved items',exact:true});
  const panel=page.getByRole('dialog',{name:'Saved items',exact:true});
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
    const trigger=await saved.boundingBox(),actions=await page.locator('.topbar-actions').boundingBox();
    assert.ok(trigger&&actions&&trigger.x+trigger.width<=actions.x,'Header actions do not cover Saved items at '+width+'px');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No page overflow at '+width+'px');
  }
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const search=page.getByRole('textbox',{name:'Search library',exact:true});
  await search.and(page.locator(':focus')).waitFor();
  const navBox=await nav.boundingBox(),searchBox=await page.locator('.header-search-motion').boundingBox();
  assert.ok(navBox&&searchBox&&navBox.x+navBox.width<=searchBox.x+1,'Compact search does not overlap the header links');
  await search.press('Escape');
  await page.getByRole('button',{name:'Search',exact:true}).and(page.locator(':focus')).waitFor();

  await saved.focus();
  await page.keyboard.press('Enter');
  await panel.getByRole('link',{name:'Favorites',exact:true}).waitFor();
  assert.equal(await panel.getByRole('link',{name:'Playlists',exact:true}).locator('svg[aria-hidden="true"]').isVisible(),true);
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  await saved.and(page.locator(':focus')).waitFor();

  await saved.click();
  await panel.waitFor();
  await page.setViewportSize({width:390,height:844});
  await panel.waitFor({state:'hidden'});
  await page.locator('.mobile-nav').getByRole('link',{name:'Favorites',exact:true}).waitFor();
  await page.setViewportSize(viewport);
  await saved.waitFor();
  assert.equal(await saved.getAttribute('aria-expanded'),'false');
}
