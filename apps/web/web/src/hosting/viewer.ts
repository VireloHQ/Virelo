import type { PlaybackPolicy } from '../local-library';
import { createDeviceKey, deviceLogin, signResume, type DeviceLogin } from './device';
import { derive, proof } from './accounts';
import type { CollectionChange, CollectionRequest, CollectionResult } from './collections';
import type { OpenQuality, QualityBlock } from './quality';
import type { TvRequest } from './live-tv';
import { splitCollection, blockSize, createPeer, signaling, type SharedVideo } from './peer';

export type ReadBlock = (id:number,offset:number,length:number)=>Promise<ArrayBuffer|null>;
export type ViewerState =
  | {status:'connecting'|'offline'|'failed'|'pending'|'expired'; remembered?:boolean}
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
  let device:Awaited<ReturnType<typeof createDeviceKey>>|undefined;
  let remember=true, remembered=false, savedName='';
  let legacyLogin=false;
  let expires=0;
  let finishLogout:(()=>void)|undefined;
  let expiryTimer:ReturnType<typeof setTimeout>|undefined;
  let attempts=0, reconnecting=false, loggingOut=false;
  const changed=(event:StorageEvent)=>{
    if (remembered && (!event.key || (event.key===storageKey && !event.newValue))) {
      if (expires && expires<=Date.now()) return checkExpiry();
      close();
      location.reload();
    }
  };
  let timeout:ReturnType<typeof setTimeout>;
  const reads=new Map<number,string>();

  async function restore() {
    const record=await deviceLogin(room).catch(()=>undefined);
    if (closed) return;
    if (record) {
      saved=record.token;
      device=record;
      savedName=record.name;
      remembered=true;
    } else {
      // A legacy login can be bound to a device key on its next connection.
      try {
        const legacy=JSON.parse(localStorage.getItem(storageKey) || 'null');
        if (legacy?.expires>Date.now() && typeof legacy.token==='string') {
          legacyLogin=true;
          saved=legacy.token;
          savedName=legacy.name;
          remembered=true;
        } else if (legacy) {
          localStorage.removeItem(storageKey);
          if (typeof legacy.name==='string') indexedDB.deleteDatabase('virelo-viewer-'+room+'-'+legacy.name);
        }
      } catch { /* Storage may be disabled. */ }
    }
    if (saved && !device) device=await createDeviceKey();
    if (!closed) connect();
  }

  async function forget() {
    const previous=saved;
    const remove=remembered;
    saved='';
    device=undefined;
    remembered=false;
    if (!previous) return;
    const other=await deviceLogin(room,{previous}).catch(()=>undefined);
    if (other) return;
    try {
      if (remove) localStorage.removeItem(storageKey);
      if (savedName) indexedDB.deleteDatabase('virelo-viewer-'+room+'-'+savedName);
    } catch { /* Storage may be disabled. */ }
    savedName='';
  }

  async function logout() {
    if (loggingOut) return;
    loggingOut=true;
    const cleanup=forget();
    finishLogout=()=>{close();void cleanup.finally(()=>location.reload());};
    if (dc?.readyState!=='open') return finishLogout();
    timeout=setTimeout(finishLogout,1000);
    dc.send(JSON.stringify({type:'logout'}));
  }
  const path = '/media/peer/'+crypto.randomUUID()+'/';
  let videos = new Map<number,SharedVideo>();
  let incoming:Map<number,SharedVideo>|undefined;
  let identity:{name:string;displayName?:string;avatar?:string}|undefined;
  const pending = new Map<number,(data:ArrayBuffer|null,quality?:QualityBlock,restart?:boolean)=>void>();
  let peer:ReturnType<typeof createPeer>|undefined, dc:RTCDataChannel|undefined;
  let sequence = 0, closed = false, ready = false;
  let collectionsEnabled=false, lowerQuality=false, liveTvEnabled=false;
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
  const liveTv:TvRequest=async command=>{
    if(!liveTvEnabled)throw new Error('Please sign in again.');
    const result=await collection({op:'live-tv',command});
    if(!result.liveTv||!liveTvEnabled||closed)throw new Error('Please sign in again.');
    return result.liveTv;
  };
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

  function checkExpiry() {
    if (!expires || closed) return;
    clearTimeout(expiryTimer);
    const remaining=expires-Date.now();
    if (remaining>0) {
      expiryTimer=setTimeout(checkExpiry,Math.min(remaining,7*86400000));
      return;
    }
    void forget();
    close('expired');
  }

  function close(status?:'offline'|'failed'|'expired') {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    clearTimeout(expiryTimer);
    document.removeEventListener('visibilitychange',checkExpiry);
    password = '';
    window.removeEventListener('storage',changed);
    navigator.serviceWorker?.removeEventListener('message',stream);
    socket?.close();
    peer?.close();
    pending.forEach(resolve=>resolve(null));
    cancelCommands();
    pending.clear();
    videos.clear();
    if (status) update({status,remembered});
  }
  const openQuality:OpenQuality=(id,height,start,restart)=>{
    const stream=crypto.randomUUID();
    let first=true, cancelled=false;
    let pendingRequest:number|undefined;
    return {
      read:()=>new Promise((resolve,reject)=>{
        const failed=()=>reject(new Error('The selected quality could not be prepared.'));
        if (closed || cancelled || !ready || !videos.has(id)) return failed();
        const request=++sequence;
        pendingRequest=request;
        const timer=setTimeout(()=>{
          pendingRequest=undefined;
          pending.delete(request);
          reads.delete(request);
          failed();
        },25000);
        pending.set(request,(data,info,reset)=>{
          pendingRequest=undefined;
          clearTimeout(timer);
          if (reset && !cancelled) restart();
          if (!data || !info || !info.mime?.startsWith('video/mp4') || !Number.isFinite(info.through)) return failed();
          resolve({chunks:data.byteLength ? [new Uint8Array(data)] : [],mime:info.mime,through:info.through,done:info.done});
        });
        const message=JSON.stringify({type:'quality',request,id,stream,height,start:first?start:undefined});
        first=false;
        reads.set(request,message);
        if (!reconnecting && dc?.readyState==='open') dc.send(message);
      }),
      cancel() {
        cancelled=true;
        if (pendingRequest!==undefined) {
          const request=pendingRequest;
          pending.get(request)?.(null);
          pending.delete(request);
          reads.delete(request);
        }
        if (!closed && dc?.readyState==='open') dc.send(JSON.stringify({type:'cancel-quality',stream}));
      }
    };
  };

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
    if(msg.type==='live-tv-change' && ready && liveTvEnabled){
      if(typeof msg.id==='string')window.dispatchEvent(new CustomEvent('virelo-live-tv-change',{detail:msg.id}));
      return;
    }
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
    if (msg.type==='signed-out') return finishLogout?.();
    if (msg.type==='expired') {
      if (loggingOut) return;
      if (ready && expires<=Date.now()) return checkExpiry();
      if (ready) {
        close();
        await forget();
        location.reload();
        return;
      }
      await forget();
      clearTimeout(timeout);
      return update({status:'login'});
    }
    if (msg.type==='resume-challenge' && device && saved && typeof msg.nonce==='string') {
      const channel=dc;
      const signature=await signResume(device.privateKey,room,msg.nonce);
      if (channel===dc && !closed) channel?.send(JSON.stringify({type:'resume-proof',signature}));
      return;
    }
    if (msg.type === 'challenge' && password && typeof msg.salt === 'string' && typeof msg.nonce === 'string') {
      const derived = derive(password,msg.salt);
      password = '';
      if (msg.deviceKey && msg.deviceKey!==device?.publicKey) return close('failed');
      const context=room+'/'+msg.nonce+(msg.deviceKey ? '/'+msg.deviceKey : '');
      const signature=await proof(await derived,context);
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
      liveTvEnabled=collectionsEnabled && msg.liveTv===true && msg.name==='admin';
      lowerQuality=msg.lowerQuality===true;
      publication=msg.publication;
      const previous=legacyLogin ? undefined : saved || undefined;
      legacyLogin=false;
      if (!Number.isSafeInteger(msg.expires)) return close('failed');
      expires=msg.expires;
      saved=msg.token;
      savedName=msg.name;
      if (!ready && remember && device && msg.deviceBound===true) {
        const login:DeviceLogin={privateKey:device.privateKey,publicKey:device.publicKey,
          token:saved,expires:msg.expires,name:savedName};
        const stored=await deviceLogin(room,{previous,next:login}).catch(()=>undefined);
        remembered=stored?.token===saved;
        try {
          if (remembered) localStorage.setItem(storageKey,JSON.stringify({deviceBound:true}));
          else if (!stored) localStorage.removeItem(storageKey);
        } catch { /* The device key can remain usable without tab notifications. */ }
        if (closed) return;
      }
      checkExpiry();
      if (closed) return;
      document.addEventListener('visibilitychange',checkExpiry);
      attempts=0;
      reconnecting=false;
      identity={name:msg.name,displayName:typeof msg.displayName==='string'?msg.displayName:undefined,
        avatar:typeof msg.avatar==='string' && msg.avatar.length<=12288?msg.avatar:undefined};
      videos=incoming;
      incoming=undefined;
      if (ready) {
        update({status:'ready',...identity,policy:msg.policy,videos:[...videos.values()]});
        if(liveTvEnabled)window.dispatchEvent(new CustomEvent('virelo-live-tv-change',{detail:null}));
        for (const message of reads.values()) dc?.send(message);
        return;
      }
      ready = true;
      navigator.serviceWorker?.addEventListener('message',stream);
      update({status:'ready',...identity,policy:msg.policy,videos:[...videos.values()]});
    } else if (msg.type === 'end') {
      pending.get(msg.request)?.(msg.ok ? chunks.buffer.slice(0,bytes) : null,msg.quality,msg.restart);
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
    const hello=name ? {type:'login',name,remember} : {type:'resume',token:saved};
    const message=JSON.stringify({...hello,collections:true,liveTv:true,deviceKey:device?.publicKey});
    if (dc && name) {
      dc.send(message);
      return;
    }
    try {
      const current=createPeer(ws,'',channel=>{
        dc=channel;
        let receiving=Promise.resolve();
        channel.onmessage=({data})=>{
          receiving=receiving.then(()=>{if (dc===channel) return receive(data);}).catch(()=>close('failed'));
        };
        channel.send(message);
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
    ws.onclose=event=>{
      if (event.code===4403 && !closed && socket===ws) return close('offline');
      if (dc?.readyState==='open' && ready && !reconnecting) return;
      if (!saved && !password) return close('offline');
      retry(ws);
    };
    ws.onmessage=({data})=>{
      if (closed || socket!==ws) return;
      const msg=JSON.parse(data);
      if (msg.type==='hosting-disabled') return close('offline');
      if (msg.room===room) {
        clearTimeout(timeout);
        if (saved) {
          timeout=setTimeout(()=>retry(ws),30000);
          negotiate(ws);
        } else update({status:'login'});
      } else peer?.receive(msg);
    };
  }
  void restore().catch(()=>close('failed'));
  window.addEventListener('storage',changed);
  return {
    path, close, logout, thumbnail, room,
    async readBlock(id:number, offset:number, length:number) {
      const video=videos.get(id);
      if (!video || !Number.isSafeInteger(offset) || offset<0 || !Number.isSafeInteger(length)
          || length<1 || length>blockSize || offset+length>video.size) return null;
      return read(id,offset,length);
    },
    get openQuality() { return lowerQuality ? openQuality : undefined; },
    get collection() { return collectionsEnabled ? collection : undefined; },
    get liveTv() { return liveTvEnabled ? liveTv : undefined; },
    forget,
    async login(name:string,secret:string,saveLogin:boolean) {
      if (closed || !name) return;
      remember=saveLogin;
      update({status:'pending'});
      try {
        device=await createDeviceKey();
        if (closed) return;
        password=secret;
        negotiate(socket,name);
      } catch { close('failed'); }
    }
  };
}
