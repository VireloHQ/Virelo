import { bindViewer, openDatabase } from '../local-library';
import type { MediaItem } from '../types';
import type { join, ViewerState } from './viewer';

// Materialize only approved fields. Existing Home, queue, playlist, favorites and
// playback queries keep their normal IndexedDB contracts in a separate database.
export async function mountCatalog(session:ReturnType<typeof join>, state:Extract<ViewerState,{status:'ready'}>) {
  bindViewer({...session,name:state.name,displayName:state.displayName,avatar:state.avatar});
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
        const hidden=new Set(folders.result.filter(lib=>lib.hideOnHome).map(lib=>lib.id));
        const prior=new Map<number,MediaItem>(current.result.map(item=>[item.id,item]));
        const added=new Set<number>();
        media.clear();
        libraries.clear();
        for (const video of state.videos) {
          const library_id=video.libraryId;
          if (!Number.isSafeInteger(library_id) || library_id<1) continue;
          if (!added.has(library_id)) {
            libraries.put({id:library_id,label:video.library,path:video.library,created_at:library_id,persistent:false,hideOnHome:hidden.has(library_id)});
            added.add(library_id);
          }
          const old=prior.get(video.id);
          const title=video.title, filename=title+'.'+video.container;
          const item:MediaItem={
            id:video.id,library_id,title,filename,path:filename,folder:'',sort_title:title.toLowerCase(),
            kind:video.kind==='movie'||video.kind==='series'?video.kind:'video',
            series_title:typeof video.series==='string'?video.series:null,
            year:Number.isInteger(video.year)?video.year:null,season:Number.isInteger(video.season)?video.season:null,
            episode:Number.isInteger(video.episode)?video.episode:null,
            width:Number.isFinite(video.width)?video.width:null,height:Number.isFinite(video.height)?video.height:null,
            size:video.size,duration:video.duration,container:video.container,video_codec:null,audio_codec:null,
            mtime:video.id,added_at:old?.added_at??Date.now(),updated_at:old?.updated_at??Date.now(),
            poster_path:null,thumbnail_path:null,backdrop_path:null,overview:null,genres:null,external_id:null,
            liked:video.liked===undefined ? old?.liked??0 : Number(video.liked),progress_position:old?.progress_position??0,progress_duration:old?.progress_duration??video.duration??0,
            progress_updated_at:old?.progress_updated_at,progress_completed:old?.progress_completed??0
          };
          media.put(item);
        }
      };
    });
  } finally { db.close(); }
}
