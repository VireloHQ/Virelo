import { IPTV_CHECK_TIMEOUT_MS,IPTV_MAX_BYTES,IPTV_MAX_SOURCES,iptvStreamChannel,iptvUrl,parseIptvChannels,sniffIptvManifest,type IptvCachedCheck,type IptvChannel,type IptvCheckResult,type IptvSourceInfo } from '@virelo/core/iptv';
import type { LiveTvService } from '@virelo/web-ui/components/LiveTv.tsx';

function open() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('virelo-live-tv',2);
    request.onupgradeneeded=event=>{
      if(event.oldVersion===0){
        request.result.createObjectStore('sources',{keyPath:'id'});
        request.result.createObjectStore('channels');
      }
      request.result.createObjectStore('checks',{keyPath:['sourceId','index']});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(new Error('Could not open browser storage.'));
  });
}
const checkRange=(id:string)=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);

async function read<T>(store:string,key?:string|IDBKeyRange) {
  const db=await open();
  try{return await new Promise<T>((resolve,reject)=>{
    const object=db.transaction(store).objectStore(store);
    const request=typeof key==='string'?object.get(key):object.getAll(key);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(new Error('Could not open browser storage.'));
  });}finally{db.close();}
}
export function watchLocalTv(notify:(id:string)=>void) {
  if(typeof BroadcastChannel==='undefined') return ()=>{};
  const updates=new BroadcastChannel('virelo-live-tv-changes');
  updates.onmessage=event=>{ if(typeof event.data==='string') notify(event.data); };
  return ()=>updates.close();
}

export async function change(source:IptvSourceInfo,channels?:IptvChannel[],edit=false,valid=()=>true) {
  const db=await open();
  try{await new Promise<void>((resolve,reject)=>{
    if(!valid())return reject(new Error('Please sign in again.'));
    const transaction=db.transaction(['sources','channels','checks'],'readwrite');
    const sources=transaction.objectStore('sources'),entries=transaction.objectStore('channels');
    let error='Could not open browser storage.';
    transaction.oncomplete=()=>resolve();
    transaction.onabort=()=>reject(new Error(error));
    if(channels&&edit){
      const current=entries.get(source.id);
      current.onsuccess=()=>{
        if(!valid()){transaction.abort();return;}
        if(current.result?.length!==1){error='Playlist not found.';transaction.abort();return;}
        sources.put(source);
        entries.put([{...channels[0],groups:current.result[0].groups}],source.id);
        transaction.objectStore('checks').delete(checkRange(source.id));
      };
    }else if(channels){
      const count=sources.count();
      count.onsuccess=()=>{
        if(!valid()){transaction.abort();return;}
        if(count.result>=IPTV_MAX_SOURCES){error='Remove a playlist before adding another.';transaction.abort();return;}
        sources.add(source);entries.add(channels,source.id);
      };
    }else {sources.delete(source.id);entries.delete(source.id);transaction.objectStore('checks').delete(checkRange(source.id));}
  });}finally{db.close();}
  if(typeof BroadcastChannel!=='undefined'){
    const updates=new BroadcastChannel('virelo-live-tv-changes');
    updates.postMessage(source.id);
    updates.close();
  }
}
async function saveCheck(sourceId:string,editedUrl:string|undefined,result:IptvCachedCheck) {
  const db=await open();
  try{return await new Promise<boolean>((resolve,reject)=>{
    // Only one-channel sources can be edited. Don't clone a full playlist for each result.
    const ownerStore=editedUrl===undefined?'sources':'channels';
    const transaction=db.transaction([ownerStore,'checks'],'readwrite');
    const owner=transaction.objectStore(ownerStore);
    const current=editedUrl===undefined?owner.getKey(sourceId):owner.get(sourceId);
    let saved=false;
    current.onsuccess=()=>{
      if(editedUrl===undefined ? current.result===undefined : current.result?.[result.index]?.url!==editedUrl)return;
      transaction.objectStore('checks').put({...result,sourceId});
      saved=true;
    };
    transaction.oncomplete=()=>resolve(saved);
    transaction.onabort=()=>reject(transaction.error);
  });}finally{db.close();}
}
export async function fetchPlaylist(value:string){
  const url=iptvUrl(value);
  if(!url)throw new Error('Enter an HTTPS playlist link.');
  const error=()=>new Error('Could not load this playlist. Check that the server allows browser access.');
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(20000)}).catch(()=>{throw error();});
  const final=iptvUrl(response.url),reader=response.body?.getReader();
  if(!response.ok||!final||!reader){await reader?.cancel();throw error();}
  const decoder=new TextDecoder();
  let text='',bytes=0;
  try{
    for(;;){
      const {done,value}=await reader.read().catch(()=>{throw error();});
      if(done)break;
      if((bytes+=value.length)>IPTV_MAX_BYTES)throw new Error('This playlist is too large.');
      text+=decoder.decode(value,{stream:true});
    }
    return {text:text+decoder.decode(),url:final.href};
  }finally{await reader.cancel().catch(()=>{});}
}
export const channels=(id:string)=>read<IptvChannel[]|undefined>('channels',id);
export async function probe(url:URL,signal:AbortSignal):Promise<IptvCheckResult> {
  const started=performance.now();
  try{
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
      signal:AbortSignal.any([signal,AbortSignal.timeout(IPTV_CHECK_TIMEOUT_MS)])});
    const reader=response.body?.getReader();
    try{
      if(!response.ok||!iptvUrl(response.url)||!reader||!await sniffIptvManifest(async()=>(await reader.read()).value))
        return {status:'unavailable'};
      return {status:'responding',milliseconds:Math.max(1,Math.round(performance.now()-started))};
    }finally{void reader?.cancel().catch(()=>{});}
  }catch{return {status:'unconfirmed'};}
}
// Reuse the IndexedDB read for the lifetime of the check, not across playlist sessions.
const checkLists=new WeakMap<AbortSignal,{id:string;list:Promise<IptvChannel[]|undefined>}>();
export const localLiveTv:LiveTvService={
  sources:()=>read<IptvSourceInfo[]>('sources'),
  channels:async id=>{
    const [entries,checks]=await Promise.all([channels(id),read<IptvCachedCheck[]>('checks',checkRange(id))]);
    return {channels:(entries??[]).map(({name,groups})=>({name,groups})),checks};
  },
  add:async input=>{
    const source={id:crypto.randomUUID(),name:input.name};
    if(input.streamUrl!==undefined)await change(source,[iptvStreamChannel(source.name,input.streamUrl)]);
    else{
      const loaded=input.url?await fetchPlaylist(input.url):{text:input.text??'',url:undefined};
      await change(source,parseIptvChannels(loaded.text,source.name,loaded.url));
    }
    return source;
  },
  stream:async id=>{
    const entries=await channels(id);
    if(entries?.length!==1)throw new Error('Playlist not found.');
    const name=entries[0].name||(await read<IptvSourceInfo|undefined>('sources',id))?.name||'';
    return {name,streamUrl:entries[0].url};
  },
  updateStream:async (id,{name,streamUrl})=>{
    const source={id,name:name.trim().slice(0,120)};
    if(!source.name)throw new Error('Enter a channel name.');
    await change(source,[iptvStreamChannel(source.name,streamUrl.trim())],true);
    return source;
  },
  remove:id=>change({id,name:''}),
  check:async (id,index,signal)=>{
    let stored=checkLists.get(signal);
    if(stored?.id!==id){
      stored={id,list:channels(id)};
      checkLists.set(signal,stored);
    }
    const list=await stored.list,channel=list?.[index];
    signal.throwIfAborted();
    const url=channel&&iptvUrl(channel.url);
    if(!url)return {status:'unavailable'};
    const result=await probe(url,signal);
    signal.throwIfAborted();
    const checked={...result,checkedAt:Date.now()};
    const saved=await saveCheck(id,list?.length===1?channel.url:undefined,{...checked,index}).catch(()=>true);
    return saved?checked:{status:'unconfirmed'};
  },
  play:async (id,index)=>{
    const channel=(await channels(id))?.[index];
    if(!channel)throw new Error('Playlist not found.');
    return {url:channel.url};
  }
};
