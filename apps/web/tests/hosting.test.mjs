import { sharedFolder, readSharedFolder } from '../web/src/hosting/folders.ts';
import { splitCollection } from '../web/src/hosting/peer.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccount, proof, derive, attemptLimit, libraryKey, canView, currentAccount } from '../web/src/hosting/accounts.ts';
import { SignalingRoom, signal, roomId } from '../worker/rooms.mjs';
import { accountKey } from '../web/src/hosting/accounts.ts';
import { unlockHost, saveHost } from '../web/src/hosting/vault.ts';
import { createDeviceKey, signResume, verifyResume } from '../web/src/hosting/device.ts';
import { hostKey, sessionsKey, startPublication, resetHosting, tokenDigest } from '../web/src/hosting/publication.ts';

test('the shared catalog preserves only the path and labels of the authorized video',()=>{
  const path='Travel/Paris/Day 1';
  const labels={Travel:'Trips','Travel/Paris/Day 1':'First day'};
  const sent=sharedFolder(path,{...labels,'Travel/Rome':'Private','Other':'Other library'});
  assert.deepEqual(sent,{folder:path,folderLabels:{0:'Trips',2:'First day'}});
  const restored=Object.create(null);
  assert.equal(readSharedFolder(JSON.parse(JSON.stringify(sent)),restored),path);
  assert.deepEqual({...restored},labels);
});

test('missing, absolute and invalid shared paths never create remote folders',()=>{
  const labels={};
  for (const folder of [undefined,'','/private','C:/private','C:\\private','../private','a/./b','a//b','a/'.repeat(2049)+'b']) {
    assert.deepEqual(sharedFolder(folder,{'/private':'Private'}),{folder:''});
    assert.equal(readSharedFolder({folder,folderLabels:{0:'Private'}},labels),'');
  }
  assert.deepEqual(labels,{});
});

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
  const storage=memoryStorage();
  const account={name:'viewer',salt:'original',libraries:['first']};
  const first=startPublication(storage,[account],grantKey);
  const digest=await tokenDigest('example bearer token');
  await first.register(digest,{account,expires:Date.now()+60000});
  first.sessions.set('expired',{account,expires:Date.now()-1});
  first.persist();
  assert.ok(!storage.getItem(sessionsKey).includes('example bearer token'));
  const next=startPublication(storage,[{...account,libraries:['second']}],grantKey);
  assert.equal(Object.hasOwn(JSON.parse(storage.getItem(hostKey)),'secret'),false);
  assert.notEqual(first.publication,next.publication);
  assert.throws(first.persist);
  first.dispose();
  assert.deepEqual((await next.resume(digest)).account.libraries,['second']);
  assert.equal(next.sessions.size,1);
  next.dispose();
  assert.equal(startPublication(storage,[{...account,salt:'changed'}],grantKey).sessions.size,0);
  resetHosting(storage);
  assert.equal(storage.getItem(hostKey),null);
  assert.equal(storage.getItem(sessionsKey),null);
});

test('live changes revoke only the edited account and invalidate dormant logins',async()=>{
  const storage=memoryStorage();
  const admin={name:'admin',salt:'owner',libraries:[]};
  const guest={name:'guest',salt:'one',libraries:['first']};
  const other={name:'other',salt:'two',allLibraries:true,libraries:[]};
  const host=startPublication(storage,[admin,guest],grantKey);
  const expires=Date.now()+60000;
  await host.register('owner',{account:admin,expires});
  await host.register('guest',{account:guest,expires});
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
  const restored=startPublication(storage,[admin,changed,other],grantKey);
  assert.deepEqual([...restored.sessions.keys()],['owner']);
  host.dispose();
  await restored.register('guest2',{account:changed,expires});
  assert.deepEqual(restored.updateAccounts([admin,other]),['guest2']);
  restored.dispose();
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


const grantKey=btoa('test grant key material for a local test');

function memoryStorage() {
  const entries=new Map();
  return {getItem:key=>entries.get(key)??null,setItem:(key,value)=>entries.set(key,value),removeItem:key=>entries.delete(key)};
}

test('legacy credentials are sealed on successful unlock, retaining the invitation on password change',async()=>{
  const storage=memoryStorage();
  const password='previous admin password';
  const admin=await createAccount('admin',password,[]);
  const guest=await createAccount('guest','viewer passphrase',['1/2']);
  const original=JSON.stringify([admin,guest]);
  const legacyDigest=await tokenDigest('legacy');
  storage.setItem(sessionsKey,JSON.stringify([{digest:legacyDigest,name:guest.name,salt:guest.salt,expires:Date.now()+60000}]));
  const secret='a'.repeat(64);
  storage.setItem(accountKey,original);
  storage.setItem(hostKey,JSON.stringify({secret,publication:'previous'}));
  await assert.rejects(unlockHost(storage,original,'wrong'));
  assert.equal(storage.getItem(accountKey),original);
  const opened=await unlockHost(storage,original,password);
  assert.equal(opened.secret,secret);
  assert.equal(opened.key.extractable,false);
  assert.equal(storage.getItem(hostKey),null);
  for (const value of [admin.verifier,guest.verifier,secret,password]) assert.ok(!opened.record.includes(value));
  const nextPassword='replacement admin password';
  const replacement=await createAccount('admin',nextPassword,[]);
  const next=await saveHost(storage,opened,[replacement,guest],nextPassword);
  await assert.rejects(unlockHost(storage,next.record,password));
  await assert.rejects(saveHost(storage,opened,[admin]));
  const restored=await unlockHost(storage,next.record,nextPassword);
  assert.deepEqual(restored.accounts,[replacement,guest]);
  assert.equal(restored.secret,secret);
  const active=startPublication(storage,restored.accounts,restored.grantKey);
  assert.ok(await active.resume(legacyDigest));
  active.dispose();
  const records=JSON.parse(storage.getItem(sessionsKey));
  records[0].expires+=1000;
  storage.setItem(sessionsKey,JSON.stringify(records));
  const changed=startPublication(storage,restored.accounts,restored.grantKey);
  assert.equal(await changed.resume(legacyDigest),undefined);
  changed.dispose();
});

test('a remembered sign-in requires the original device key and a fresh room challenge',async()=>{
  const device=await createDeviceKey();
  const other=await createDeviceKey();
  assert.equal(device.privateKey.extractable,false);
  const sig=await signResume(device.privateKey,'room','first');
  assert.ok(await verifyResume(device.publicKey,'room','first',sig));
  assert.ok(!await verifyResume(device.publicKey,'room','next',sig));
  assert.ok(!await verifyResume(device.publicKey,'another','first',sig));
  assert.ok(!await verifyResume(other.publicKey,'room','first',sig));
});

test('expiry disconnects only the affected login, and offline revocation survives restart',async t=>{
  const storage=memoryStorage(), account={name:'viewer',salt:'s',libraries:[]};
  const disconnected=[];
  const now=Date.now();
  t.mock.timers.enable({apis:['Date','setTimeout'],now});
  const host=startPublication(storage,[account],grantKey,id=>disconnected.push(id));
  await host.register('first',{account,expires:now+100});
  await host.register('second',{account,expires:now+200});
  await host.register('temporary',{account,expires:now+300,temporary:true});
  t.mock.timers.tick(100);
  assert.deepEqual(disconnected,['first']);
  assert.equal(host.current('first'),undefined);
  assert.ok(host.current('second'));
  host.revoke('second');
  assert.deepEqual(disconnected,['first','second']);
  host.dispose();
  assert.equal(startPublication(storage,[account],grantKey).sessions.size,0);
});
