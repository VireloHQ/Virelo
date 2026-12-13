import { getStoredMedia, hasLibraryAccess, listCatalogMedia, localMediaFile, storedThumbnail } from '../local-library';
import type { Library } from '../types';
import { libraryKey, proof, randomSalt, type Account } from './accounts';
import { blockSize, type SharedVideo } from './peer';
import { tokenDigest, type startPublication } from './publication';

export async function snapshot(selected:Library[]) {
  const libraries = new Map(selected.map(lib=>[lib.id,lib]));
  const videos = new Map<number,{library:Library; mtime:number; video:SharedVideo}>();
  for (const item of await listCatalogMedia()) {
    const library = libraries.get(item.library_id);
    if (!library || !item.size) continue;
    videos.set(item.id,{
      library,mtime:item.mtime,
      video:{id:item.id,libraryId:library.id,library:library.label.slice(0,200),title:item.title.slice(0,300),
        kind:item.kind,width:item.width,height:item.height,year:item.year,series:item.series_title?.slice(0,300)??null,season:item.season,episode:item.episode,
        duration:item.duration,size:item.size,container:item.container ?? ''}
    });
  }
  return videos;
}

type Catalog = Awaited<ReturnType<typeof snapshot>>;
export function serve(dc:RTCDataChannel, room:string, accounts:Account[], videos:Catalog, allow:()=>boolean, close:()=>void, store:ReturnType<typeof startPublication>, onReady:(username:string,digest:string)=>void) {
  const {sessions,persist,publication}=store;
  let digest = '';
  let token = '';
  let challenge:{nonce:string; account?:Account}|undefined;
  let access:Catalog|undefined;
  let queue = Promise.resolve(), pending = 0;
  const timer = setTimeout(close,60_000);
  dc.addEventListener('close',()=>clearTimeout(timer));
  const send = (data:object) => dc.send(JSON.stringify(data));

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

  async function handle(data:string) {
    const message = JSON.parse(data);
    await writable();
    if (!access) {
      if (message.type === 'login' && typeof message.name === 'string' && !challenge) {
        if (!allow()) return send({type:'busy'});
        const account = accounts.find(user=>user.name === message.name);
        const nonce = crypto.randomUUID();
        challenge = {nonce,account};
        return send({type:'challenge',nonce,salt:account?.salt ?? randomSalt()});
      }
      let account:Account;
      const now=Date.now();
      for (const [id,saved] of sessions) if (saved.expires<=now) sessions.delete(id);
      if (message.type==='resume') {
        if (typeof message.token!=='string') return close();
        digest=await tokenDigest(message.token);
        const saved = sessions.get(digest);
        if (!saved) return send({type:'expired'});
        token=message.token;
        account=saved.account;
      } else {
        if (message.type !== 'proof' || typeof message.signature !== 'string' || !challenge) return close();
        const pending = challenge;
        challenge = undefined;
        if (!pending.account || !await proof(pending.account.verifier,room+'/'+pending.nonce,message.signature)) return send({type:'denied'});
        account=pending.account;
        token=crypto.randomUUID()+crypto.randomUUID();
        if (sessions.size>=128) sessions.delete(sessions.keys().next().value!);
        digest=await tokenDigest(token);
        sessions.set(digest,{account,expires:now+7*86400000});
        persist();
      }
      clearTimeout(timer);
      const allowed = new Set<string>();
      for (const {library} of videos.values()) {
        const key = libraryKey(library);
        if (allowed.has(key) || (account.name !== 'admin' && !account.libraries.includes(key))) continue;
        if (!await hasLibraryAccess(library.id,library.created_at)) return close();
        allowed.add(key);
      }
      access = new Map();
      for (const [id,entry] of videos) {
        if (!allowed.has(libraryKey(entry.library))) continue;
        access.set(id,entry);
        await writable();
        send({type:'video',video:entry.video});
      }
      if (!sessions.has(digest)) return close();
      send({type:'ready',token,publication,name:account.name,expires:sessions.get(digest)?.expires});
      return onReady(account.name,digest);
    }

    if (message.type==='logout') { sessions.delete(digest); persist(); return send({type:'signed-out'}); }
    if ((sessions.get(digest)?.expires ?? 0)<=Date.now()) return close();
    const {id,request,offset,length,type} = message;
    if (!Number.isSafeInteger(request) || !(type === 'read' || type === 'thumbnail')) return close();
    const entry = access.get(id);
    const missing = () => send({type:'end',request,ok:false});
    if (!entry) return missing();
    // Requests carry opaque IDs and byte ranges only. Never accept a path from a viewer.
    const item = await getStoredMedia(id);
    if (!item || item.mtime !== entry.mtime || item.size !== entry.video.size ||
        item.library_id !== entry.library.id || !await hasLibraryAccess(item.library_id,entry.library.created_at)) return missing();
    let bytes:ArrayBuffer;
    try {
      if (type === 'thumbnail') {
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
      dc.send(bytes.slice(i,i+16384));
    }
    send({type:'end',request,ok:true});
  }

  dc.onmessage = ({data}) => {
    if (typeof data !== 'string' || data.length > 1024 || ++pending > 40) return close();
    queue = queue.then(async()=>{
      if (dc.readyState === 'open') await handle(data);
      pending--;
    }).catch(close);
  };
}
