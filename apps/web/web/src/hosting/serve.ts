import { getStoredMedia, hasLibraryAccess, listCatalogMedia, localMediaFile, playbackPolicy, readSettings, storedThumbnail } from '../local-library';
import { peerEncoder, supportsSharedQuality, type QualityBlock } from './quality';
import { sharedFolder } from './folders';
import type { Library } from '../types';
import { canView, currentAccount, libraryKey, proof, randomSalt, type Account } from './accounts';
import { accountSnapshot, handleCollection, ownerKey, type CollectionChange, type CollectionResult } from './collections';
import { blockSize, splitCollection, type SharedVideo } from './peer';
import { importDeviceKey, verifyResume } from './device';
import { lifetime, tokenDigest, type startPublication } from './publication';
import { hostLiveTv } from './live-tv';
import { watchLocalTv } from '../iptv-local';

export async function snapshot(selected:Library[]) {
  const libraries = new Map(selected.map(lib=>[lib.id,lib]));
  const videos = new Map<number,{library:Library; mtime:number; video:SharedVideo}>();
  for (const item of await listCatalogMedia()) {
    const library = libraries.get(item.library_id);
    if (!library || !item.size) continue;
    videos.set(item.id,{
      library,mtime:item.mtime,
      video:{...sharedFolder(item.folder,library.folderLabels),id:item.id,addedAt:item.added_at,libraryId:library.id,library:library.label.slice(0,200),title:item.title.slice(0,300),
        overview:item.overview?.slice(0,3000),genres:item.genres?.slice(0,800),
        kind:item.kind,width:item.width,height:item.height,year:item.year,series:item.series_title?.slice(0,300)??null,season:item.season,episode:item.episode,
        duration:item.duration,size:item.size,container:item.container ?? ''}
    });
  }
  return videos;
}

type Catalog = Awaited<ReturnType<typeof snapshot>>;
export function serve(dc:RTCDataChannel, room:string, videos:Catalog, allow:()=>boolean, close:()=>void, store:ReturnType<typeof startPublication>, canServe:()=>boolean, onReady:(account:Account,digest:string)=>void) {
  const {publication}=store;
  const encoder=peerEncoder();
  let lowerQuality=false;
  dc.addEventListener('close',()=>encoder.stop());
  let digest = '';
  let token = '';
  let challenge:{nonce:string;account?:Account;deviceKey?:string;remember:boolean}|undefined;
  let resumeNonce:string|undefined;
  const current = () => canServe() ? store.current(digest) : undefined;
  const valid = () => dc.readyState==='open' && !!current();
  let authenticated=false;
  let collectionsEnabled=false;
  let liveTvEnabled=false;
  const canManageTv=()=>authenticated && liveTvEnabled && valid() && current()?.account.name==='admin';
  const liveTv=hostLiveTv(canManageTv);
  let queue = Promise.resolve(), pending = 0;
  const timer = setTimeout(close,60_000);
  dc.addEventListener('close',()=>clearTimeout(timer));
  function send(data:object) {
    if (!canServe() || authenticated && !valid()) return close();
    dc.send(JSON.stringify(data));
  }

  async function writable() {
    if (dc.bufferedAmount > 512*1024) {
      await new Promise<void>((resolve,reject)=>{
        const abort = () => { cleanup(); reject(); };
        const ready = () => { cleanup(); resolve(); };
        const timeout = setTimeout(abort,20_000);
        function cleanup() {
          clearTimeout(timeout);
          dc.removeEventListener('close',abort);
          dc.removeEventListener('bufferedamountlow',ready);
        }
        dc.bufferedAmountLowThreshold = 128*1024;
        dc.addEventListener('bufferedamountlow',ready);
        dc.addEventListener('close',abort);
      });
    }
    if (dc.readyState !== 'open') throw new Error();
  }

  // Recheck the live allowlist after asynchronous file reads and send-buffer waits.
  function authorized(id:number) {
    const session=current();
    const entry=videos.get(id);
    return entry && session && canView(session.account,libraryKey(entry.library)) ? entry : undefined;
  }

  const visible=new Set<number>();
  const allowed=(id:number)=>visible.has(id) && !!authorized(id);
  const libraryAllowed=(id:number)=>{
    for (const mediaId of visible) if (authorized(mediaId)?.library.id===id) return true;
    return false;
  };
  const changed=(event:Event)=>{
    const change=(event as CustomEvent<CollectionChange>).detail;
    const account=current()?.account;
    const global=change.field==='hideInShorts' || change.policy!==undefined;
    if (!account || (!global && change.owner!==ownerKey(account))) return;
    queue=queue.then(()=>{
      if (!valid()) return;
      if (change.id!==undefined && !allowed(change.id)) return;
      if (change.libraryId!==undefined && !libraryAllowed(change.libraryId)) return;
      const {id,liked,likedAt,progress,libraryId,field,hidden,queue,policy,appearance}=change;
      send({type:'collection-change',id,liked,likedAt,progress,libraryId,field,hidden,queue,policy,appearance});
    }).catch(close);
  };
  dc.addEventListener('close',()=>window.removeEventListener('virelo-collection',changed));

  async function sendCatalog(initial:boolean) {
    const permissions=new Map<string,boolean>();
    const account=current()?.account;
    if (!account || !valid()) return close();
    if (initial && collectionsEnabled) window.addEventListener('virelo-collection',changed);
    const personal=collectionsEnabled ? await accountSnapshot(account) : undefined;
    visible.clear();
    if (!initial) send({type:'catalog-start'});
    for (const [id,entry] of [...videos]) {
      const key=libraryKey(entry.library);
      if (!canView(account,key)) continue;
      if (!permissions.has(key)) permissions.set(key,await hasLibraryAccess(entry.library.id,entry.library.created_at));
      if (!permissions.get(key)) continue;
      await writable();
      if (authorized(id)===entry) {
        visible.add(id);
        send({type:'video',video:{...entry.video,...personal?.(id,entry.library.id)}});
      }
    }
    if (!current()) return close();
    if (!initial) return send({type:'catalog-end'});
    lowerQuality=await supportsSharedQuality();
    const policy=playbackPolicy(await readSettings());
    const login=current();
    if (!login) return close();
    if (canManageTv()) {
      const unsubscribe=watchLocalTv(id=>{
        if (canManageTv()) send({type:'live-tv-change',id});
      });
      dc.addEventListener('close',unsubscribe,{once:true});
    }
    send({type:'ready',policy,lowerQuality,collections:collectionsEnabled,liveTv:canManageTv(),token,publication,
      name:account.name,displayName:account.displayName,avatar:account.avatar,
      expires:login.expires,deviceBound:!!login.deviceKey});
    onReady(account,digest);
  }

  let partial='';
  let partialRequest:number|undefined;
  async function handle(data:string) {
    const message = JSON.parse(data);
    await writable();
    if (!canServe()) return close();
    if (!authenticated) {
      if (message.type==='login' || message.type==='resume') {
        if (challenge || resumeNonce) return close();
        collectionsEnabled=message.collections===true;
        liveTvEnabled=collectionsEnabled && message.liveTv===true;
        if (message.deviceKey!==undefined) {
          if (typeof message.deviceKey!=='string' || message.deviceKey.length!==88) return close();
          await importDeviceKey(message.deviceKey);
        }
      }
      if (message.type==='login' && typeof message.name==='string') {
        if (!allow()) return send({type:'busy'});
        const account=store.accounts.find(user=>user.enabled!==false && user.name===message.name);
        const nonce=crypto.randomUUID();
        challenge={nonce,account,deviceKey:message.deviceKey,remember:message.remember!==false};
        return send({type:'challenge',nonce,salt:account?.salt ?? randomSalt(),deviceKey:message.deviceKey});
      }
      if (message.type==='resume') {
        if (typeof message.token!=='string' || !message.token) return close();
        const candidate=await tokenDigest(message.token);
        const login=await store.resume(candidate);
        if (!login) return send({type:'expired'});
        digest=candidate;
        token=message.token;
        if (login.deviceKey) {
          resumeNonce=crypto.randomUUID();
          return send({type:'resume-challenge',nonce:resumeNonce});
        }
        // Upgrade a previously issued bearer login on its first successful return.
        if (message.deviceKey) await store.register(digest,{...login,deviceKey:message.deviceKey});
      } else if (message.type==='resume-proof' && resumeNonce) {
        const nonce=resumeNonce;
        resumeNonce=undefined;
        const login=current();
        if (!login?.deviceKey || typeof message.signature!=='string' ||
          !await verifyResume(login.deviceKey,room,nonce,message.signature) || current()!==login) {
          return send({type:'expired'});
        }
      } else {
        if (message.type!=='proof' || typeof message.signature!=='string' || !challenge) return close();
        const pending=challenge;
        challenge=undefined;
        const context=room+'/'+pending.nonce+(pending.deviceKey ? '/'+pending.deviceKey : '');
        if (!pending.account || !await proof(pending.account.verifier,context,message.signature)) return send({type:'denied'});
        const account=pending.account;
        token=crypto.randomUUID()+crypto.randomUUID();
        digest=await tokenDigest(token);
        if (!currentAccount(store.accounts,account) || dc.readyState!=='open') return send({type:'denied'});
        await store.register(digest,{account,expires:Date.now()+lifetime,deviceKey:pending.deviceKey,
          temporary:!pending.remember || !pending.deviceKey});
      }
      clearTimeout(timer);
      authenticated=true;
      return sendCatalog(true);
    }

    const session=current();
    if (!session || dc.readyState!=='open') return close();
    if (message.type==='logout') {
      send({type:'signed-out'});
      store.revoke(digest);
      return;
    }
    const {id,request,offset,length,type} = message;
    if (type==='collection' && collectionsEnabled) {
      if (typeof message.part!=='string' || !Number.isSafeInteger(request) || partial.length+message.part.length>530000) return close();
      if (partialRequest!==undefined && partialRequest!==request) return close();
      partialRequest=request;
      partial+=message.part;
      if (!message.last) return;
      const command=JSON.parse(partial);
      partial='';
      partialRequest=undefined;
      const account=session.account;
      try {
        const result:CollectionResult=command.op==='live-tv'
          ? {rows:[],liveTv:await liveTv(command.command)}
          : await handleCollection(account,command,allowed,valid,libraryAllowed);
        for (const frame of splitCollection(request,result)) {
          await writable();
          if (!valid() || (command.op==='live-tv' && !canManageTv())) return;
          if (result.rows.some(row=>row.mediaIds.some(id=>!allowed(id))) ||
              result.queues?.some(row=>row.state.sourceIds.some(id=>!allowed(id)))) {
            throw new Error('One or more videos are unavailable.');
          }
          dc.send(frame);
        }
      } catch (error) {
        if (valid()) send({type,request,error:error instanceof Error && (error.name==='Error' || error.name==='PlaylistValueError') ? error.message : 'Could not save the playlist.'});
      }
      return;
    }
    if (type==='cancel-quality') {
      if (typeof message.stream==='string') encoder.stop(message.stream);
      return;
    }
    if (!Number.isSafeInteger(request) || !['read','thumbnail','quality'].includes(type)) return close();
    const entry = authorized(id);
    const missing = () => {
      if (type==='quality') encoder.stop(message.stream);
      send({type:'end',request,ok:false});
    };
    if (!entry) return missing();
    const item = await getStoredMedia(id);
    if (!item || item.mtime !== entry.mtime || item.size !== entry.video.size ||
        item.library_id !== entry.library.id || !await hasLibraryAccess(item.library_id,entry.library.created_at)) return missing();
    let bytes:ArrayBuffer;
    let quality:QualityBlock|undefined;
    try {
      if (type==='quality') {
        if (!lowerQuality || !allowed(id)) return missing();
        const file=await localMediaFile(id);
        if (file.size!==item.size || file.lastModified!==item.mtime || authorized(id)!==entry) return missing();
        const block=await encoder.pull(file,entry.video,message.stream,message.height,message.start);
        if (authorized(id)!==entry) return missing();
        if (!block) return send({type:'end',request,ok:false,restart:true});
        bytes=block.bytes;
        quality=block.info;
      } else if (type === 'thumbnail') {
        const image = await storedThumbnail(id);
        if (!image || image.size > blockSize) return missing();
        bytes = await image.arrayBuffer();
      } else {
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(length) ||
            length < 1 || length > blockSize || offset+length > item.size) return missing();
        const file = await localMediaFile(id);
        if (file.size !== item.size || file.lastModified !== item.mtime) return missing();
        bytes = await file.slice(offset,offset+length).arrayBuffer();
      }
    } catch { return missing(); }
    // Ordered responses never interleave. Bound both SCTP messages and the send buffer.
    for (let i=0;i<bytes.byteLength;i+=16384) {
      await writable();
      if (authorized(id)!==entry) return missing();
      dc.send(bytes.slice(i,i+16384));
    }
    send({type:'end',request,ok:true,quality});
  }

  dc.onmessage = ({data}) => {
    if (typeof data !== 'string' || data.length > (authenticated ? 52000 : 1024) || ++pending > (authenticated ? 80 : 40)) return close();
    queue = queue.then(async()=>{
      if (dc.readyState === 'open') await handle(data);
      pending--;
    }).catch(close);
  };

  // Serialize catalog updates with binary replies so they cannot split a range.
  return (keys:string[])=>{
    if (encoder.video && authorized(encoder.video.id)?.video!==encoder.video) encoder.stop();
    const session=current();
    if (!authenticated || !valid() || !session || !keys.some(key=>canView(session.account,key))) return;
    queue=queue.then(async()=>{
      if (dc.readyState==='open') await sendCatalog(false);
    }).catch(close);
  };
}
