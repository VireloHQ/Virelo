import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base=new URL(process.env.VIRELO_HOST_TEST || 'http://127.0.0.1:8873');
assert.ok(['localhost','127.0.0.1'].includes(base.hostname));
const browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM});
try {
  const page=await browser.newPage({locale:'en-US',reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const button=name=>page.getByRole('button',{name,exact:true});
  const toggle=name=>page.getByRole('switch',{name,exact:true});
  const section=id=>page.locator('#settings-nav-'+id).click();
  const password=crypto.randomUUID();
  const assertHostActions=async()=>{
    const {width:previousWidth,height}=page.viewportSize();
    for (const width of [1280,320]) {
      await page.setViewportSize({width,height});
      const {cancel,submit,connect}=await page.locator('.host-sign-in').evaluate(async form=>{
        await document.fonts.ready;
        const rect=selector=>form.querySelector(selector).getBoundingClientRect().toJSON();
        return {cancel:rect('.host-auth-cancel'),submit:rect('[type=submit]'),connect:rect('.host-connect')};
      });
      assert.ok(Math.abs(submit.left-connect.left)<2 && Math.abs(cancel.right-connect.right)<2
        && Math.abs(cancel.top-submit.top)<2 && submit.right<=cancel.left && submit.width>cancel.width
        && submit.height>=44 && cancel.height>=44,
      'The wider primary action is first: '+JSON.stringify({width,cancel,submit,connect}));
    }
    await page.setViewportSize({width:previousWidth,height});
  };
  const login=async()=>{
    await page.locator('.profile-trigger').click();
    await page.locator('#host-password').fill(password);
    await assertHostActions();
    const submit=page.locator('.host-sign-in [type=submit]');
    await page.locator('#host-password').focus();
    await page.keyboard.press('Tab');
    assert.ok(await submit.evaluate(button=>button===document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('.host-auth-cancel').evaluate(button=>button===document.activeElement));
    await submit.click();
    await page.locator('#host-password').waitFor({state:'hidden'});
  };
  let starts=0;
  page.on('websocket',socket=>{if(socket.url().endsWith('/api/rtc/new')) starts++;});
  await page.goto(base.origin+'/app/settings');
  await button('Add folder').waitFor();
  // A real persistent directory in this throwaway browser profile, not a user's folder.
  await page.evaluate(async()=>{
    const handle=await (await navigator.storage.getDirectory()).getDirectoryHandle('Travel',{create:true});
    const db=await new Promise(resolve=>{const req=indexedDB.open('virelo-web');req.onsuccess=()=>resolve(req.result);});
    const tx=db.transaction(['libraries','media'],'readwrite');
    tx.objectStore('libraries').add({id:1,created_at:123,label:'Travel',path:'Travel',handle,persistent:true});
    tx.objectStore('media').add({id:1,library_id:1,title:'Example',filename:'Example.mp4',folder:'',size:123,kind:'video',added_at:1,mtime:1});
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    db.close();
  });
  await page.reload();
  await section('sharing');
  await toggle('Host your library').press('Space');
  await page.locator('#host-password').waitFor();
  await assertHostActions();
  for (const width of [1280,320]) {
    await page.setViewportSize({width,height:800});
    const {avatar,username}=await page.locator('.host-sign-in').evaluate(async form=>{
      await document.fonts.ready;
      const rect=selector=>form.querySelector(selector).getBoundingClientRect().toJSON();
      return {avatar:rect('.avatar-edit'),username:rect('#host-username')};
    });
    assert.ok(Math.abs(avatar.left-username.left)<2 && Math.abs(avatar.right-username.right)<2,
      'Profile picture aligns with the Username input: '+JSON.stringify({width,avatar,username}));
  }
  await page.setViewportSize({width:1280,height:800});
  await page.locator('#host-password').fill(password);
  await page.locator('#host-confirm').fill(password);
  await button('Create administrator').click();
  const auto=toggle('Auto Host');
  await auto.waitFor();
  assert.ok(await auto.isDisabled());
  await page.locator('.profile-trigger').click();
  await page.getByRole('dialog',{name:'Account',exact:true}).waitFor();
  const pointer=page.locator('.profile-popover .anchored-menu-pointer');
  await page.locator('.profile-popover').evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
  assert.ok(await pointer.evaluate(element=>{
    const arrow=element.getBoundingClientRect(), trigger=document.querySelector('.profile-trigger').getBoundingClientRect();
    const center=arrow.left+arrow.width/2;
    const panel=element.closest('.profile-popover');
    const gap=element.dataset.placement==='bottom'?arrow.top-trigger.bottom:trigger.top-arrow.bottom;
    return arrow.width>0&&Math.abs(center-trigger.left-trigger.width/2)<2&&gap>=4&&gap<=10&&
      getComputedStyle(element.querySelector('svg[aria-hidden="true"] path')).stroke===getComputedStyle(panel).borderTopColor;
  }),'Profile menu points toward its trigger');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog',{name:'Account',exact:true}).waitFor({state:'hidden'});
  for (const width of [1280,390]) {
    await page.setViewportSize({width,height:800});
    const {label,track,start}=await page.locator('.account-editor-actions').filter({has:auto}).evaluate(async row=>{
      await document.fonts.ready;
      const rect=selector=>row.querySelector(selector).getBoundingClientRect().toJSON();
      return {label:rect('.host-auto-toggle > span'),track:rect('.switch__control'),start:rect('button')};
    });
    const center=rect=>rect.y+rect.height/2;
    const detail=JSON.stringify({width,label,track,start});
    assert.ok(label.right<=track.left && Math.abs(center(label)-center(track))<2,detail);
    assert.ok(start.right<=label.left && Math.abs(center(start)-center(track))<2,detail);
    assert.ok(track.right<=width,detail);
  }
  await page.setViewportSize({width:1280,height:800});
  await button('Library settings').click();
  const share=toggle('Share Travel');
  await share.press('Space');
  await section('sharing');
  assert.ok(!await auto.isChecked());
  await auto.press('Space');
  await page.getByRole('switch',{name:'Auto Host',checked:true}).waitFor();
  assert.equal(starts,0);
  await page.reload();
  await login();
  const terms=page.getByRole('dialog',{name:'Web sharing terms'});
  await terms.waitFor();
  assert.equal(starts,0);
  await terms.getByRole('checkbox').check();
  await button('Agree and start hosting').click();
  await button('Stop hosting').waitFor();
  await button('Stop hosting').click();
  await button('Start hosting').waitFor();
  await page.reload();
  await page.locator('.profile-trigger').waitFor();
  assert.equal(starts,1);
  await login();
  await page.getByText('Hosting via WebRTC',{exact:true}).waitFor();
  assert.equal(starts,2);
  await button('Stop hosting').click();
  await section('libraries');
  assert.ok(await share.isChecked());
  await share.press('Space');
  await section('sharing');
  assert.ok(await auto.isDisabled() && !await auto.isChecked());
  await page.reload();
  await login();
  await section('libraries');
  assert.ok(!await share.isChecked());
  assert.equal(starts,2);
  console.log('PASS: host form layout and keyboard order, opt-in, consent, login-only Auto Host, stop, saved sharing and deselection');
} finally { await browser.close(); }
