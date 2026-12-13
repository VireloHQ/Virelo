import type { PlaybackPolicy } from '../local-library';
import { derive, proof } from './accounts';
import type { CollectionChange, CollectionRequest, CollectionResult } from './collections';
import { splitCollection, blockSize, createPeer, signaling, type SharedVideo } from './peer';

export type ViewerState =
  | {status:'connecting'|'offline'|'failed'|'pending'}
  | {status:'login'; error?:string}
  | {status:'ready'; policy?:PlaybackPolicy; videos:SharedVideo[]; name:string; displayName?:string;avatar?:string};

function videoType(extension:string) {
  switch (extension.toLowerCase()) {
    case 'webm': return 'video/webm';
    case 'ogv': case 'ogg': return 'video/ogg';
    case 'mkv': return 'video/x-matroska';
    case 'mov': return 'video/quicktime';
    default: return 'video/mp4';
  }
}

export function join(room:string, update:(state:ViewerState)=>void, onCollectionChange:(change:Omit<CollectionChange,'owner'>)=>void) {
  const storageKey = 'virelo-viewer:'+room;
  let socket:WebSocket;
  let saved = '', publication = '';
  try {
    const record=JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (record?.expires>Date.now() && typeof record.token==='string') saved=record.token;
    else localStorage.removeItem(storageKey);
  } catch { /* A blocked store still permits in-memory sessions. */ }
  let attempts=0, reconnecting=false, loggingOut=false;
  const changed=(event:StorageEvent)=>{
    if (saved && (!event.key || (event.key===storageKey && !event.newValue))) {
      close();
      location.reload();
    }
  };
  let timeout:ReturnType<typeof setTimeout>;
  const reads=new Map<number,string>();
  function forget() {
    saved='';
    try {
      const record=JSON.parse(localStorage.getItem(storageKey) || 'null');
      localStorage.removeItem(storageKey);
      if (typeof record?.name==='string') indexedDB.deleteDatabase('virelo-viewer-'+room+'-'+record.name);
    } catch { /* No storage. */ }
  }
  function logout() {
    forget();
    loggingOut=true;
    const finish=()=>{close();location.reload();};
    if (dc?.readyState!=='open') return finish();
    dc.send(JSON.stringify({type:'logout'}));
    timeout=setTimeout(finish,1000);
  }
  const path = '/media/peer/'+crypto.randomUUID()+'/';
  let videos = new Map<number,SharedVideo>();
  let incoming:Map<number,SharedVideo>|undefined;
  let identity:{name:string;displayName?:string;avatar?:string}|undefined;
  const pending = new Map<number,(data:ArrayBuffer|null)=>void>();
  let peer:ReturnType<typeof createPeer>|undefined, dc:RTCDataChannel|undefined;
  let sequence = 0, closed = false, ready = false;
  let collectionsEnabled=false;
  const commands=new Map<number,{data:string;resolve:(result:CollectionResult)=>void;reject:(error:Error)=>void}>();
  const collection:CollectionRequest=command=>new Promise((resolve,reject)=>{
    if (!ready || reconnecting || closed || dc?.readyState!=='open') return reject(new Error('Please sign in again.'));
    const request=++sequence;
    const timer=setTimeout(()=>{
      commands.delete(request);
      reject(new Error('Could not save the playlist.'));
    },25000);
    commands.set(request,{
      data:'',
      resolve:result=>{clearTimeout(timer);resolve(result);},
      reject:error=>{clearTimeout(timer);reject(error);}
    });
    try {
      for (const frame of splitCollection(request,command)) dc.send(frame);
    } catch {
      close('failed');
    }
  });
  function cancelCommands() {
    // Never replay a write with an unknown commit status after reconnection.
    for (const command of commands.values()) command.reject(new Error('Please sign in again.'));
    commands.clear();
  }
  // Keep a small window of outstanding covers and prioritize video reads.
  const covers:Array<()=>void> = [];
  let inflight = 0;
  function thumbnail(id:number) {
    return new Promise<ArrayBuffer|null>(resolve=>{
      const start = () => {
        inflight++;
        void read(id).then(resolve).finally(()=>{inflight--; covers.shift()?.();});
      };
      if (inflight < 4) start();
      else covers.push(start);
    });
  }
  let password = '';

  function close(status?:'offline'|'failed') {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    password = '';
    window.removeEventListener('storage',changed);
    navigator.serviceWorker?.removeEventListener('message',stream);
    socket.close();
    peer?.close();
    pending.forEach(resolve=>resolve(null));
    cancelCommands();
    pending.clear();
    videos.clear();
    if (status) update({status});
  }
  function read(id:number, offset?:number, length?:number) {
    return new Promise<ArrayBuffer|null>(resolve=>{
      if (closed || !ready || !videos.has(id)) return resolve(null);
      const request = ++sequence;
      const timer = setTimeout(()=>{ pending.delete(request); reads.delete(request); resolve(null); },25_000);
      pending.set(request,data=>{clearTimeout(timer);resolve(data);});
      const message=JSON.stringify({type:offset === undefined?'thumbnail':'read',request,id,offset,length});
      reads.set(request,message);
      if (!reconnecting && dc?.readyState==='open') dc.send(message);
    });
  }
  async function stream(event:MessageEvent) {
    const port = event.ports[0];
    if (!port || event.data?.type !== 'virelo-peer' || event.source !== navigator.serviceWorker.controller) return;
    const {path:src,offset,length} = event.data;
    const video = videos.get(Number(src.slice(path.length)));
    if (!video || src !== path+video.id) return port.postMessage(null);
    if (offset === undefined) return port.postMessage({size:video.size,mime:videoType(video.container)});
    const data = await read(video.id,offset,length);
    port.postMessage(data,data?[data]:[]);
  }

  const chunks = new Uint8Array(blockSize);
  let bytes = 0;
  async function receive(data:string|ArrayBuffer) {
    if (closed) return;
    if (data instanceof ArrayBuffer) {
      if (!ready || bytes+data.byteLength > blockSize) return close('failed');
      chunks.set(new Uint8Array(data),bytes);
      bytes += data.byteLength;
      return;
    }
    const msg = JSON.parse(data);
    if (msg.type==='collection-change' && ready) {
      if (msg.id!==undefined && !videos.has(msg.id)) return;
      if (msg.libraryId!==undefined && (typeof msg.hidden!=='boolean' ||
          (msg.field!=='hideOnHome' && msg.field!=='hideInShorts'))) return;
      onCollectionChange(msg);
      return;
    }
    if (msg.type==='collection' && ready) {
      const command=commands.get(msg.request);
      if (!command) return;
      if (msg.error) command.reject(new Error(msg.error));
      else {
        if (typeof msg.part!=='string' || command.data.length+msg.part.length>2000000) return close('failed');
        command.data+=msg.part;
        if (!msg.last) return;
        command.resolve(JSON.parse(command.data));
      }
      commands.delete(msg.request);
      return;
    }
    if (msg.type==='stopped') {close('offline');return;}
    if (msg.type==='signed-out') {close();location.reload();return;}
    if (msg.type==='expired') {
      forget();
      if (ready) {close();location.reload();return;}
      clearTimeout(timeout);
      return update({status:'login'});
    }
    if (msg.type === 'challenge' && password && typeof msg.salt === 'string' && typeof msg.nonce === 'string') {
      const derived = derive(password,msg.salt);
      password = '';
      const signature = await proof(await derived,room+'/'+msg.nonce);
      if (!closed) dc?.send(JSON.stringify({type:'proof',signature}));
    } else if (msg.type === 'denied' || msg.type === 'busy') {
      password = '';
      clearTimeout(timeout);
      update({status:'login',error:msg.type === 'denied'?'Username or password is incorrect.':'Authentication is busy. Please try again shortly.'});
    } else if (msg.type==='catalog-start' && ready && !incoming) {
      incoming=new Map();
    } else if (msg.type === 'video' && incoming) {
      const video = msg.video;
      if (!Number.isSafeInteger(video.id) || !Number.isSafeInteger(video.size) || video.size <= 0 ||
          typeof video.library !== 'string' || typeof video.title !== 'string' || typeof video.container !== 'string' ||
          (video.duration !== null && !Number.isFinite(video.duration))) return close('failed');
      incoming.set(video.id,video);
    } else if (msg.type==='catalog-end' && identity && incoming) {
      videos=incoming;
      incoming=undefined;
      update({status:'ready',...identity,videos:[...videos.values()]});
    } else if (msg.type === 'ready' && incoming && (!ready || reconnecting)) {
      if (typeof msg.name!=='string'||typeof msg.token!=='string') return close('failed');
      clearTimeout(timeout);
      // Rebuild the catalog if a network outage hid a stop and restart.
      if (ready && publication!==msg.publication) {close();location.reload();return;}
      collectionsEnabled=msg.collections===true;
      publication=msg.publication;
      saved=msg.token;
      try {localStorage.setItem(storageKey,JSON.stringify({token:saved,expires:msg.expires,name:msg.name}));} catch { /* Session only. */ }
      attempts=0;
      reconnecting=false;
      identity={name:msg.name,displayName:typeof msg.displayName==='string'?msg.displayName:undefined,
        avatar:typeof msg.avatar==='string' && msg.avatar.length<=12288?msg.avatar:undefined};
      videos=incoming;
      incoming=undefined;
      if (ready) {
        update({status:'ready',...identity,policy:msg.policy,videos:[...videos.values()]});
        for (const message of reads.values()) dc?.send(message);
        return;
      }
      ready = true;
      navigator.serviceWorker?.addEventListener('message',stream);
      update({status:'ready',...identity,policy:msg.policy,videos:[...videos.values()]});
    } else if (msg.type === 'end') {
      pending.get(msg.request)?.(msg.ok ? chunks.buffer.slice(0,bytes) : null);
      pending.delete(msg.request);
      reads.delete(msg.request);
      bytes = 0;
    } else close('failed');
  }

  function retry(ws:WebSocket) {
    if (closed || socket!==ws || loggingOut) return;
    ws.onclose=ws.onerror=ws.onmessage=null;
    ws.close();
    const previous=peer;
    peer=undefined;
    dc=undefined;
    cancelCommands();
    previous?.close();
    bytes=0;
    incoming=undefined;
    clearTimeout(timeout);
    if (++attempts>4) return close('offline');
    reconnecting=true;
    timeout=setTimeout(connect,500*2**(attempts-1));
  }

  function negotiate(ws:WebSocket,name?:string) {
    incoming=new Map();
    if (dc && name) {
      dc.send(JSON.stringify({type:'login',name,collections:true}));
      return;
    }
    try {
      const current=createPeer(ws,'',channel=>{
        dc=channel;
        channel.onmessage=({data})=>{if (dc===channel) void receive(data).catch(()=>close('failed'));};
        channel.send(JSON.stringify(name ? {type:'login',name,collections:true} : {type:'resume',token:saved,collections:true}));
      },()=>{
        if (peer!==current || closed || loggingOut) return;
        if (saved) retry(ws);
        else close('failed');
      });
      peer=current;
    } catch {close('failed');}
  }

  function connect() {
    if (closed) return;
    const ws=socket=signaling(room);
    timeout=setTimeout(()=>retry(ws),15000);
    ws.onclose=()=>{
      if (dc?.readyState==='open' && ready && !reconnecting) return;
      if (!saved && !password) return close('offline');
      retry(ws);
    };
    ws.onmessage=({data})=>{
      if (closed || socket!==ws) return;
      const msg=JSON.parse(data);
      if (msg.room===room) {
        clearTimeout(timeout);
        if (saved) {
          timeout=setTimeout(()=>retry(ws),30000);
          negotiate(ws);
        } else update({status:'login'});
      } else peer?.receive(msg);
    };
  }
  connect();
  window.addEventListener('storage',changed);
  return {
    path, close, logout, thumbnail, room,
    get collection() { return collectionsEnabled ? collection : undefined; },
    login(name:string,secret:string) {
      if (closed || !name) return;
      password=secret;
      update({status:'pending'});
      negotiate(socket,name);
    }
  };
}
