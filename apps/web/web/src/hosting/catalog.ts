import { bindViewer, cacheSettings, openDatabase, playbackPolicy } from '../local-library';
import { readSharedFolder } from './folders';
import { bindAppearance } from '../utils/appearance-storage';
import type { MediaItem } from '../types';
import type { join, ViewerState } from './viewer';

// Other tabs on the same login read the same IndexedDB. Clear only the
// reconstructed catalog, never the host database or legacy local playlists.
export function holdViewerCatalog(room:string,name:string) {
  const dbName='virelo-viewer-'+room+'-'+name;
  let release!:()=>void;
  const done=new Promise<void>(resolve=>{ release=resolve; });
  const held=navigator.locks?.request(dbName,{mode:'shared'},()=>done);
  async function clear() {
    const request=indexedDB.open(dbName);
    await new Promise<void>((resolve,reject)=>{
      request.onupgradeneeded=()=>request.transaction?.abort();
      request.onerror=()=>resolve();
      request.onsuccess=()=>{
        const db=request.result;
        const stores=['media','libraries','thumbnails','titleMetadata'];
        const tx=db.transaction(stores,'readwrite');
        tx.oncomplete=()=>resolve();
        tx.onabort=()=>reject(tx.error);
        for (const store of stores) tx.objectStore(store).clear();
        db.close();
      };
    });
  }
  return async () => {
    release();
    if (!held) return clear();
    await held;
    await navigator.locks.request(dbName,{ifAvailable:true},lock=>lock ? clear() : undefined);
  };
}

// Materialize only approved fields. Existing Home, queue, playlist, favorites and
// playback queries keep their normal IndexedDB contracts in a separate database.
export async function mountCatalog(session:ReturnType<typeof join>, state:Extract<ViewerState,{status:'ready'}>) {
  bindAppearance(session.collection);
  bindViewer({...session,name:state.name,displayName:state.displayName,avatar:state.avatar});
  if (state.policy) await cacheSettings(playbackPolicy(state.policy));
  const db=await openDatabase();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['libraries','media'],'readwrite');
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
      const media=tx.objectStore('media'), libraries=tx.objectStore('libraries');
      const current=media.getAll();
      const folders=libraries.getAll();
      folders.onsuccess=()=>{
        const previous=new Map(folders.result.map(lib=>[lib.id,lib]));
        const prior=new Map<number,MediaItem>(current.result.map(item=>[item.id,item]));
        const sharedLibraries=new Map<number,{
          id:number;label:string;path:string;created_at:number;persistent:boolean;
          folderLabels:Record<string,string>;hideOnHome?:boolean;hideInShorts?:boolean;
        }>();
        media.clear();
        libraries.clear();
        for (const video of state.videos) {
          const library_id=video.libraryId;
          if (!Number.isSafeInteger(library_id) || library_id<1) continue;
          let library=sharedLibraries.get(library_id);
          if (!library) {
            library={
              id:library_id,label:video.library,path:video.library,created_at:library_id,persistent:false,
              folderLabels:Object.create(null),hideOnHome:video.hideOnHome ?? previous.get(library_id)?.hideOnHome,
              hideInShorts:video.hideInShorts ?? previous.get(library_id)?.hideInShorts
            };
            sharedLibraries.set(library_id,library);
          }
          const folder=readSharedFolder(video,library.folderLabels);
          const old=prior.get(video.id);
          const title=video.title, filename=title+'.'+video.container;
          const item:MediaItem={
            id:video.id,library_id,title,filename,path:folder ? folder+'/'+filename : filename,folder,sort_title:title.toLowerCase(),
            kind:video.kind==='movie'||video.kind==='series'?video.kind:'video',
            series_title:typeof video.series==='string'?video.series:null,
            year:Number.isInteger(video.year)?video.year:null,season:Number.isInteger(video.season)?video.season:null,
            episode:Number.isInteger(video.episode)?video.episode:null,
            width:Number.isFinite(video.width)?video.width:null,height:Number.isFinite(video.height)?video.height:null,
            size:video.size,duration:video.duration,container:video.container,video_codec:null,audio_codec:null,
            mtime:video.id,added_at:video.addedAt??old?.added_at??Date.now(),updated_at:video.progress?.updatedAt || old?.updated_at || Date.now(),
            poster_path:null,thumbnail_path:null,backdrop_path:null,overview:typeof video.overview==='string'?video.overview:null,genres:typeof video.genres==='string'?video.genres:null,external_id:null,
            liked_at:video.liked===undefined ? old?.liked_at : video.liked ? video.likedAt : undefined,
            liked:video.liked===undefined ? old?.liked??0 : Number(video.liked),
            progress_position:video.progress?.position??old?.progress_position??0,
            progress_duration:video.progress?.duration??old?.progress_duration??video.duration??0,
            progress_updated_at:video.progress?.updatedAt??old?.progress_updated_at,
            progress_completed:video.progress ? Number(video.progress.completed) : old?.progress_completed??0
          };
          media.put(item);
        }
        for (const library of sharedLibraries.values()) libraries.put(library);
      };
    });
  } finally { db.close(); }
}
