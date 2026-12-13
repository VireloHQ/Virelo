import { listStoredMedia, openDatabase, updateStoredMedia } from '../local-library';
import { mutatePlaylist, playlistSnapshot, type PlaylistScope } from '../local-playlists';
import type { StoredPlaylist } from '../utils/playlist-values';
import type { Account } from './accounts';

export type CollectionCommand =
  | {op:'like'; id:number; liked:boolean}
  | {op:'list'}
  | {op:'get'; id:number}
  | {op:'write'; id?:number; body:Parameters<typeof mutatePlaylist>[1]; remove:boolean};

export type CollectionResult = {id?:number;rows:(StoredPlaylist & {count:number;hidden:number})[]};
export type CollectionRequest = (command:CollectionCommand)=>Promise<CollectionResult>;
export type CollectionChange = {owner:string;id?:number;liked?:boolean};

// The host's original library belongs to admin. A recreated username gets a
// new store, while editing or rotating credentials retains the original key.
export function ownerKey(account:Account) {
  return account.name==='admin' ? 'admin' : account.collectionId ?? account.salt;
}
const databaseName=(account:Account)=>'virelo-collections-'+ownerKey(account);
export function removeCollections(account:Account) {
  indexedDB.deleteDatabase(databaseName(account));
}

function openCollections(account:Account) {
  if (account.name==='admin') return openDatabase();
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open(databaseName(account),1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('media',{keyPath:'id'});
      request.result.createObjectStore('playlists',{keyPath:'id',autoIncrement:true});
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}

export async function favorites(account:Account) {
  if (account.name==='admin') {
    const media=await listStoredMedia();
    return new Set(media.filter(item=>item.liked).map(item=>item.id));
  }
  const db=await openCollections(account);
  try {
    return await new Promise<Set<number>>((resolve,reject)=>{
      const keys=db.transaction('media').objectStore('media').getAllKeys();
      keys.onsuccess=()=>resolve(new Set(keys.result as number[]));
      keys.onerror=()=>reject(keys.error);
    });
  } finally { db.close(); }
}

async function setFavorite(account:Account,scope:PlaylistScope,id:number,liked:boolean) {
  const allowed=()=>scope.valid() && scope.allowed(id);
  if (typeof liked!=='boolean' || !allowed()) throw new Error('Video not found.');
  if (account.name==='admin') {
    await updateStoredMedia(id,item=>{
      if (!allowed()) throw new Error('Video not found.');
      item.liked=Number(liked);
      item.updated_at=Date.now();
    });
    return;
  }
  const db=await scope.open();
  try {
    if (!allowed()) throw new Error('Video not found.');
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('media','readwrite');
      const media=tx.objectStore('media');
      if (liked) media.put({id});
      else media.delete(id);
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

export async function handleCollection(account:Account,command:CollectionCommand,
  allowed:PlaylistScope['allowed'],valid:PlaylistScope['valid']):Promise<CollectionResult> {
  const scope={open:()=>openCollections(account),allowed,valid};
  if (!valid()) throw new Error('Please sign in again.');
  if (command.op==='list' || command.op==='get') {
    const id=command.op==='get' ? command.id : undefined;
    if (command.op==='get' && (!Number.isSafeInteger(command.id)||command.id<=0)) throw new Error('Playlist not found.');
    const {rows}=await playlistSnapshot(id,scope);
    rows.sort((a,b)=>b.updatedAt-a.updatedAt || b.id-a.id);
    return {rows:rows.map(row=>{
      const ids=row.mediaIds.filter(allowed);
      return {id:row.id,name:row.name,createdAt:row.createdAt,updatedAt:row.updatedAt,revision:row.revision,
        mediaIds:id===undefined ? ids.slice(0,1) : ids,count:ids.length,hidden:row.mediaIds.length-ids.length};
    })};
  }
  const change:CollectionChange={owner:ownerKey(account)};
  let id:number|undefined;
  if (command.op==='like') {
    await setFavorite(account,scope,command.id,command.liked);
    change.id=command.id;
    change.liked=command.liked;
  } else if (command.op==='write' && typeof command.remove==='boolean' && command.body &&
    typeof command.body==='object' && (!command.remove || command.id!==undefined)) {
    id=await mutatePlaylist(command.id,command.body,command.remove,scope);
  } else throw new Error('Could not save the playlist.');
  window.dispatchEvent(new CustomEvent('virelo-collection',{detail:change}));
  if (account.name==='admin') window.dispatchEvent(new Event('virelo-collection-refresh'));
  return {id,rows:[]};
}
