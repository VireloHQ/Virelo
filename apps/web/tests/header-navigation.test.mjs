import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import { DEFAULT_HEADER, parseHeaderPreferences, moveHeaderItem } from '../../../packages/web-ui/src/utils/header-navigation.ts';

test('header preferences keep item order and placement through storage',()=>{
  const original=DEFAULT_HEADER.items.map(item=>item.id==='movies'?{...item,visible:false,inMenu:true}:item);
  const items=moveHeaderItem(original,'movies','library');
  assert.deepEqual(items.slice(0,3).map(item=>item.id),['series','library','movies']);
  assert.equal(original[0].id,'movies');
  assert.deepEqual(parseHeaderPreferences(JSON.stringify({icons:true,items})),{icons:true,items});
  assert.equal(moveHeaderItem(items,'series','unknown'),items);
});

test('previous three-way placement preferences migrate without changing their order',()=>{
  const items=DEFAULT_HEADER.items.map(({id,inMenu})=>({id,placement:id==='movies'?'hidden':inMenu?'menu':'header'})).reverse();
  const migrated=parseHeaderPreferences(JSON.stringify({icons:true,items}));
  assert.deepEqual(migrated,{icons:true,items:items.map(({id,placement})=>({id,visible:placement!=='hidden',inMenu:placement==='menu'}))});
});

test('missing or invalid header preferences use the default items',()=>{
  const items=[...DEFAULT_HEADER.items];
  for (const raw of [null,'{not json}',JSON.stringify({icons:true,items:items.slice(1)}),
    JSON.stringify({icons:true,items:[items[1],...items.slice(1)]}),
    JSON.stringify({icons:true,items:[{id:'__proto__',placement:'header'},...items.slice(1)]}),
    JSON.stringify({icons:true,items:[{id:['movies'],placement:'header'},...items.slice(1)]}),
    JSON.stringify({icons:true,items:[{...items[0],visible:'yes'},...items.slice(1)]})]) {
    assert.equal(parseHeaderPreferences(raw),DEFAULT_HEADER);
  }
});
