import { appearanceStorageApi } from './utils/appearance-storage';
import {
  viewer,
  addLocalLibrary,
  renameLocalLibrary,
  browserCapabilities,
  clearLocalMetadata,
  clearAllLocalMetadata,
  getLocalScanStatus,
  getStoredMedia,
  hydrateMedia,
  ensureLocalThumbnail,
  hiddenHomeLibraries,
  hiddenShortsLibraries,
  listCatalogMedia,
  listLocalLibraries,
  listStoredMedia,
  localMediaFile,
  localMediaUrl,
  readSettings,
  reconnectLocalLibrary,
  removeLocalLibrary,
  setHomeLibraryHidden,
  setShortsLibraryHidden,
  updateStoredMedia,
  startLocalScan,
  writeSettings
} from './local-library';
import type { FolderEntry, HomeData, MediaItem, Settings, ShortsFeed, SortKey } from './types';
import { buildHome } from '@virelo/core/home-catalog';
import { seriesTitleKey } from '@virelo/core/series-playback';
import { createLocalPlaylist, deleteLocalPlaylist, getLocalPlaylist, listLocalPlaylists, updateLocalPlaylist } from './local-playlists';
import { localQueueSessions, localQueueSession, saveLocalQueueSession, deleteLocalQueueSession } from './local-queue-sessions';

async function hydrated(items: Awaited<ReturnType<typeof listStoredMedia>>) {
  return Promise.all(items.map(item=>hydrateMedia(item,'snapshot')));
}

function compare(sort: SortKey, favorites=false) {
  if (favorites && (sort==='newest'||sort==='oldest')) {
    const direction=sort==='newest'?-1:1;
    return (a:MediaItem,b:MediaItem)=>direction*((a.liked_at??0)-(b.liked_at??0)||a.added_at-b.added_at||a.id-b.id);
  }
  if (sort === 'random') return () => Math.random() - 0.5;
  if (sort === 'newest') return (a: MediaItem, b: MediaItem) => viewer ? b.added_at-a.added_at||b.id-a.id : b.mtime-a.mtime;
  if (sort === 'oldest') return (a: MediaItem, b: MediaItem) => viewer ? a.added_at-b.added_at||a.id-b.id : a.mtime-b.mtime;
  if (sort === 'year') return (a: MediaItem, b: MediaItem) => (b.year ?? -1) - (a.year ?? -1);
  if (sort === 'duration') return (a: MediaItem, b: MediaItem) => (b.duration ?? -1) - (a.duration ?? -1);
  return (a: MediaItem, b: MediaItem) => a.sort_title.localeCompare(b.sort_title);
}

export const api = {
  queueSessions: localQueueSessions,
  queueSession: localQueueSession,
  saveQueueSession: saveLocalQueueSession,
  deleteQueueSession: deleteLocalQueueSession,
  ...appearanceStorageApi,
  playlists: listLocalPlaylists,
  playlist: getLocalPlaylist,
  createPlaylist: createLocalPlaylist,
  updatePlaylist: updateLocalPlaylist,
  deletePlaylist: deleteLocalPlaylist,
  home: async (): Promise<HomeData> => {
    const [items, hiddenLibraryIds] = await Promise.all([listCatalogMedia(),hiddenHomeLibraries()]);
    const hidden = new Set(hiddenLibraryIds);
    const shelves = buildHome(hidden.size ? items.filter(item=>!hidden.has(item.library_id)) : items);
    // Resolve thumbnails once per displayed title, not once per item in a large library.
    const selected = [...shelves.recent,...shelves.continueWatching,...shelves.favorites,...shelves.movies,
      ...shelves.series,...shelves.nextEpisodes,...shelves.unwatched,...shelves.quickWatches,...shelves.genres.flatMap(g=>g.items)];
    const hydratedItems = await hydrated([...new Map(selected.map(item=>[item.id,item])).values()]);
    const byId = new Map(hydratedItems.map(item=>[item.id,item]));
    const resolve = (items:MediaItem[]) => items.map(item=>byId.get(item.id)!);
    return {...shelves,hiddenLibraryIds,recent:resolve(shelves.recent),continueWatching:resolve(shelves.continueWatching),
      favorites:resolve(shelves.favorites),movies:resolve(shelves.movies),series:resolve(shelves.series),
      nextEpisodes:resolve(shelves.nextEpisodes),unwatched:resolve(shelves.unwatched),quickWatches:resolve(shelves.quickWatches),
      genres:shelves.genres.map(g=>({...g,items:resolve(g.items)}))};
  },
  media: async (params: Record<string, string | number | undefined> = {}) => {
    let items = await listCatalogMedia();
    const search = String(params.search ?? '').trim().toLocaleLowerCase();
    const libraryId = params.libraryId === undefined ? null : Number(params.libraryId);
    const folder = params.folder === undefined ? null : String(params.folder);
    if (search) items = items.filter((item) => `${item.title} ${item.filename} ${item.folder} ${item.series_title??''}`.toLocaleLowerCase().includes(search));
    if (libraryId !== null) items = items.filter((item) => item.library_id === libraryId);
    const recursive = String(params.recursive ?? (folder === '' ? '0' : '1')) === '1';
    if (folder !== null && (!recursive || folder !== '')) {
      items = items.filter(item => item.folder === folder || recursive && item.folder.startsWith(folder + '/'));
    }
    if (params.kind) items = items.filter((item) => item.kind === params.kind);
    if (params.seriesTitle !== undefined) {
      const title = seriesTitleKey(String(params.seriesTitle));
      items = items.filter((item) => item.series_title !== null && seriesTitleKey(item.series_title) === title);
    }
    if (String(params.liked ?? '') === '1') items = items.filter((item) => Boolean(item.liked));
    items.sort(params.sort==='random'&&params.seed!==undefined?(a,b)=>shortsRank(a.id,Number(params.seed))-shortsRank(b.id,Number(params.seed))||a.id-b.id:compare((params.sort as SortKey | undefined) ?? 'title',String(params.liked)==='1'));
    const offset = Number(params.offset ?? 0);
    const limit = Number(params.limit ?? items.length);
    const page=await hydrated(items.slice(offset, offset + limit));
    if(params.includeTotal && page.length)page[0]={...page[0],result_total:items.length};
    return page;
  },
  clearMetadata: clearLocalMetadata,
  clearAllMetadata: clearAllLocalMetadata,
  mediaById: async (id: number) => {
    const item = await getStoredMedia(id);
    if (!item) throw new Error('Video not found.');
    return hydrateMedia(item);
  },
  shorts: async ({ limit = 40, offset = 0, seed = 0, startId, home }: { limit?: number; offset?: number; seed?: number; startId?: number; home?: 1 } = {}): Promise<ShortsFeed> => {
    const [settings,items,hiddenLibraryIds] = await Promise.all([readSettings(),listCatalogMedia(),hiddenShortsLibraries(home===1)]);
    const hidden = new Set(hiddenLibraryIds);
    const all = items.filter(item => !hidden.has(item.library_id) && (settings.shortsIncludeLandscapes || Boolean(item.width && item.height && item.height > item.width)));
    all.sort((a, b) => Number(b.id === startId) - Number(a.id === startId) || shortsRank(a.id, seed) - shortsRank(b.id, seed) || a.id - b.id);
    const page = await hydrated(all.slice(offset, offset + limit));
    return { items: page.map((item) => ({ ...item, liked: item.liked ? 1 : 0 })), total: all.length };
  },
  setLike: async (id: number, liked: boolean) => {
    const result=await viewer?.collection?.({op:'like',id,liked});
    const likedAt=liked ? result?.likedAt ?? Date.now() : undefined;
    await updateStoredMedia(id, (item) => { item.liked_at=likedAt; item.liked = liked ? 1 : 0; item.updated_at = Date.now(); });
    if (!viewer) window.dispatchEvent(new CustomEvent('virelo-collection',{detail:{owner:'admin',id,liked,likedAt}}));
    return { ok: true, liked };
  },
  folders: async (): Promise<FolderEntry[]> => {
    const counts = new Map<string, FolderEntry>();
    for (const item of await listStoredMedia()) {
      const key = `${item.library_id}:${item.folder}`;
      const current = counts.get(key);
      if (current) current.count++; else counts.set(key, { library_id: item.library_id, folder: item.folder, count: 1 });
    }
    return [...counts.values()];
  },
  libraries: listLocalLibraries,
  addLibrary: addLocalLibrary,
  renameLibrary: renameLocalLibrary,
  setHomeLibraryHidden,
  setShortsLibraryHidden,
  reconnectLibrary: reconnectLocalLibrary,
  removeLibrary: async (id: number) => { await removeLocalLibrary(id); return { ok: true }; },
  settings: readSettings,
  saveSettings: (settings: Partial<Settings>) => writeSettings(settings),
  startScan: async () => ({ started: await startLocalScan(), status: getLocalScanStatus() }),
  scanStatus: async () => getLocalScanStatus(),
  capabilities: async () => browserCapabilities(),
  thumbnail: ensureLocalThumbnail,
  mediaSource: localMediaUrl,
  mediaFile: localMediaFile,
  progress: async (id: number, position: number, duration: number) => {
    position=Number.isFinite(position) ? Math.max(0,position) : 0;
    duration=Number.isFinite(duration) ? Math.max(0,duration) : 0;
    const progress={position,duration,updatedAt:Date.now(),completed:duration>0 && position/duration>=0.92};
    if (viewer?.collection) {
      // A final pause can arrive after the host has revoked access or stopped.
      try { await viewer.collection({op:'progress',id,position,duration}); }
      catch { return; }
    }
    const saved=await updateStoredMedia(id,item=>{
      item.progress_position=position;
      item.progress_duration=duration;
      item.progress_updated_at=progress.updatedAt;
      item.progress_completed=Number(progress.completed);
      item.updated_at=progress.updatedAt;
    },{skipMissing:true});
    if (saved && !viewer) window.dispatchEvent(new CustomEvent('virelo-collection',{detail:{owner:'admin',id,progress}}));
  }
};

export function artwork(item: MediaItem, kind: 'poster' | 'backdrop' | 'thumbnail' = 'thumbnail') {
  const image = kind === 'poster' ? item.poster_path : kind === 'backdrop' ? item.backdrop_path : item.thumbnail_path;
  return image || item.thumbnail_path || 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
}

function shortsRank(id: number, seed: number) {
  let hash = (id ^ seed) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}
