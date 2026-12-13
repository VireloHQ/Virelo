import { splitCollection } from '../web/src/hosting/peer.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccount, proof, derive, attemptLimit, libraryKey, canView, currentAccount } from '../web/src/hosting/accounts.ts';
import { SignalingRoom, signal, roomId } from '../worker/rooms.mjs';
import { startPublication, resetHosting, tokenDigest } from '../web/src/hosting/publication.ts';

test('large collection writes fit ordered data-channel frames and preserve every ID',()=>{
  const command={op:'write',body:{name:'旅行',mediaIds:Array.from({length:10000},(_,i)=>Number.MAX_SAFE_INTEGER-i)}};
  const frames=[...splitCollection(9,command)];
  assert.ok(frames.length>1 && frames.length<40);
  const parts=frames.map((frame,index)=>{
    assert.ok(Buffer.byteLength(frame)<52000);
    const message=JSON.parse(frame);
    assert.equal(message.request,9);
    assert.equal(message.last,index===frames.length-1);
    return message.part;
  });
  assert.deepEqual(JSON.parse(parts.join('')),command);
});

test('hosting survives reload with fresh grants but never restores revoked credentials',async()=>{
  const data=new Map();
  const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const account={name:'viewer',salt:'original',libraries:['first']};
  const first=startPublication(storage,[account]);
  const digest=await tokenDigest('example bearer token');
  first.sessions.set(digest,{account,expires:Date.now()+60000});
  first.sessions.set('expired',{account,expires:Date.now()-1});
  first.persist();
  assert.ok(![...data.values()].join('').includes('example bearer token'));
  const next=startPublication(storage,[{...account,libraries:['second']}]);
  assert.equal(first.secret,next.secret);
  assert.notEqual(first.publication,next.publication);
  assert.throws(first.persist);
  assert.deepEqual(next.sessions.get(digest).account.libraries,['second']);
  assert.equal(next.sessions.size,1);
  assert.equal(startPublication(storage,[{...account,salt:'changed'}]).sessions.size,0);
  resetHosting(storage);
  assert.notEqual(startPublication(storage,[account]).secret,first.secret);
});

test('live changes revoke only the edited account and invalidate dormant logins',()=>{
  const data=new Map();
  const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
  const admin={name:'admin',salt:'owner',libraries:[]};
  const guest={name:'guest',salt:'one',libraries:['first']};
  const other={name:'other',salt:'two',allLibraries:true,libraries:[]};
  const host=startPublication(storage,[admin,guest]);
  const expires=Date.now()+60000;
  host.sessions.set('owner',{account:admin,expires});
  host.sessions.set('guest',{account:guest,expires});
  host.persist();
  assert.deepEqual(host.updateAccounts([admin,guest,other]),[]);
  assert.ok(currentAccount(host.accounts,other));
  assert.ok(canView(admin,'second'));
  assert.ok(canView(other,'second'));
  assert.ok(!canView(guest,'second'));
  assert.ok(!canView({...admin,allLibraries:false},'first'));
  assert.ok(!canView({...other,enabled:false},'first'));
  const changed={...guest,revision:'edit',libraries:['second']};
  assert.deepEqual(host.updateAccounts([admin,changed,other]),['guest']);
  assert.equal(currentAccount(host.accounts,guest),undefined);
  assert.deepEqual([...host.sessions.keys()],['owner']);
  const restored=startPublication(storage,[admin,changed,other]);
  assert.deepEqual([...restored.sessions.keys()],['owner']);
  restored.sessions.set('guest2',{account:changed,expires});
  assert.deepEqual(restored.updateAccounts([admin,other]),['guest2']);
});

test('only the publishing tab can recover its original invitation',async()=>{
  const secret='a'.repeat(64);
  const room=await roomId(secret);
  assert.match(room,/^[a-f0-9]{32}$/);
  assert.equal(await roomId(secret),room);
  assert.notEqual(await roomId('b'.repeat(64)),room);
  const request=new Request('https://example.org/api/rtc/new',{headers:{
    Origin:'https://example.org',Upgrade:'websocket','Sec-WebSocket-Protocol':room
  }});
  const env={ROOM_LIMIT:{limit:async()=>({success:true})},ROOMS:{}};
  assert.equal((await signal(request,env)).status,400);
});

test('login proofs are scoped to one challenge and room, library grants to one registration', async()=>{
  const account = await createAccount('viewer','a test password',[]);
  const key = await derive('a test password',account.salt);
  const signature = await proof(key,'room/nonce');
  assert.equal(await proof(account.verifier,'room/nonce',signature),true);
  assert.equal(await proof(account.verifier,'other/nonce',signature),false);
  assert.equal(await proof(account.verifier,'room/other',signature),false);
  assert.equal(await proof(await derive('other',account.salt),'room/nonce',signature),false);
  assert.notEqual(libraryKey({id:1,created_at:5}),libraryKey({id:1,created_at:6}));
});

test('the login budget is shared by new connections and recovers after a minute',()=>{
  const allow = attemptLimit();
  for(let n=0;n<12;n++) assert.ok(allow(0));
  assert.equal(allow(59999),false);
  assert.ok(allow(60000));
});

test('signaling checks the route, origin, upgrade and quota before allocating a room',async()=>{
  const request = (path,headers={})=>new Request('https://example.org/api/rtc/'+path,{headers});
  const headers = {Origin:'https://example.org',Upgrade:'websocket'};
  assert.equal((await signal(request('new/host',headers),{})).status,404);
  assert.equal((await signal(request('new',{...headers,Origin:'https://other.example'}),{})).status,403);
  assert.equal((await signal(request('new',{Origin:headers.Origin}),{})).status,426);
  assert.equal((await signal(request('new',headers),{})).status,503);
  const env = {ROOM_LIMIT:{limit:async()=>({success:false})},ROOMS:{}};
  assert.equal((await signal(request('new',headers),env)).status,429);
  const empty = new SignalingRoom({getWebSockets:()=>[]});
  assert.equal(empty.fetch(new Request('https://room/'+'a'.repeat(32))).status,404);
});

test('signaling binds viewers to their own socket and closes all viewers on stop',()=>{
  const socket = id=>({
    id,readyState:1,received:[],close(){this.readyState=3;},
    deserializeAttachment:()=>({id,remaining:5}),serializeAttachment(){},
    send(data){this.received.push(JSON.parse(data));}
  });
  const host = socket('host'), first = socket('a'.repeat(32)), second = socket('b'.repeat(32));
  const room = new SignalingRoom({getWebSockets:tag=>[first,second,host].filter(ws=>!tag || ws.id===tag)});
  const ice = {candidate:'candidate:1',sdpMLineIndex:0};
  room.webSocketMessage(first,JSON.stringify({peer:second.id,ice,extra:'ignored'}));
  assert.deepEqual(host.received,[{peer:first.id,ice}]);
  assert.deepEqual(second.received,[]);
  room.webSocketMessage(host,JSON.stringify({peer:first.id,ice}));
  assert.deepEqual(first.received,[{peer:first.id,ice}]);
  const sdp='v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
  first.deserializeAttachment=()=>({id:first.id,remaining:4,ip:'192.0.2.8'});
  room.webSocketMessage(first,JSON.stringify({sdp,ip:'192.0.2.99'}));
  assert.deepEqual(host.received.at(-1),{peer:first.id,sdp,ip:'192.0.2.8'});
  room.webSocketMessage(host,JSON.stringify({peer:first.id,sdp,ip:'192.0.2.99'}));
  assert.deepEqual(first.received.at(-1),{peer:first.id,sdp});
  room.webSocketMessage(second,new ArrayBuffer(1));
  assert.equal(second.readyState,3);
  room.webSocketClose(host);
  assert.equal(first.readyState,3);
});
