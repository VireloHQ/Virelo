import test from 'node:test';
import assert from 'node:assert/strict';
import {remember,readDestinations} from '../web/src/connections.ts';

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
