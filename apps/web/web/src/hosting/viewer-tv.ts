import { IPTV_MAX_BYTES, IPTV_MAX_CHANNELS, iptvUrl, type IptvChannel, type IptvSourceInfo } from '@virelo/core/iptv';
import type { LiveTvService } from '@virelo/web-ui/components/LiveTv.tsx';
import { fetchPlaylist, probe } from '../iptv-local';
import { importChunkSize, type TvRequest } from './live-tv';

// Only the same-origin Live TV frame gets the narrow, authenticated RPC.
// Provider requests stay inside the frame and URLs never enter the local DB.
export type TvFrame=HTMLIFrameElement & {hostTv?:TvRequest};

export function viewerTv(request:TvRequest):LiveTvService {
  const loaded=new Map<string,IptvChannel[]>();
  const missing=()=>new Error('Playlist not found.');
  function saved(source?:IptvSourceInfo){
    if(!source?.id)throw missing();
    return source;
  }
  function channel(id:string,index:number){
    const entry=loaded.get(id)?.[index];
    const url=entry && iptvUrl(entry.url);
    if(!url)throw missing();
    return url;
  }
  return {
    sources:async()=> (await request({action:'sources'})).sources??[],
    async channels(id){
      const list:IptvChannel[]=[];
      for(;;){
        const page=await request({action:'channels',id,offset:list.length});
        if(!page.channels?.length||list.length+page.channels.length>IPTV_MAX_CHANNELS)throw missing();
        for(const entry of page.channels){
          if(typeof entry.name!=='string'||!Array.isArray(entry.groups)||!entry.groups.every(group=>typeof group==='string')||
            typeof entry.url!=='string'||!iptvUrl(entry.url))throw missing();
          list.push(entry);
        }
        if(!page.more)break;
      }
      loaded.set(id,list);
      return {channels:list.map(({name,groups})=>({name,groups})),checks:[]};
    },
    async add(input){
      const {name,streamUrl}=input;
      if(streamUrl!==undefined)return saved((await request({action:'add',stream:{name,streamUrl}})).source);
      const {text,url:from}=input.url?await fetchPlaylist(input.url):{text:input.text??'',url:undefined};
      if(new TextEncoder().encode(text).length>IPTV_MAX_BYTES)throw new Error('This playlist is too large.');
      for(let offset=0;;offset+=importChunkSize){
        const last=offset+importChunkSize>=text.length;
        const result=await request({action:'import',name,from,offset,text:text.slice(offset,offset+importChunkSize),last});
        if(last)return saved(result.source);
      }
    },
    async stream(id){
      const entry=loaded.get(id);
      if(entry?.length!==1)throw missing();
      return {name:entry[0].name,streamUrl:channel(id,0).href};
    },
    async updateStream(id,stream){
      return saved((await request({action:'edit',id,stream})).source);
    },
    async remove(id){await request({action:'remove',id});loaded.delete(id);},
    async check(id,index,signal){
      const result=await probe(channel(id,index),signal);
      signal.throwIfAborted();
      return {...result,checkedAt:Date.now()};
    },
    async play(id,index){return {url:channel(id,index).href};},
    subscribe(notify){
      const changed=(event:Event)=>{
        const id=(event as CustomEvent<string|null>).detail;
        if(id===null)loaded.clear();else loaded.delete(id);
        notify(id);
      };
      window.parent.addEventListener('virelo-live-tv-change',changed);
      return ()=>window.parent.removeEventListener('virelo-live-tv-change',changed);
    }
  };
}
