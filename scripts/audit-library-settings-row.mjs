import assert from 'node:assert/strict';

export async function auditLibrarySettingsRow(row, compact, optionCount=2) {
  await row.waitFor();
  const layout = await row.evaluate(element=>{
    const box = node => node.getBoundingClientRect().toJSON();
    const get = className=>element.querySelector('.library-settings-item-'+className);
    const head=element.closest('.library-settings-frame').querySelector('.library-settings-head');
    const headings=[...head.querySelectorAll('.library-settings-head-options > span')].map(box);
    const toggles = [...element.querySelectorAll('.library-setting-switch')].map(toggle=>({
      target:box(toggle.querySelector('.switch__content')),
      label:box(toggle.querySelector('.library-setting-label')),
      track:box(toggle.querySelector('.switch__control')),
    }));
    return {row:box(element),identity:box(get('identity')),controls:box(get('controls')),
      actions:get('actions')?box(get('actions')):null,head:box(head),headings,toggles,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert.equal(layout.overflow,false,'the Libraries page fits the viewport');
  assert.equal(layout.toggles.length,optionCount,'the row has the expected setting controls');
  for (const [index,{target,label,track}] of layout.toggles.entries()) {
    assert.ok(target.height>=44,'the switch row is a usable touch target');
    assert.ok(track.left>=layout.controls.left && track.right<=layout.controls.right,'the switch stays within its library controls');
    if(compact) {
      assert.ok(label.width>0&&label.right<=track.left,'narrow settings show their labels beside the switch');
    } else {
      const heading=layout.headings[index];
      assert.equal(label.width,0,'desktop uses the shared column heading instead of repeating the label');
      assert.ok(Math.abs(heading.x+heading.width/2-track.x-track.width/2)<2,'the switch aligns to its column heading');
    }
  }
  if (compact) {
    assert.equal(layout.head.height,0,'narrow rows hide the shared headings');
    assert.ok(layout.controls.top>=layout.identity.bottom,'narrow rows keep settings below the name');
    assert.ok(layout.controls.width>layout.row.width*0.8,'narrow rows use the available width for settings');
    if (optionCount===1) return;
    if (layout.row.width>19*16) {
      assert.ok(layout.toggles[0].target.right<layout.toggles[1].target.left,'compact rows show labeled settings side by side when they fit');
    } else {
      assert.ok(layout.toggles[0].target.bottom<=layout.toggles[1].target.top,'very narrow rows stack the settings');
      assert.ok(Math.abs(layout.toggles[0].track.right-layout.toggles[1].track.right)<2,'stacked tracks align despite label length');
    }
  } else {
    assert.ok(layout.head.height>0,'desktop shows one row of shared headings');
    if(optionCount===2)assert.ok(Math.abs(layout.toggles[0].track.top-layout.toggles[1].track.top)<2,'both switches appear on one line');
    assert.ok(layout.identity.right<layout.controls.left,'desktop settings do not compete for the title space');
    if(layout.actions) assert.ok(layout.controls.right<layout.actions.left,'desktop actions have a separate column');
  }
}
