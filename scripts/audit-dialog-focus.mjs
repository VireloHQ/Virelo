import assert from 'node:assert/strict';

// Inspect the rendered controls. A CSS outline alone doesn't rule out a
// second HeroUI ring drawn by box-shadow outside a scrolling modal body.
export async function checkDialogFocus(page,dialog) {
  await page.keyboard.press('Tab');
  const buttons=dialog.locator('button.button:visible');
  assert.ok(await buttons.count()>=2,'dialog has header and action buttons');
  for(const button of await buttons.all()) {
    await button.focus();
    const state=await button.evaluate(el=>{
      const css=getComputedStyle(el);
      const rect=el.getBoundingClientRect();
      const body=el.closest('.modal__body')?.getBoundingClientRect();
      return {
        name:el.getAttribute('aria-label') || el.textContent.trim(),
        visible:el.matches(':focus-visible,[data-focus-visible="true"]'),
        single:css.boxShadow==='none' && css.outlineStyle==='solid' && parseFloat(css.outlineWidth)>=2,
        inside:parseFloat(css.outlineOffset)<=-parseFloat(css.outlineWidth),
        fits:rect.left>=0 && rect.right<=innerWidth &&
          (!body || (rect.left>=body.left-0.5 && rect.right<=body.right+0.5))
      };
    });
    assert.ok(state.visible && state.single && state.inside && state.fits,JSON.stringify(state));
  }
}
