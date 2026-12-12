import assert from 'node:assert/strict';
import { auditLibrarySettingsRow } from './audit-library-settings-row.mjs';

export async function auditShortsLibrarySelection(page,base,prefix,label,check) {
  const settings=base+prefix+'/settings'+(prefix?'?section=shorts':'#shorts');
  const home=base+prefix+'/';
  const clipSwitch=page.getByRole('switch',{name:'Show Clips in Shorts',exact:true});
  const archiveSwitch=page.getByRole('switch',{name:'Show Archive in Shorts',exact:true});
  const setVisibility=async (name,shown)=>{
    await page.getByRole('switch',{name,exact:true}).locator('xpath=ancestor::label').click();
    await page.getByRole('switch',{name,exact:true,checked:shown}).and(page.locator(':enabled')).waitFor();
  };
  const cards=page.locator('.shorts-card');
  const waitForCards=names=>page.waitForFunction(names=>{
    const cards=[...document.querySelectorAll('.shorts-card')];
    return cards.length===names.length && names.every(name=>cards.some(card=>card.textContent.includes(name)));
  },names);
  await page.goto(home);
  await waitForCards(['Clip 202','Clip 204']);
  check(true,label+' default Shorts shelf includes both libraries, but only portrait videos');

  await page.goto(settings);
  await clipSwitch.waitFor();
  check(await clipSwitch.isChecked()&&await archiveSwitch.isChecked(),label+' all libraries start enabled');
  const row=page.getByRole('listitem').filter({has:clipSwitch});
  await auditLibrarySettingsRow(row,false,1);
  const viewport=page.viewportSize();
  await page.setViewportSize({width:390,height:viewport.height});
  await auditLibrarySettingsRow(row,true,1);
  await page.setViewportSize(viewport);
  check(true,label+' the Shorts list aligns its controls on desktop and labels them on mobile');
  await setVisibility('Show Clips in Shorts',false);
  await page.reload();
  await clipSwitch.waitFor();
  check(!await clipSwitch.isChecked()&&await archiveSwitch.isChecked(),label+' hiding a library is saved across reload');

  await page.getByRole('switch',{name:'Include landscape videos',exact:true}).locator('xpath=ancestor::label').click();
  if(!prefix){
    await page.getByRole('button',{name:'Save settings',exact:true}).click();
    await page.getByText('Saved',{exact:true}).waitFor();
  }else await page.getByRole('switch',{name:'Include landscape videos',exact:true,checked:true}).waitFor();
  await page.getByRole('link',{name:'Home',exact:true}).first().click();
  await waitForCards(['Clip 204']);
  await cards.first().locator('.media-card-link').click();
  await page.getByRole('heading',{name:'Clip 204',exact:true}).waitFor();
  check(true,label+' hidden clips stay out of the shelf and feed when landscape videos are enabled');
  await page.goto(base+prefix+'/shorts?startId=202');
  await page.getByText('This Short is no longer available in your Shorts feed.').waitFor();
  check(await page.locator('.short-video').count()===0,label+' a pinned clip cannot bypass the filter');

  await page.goto(settings);
  await setVisibility('Show Archive in Shorts',false);
  await page.goto(home);
  await page.getByRole('heading',{name:'Recently added',exact:true}).waitFor();
  assert.equal(await cards.count(),0);
  check(true,label+' all libraries can be hidden without emptying Home');
  await page.goto(base+prefix+'/shorts');
  await page.getByRole('heading',{name:'No Shorts yet',exact:true}).waitFor();
  await page.goto(base+prefix+'/title/202');
  await page.getByRole('heading',{name:'Clip 202',exact:true}).waitFor();
  await page.getByRole('button',{name:'Add to favorites',exact:true}).click();
  await page.getByRole('button',{name:'Remove from favorites',exact:true}).and(page.locator(':enabled')).waitFor();
  await page.goto(base+prefix+'/favorites');
  const favorite=page.locator('.media-card-link',{hasText:'Clip 202'});
  await favorite.waitFor();
  check(await favorite.getAttribute('href')===prefix+'/title/202',label+' hidden Shorts remain playable from their favorite cards');

  await page.goto(settings);
  await setVisibility('Show Archive in Shorts',true);
  await page.getByRole('link',{name:'Home',exact:true}).first().click();
  await waitForCards(['Clip 204']);
  check(true,label+' turning a library back on restores its Shorts');
}
