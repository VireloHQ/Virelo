import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import { DEFAULT_HEADER, parseHeaderPreferences, reorderHeaderItems } from '../../../packages/web-ui/src/utils/header-navigation.ts';

test('header preferences keep item order and placement through storage',()=>{
  const original=DEFAULT_HEADER.items.map(item=>item.id==='movies'?{...item,placement:'menu'}:item);
  const items=reorderHeaderItems(original,'movies',1);
  assert.equal(items[1].id,'movies');
  assert.equal(original[0].id,'movies');
  assert.deepEqual(parseHeaderPreferences(JSON.stringify({icons:true,items})),{icons:true,items});
  assert.equal(reorderHeaderItems(items,'series',-1),items);
});

test('missing or invalid header preferences use the default items',()=>{
  const items=[...DEFAULT_HEADER.items];
  for (const raw of [null,'{not json}',JSON.stringify({icons:true,items:items.slice(1)}),
    JSON.stringify({icons:true,items:[items[1],...items.slice(1)]}),
    JSON.stringify({icons:true,items:[{id:'__proto__',placement:'header'},...items.slice(1)]}),
    JSON.stringify({icons:true,items:[{id:['movies'],placement:'header'},...items.slice(1)]}),
    JSON.stringify({icons:true,items:[{...items[0],placement:'unexpected'},...items.slice(1)]})]) {
    assert.equal(parseHeaderPreferences(raw),DEFAULT_HEADER);
  }
});
