import assert from 'node:assert/strict';

export async function auditLibrarySettingsRow(row, compact) {
  await row.waitFor();
  const layout = await row.evaluate(element=>{
    const box = node => node.getBoundingClientRect().toJSON();
    const get = className=>element.querySelector('.library-settings-item-'+className);
    const toggles = [...element.querySelectorAll('.library-setting-switch')].map(toggle=>({
      target:box(toggle.querySelector('.switch__content')),
      label:box(toggle.querySelector('.library-setting-label')),
      track:box(toggle.querySelector('.switch__control')),
    }));
    return {row:box(element),identity:box(get('identity')),controls:box(get('controls')),
      actions:get('actions')?box(get('actions')):null,toggles,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert.equal(layout.overflow,false,'the Libraries page fits the viewport');
  assert.equal(layout.toggles.length,2,'Home and online metadata use the same setting control');
  for (const {target,label,track} of layout.toggles) {
    assert.ok(target.height>=44,'the switch row is a usable touch target');
    assert.ok(label.right<=track.left && track.right<=layout.controls.right,'the switch stays to the right of its label');
  }
  assert.ok(Math.abs(layout.toggles[0].track.right-layout.toggles[1].track.right)<2,'switch tracks align despite label length');
  if (compact) {
    assert.ok(layout.controls.top>=layout.identity.bottom,'narrow rows keep settings below the name');
    assert.ok(layout.controls.width>layout.row.width*0.8,'narrow rows use the available width for settings');
  } else {
    assert.ok(layout.identity.right<layout.controls.left,'desktop settings do not compete for the title space');
    if(layout.actions) assert.ok(layout.controls.right<layout.actions.left,'desktop actions have a separate column');
  }
}
