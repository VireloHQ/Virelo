import test from 'node:test';
import assert from 'node:assert/strict';
import {destinationTitle,remember,readDestinations} from '../web/src/connections.ts';

test('recent history keeps aliases, deduplicates and never stores credentials or implicit invitations',()=>{
  const home='https://home.example';
  let items=readDestinations(JSON.stringify([home,home+'/','https://u:p@host.example','https://host.example/?token=private']));
  assert.deepEqual(items,[{address:home,label:'',saved:true,lastUsed:0}]);
  items=remember(items,{address:home,label:' Home ',saved:true,lastUsed:1});
  for(let i=0;i<20;i++)items=remember(items,{address:'https://video'+i+'.example',label:'',saved:false,lastUsed:i});
  assert.equal(items.length,13);
  assert.equal(items.at(-1).label,'Home');
  const invite={address:'https://app.virelo.dev/#share='+'a'.repeat(32),label:'Room',saved:false,lastUsed:10};
  assert.deepEqual(remember(items,invite),items);
  assert.equal(remember(items,{...invite,saved:true})[0].label,'Room');
  assert.deepEqual(readDestinations('{'),[]);
});

test('saved WebRTC hosts survive reload and deduplicate links to individual videos', () => {
  const room = '0123456789abcdef'.repeat(2);
  const base = 'https://app.virelo.dev/#share=' + room;
  const entry = { address: base + '/29', saved: true, lastUsed: 1, label: 'Studio' };
  const list = readDestinations(JSON.stringify([entry, { ...entry, address: base }]));
  assert.deepEqual(list, [{...entry, address: base}]);
  assert.equal(destinationTitle(list[0]), 'Studio');
  const updated = remember(list, { ...entry, address: base + '/7', label: '', lastUsed: 2 });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].address, base);
  assert.equal(destinationTitle(updated[0]), 'WebRTC · …89abcdef');
  assert.equal(readDestinations(JSON.stringify([{...entry,address:base.replace('app.virelo.dev','other.example')}])).length, 0);
  assert.deepEqual(remember(list, { ...entry, saved: false }), list);
});
