import { parseQueueSession, restrictQueueSession, validQueueSessionKey, type QueueSession } from '@virelo/core/queue-session';
import { cacheLibraryVisibility, hiddenShortsLibraries, openDatabase, writeSettings, type PlaybackPolicy, type VisibilityField } from '../local-library';
import { readQueues, writeQueue } from '../local-queue-sessions';
import { isAppearance, normalizeAppearance, type Appearance } from '../utils/appearance';
import { readAppearance, writeAppearance } from '../utils/appearance-storage';
import type { SharedProgress } from './peer';
import type { MediaItem, Library } from '../types';
import { mutatePlaylist, playlistSnapshot, type PlaylistScope } from '../local-playlists';
import type { StoredPlaylist } from '../utils/playlist-values';
import type { Account } from './accounts';
import type { TvCommand, TvResult } from './live-tv';

export type CollectionCommand =
  | {op:'live-tv';command:TvCommand}
  | {op:'like'; id:number; liked:boolean}
  | {op:'progress';id:number;position:number;duration:number}
  | {op:'visibility';libraryId:number;field:VisibilityField;hidden:boolean}
  | {op:'appearance';value?:Appearance}
  | {op:'policy';settings:Partial<PlaybackPolicy>}
  | {op:'queues';key?:string}
  | {op:'queue';key:string;session?:QueueSession}
  | {op:'list'}
  | {op:'get'; id:number}
  | {op:'write'; id?:number; body:Parameters<typeof mutatePlaylist>[1]; remove:boolean};

export type CollectionResult = {id?:number;likedAt?:number;appearance?:Appearance;queues?:QueueSession[];rows:(StoredPlaylist & {count:number;hidden:number})[];liveTv?:TvResult};
export type CollectionRequest = (command:CollectionCommand)=>Promise<CollectionResult>;
export type CollectionChange = {
  owner:string; id?:number; liked?:boolean; likedAt?:number; progress?:SharedProgress;
  appearance?:boolean; policy?:PlaybackPolicy; libraryId?:number; field?:VisibilityField; hidden?:boolean; queue?:boolean;
};

// The host's original library belongs to admin. A recreated username gets a
// new store, while editing or rotating credentials retains the original key.
export function ownerKey(account:Account) {
  return account.name==='admin' ? 'admin' : account.collectionId ?? account.salt;
}
const databaseName=(account:Account)=>'virelo-collections-'+ownerKey(account);
export function removeCollections(key:string) {
  indexedDB.deleteDatabase('virelo-collections-'+key);
}

function openCollections(account:Account) {
  if (account.name==='admin') return openDatabase();
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open(databaseName(account),2);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media',{keyPath:'id'});
      if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists',{keyPath:'id',autoIncrement:true});
      db.createObjectStore('libraries',{keyPath:'id'});
      db.createObjectStore('settings');
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}

// Only copy account fields into the catalog. Never serialize file handles or paths.
export async function accountSnapshot(account:Account) {
  const db=await openCollections(account);
  try {
    const tx=db.transaction(['media','libraries']);
    const media=tx.objectStore('media').getAll();
    const libraries=tx.objectStore('libraries').getAll();
    await new Promise<void>((resolve,reject)=>{
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
    const excluded=new Set(await hiddenShortsLibraries(false));
    const byId=new Map<number,MediaItem>(media.result.map(item=>[item.id,item]));
    const folders=new Map<number,Library>(libraries.result.map(lib=>[lib.id,lib]));
    return (id:number,libraryId:number)=>{
      const item=byId.get(id), library=folders.get(libraryId);
      return {
        // The first guest store format represented a favorite by its key.
        likedAt:item?.liked_at??undefined,
        liked:Boolean(item?.liked ?? (item && account.name!=='admin')),
        hideOnHome:!!library?.hideOnHome,
        hideInShorts:excluded.has(libraryId),
        progress:{
          position:item?.progress_position??0,duration:item?.progress_duration??0,
          updatedAt:item?.progress_updated_at??0,completed:!!item?.progress_completed
        }
      };
    };
  } finally { db.close(); }
}

// Merge within one transaction so simultaneous likes and playback updates
// from different devices cannot replace each other's fields.
async function patchRow(scope:PlaylistScope,storeName:'media'|'libraries',id:number,
  patch:object,allowed:()=>boolean,admin:boolean) {
  const db=await scope.open();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(storeName,'readwrite');
      const store=tx.objectStore(storeName);
      const request=store.get(id);
      request.onsuccess=()=>{
        const current=request.result;
        if (!scope.valid() || !allowed() || (admin && !current)) return tx.abort();
        const row=current ?? {id,liked:0};
        if (!admin && storeName==='media' && row.liked===undefined) row.liked=1;
        store.put({...row,...patch});
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(new Error('One or more videos are unavailable.'));
    });
  } finally { db.close(); }
}

async function readableQueues(scope:PlaylistScope,key?:string) {
  const rows=await readQueues(scope.open);
  return rows.flatMap(session=>{
    if (key!==undefined && key!==session.key) return [];
    const safe=restrictQueueSession(session,session.state.sourceIds.filter(scope.allowed));
    if (!safe) return [];
    if (key===undefined) {
      // Home needs one card per queue. Fetch the full order only on resume.
      const selected=safe.state.selectedId;
      safe.state={...safe.state,ids:[selected],manualIds:[selected],sourceIds:[selected]};
    }
    return [safe];
  });
}

async function accountAppearance(scope:PlaylistScope,admin:boolean,value?:Appearance) {
  if (value!==undefined && !isAppearance(value)) throw new Error('Invalid settings.');
  if (admin) return value ? writeAppearance(value) : readAppearance();
  const db=await scope.open();
  try {
    if (!scope.valid()) throw new Error('Please sign in again.');
    return await new Promise<Appearance>((resolve,reject)=>{
      const tx=db.transaction('settings',value?'readwrite':'readonly');
      const store=tx.objectStore('settings');
      const request=value ? store.put(value,'appearance') : store.get('appearance');
      tx.oncomplete=()=>resolve(normalizeAppearance(value ?? request.result));
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

export async function handleCollection(account:Account,command:CollectionCommand,
  allowed:PlaylistScope['allowed'],valid:PlaylistScope['valid'],libraryAllowed:(id:number)=>boolean):Promise<CollectionResult> {
  const scope={open:()=>openCollections(account),allowed,valid};
  if (!valid()) throw new Error('Please sign in again.');
  if (command.op==='queues') {
    return {rows:[],queues:await readableQueues(scope,command.key)};
  }
  if (command.op==='list' || command.op==='get') {
    const id=command.op==='get' ? command.id : undefined;
    if (command.op==='get' && (!Number.isSafeInteger(command.id)||command.id<=0)) throw new Error('Playlist not found.');
    const {rows}=await playlistSnapshot(id,scope);
    rows.sort((a,b)=>b.updatedAt-a.updatedAt || b.id-a.id);
    return {rows:rows.flatMap(row=>{
      const ids=row.mediaIds.filter(allowed);
      if (row.mediaIds.length && !ids.length) return [];
      return {id:row.id,name:row.name,createdAt:row.createdAt,updatedAt:row.updatedAt,revision:row.revision,
        mediaIds:id===undefined ? ids.slice(0,1) : ids,count:ids.length,hidden:row.mediaIds.length-ids.length};
    })};
  }
  const change:CollectionChange={owner:ownerKey(account)};
  let id:number|undefined;
  const admin=account.name==='admin';
  if (command.op==='appearance') {
    const appearance=await accountAppearance(scope,admin,command.value);
    if (command.value) {
      change.appearance=true;
      window.dispatchEvent(new CustomEvent('virelo-collection',{detail:change}));
      if (admin) window.dispatchEvent(new CustomEvent('virelo-collection-refresh',{detail:change}));
    }
    return {rows:[],appearance};
  }
  if (command.op==='policy') {
    const settings=command.settings;
    if (!admin || !settings || typeof settings!=='object' || !Object.keys(settings).length ||
      !Object.entries(settings).every(([key,value])=>
        key==='queueBehavior' ? ['auto','loop','manual'].includes(value as string) :
        (key==='shortsIncludeLandscapes' || key==='shortsResumePosition' || key==='queueResumePosition') && typeof value==='boolean')) {
      throw new Error('Invalid settings.');
    }
    const saved=await writeSettings(settings);
    window.dispatchEvent(new CustomEvent('virelo-collection-refresh',{detail:{policy:saved}}));
    return {rows:[]};
  }
  if (command.op==='queue') {
    if (!validQueueSessionKey(command.key)) throw new Error('Invalid saved queue.');
    const session=command.session===undefined ? undefined : parseQueueSession(command.session);
    if (session && (session.key!==command.key || !session.state.sourceIds.every(allowed))) throw new Error('Invalid saved queue.');
    if (session?.playlistId && !(await playlistSnapshot(session.playlistId,scope)).rows.length) throw new Error('Playlist not found.');
    await writeQueue(command.key,session,scope.open,()=>valid() && (!session || session.state.sourceIds.every(allowed)));
    change.queue=true;
  } else if (command.op==='visibility') {
    const {libraryId,field,hidden}=command;
    if ((!admin && field==='hideInShorts') || !libraryAllowed(libraryId) || typeof hidden!=='boolean' || (field!=='hideOnHome' && field!=='hideInShorts')) {
      throw new Error('Library not found.');
    }
    if (admin) await cacheLibraryVisibility(libraryId,field,hidden,()=>valid() && libraryAllowed(libraryId));
    else await patchRow(scope,'libraries',libraryId,{[field]:hidden},()=>libraryAllowed(libraryId),false);
    Object.assign(change,{libraryId,field,hidden});
  } else if (command.op==='progress') {
    const {id,position,duration}=command;
    if (!allowed(id) || !Number.isFinite(position) || position<0 || !Number.isFinite(duration) || duration<0) throw new Error('Video not found.');
    const updatedAt=Date.now(), completed=duration>0 && position/duration>=0.92;
    await patchRow(scope,'media',id,{
      progress_position:position,progress_duration:duration,progress_updated_at:updatedAt,
      progress_completed:Number(completed),updated_at:updatedAt
    },()=>allowed(id),admin);
    change.id=id;
    change.progress={position,duration,updatedAt,completed};
  } else if (command.op==='like') {
    if (typeof command.liked!=='boolean' || !allowed(command.id)) throw new Error('Video not found.');
    change.likedAt=command.liked ? Date.now() : undefined;
    await patchRow(scope,'media',command.id,{liked:Number(command.liked),liked_at:change.likedAt,updated_at:Date.now()},()=>allowed(command.id),admin);
    change.id=command.id;
    change.liked=command.liked;
  } else if (command.op==='write' && typeof command.remove==='boolean' && command.body &&
    typeof command.body==='object' && (!command.remove || command.id!==undefined)) {
    id=await mutatePlaylist(command.id,command.body,command.remove,scope);
  } else throw new Error('Could not save the playlist.');
  window.dispatchEvent(new CustomEvent('virelo-collection',{detail:change}));
  if (admin) window.dispatchEvent(new CustomEvent('virelo-collection-refresh',{detail:change}));
  return {id,rows:[],likedAt:change.likedAt};
}
