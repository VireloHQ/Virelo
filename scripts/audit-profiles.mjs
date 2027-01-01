// Run with both production builds, Web served by wrangler dev --local.
import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { createVireloServer } from '../apps/server/dist/server.js';
import { checkDialogFocus } from './audit-dialog-focus.mjs';

process.env.VIRELO_LOG_LEVEL='silent';
const root=await mkdtemp(join(tmpdir(),'virelo-profile-test-'));
const webBase=process.env.VIRELO_HOST_TEST || 'http://127.0.0.1:8873';
assert.ok(['127.0.0.1','localhost'].includes(new URL(webBase).hostname));
const pass=crypto.randomUUID();
const browser=await chromium.launch({headless:true,executablePath:process.env.VIRELO_TEST_CHROMIUM});
const errors=[];
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function checkAction(page,label) {
  const action=button(page,label);
  await action.waitFor();
  assert.ok(await action.evaluate(el=>{
    const style=getComputedStyle(el);
    return style.backgroundColor!=='rgba(0, 0, 0, 0)' && style.backgroundColor!=='transparent'
      && el.scrollWidth<=el.clientWidth+1;
  }),label+' has a visible button surface and fits its label');
}
let server;
try {
  server=await createVireloServer({dataDir:root,mediaPaths:[],host:'127.0.0.1',port:0});
  await server.app.listen({host:'127.0.0.1',port:0});
  const serverBase='http://127.0.0.1:'+server.app.server.address().port;
  for(const edition of ['web','server']) {
    const web=edition==='web';
    const page=await browser.newPage({locale:'en-US',viewport:{width:1280,height:920},reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    page.on('pageerror',error=>errors.push(error.message));
    const shot=async name=>{
      if(!process.env.VIRELO_PROFILE_SHOTS)return;
      await page.waitForTimeout(350);
      await page.screenshot({path:join(tmpdir(),'virelo-'+edition+'-'+name+'.png')});
    };
    try {
      await page.goto(web?webBase+'/app':serverBase);
      if(web) {
        await page.locator('.profile-trigger').waitFor();
        await shot('guest');
        await page.locator('.profile-trigger').click();
        await button(page.locator('.host-sign-in'),'Cancel').click();
        assert.equal(await page.evaluate(()=>localStorage.getItem('virelo-web-host-accounts:v1')),null);
        await page.goto(webBase+'/app/settings?section=sharing');
        await page.locator('#settings-nav-sharing.active').waitFor();
        await page.locator('.profile-trigger').click();
      } else await page.getByLabel('Username',{exact:true}).fill('owner');
      await button(page,'Edit profile picture').click();
      await page.locator('.avatar-grid').waitFor();
      await checkAction(page,'Reset to default');
      await shot('faces');
      for(const width of [1280,390,381,320]) {
        await page.setViewportSize({width,height:750});
        await page.locator('.avatar-upload').waitFor();
        await checkDialogFocus(page,page.locator('.avatar-dialog'));
      }
      // The first and last cells are closest to the clipping edge just
      // above the breakpoint that switches the grid from three to six.
      await page.setViewportSize({width:381,height:750});
      for(const face of ['Face 1','Face 6']) {
        const option=button(page,face);
        await option.click();
        assert.ok(await option.locator('.profile-avatar').evaluate(el=>{
          const style=getComputedStyle(el);
          const extent=parseFloat(style.outlineOffset)+parseFloat(style.outlineWidth);
          const rect=el.getBoundingClientRect(), body=el.closest('.avatar-options').getBoundingClientRect();
          return extent>0 && rect.left-extent>=body.left-0.5 && rect.right+extent<=body.right+0.5;
        }),face+' selection fits within the scroll area');
      }
      await page.setViewportSize({width:1280,height:920});
      await button(page,'Face 2').click();
      await button(page,'Mint').click();
      await button(page,'Use this picture').click();
      await page.getByLabel('Password',{exact:true}).fill(pass);
      await page.getByLabel('Confirm password',{exact:true}).fill(pass);
      await button(page,'Create administrator').click();
      const trigger=page.locator('.profile-trigger');
      await trigger.locator('.profile-avatar').waitFor();
      if(web) {
        await page.locator('#settings-nav-activity').waitFor();
        assert.ok(await page.locator('#settings-nav-sharing.active').evaluate(row=>{
          const marker=row.parentElement.querySelector('.settings-selection');
          return Math.abs(marker.getBoundingClientRect().top-row.getBoundingClientRect().top)<1;
        }),'the highlight follows Sharing when admin sections appear');
      }
      assert.equal(await trigger.locator('.profile-avatar').evaluate(el=>el.style.backgroundColor),'rgb(19, 163, 136)');
      await trigger.click();
      await page.locator('.profile-menu').waitFor();
      const surface=await page.locator('.profile-popover').evaluate(panel=>{
        const style=getComputedStyle(panel), tip=getComputedStyle(panel.querySelector('.anchored-menu-pointer path'));
        return [style.backgroundColor,style.backdropFilter,style.borderTopWidth,tip.fill,tip.stroke];
      });
      const glass='rgba(24, 24, 28, 0.94)';
      assert.deepEqual(surface,[glass,'blur(18px)','0px',glass,'rgba(0, 0, 0, 0)'],edition+' profile bubble');
      assert.ok(await page.locator('.profile-menu .button').evaluateAll(buttons=>buttons.every(button=>{
        const icon=button.querySelector(':scope > svg[aria-hidden="true"]');
        return icon && icon.getBoundingClientRect().width===20;
      })),edition+' profile actions have consistent decorative icons');
      await shot('menu');
      await button(page.locator('.profile-menu'),'Account Manager').click();
      await button(page,'Add user').click();
      await page.locator('#managed-username').fill('viewer');
      await page.locator('#managed-display-name').fill('Viewer');
      await button(page,'Edit profile picture').click();
      const data=await page.evaluate(()=>{
        const canvas=document.createElement('canvas');canvas.width=720;canvas.height=480;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#304fbd';ctx.fillRect(0,0,720,480);
        ctx.fillStyle='#f8bd45';ctx.beginPath();ctx.arc(300,220,150,0,2*Math.PI);ctx.fill();
        ctx.fillStyle='#ffffff';ctx.fillRect(460,100,120,260);
        return canvas.toDataURL().split(',')[1];
      });
      const file=page.locator('.avatar-dialog input[type=file]');
      await file.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
      await page.locator('.avatar-dialog [role=alert]').waitFor();
      await file.setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
      await page.locator('.avatar-preview canvas').waitFor();
      await page.getByRole('slider',{name:'Zoom'}).press('PageUp');
      await page.locator('.avatar-preview canvas').press('ArrowRight');
      await page.setViewportSize({width:320,height:750});
      await shot('crop');
      await button(page,'Use this picture').click();
      await page.setViewportSize({width:1280,height:920});
      const image=page.locator('.avatar-edit img');
      const encoded=await image.getAttribute('src');
      assert.ok(encoded.startsWith('data:image/jpeg;base64,') && encoded.length<=12288);
      assert.deepEqual(await image.evaluate(async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight];}),[128,128]);
      await page.locator('#managed-password').fill(pass);
      await page.locator('#managed-confirm-password').fill(pass);
      await button(page,'Create user').click();
      if(!web) {
        await button(page,'Save user').waitFor();
        await button(page,'All users').click();
      }
      await button(page,'Edit Viewer').waitFor();
      await checkAction(page,'Edit Viewer');
      if(web) await checkAction(page,'Reset hosting accounts');
      assert.equal(await page.locator('.account-users img').getAttribute('src'),encoded);
      await shot('users');
      await button(page,'Edit Viewer').click();
      assert.equal(await page.locator('.avatar-edit img').getAttribute('src'),encoded);
      await button(page,'Edit profile picture').click();
      await button(page,'Reset to default').click();
      await button(page,'Cancel').last().click();
      assert.equal(await page.locator('.avatar-edit img').getAttribute('src'),encoded);
      await button(page,'All users').click();
      await page.locator('#settings-nav-libraries').click();
      await page.locator('#library-scan-title').waitFor();
      assert.ok(await page.locator('#library-scan-title').evaluate(el=>getComputedStyle(el,'::after').height==='1px'
        && getComputedStyle(el.nextElementSibling).borderTopWidth==='0px'));
      await shot('libraries');
      for(const width of [1440,1024,901,390,320]){
        await page.setViewportSize({width,height:850});
        await page.waitForTimeout(150);
        assert.ok(await trigger.evaluate(el=>{
          const box=el.getBoundingClientRect();
          return box.right<=innerWidth && box.width>=44 && document.documentElement.scrollWidth<=innerWidth;
        }),edition+' header '+width);
      }
      await shot('mobile');
      await button(page,'All settings').click();
      const groupRows=page.locator('.settings-nav-group + .settings-nav-item');
      await groupRows.first().waitFor();
      assert.ok(await groupRows.count()>=2,edition+' has General and Admin groups');
      assert.ok(await groupRows.evaluateAll(rows=>rows.every(row=>
        getComputedStyle(row).borderTopWidth==='0px' &&
        getComputedStyle(row.previousElementSibling,'::after').height==='1px'
      )),edition+' mobile settings show a single line at group boundaries');
      assert.equal(await page.locator('.settings-nav-item + .settings-nav-item').first()
        .evaluate(row=>getComputedStyle(row).borderTopWidth),'1px',edition+' rows keep their dividers');
      await shot('settings-groups');
      await page.locator('#settings-nav-libraries').click();
      await page.locator('.header-search-toggle').click();
      await page.waitForTimeout(300);
      assert.ok(await page.locator('.header-search-motion').evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return rect.left>=0 && rect.right<=document.querySelector('.profile-trigger').getBoundingClientRect().left+1;
      }));
      await page.keyboard.press('Escape');
      await trigger.click();
      await button(page.locator('.profile-menu'),'Sign out').click();
      if(web) {
        await page.locator('.profile-trigger[aria-label="Sign in"]').click();
        const signIn=page.locator('.host-sign-in');
        await checkAction(signIn,'Reset hosting accounts');
        assert.equal(await signIn.locator('.host-sign-in-actions').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
        await button(signIn,'Reset hosting accounts').click();
        await button(page.getByRole('alertdialog'),'Cancel').click();
        await page.getByRole('alertdialog').waitFor({state:'hidden'});
      }
      else await page.getByLabel('Username',{exact:true}).fill('viewer');
      await page.getByLabel('Password',{exact:true}).fill(pass);
      await button(page.locator(web?'.host-sign-in':'.account-entry'),'Sign in').click();
      if(web) await trigger.locator('.profile-avatar').waitFor();
      else {
        await trigger.locator('img').waitFor();
        assert.equal(await trigger.locator('img').getAttribute('src'),encoded);
      }
      console.log('PASS',edition,'profile creation, upload, sizing, navigation and sign-out');
    } catch(e) {
      await shot('error');
      console.log(edition,(await page.locator('body').innerText()).slice(-440),errors);
      throw e;
    } finally { await page.context().close(); }
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  await server?.app.close();
  await rm(root,{recursive:true,force:true});
}
