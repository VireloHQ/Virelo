import { IPTV_MAX_BYTES, iptvStreamChannel, iptvUrl, parseIptvChannels,
  type IptvChannel, type IptvSourceInfo, type IptvStream } from '@virelo/core/iptv';
import { change, channels, localLiveTv } from '../iptv-local';

// Large imports use acknowledged chunks, never a single oversized data-channel
// message. A partial import belongs to one authenticated connection only.
export const importChunkSize=65536;
export type TvCommand =
  | {action:'sources'}
  | {action:'channels';id:string;offset:number}
  | {action:'import';name:string;from?:string;text:string;offset:number;last:boolean}
  | {action:'add';stream:IptvStream}
  | {action:'edit';id:string;stream:IptvStream}
  | {action:'remove';id:string};
export type TvResult = {sources?:IptvSourceInfo[];channels?:IptvChannel[];more?:boolean;source?:IptvSourceInfo};
export type TvRequest = (command:TvCommand)=>Promise<TvResult>;

function sourceName(value:string) {
  if(typeof value!=='string'||!value.trim()||value.length>120) throw new Error('Enter a channel name.');
  return value.trim();
}

export function hostLiveTv(isAdmin:()=>boolean):TvRequest {
  let partial='';
  return async command=>{
    if(!isAdmin())throw new Error('Please sign in again.');
    if((command.action==='channels'||command.action==='edit'||command.action==='remove') &&
      (typeof command.id!=='string'||!command.id||command.id.length>64))
      throw new Error('Playlist not found.');
    switch(command.action){
      case 'sources':return {sources:await localLiveTv.sources()};
      case 'channels':{
        const {id,offset}=command;
        if(!Number.isSafeInteger(offset)||offset<0)throw new Error('Playlist not found.');
        const list=await channels(id);
        if(!list||offset>=list.length)throw new Error('Playlist not found.');
        // Stay below the existing collection response limit even for long URLs.
        const page:IptvChannel[]=[];
        let size=0;
        for(let i=offset;i<list.length && size<500000;i++){
          size+=JSON.stringify(list[i]).length;
          page.push(list[i]);
        }
        return {channels:page,more:offset+page.length<list.length};
      }
      case 'remove':
        await change({id:command.id,name:''},undefined,false,isAdmin);
        return {};
      case 'add':
      case 'edit':{
        if(typeof command.stream?.streamUrl!=='string')throw new Error('Use an HTTPS link for a single HLS stream.');
        const name=sourceName(command.stream.name);
        const source={id:command.action==='edit'?command.id:crypto.randomUUID(),name};
        await change(source,[iptvStreamChannel(name,command.stream.streamUrl)],command.action==='edit',isAdmin);
        return {source};
      }
      case 'import':{
        if(command.offset===0)partial='';
        if(command.offset!==partial.length||typeof command.text!=='string'||command.text.length>importChunkSize||
          partial.length+command.text.length>IPTV_MAX_BYTES||typeof command.last!=='boolean'){
          partial='';
          throw new Error('This playlist is too large.');
        }
        partial+=command.text;
        if(!command.last)return {};
        const text=partial;
        partial='';
        const source={id:crypto.randomUUID(),name:sourceName(command.name)};
        // Only resolve relative links here. Never fetch a guest-supplied URL on the host.
        const from=typeof command.from==='string' ? iptvUrl(command.from)?.href : undefined;
        if(command.from!==undefined && !from)throw new Error('Enter an HTTPS playlist link.');
        await change(source,parseIptvChannels(text,source.name,from),false,isAdmin);
        return {source};
      }
      default:throw new Error('Playlist not found.');
    }
  };
}
