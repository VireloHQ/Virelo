import type { BrowserCapabilities, Library, MediaItem, ScanStatus, Settings } from './types';
import { probeVideo, thumbnailTimes, THUMBNAIL_VERSION, validThumbnail } from './utils/video-thumbnail';
import { libraryName, libraryFolder } from '@virelo/core/library-names';
import { readAudioAnalysis } from '@virelo/web-ui/utils/volume-leveling.ts';
import { AVI_MAX_FILE_BYTES } from './utils/avi';
import type { TitleMatch, TitleQuery, VideoRevision } from './title-metadata';

const DB_NAME = 'virelo-web';
// A viewer never opens the device owner's database or file handles.
export const viewing = typeof location !== 'undefined' && location.hash.startsWith('#share=');
let viewerDatabase = '';
export let viewer: {readBlock?:import('./hosting/viewer').ReadBlock;openQuality?:import('./hosting/quality').OpenQuality;collection?: import('./hosting/collections').CollectionRequest;liveTv?:import('./hosting/live-tv').TvRequest;path:string;room:string;name:string;displayName?:string;avatar?:string;logout:()=>void;thumbnail:(id:number)=>Promise<ArrayBuffer|null>} | undefined;
export function clearViewerThumbnail(id:number) {
  if (viewing) releaseMediaUrls(id);
}
export function bindViewer(session:NonNullable<typeof viewer>) {
  if (!viewing) throw new Error();
  viewer=session;
  viewerDatabase='virelo-viewer-'+session.room+'-'+session.name;
}
const DB_VERSION = 4;
const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'wmv', 'mpg', 'mpeg', 'ts', 'm2ts', 'flv', 'ogv', '3gp']);

type PermissionMode = { mode: 'read' };
type PermissionCapableHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor?: PermissionMode) => Promise<PermissionState>;
  requestPermission?: (descriptor?: PermissionMode) => Promise<PermissionState>;
};

interface StoredLibrary {
  id: number;
  label: string;
  path: string;
  created_at: number;
  persistent: boolean;
  handle?: FileSystemDirectoryHandle;
  folderLabels?: Record<string,string>;
  hideOnHome?: boolean;
  hideInShorts?: boolean;
  metadataGrant?: string;
}

interface StoredMedia extends MediaItem {
  source_path: string;
  playback_conversion?: boolean;
}

interface LocalFile {
  file: File;
  relativePath: string;
}

interface StoredThumbnail { id: number; blob: Blob | null; version?: number; size?: number; mtime?: number; }

const DEFAULT_SETTINGS: Settings = {
  audioAnalysisEnabled: false,
  shortsIncludeLandscapes: false,
  shortsResumePosition: false,
  queueBehavior: 'auto',
  queueResumePosition: false
};

const sessionFiles = new Map<number, File>();
const sessionLibraries = new Map<number, LocalFile[]>();
const sessionHandles = new Map<number, FileSystemDirectoryHandle>();
const mediaUrls = new Map<number, string>();
const thumbnailUrls = new Map<number, string>();
const titlePosterUrls = new Map<number, { libraryId:number; expiresAt:number; externalId:string; url:string }>();
const CATALOG_MATCH = Symbol('catalogMatch');
type CatalogMedia = StoredMedia & { [CATALOG_MATCH]?: {original:StoredMedia; saved:StoredTitleMatch} };
const metadataChannel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('virelo-title-metadata');
metadataChannel?.addEventListener('message', ({data}) => {
  if (data?.cancel !== undefined) {
    void import('./library-metadata').then(module=>module.cancelLibraryMetadata(data.cancel));
    releaseLibraryPosters(data.cancel);
  }
  if (data?.notify) emitMetadataChange();
});
const thumbnailTasks = new Map<number, Promise<string | null>>();
const thumbnailQueue: Array<() => void> = [];
let activeThumbnails = 0;
const knownLibraries = new Map<number, StoredLibrary>();
let scanTask: Promise<void> | null = null;
let scanStatus: ScanStatus = idleScanStatus();
let libraryEdit:Promise<unknown>=Promise.resolve();
let audioRun: { controller: AbortController; status: ScanStatus } | null = null;
const audioChannel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('virelo-audio-analysis');
audioChannel?.addEventListener('message', () => cancelAudioAnalysis());

function finishScan(status: ScanStatus) {
  status.running = false;
  status.finishedAt = Date.now();
  status.message = status.errors ? `Scan complete · ${status.errors} unavailable` : 'Scan complete';
}

function cancelAudioAnalysis(notify = false) {
  if (audioRun) {
    audioRun.controller.abort();
    finishScan(audioRun.status);
    audioRun = null;
  }
  if (notify) audioChannel?.postMessage('cancel');
}

function startAudioAnalysis(status: ScanStatus) {
  const run = { controller: new AbortController(), status };
  audioRun = run;
  const signal = run.controller.signal;
  const current = () => audioRun === run && !signal.aborted && scanStatus === status;
  const sweep = async () => {
    if (!current() || !(await readSettings()).audioAnalysisEnabled) return;
    const media = (await listStoredMedia()).filter(item => {
      const file = sessionFiles.get(item.id);
      return file && file.size === item.size && file.lastModified === item.mtime && !readAudioAnalysis(item.audio_loudness, item.size, item.mtime);
    });
    if (!current() || !media.length) return;
    status.audioTotal = media.length;
    status.audioAnalyzed = 0;
    let analyzer: import('./browser-audio-analysis').BrowserAudioAnalyzer | undefined;
    try {
      for (const item of media) {
        if (!current()) break;
        const file = sessionFiles.get(item.id)!;
        status.message = `Analyzing audio · ${item.filename}`;
        // Reject oversized sources before importing the analyzer or downloading its worker/core.
        if (file.size >= AVI_MAX_FILE_BYTES) { status.errors++; status.audioAnalyzed!++; continue; }
        try {
          if (!analyzer) {
            const { BrowserAudioAnalyzer } = await import('./browser-audio-analysis');
            if (!current()) break;
            analyzer = new BrowserAudioAnalyzer();
          }
          const analysis = await analyzer.analyze(file, signal);
          if (!current()) break;
          await saveAudioAnalysis(item, file, JSON.stringify(analysis), current);
        } catch {
          if (!current()) break;
          // Leave failures uncached so another scan can retry; playback retains its live fallback.
          status.errors++;
        }
        status.audioAnalyzed!++;
      }
    } finally { analyzer?.dispose(); }
  };
  return (async () => {
    // One full-file worker across tabs as well as within this page; never share the AVI engine.
    if (navigator.locks) await navigator.locks.request('virelo-audio-analysis', { signal }, sweep);
    else await sweep();
  })().catch(() => { if (current()) status.errors++; }).finally(() => {
    if (current()) { finishScan(status); audioRun = null; }
  });
}

async function saveAudioAnalysis(snapshot: StoredMedia, file: File, value: string, current: () => boolean) {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['media', 'settings', 'libraries'], 'readwrite');
    const store = tx.objectStore('media');
    const settings = tx.objectStore('settings').get('current');
    const library = tx.objectStore('libraries').get(snapshot.library_id);
    const request = store.get(snapshot.id);
    request.onsuccess = () => {
      const item = request.result as StoredMedia | undefined;
      if (!current() || !settings.result?.audioAnalysisEnabled || !library.result || !item
        || item.library_id !== snapshot.library_id || item.source_path !== snapshot.source_path
        || item.size !== file.size || item.mtime !== file.lastModified || sessionFiles.get(item.id) !== file) return;
      // Merge the latest row, never the pre-analysis snapshot (progress/likes/renames may have changed).
      store.put({ ...item, audio_loudness: value });
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Audio analysis could not be saved.'));
    tx.onerror = () => reject(tx.error);
  }).finally(() => db.close());
}

export function editLibraries<T>(operation:()=>Promise<T>):Promise<T> {
  const run=()=>navigator.locks?navigator.locks.request('virelo-library-edit',operation):operation();
  const task=libraryEdit.then(run,run);
  libraryEdit=task.catch(()=>{});
  return task;
}

async function matchingLibrary(libraries:StoredLibrary[],name:string,handle?:FileSystemDirectoryHandle,exceptId?:number) {
  for(const library of libraries) {
    if(library.id===exceptId)continue;
    const existing=library.handle??sessionHandles.get(library.id);
    // Explicit reconnects may coexist with imported, same-named folders that have no handle yet.
    if(handle&&existing) {
      if(handle===existing||await handle.isSameEntry(existing))return library;
    } else if(library.path===name && (!handle || exceptId===undefined)) {
      throw new Error(`A folder named "${name}" is already registered. Reconnect it in Settings. This selection method cannot distinguish folders with the same name.`);
    }
  }
}

async function storeHandle(library:StoredLibrary,handle:FileSystemDirectoryHandle) {
  let stored:StoredLibrary={...library,persistent:true,handle};
  try { await writeStore('libraries',stored);sessionHandles.delete(library.id); }
  catch {
    stored={...stored,persistent:false};delete stored.handle;
    await writeStore('libraries',stored);
    sessionHandles.set(library.id,handle);
  }
  sessionLibraries.delete(library.id);
  return stored;
}

function idleScanStatus(): ScanStatus {
  return { running: false, startedAt: null, finishedAt: null, total: 0, scanned: 0, added: 0, updated: 0, skipped: 0, errors: 0, message: 'Ready' };
}

export function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (viewing && !viewerDatabase) return reject(new Error('Please sign in again.'));
    const request = indexedDB.open(viewing ? viewerDatabase : DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error ?? new Error('Could not open browser storage.'));
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('libraries')) db.createObjectStore('libraries', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('thumbnails')) db.createObjectStore('thumbnails', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
      if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id', autoIncrement: true });
      if (!db.objectStoreNames.contains('titleMetadata'))
        db.createObjectStore('titleMetadata', { keyPath: 'id' }).createIndex('expiresAt', 'expiresAt');
      const metadata = request.transaction!.objectStore('titleMetadata');
      if (!metadata.indexNames.contains('libraryId')) {
        // Discard unscoped records from the private manual-search prototype.
        metadata.clear();
        metadata.createIndex('libraryId', 'libraryId');
      }
    };
    request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
  });
}

async function readStore<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDatabase();
  return new Promise<T | undefined>((resolve, reject) => {
    const request = db.transaction(storeName, 'readonly').objectStore(storeName).get(key);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result as T | undefined);
  }).finally(() => db.close());
}

async function readAll<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  return new Promise<T[]>((resolve, reject) => {
    const request = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result as T[]);
  }).finally(() => db.close());
}

async function writeStore(storeName: string, value: unknown, key?: IDBValidKey): Promise<void> {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    if (key === undefined) store.put(value); else store.put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  }).finally(() => db.close());
}

async function deleteStore(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite');
    transaction.objectStore(storeName).delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  }).finally(() => db.close());
}

async function removeIndexedMedia(id: number) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['media','thumbnails','titleMetadata'],'readwrite');
      for (const name of tx.objectStoreNames) tx.objectStore(name).delete(id);
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

function pickerAvailable() {
  return typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

async function permissionState(library: StoredLibrary) {
  const directoryHandle = library.handle ?? sessionHandles.get(library.id);
  if (!directoryHandle) return sessionLibraries.has(library.id) ? 'granted' : 'prompt';
  const handle = directoryHandle as PermissionCapableHandle;
  if (!handle.queryPermission) return 'granted';
  return handle.queryPermission({ mode: 'read' });
}

async function requestLibraryPermission(library: StoredLibrary) {
  const directoryHandle = library.handle ?? sessionHandles.get(library.id);
  if (!directoryHandle) return sessionLibraries.has(library.id);
  const handle = directoryHandle as PermissionCapableHandle;
  if (!handle.queryPermission || await handle.queryPermission({ mode: 'read' }) === 'granted') return true;
  return Boolean(handle.requestPermission && await handle.requestPermission({ mode: 'read' }) === 'granted');
}

function nextLibraryId(libraries: StoredLibrary[]) {
  return Math.max(0, ...libraries.map((library) => library.id)) + 1;
}

async function chooseDirectory() {
  const picker = (window as Window & { showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
  if (!picker) return null;
  return picker({ mode: 'read' });
}

function chooseFallbackFiles(): Promise<LocalFile[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input') as HTMLInputElement & { webkitdirectory: boolean };
    input.type = 'file';
    input.multiple = true;
    input.accept = [...VIDEO_EXTENSIONS].map((extension) => `.${extension}`).join(',');
    input.webkitdirectory = true;
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])]
        .filter(isVideoFile)
        .map((file) => ({ file, relativePath: normalizeFallbackPath(file.webkitRelativePath || file.name) }));
      if (files.length) resolve(files); else reject(new Error('No supported video files were selected.'));
    }, { once: true });
    input.addEventListener('cancel', () => reject(new DOMException('Folder selection was cancelled.', 'AbortError')), { once: true });
    input.click();
  });
}

function normalizeFallbackPath(path: string) {
  const parts = path.replaceAll('\\', '/').split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(1).join('/') : parts[0] ?? path;
}

export async function addLocalLibrary(): Promise<Library> {
  const direct=pickerAvailable();
  const selection = direct ? chooseDirectory() : chooseFallbackFiles();
  const selected = await selection;
  return editLibraries(async()=>{
    const libraries = await readAll<StoredLibrary>('libraries');
    const id = nextLibraryId(libraries);
    let stored: StoredLibrary;
    if (direct) {
      const handle = selected as FileSystemDirectoryHandle | null;
      if (!handle) throw new Error('Folder selection is not available in this browser.');
      const existing=await matchingLibrary(libraries,handle.name,handle);
      stored=await storeHandle(existing??{id,label:handle.name,path:handle.name,created_at:Date.now(),persistent:true},handle);
    } else {
      const files = selected as LocalFile[];
      const firstOriginalPath = files[0]?.file.webkitRelativePath.replaceAll('\\', '/');
      const label = firstOriginalPath?.split('/')[0] || 'Selected videos';
      await matchingLibrary(libraries,label);
      stored = { id, label, path: label, created_at: Date.now(), persistent: false };
      await writeStore('libraries', stored);
      sessionLibraries.set(id, files);
    }
    knownLibraries.set(stored.id, stored);
    await runScan([stored.id], true);
    return toLibrary(stored, true);
  });
}

export async function reconnectLocalLibrary(id: number, requiredPath?: string): Promise<Library> {
  let library = knownLibraries.get(id) ?? await readStore<StoredLibrary>('libraries', id);
  if (!library) throw new Error('Library not found.');
  const existingHandle = library.handle ?? sessionHandles.get(id);
  if (existingHandle) {
    const capable = existingHandle as PermissionCapableHandle;
    const connected = capable.requestPermission
      ? await capable.requestPermission({ mode: 'read' }) === 'granted'
      : await requestLibraryPermission(library);
    if (!connected) throw new Error('Folder access was not granted.');
    return editLibraries(async()=>{
      const current=await readStore<StoredLibrary>('libraries',id);
      if(!current)throw new Error('Library not found.');
      await runScan([id], true);
      return toLibrary(current,true);
    });
  }
  if (pickerAvailable()) {
    const handle = await chooseDirectory();
    if (!handle) throw new Error('Folder selection is not available in this browser.');
    if(requiredPath!==undefined&&(handle.name!==library.path||!await directoryFile(handle,requiredPath).catch(()=>null)))
      throw new Error('This is not the original folder for this video.');
    return editLibraries(async()=>{
      const libraries=await readAll<StoredLibrary>('libraries'),current=libraries.find(item=>item.id===id);
      if(!current)throw new Error('Library not found.');
      const duplicate=await matchingLibrary(libraries,handle.name,handle,id);
      if(duplicate)throw new Error(`This folder is already registered as "${duplicate.label}". Reconnect that library instead.`);
      // A new handle may point to a different physical folder, even if its name is the same.
      window.dispatchEvent(new CustomEvent('virelo-library-replaced',{detail:current}));
      await revokeLibraryMetadata(current);
      library=await storeHandle({...current,metadataGrant:undefined,label:current.label===current.path?handle.name:current.label,path:handle.name},handle);
      knownLibraries.set(id, library);
      await runScan([id], true);
      return toLibrary(library, true);
    });
  }
  const files = await chooseFallbackFiles();
  const firstOriginalPath = files[0]?.file.webkitRelativePath.replaceAll('\\', '/');
  const label = firstOriginalPath?.split('/')[0] || library.label;
  if(requiredPath!==undefined&&(label!==library.path||!files.some(file=>file.relativePath===requiredPath)))
    throw new Error('This is not the original folder for this video.');
  return editLibraries(async()=>{
    const libraries=await readAll<StoredLibrary>('libraries'),current=libraries.find(item=>item.id===id);
    if(!current)throw new Error('Library not found.');
    await matchingLibrary(libraries,label,undefined,id);
    window.dispatchEvent(new CustomEvent('virelo-library-replaced',{detail:current}));
    await revokeLibraryMetadata(current);
    library = { ...current, metadataGrant:undefined, label:current.label===current.path?label:current.label, path: label, persistent: false };
    await writeStore('libraries', library);
    sessionLibraries.set(id, files);
    knownLibraries.set(id, library);
    await runScan([id], true);
    return toLibrary(library, true);
  });
}

export async function renameLocalLibrary(id:number, value:unknown, path:unknown=''):Promise<Library> {
  const label=libraryName(value),folder=libraryFolder(path);
  return editLibraries(async()=>{
    const library=await readStore<StoredLibrary>('libraries',id);
    if(!library)throw new Error('Library not found.');
    if(folder&&!(await listStoredMedia()).some(item=>item.library_id===id&&(item.folder===folder||item.folder.startsWith(folder+'/'))))
      throw new Error('Folder not found.');
    const updated=folder?{...library,folderLabels:{...library.folderLabels,[folder]:label}}:{...library,label};
    await writeStore('libraries',updated);
    knownLibraries.set(id,updated);
    if (typeof window!=='undefined') window.dispatchEvent(new Event('virelo-library-rescanned'));
    return toLibrary(updated,await permissionState(updated)==='granted');
  });
}

export async function removeLocalLibrary(id: number) {
  cancelAudioAnalysis(true);
  return editLibraries(async()=>{
    cancelAudioAnalysis(true);
    const library = await readStore<StoredLibrary>('libraries',id);
    if (library) await revokeLibraryMetadata(library);
    const media = (await readAll<StoredMedia>('media')).filter((item) => item.library_id === id);
    await Promise.all(media.map((item) => removeIndexedMedia(item.id)));
    await deleteStore('libraries', id);
    sessionLibraries.delete(id);
    sessionHandles.delete(id);
    knownLibraries.delete(id);
    for (const item of media) releaseMediaUrls(item.id, true);
  });
}

export async function listLocalLibraries(): Promise<Library[]> {
  const libraries = await readAll<StoredLibrary>('libraries');
  if (viewer) return libraries.map(lib=>toLibrary(lib,true));
  knownLibraries.clear();
  for (const library of libraries) knownLibraries.set(library.id, library);
  return Promise.all(libraries.sort((a, b) => a.created_at - b.created_at).map(async (library) => toLibrary(library, await permissionState(library) === 'granted')));
}

export async function hiddenHomeLibraries() {
  return (await readAll<StoredLibrary>('libraries')).filter(library=>library.hideOnHome===true).map(library=>library.id);
}

export async function hiddenShortsLibraries(home:boolean) {
  return (await readAll<StoredLibrary>('libraries')).filter(library=>library.hideInShorts===true || home&&library.hideOnHome===true).map(library=>library.id);
}

export function setHomeLibraryHidden(id:number, hidden:boolean) {
  return setLibraryVisibility(id,'hideOnHome',hidden);
}

export function setShortsLibraryHidden(id:number, hidden:boolean) {
  return setLibraryVisibility(id,'hideInShorts',hidden);
}

export type VisibilityField='hideOnHome'|'hideInShorts';

async function setLibraryVisibility(id:number,field:VisibilityField,hidden:boolean) {
  if (viewer?.collection) await viewer.collection({op:'visibility',libraryId:id,field,hidden});
  await cacheLibraryVisibility(id,field,hidden);
  if (!viewer) window.dispatchEvent(new CustomEvent('virelo-collection',{detail:{owner:'admin',libraryId:id,field,hidden}}));
}

export function cacheLibraryVisibility(id:number,field:VisibilityField,hidden:boolean,valid=()=>true) {
  return editLibraries(async()=>{
    const library=await readStore<StoredLibrary>('libraries',id);
    if(!library || !valid())throw new Error('Library not found.');
    const updated={...library,[field]:hidden};
    await writeStore('libraries',updated);
    knownLibraries.set(id,updated);
  });
}

export function setLibraryMetadataEnabled(id:number, enabled:boolean) {
  return editLibraries(async () => {
    const library = await readStore<StoredLibrary>('libraries', id);
    if (!library) throw new Error('Library not found.');
    if (!enabled) { await revokeLibraryMetadata(library); return; }
    if (library.metadataGrant) return;
    const metadataGrant = crypto.randomUUID();
    const updated = {...library, metadataGrant};
    await writeStore('libraries', updated);
    knownLibraries.set(id, updated);
    scheduleLibraryMetadata(id, metadataGrant);
  });
}

function scheduleLibraryMetadata(id:number, grant:string) {
  void import('./library-metadata').then(module=>module.queueLibraryMetadata(id,grant)).catch(()=>{});
}

export function emitMetadataChange(broadcast = false) {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('virelo-title-metadata-changed'));
  if (broadcast) metadataChannel?.postMessage({notify:true});
}

async function revokeLibraryMetadata(library:StoredLibrary) {
  if (!library.metadataGrant) return;
  (await import('./library-metadata')).cancelLibraryMetadata(library.id);
  const updated = {...library, metadataGrant:undefined};
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve,reject) => {
      const tx = db.transaction(['libraries','titleMetadata'],'readwrite');
      tx.objectStore('libraries').put(updated);
      const store = tx.objectStore('titleMetadata');
      const request = store.index('libraryId').openKeyCursor(library.id);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        store.delete(cursor.primaryKey);
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
  knownLibraries.set(library.id, updated);
  releaseLibraryPosters(library.id);
  metadataChannel?.postMessage({cancel:library.id});
  emitMetadataChange(true);
}

function toLibrary(library: StoredLibrary, connected: boolean): Library {
  return { id: library.id, label: library.label, path: library.path, created_at: library.created_at, persistent: library.persistent, connected, folderLabels:library.folderLabels??{}, hideOnHome:library.hideOnHome===true, hideInShorts:library.hideInShorts===true, metadataEnabled:Boolean(library.metadataGrant) };
}

export async function startLocalScan() {
  if (scanTask || scanStatus.running) return false;
  // Publish the scheduled scan before yielding to the library lock/IndexedDB.
  scanStatus = { ...idleScanStatus(), running: true, startedAt: Date.now(), message: 'Reading folders…' };
  scanTask = editLibraries(() => runScan(undefined, false)).catch(() => {
    scanStatus.errors++;
    finishScan(scanStatus);
  }).finally(() => { scanTask = null; });
  return true;
}

export function getLocalScanStatus() {
  return { ...scanStatus };
}

async function runScan(libraryIds?: number[], requestPermission = false) {
  cancelAudioAnalysis(true);
  const libraries = (await readAll<StoredLibrary>('libraries')).filter((library) => !libraryIds || libraryIds.includes(library.id));
  scanStatus = { running: true, startedAt: Date.now(), finishedAt: null, total: 0, scanned: 0, added: 0, updated: 0, skipped: 0, errors: 0, message: 'Reading folders…' };
  const legacyThumbnails: number[] = [];
  try {
    for (const library of libraries) {
      if (await scanLibrary(library, requestPermission, legacyThumbnails) && library.metadataGrant) {
        scheduleLibraryMetadata(library.id, library.metadataGrant);
      }
    }
  } catch (error) {
    finishScan(scanStatus);
    throw error;
  }
  // Adding/reconnecting waits only for baseline metadata and thumbnails, never for loudness.
  if (!libraryIds && typeof window!=='undefined') window.dispatchEvent(new Event('virelo-library-rescanned'));
  const status = scanStatus;
  void startAudioAnalysis(status).then(() => prepareLegacyThumbnails(status, legacyThumbnails)).catch(() => {});
}

async function scanLibrary(library: StoredLibrary, allowPermissionRequest: boolean, legacyThumbnails: number[]) {
  scanStatus.message = `Scanning ${library.label}`;
  let files: LocalFile[];
  try {
    const directoryHandle = library.handle ?? sessionHandles.get(library.id);
    if (directoryHandle) {
      const connected = allowPermissionRequest ? await requestLibraryPermission(library) : await permissionState(library) === 'granted';
      if (!connected) throw new Error('Folder access needs to be restored.');
      files = await collectHandleFiles(directoryHandle);
    } else {
      files = sessionLibraries.get(library.id) ?? [];
      if (!files.length) throw new Error('Choose the folder again to refresh this library.');
    }
  } catch {
    scanStatus.errors++;
    scanStatus.message = `${library.label} needs access`;
    return false;
  }

  scanStatus.total += files.length;
  const existing = (await readAll<StoredMedia>('media')).filter((item) => item.library_id === library.id);
  const previousByPath = new Map(existing.map((item) => [item.source_path, item]));
  const foundIds = new Set<number>();

  await mapLimit(files, 2, async ({ file, relativePath }) => {
    const id = stableId(`${library.id}:${relativePath}`);
    foundIds.add(id);
    sessionFiles.set(id, file);
    const previous = previousByPath.get(relativePath);
    scanStatus.scanned++;
    const unchanged = previous && previous.size === file.size && previous.mtime === file.lastModified;
    const compatibility = unchanged && previous.playback_conversion !== undefined ? null
      : await (await import('./browser-compatibility')).inspectPlaybackCompatibility(file);
    const conversion = compatibility?.requiresConversion ?? (unchanged ? previous.playback_conversion : undefined);
    const legacyThumbnail = conversion && !/\.avi$/i.test(file.name) && file.size < AVI_MAX_FILE_BYTES;
    if (conversion) scanStatus.playbackWarnings = (scanStatus.playbackWarnings ?? 0) + 1;
    if (previous && previous.size === file.size && previous.mtime === file.lastModified) {
      if (compatibility) await updateStoredMedia(id, item => { item.playback_conversion = compatibility.requiresConversion; });
      // An unchanged file may still have a missing/black thumbnail from an older scan.
      if (legacyThumbnail) legacyThumbnails.push(id);
      else if (!conversion || /\.avi$/i.test(file.name)) await ensureLocalThumbnail(id, true);
      scanStatus.skipped++;
      return;
    }
    try {
      const parsed = parseMediaName(relativePath);
      const probe = await probeVideo(file, compatibility);
      const item: StoredMedia = {
        playback_conversion: conversion,
        audio_loudness: null,
        id,
        library_id: library.id,
        source_path: relativePath,
        path: relativePath,
        filename: file.name,
        title: previous?.title || parsed.title,
        sort_title: (previous?.title || parsed.title).toLocaleLowerCase(),
        kind: parsed.kind,
        series_title: parsed.seriesTitle,
        season: parsed.season,
        episode: parsed.episode,
        year: parsed.year,
        duration: probe.duration ?? previous?.duration ?? null,
        width: probe.width ?? previous?.width ?? null,
        height: probe.height ?? previous?.height ?? null,
        video_codec: compatibility?.videoCodec ?? null,
        audio_codec: compatibility?.audioCodec ?? null,
        container: extensionOf(file.name),
        folder: relativePath.includes('/') ? relativePath.slice(0, relativePath.lastIndexOf('/')) : '',
        size: file.size,
        mtime: file.lastModified,
        thumbnail_path: probe.thumbnail ? 'browser' : previous?.thumbnail_path ?? null,
        poster_path: null,
        backdrop_path: null,
        overview: null,
        genres: null,
        external_id: null,
        added_at: previous?.added_at ?? Date.now(),
        updated_at: Date.now(),
        progress_position: previous?.progress_position ?? 0,
        progress_duration: previous?.progress_duration ?? probe.duration ?? 0,
        progress_completed: previous?.progress_completed ?? 0,
        liked_at: previous?.liked_at,
        liked: previous?.liked ?? 0
      };
      await writeStore('media', item);
      await writeStore('thumbnails', { id, blob: probe.thumbnail, version: THUMBNAIL_VERSION, size: file.size, mtime: file.lastModified });
      if (legacyThumbnail) legacyThumbnails.push(id);
      releaseMediaUrls(id);
      window.dispatchEvent(new CustomEvent('virelo-thumbnail-updated', { detail: { id, url: await localThumbnailUrl(id) } }));
      if (previous) scanStatus.updated++; else scanStatus.added++;
    } catch {
      scanStatus.errors++;
    }
  });

  for (const item of existing) {
    if (foundIds.has(item.id)) continue;
    await removeIndexedMedia(item.id);
    releaseMediaUrls(item.id, true);
  }
  return true;
}

async function prepareLegacyThumbnails(status: ScanStatus, ids: number[]) {
  const current = () => scanStatus === status && !status.running;
  const canStart = () => current() && !/^\/(?:app\/)?(?:watch|shorts)(?:\/|$)/.test(location.pathname);
  for (const id of ids) {
    // Yield between files; don't queue new decoder work over an open player.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (!canStart()) return;
    try {
      const file = sessionFiles.get(id), item = await getStoredMedia(id);
      if (!file || !item?.playback_conversion || file.size !== item.size || file.lastModified !== item.mtime) continue;
      const stored = await readStore<StoredThumbnail>('thumbnails', id);
      if (stored?.blob && stored.size === item.size && stored.mtime === item.mtime) continue;
      const { extractSoftwareThumbnail } = await import('./avi-playback');
      if (!canStart()) return;
      const thumbnail = await extractSoftwareThumbnail(file, thumbnailTimes(item.duration ?? 0).slice(0, 2), 3_000);
      if (!thumbnail || !current()) continue;
      const saved = await editLibraries(async () => {
        if (!current() || sessionFiles.get(id) !== file) return false;
        const latest = await getStoredMedia(id);
        if (!latest?.playback_conversion || latest.size !== item.size || latest.mtime !== item.mtime
          || latest.library_id !== item.library_id || latest.source_path !== item.source_path) return false;
        await writeStore('thumbnails', { id, blob: thumbnail, version: THUMBNAIL_VERSION, size: item.size, mtime: item.mtime });
        return true;
      });
      if (saved) {
        const url = await localThumbnailUrl(id);
        window.dispatchEvent(new CustomEvent('virelo-thumbnail-updated', { detail: { id, url } }));
      }
    } catch { /* A missing thumbnail must not affect the scan or playback. */ }
  }
}

async function collectHandleFiles(root: FileSystemDirectoryHandle) {
  const found: LocalFile[] = [];
  const visit = async (directory: FileSystemDirectoryHandle, prefix: string): Promise<void> => {
    const values = (directory as FileSystemDirectoryHandle & { values: () => AsyncIterableIterator<FileSystemHandle> }).values();
    for await (const entry of values) {
      if (entry.name.startsWith('.')) continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.kind === 'directory') await visit(entry as FileSystemDirectoryHandle, path);
      else {
        const file = await (entry as FileSystemFileHandle).getFile();
        if (isVideoFile(file)) found.push({ file, relativePath: path });
      }
    }
  };
  await visit(root, '');
  return found;
}

function isVideoFile(file: File) {
  return VIDEO_EXTENSIONS.has(extensionOf(file.name));
}

function extensionOf(name: string) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index + 1).toLocaleLowerCase() : '';
}


function cleanName(value: string) {
  return value.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').replace(/\b(2160p|1080p|720p|480p|web[- ]?dl|bluray|brrip|webrip|hdr|x264|x265|h264|h265|hevc|aac|dts)\b/gi, '').replace(/\s+/g, ' ').trim();
}

function parseMediaName(path: string) {
  const filename = path.split('/').at(-1) ?? path;
  const stem = filename.replace(/\.[^.]+$/, '');
  const episode = stem.match(/(?:^|[ ._-])S(\d{1,2})E(\d{1,3})(?:$|[ ._-])/i) || stem.match(/(?:^|[ ._-])(\d{1,2})x(\d{1,3})(?:$|[ ._-])/i);
  const yearMatch = stem.match(/(?:^|[ ._(-])((?:19|20)\d{2})(?:$|[ ._)-])/);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  if (episode) {
    const marker = episode.index ?? 0;
    const parent = path.split('/').at(-2) ?? '';
    const seriesTitle = cleanName(stem.slice(0, marker)) || cleanName(parent) || 'Series';
    return { title: `${seriesTitle} · S${String(Number(episode[1])).padStart(2, '0')}E${String(Number(episode[2])).padStart(2, '0')}`, kind: 'series' as const, seriesTitle, season: Number(episode[1]), episode: Number(episode[2]), year };
  }
  const title = cleanName(yearMatch ? stem.replace(yearMatch[1], '') : stem).replace(/[()[\]-]+$/g, '').trim() || stem;
  return { title, kind: 'movie' as const, seriesTitle: null, season: null, episode: null, year };
}

function stableId(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) || 1;
}

async function mapLimit<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  const run = async () => {
    while (index < items.length) {
      const current = index++;
      await worker(items[current]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, Math.max(items.length, 1)) }, run));
}

export async function listStoredMedia() {
  return readAll<StoredMedia>('media');
}

export async function listCatalogMedia():Promise<CatalogMedia[]> {
  const [items, matches] = await Promise.all([listStoredMedia(),readAll<StoredTitleMatch>('titleMetadata')]);
  if (!matches.length) return items;
  const byId = new Map(matches.map(row=>[row.id,row]));
  return items.map(item=>{
    const saved=byId.get(item.id);
    if (!saved || !saved.match || saved.libraryId!==item.library_id || !currentMatch(item,saved)) return item;
    return {...catalogMetadata(item,saved,false),[CATALOG_MATCH]:{original:item,saved}};
  });
}

export async function getStoredMedia(id: number) {
  return readStore<StoredMedia>('media', id);
}

// A removed folder's numeric ID can be reused. Recheck the original registration
// and current permission before serving even a cached File or thumbnail.
export async function hasLibraryAccess(id:number, createdAt:number) {
  const library = await readStore<StoredLibrary>('libraries',id);
  return !!library && library.created_at === createdAt && await permissionState(library) === 'granted';
}

export async function hydrateMediaIds(ids: number[]): Promise<MediaItem[]> {
  const db = await openDatabase();
  return new Promise<MediaItem[]>((resolve, reject) => {
    const tx = db.transaction(['media', 'thumbnails', 'titleMetadata'], 'readonly'), result: MediaItem[] = [];
    ids.forEach((id, index) => {
      const request = tx.objectStore('media').get(id);
      request.onsuccess = () => {
        const item = request.result as StoredMedia | undefined;
        if (!item) return;
        const assign = (thumbnail: string | null) => {
          const match = tx.objectStore('titleMetadata').get(id);
          match.onsuccess = () => { result[index] = {...catalogMetadata(item,match.result),thumbnail_path:thumbnail}; };
        };
        const cached = thumbnailUrls.get(id);
        if (cached) { assign(cached); return; }
        const thumbnail = tx.objectStore('thumbnails').get(id);
        thumbnail.onsuccess = () => {
          const blob = (thumbnail.result as StoredThumbnail | undefined)?.blob;
          const url = thumbnailUrls.get(id) || (blob ? URL.createObjectURL(blob) : null);
          if (url) thumbnailUrls.set(id, url);
          assign(url);
        };
      };
    });
    tx.oncomplete = () => resolve(result.filter(Boolean));
    tx.onabort = () => reject(tx.error ?? new Error('Could not read playlist videos.'));
  }).finally(() => db.close());
}

export async function saveStoredMedia(item: StoredMedia) {
  await writeStore('media', item);
}

// Read and write in the same transaction: progress, likes and resets must not overwrite each other.
export function updateStoredMedia(id:number, update:(item:StoredMedia)=>void):Promise<StoredMedia>;
export function updateStoredMedia(id:number, update:(item:StoredMedia)=>void, options:{skipMissing:true}):Promise<StoredMedia|undefined>;
export async function updateStoredMedia(id: number, update: (item: StoredMedia) => void, options?:{skipMissing:true}) {
  const db = await openDatabase();
  return new Promise<StoredMedia|undefined>((resolve, reject) => {
    const transaction = db.transaction('media', 'readwrite');
    const store = transaction.objectStore('media');
    let result: StoredMedia|undefined;
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) {
        if (!options?.skipMissing) transaction.abort();
        return;
      }
      result = request.result as StoredMedia;
      update(result);
      store.put(result);
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Video not found.'));
    transaction.onerror = () => reject(transaction.error);
  }).finally(() => db.close());
}

export async function clearLocalMetadata(id: number) {
  const item = await updateStoredMedia(id, video=>{resetMatchedMetadata(video);video.metadata_blocked=1;});
  await deleteStore('titleMetadata', id);
  releaseTitlePoster(id);
  emitMetadataChange(true);
  return hydrateMedia(item, 'none');
}

function resetMatchedMetadata(item: StoredMedia) {
  const parsed = parseMediaName(item.source_path || item.filename);
  Object.assign(item, {
    title: parsed.title, sort_title: parsed.title.toLocaleLowerCase(), year: parsed.year,
    overview: null, genres: null, poster_path: null, backdrop_path: null, external_id: null,
    metadata_revision: (item.metadata_revision ?? 0) + 1, updated_at: Date.now()
  });
}

export async function clearAllLocalMetadata(): Promise<{cleared:number}> {
  (await import('./library-metadata')).cancelLibraryMetadata();
  metadataChannel?.postMessage({cancel:null});
  const db = await openDatabase();
  return new Promise<{cleared:number}>((resolve, reject) => {
    const transaction = db.transaction(['media','titleMetadata'], 'readwrite');
    transaction.objectStore('titleMetadata').clear();
    let cleared = 0;
    const request = transaction.objectStore('media').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const item = cursor.value as StoredMedia;
      resetMatchedMetadata(item);
      cursor.update(item);
      cleared++;
      cursor.continue();
    };
    transaction.oncomplete = () => { releaseLibraryPosters(); emitMetadataChange(true); resolve({cleared}); };
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not clear metadata.'));
    transaction.onerror = () => reject(transaction.error);
  }).finally(() => db.close());
}

interface StoredTitleMatch extends VideoRevision {
  libraryId:number;
  match:TitleMatch|null;
  expiresAt:number;
}

function currentMatch(video:VideoRevision,saved:StoredTitleMatch|undefined) {
  return saved && saved.expiresAt>Date.now() && saved.size===video.size && saved.mtime===video.mtime;
}

export async function libraryMetadataGrant(id:number) {
  return (await readStore<StoredLibrary>('libraries',id))?.metadataGrant;
}

export async function libraryMetadataGroups(libraryId:number) {
  const [media, saved] = await Promise.all([listStoredMedia(),readAll<StoredTitleMatch>('titleMetadata')]);
  const byId = new Map(saved.filter(entry=>entry.libraryId===libraryId).map(entry=>[entry.id,entry]));
  const groups = new Map<string,{title:TitleQuery; videos:VideoRevision[]; saved?:StoredTitleMatch}>();
  for (const video of media) {
    if (video.library_id!==libraryId || video.metadata_blocked) continue;
    // Work with the basename, never the library name or the parent-folder fallback for unnamed episodes.
    const parsed = parseMediaName(video.filename.split(/[\\/]/).at(-1) ?? '');
    const query = (parsed.seriesTitle === 'Series' ? '' : parsed.seriesTitle ?? parsed.title).trim();
    if (query.length<2 || query.length>100 || /[\u0000-\u001f\u007f]/.test(query)) continue;
    const title:TitleQuery = {query,kind:parsed.kind==='series'?'tv':'movie',year:parsed.year};
    const key = JSON.stringify([title.kind,title.year,query.normalize('NFKC').toLowerCase()]);
    let group = groups.get(key);
    if (!group) { group = {title,videos:[]}; groups.set(key,group); }
    const previous = byId.get(video.id);
    if (previous && currentMatch(video,previous)) {
      if (!group.saved || !group.saved.match && previous.match) group.saved = previous;
    } else group.videos.push({id:video.id,size:video.size,mtime:video.mtime});
  }
  return [...groups.values()].filter(group=>group.videos.length);
}

export async function saveLibraryTitleMatches(libraryId:number, grant:string, videos:VideoRevision[],
  match:TitleMatch|null, expiresAt:number) {
  const db=await openDatabase();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['libraries','media','titleMetadata'],'readwrite');
      const library = tx.objectStore('libraries').get(libraryId);
      library.onsuccess = () => {
        if (library.result?.metadataGrant!==grant) return;
        const media = tx.objectStore('media'), matches = tx.objectStore('titleMetadata');
        for (const video of videos) {
          const request = media.get(video.id);
          request.onsuccess = () => {
            const item = request.result as StoredMedia | undefined;
            if (!item || item.library_id!==libraryId || item.metadata_blocked || item.size!==video.size || item.mtime!==video.mtime) return;
            matches.put({...video,libraryId,match,expiresAt} satisfies StoredTitleMatch);
          };
        }
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

function catalogMetadata(item:StoredMedia,saved:StoredTitleMatch|undefined, hydratePoster = true):StoredMedia {
  const match = saved?.libraryId===item.library_id && currentMatch(item,saved) ? saved.match : null;
  const previous = titlePosterUrls.get(item.id);
  if (previous && (!match || previous.externalId!==match.externalId || previous.expiresAt!==saved?.expiresAt)) {
    releaseTitlePoster(item.id);
  }
  if (!match) return item;
  const title = item.kind==='series' ? item.title : match.title;
  const poster_path = hydratePoster && match.poster ? titlePosterUrls.get(item.id)?.url ?? URL.createObjectURL(match.poster) : null;
  if (poster_path && !titlePosterUrls.has(item.id)) {
    if (titlePosterUrls.size>=256) {
      releaseTitlePoster(titlePosterUrls.keys().next().value!);
    }
    titlePosterUrls.set(item.id,{url:poster_path,libraryId:item.library_id,externalId:match.externalId,expiresAt:saved!.expiresAt});
  }
  return {...item,title,sort_title:title.toLocaleLowerCase(),year:match.year??item.year,
    overview:match.overview||item.overview,poster_path,external_id:match.externalId};
}

function releaseTitlePoster(id:number) {
  const poster = titlePosterUrls.get(id);
  if (poster) URL.revokeObjectURL(poster.url);
  titlePosterUrls.delete(id);
}

function releaseLibraryPosters(id?:number|null) {
  for (const [mediaId,poster] of titlePosterUrls) if (id==null || poster.libraryId===id) releaseTitlePoster(mediaId);
}

export async function pruneExpiredTitleMatches() {
  const db=await openDatabase();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('titleMetadata','readwrite');
      const store=tx.objectStore('titleMetadata');
      const cursor=store.index('expiresAt').openKeyCursor(IDBKeyRange.upperBound(Date.now()));
      cursor.onsuccess=()=>{
        const result=cursor.result;
        if (!result) return;
        store.delete(result.primaryKey);
        result.continue();
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

export async function hydrateMedia(item: CatalogMedia, source:'lookup'|'snapshot'|'none' = 'lookup'): Promise<MediaItem> {
  const snapshot = item[CATALOG_MATCH];
  const [thumbnail_path, match] = await Promise.all([localThumbnailUrl(item.id),
    source==='lookup' ? readStore<StoredTitleMatch>('titleMetadata',item.id) : snapshot?.saved]);
  return {...(source!=='none' ? catalogMetadata(snapshot?.original??item,match) : item),thumbnail_path};
}

export async function storedThumbnail(id:number) {
  return (await readStore<StoredThumbnail>('thumbnails', id))?.blob ?? null;
}

async function localThumbnailUrl(id: number) {
  const cached = thumbnailUrls.get(id);
  if (cached) return cached;
  const blob = await storedThumbnail(id);
  if (!blob) return null;
  const existing = thumbnailUrls.get(id);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  thumbnailUrls.set(id, url);
  return url;
}

export function ensureLocalThumbnail(id: number, retryMissing = false): Promise<string | null> {
  const pending = thumbnailTasks.get(id);
  if (pending) return pending;
  if (viewer) {
    const cached=thumbnailUrls.get(id);
    if (cached) return Promise.resolve(cached);
    const request=viewer.thumbnail(id).then(bytes=>{
      if (!bytes) return null;
      const url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
      thumbnailUrls.set(id,url);
      return url;
    }).finally(()=>thumbnailTasks.delete(id));
    thumbnailTasks.set(id,request);
    return request;
  }
  const task = new Promise<string | null>(resolve => {
    const start = () => {
      activeThumbnails++;
      void repairThumbnail(id, retryMissing).then(resolve, () => resolve(null)).finally(() => {
        activeThumbnails--;
        thumbnailTasks.delete(id);
        thumbnailQueue.shift()?.();
      });
    };
    if (activeThumbnails < 2) start(); else thumbnailQueue.push(start);
  });
  thumbnailTasks.set(id, task);
  return task;
}

async function repairThumbnail(id: number, retryMissing: boolean) {
  const item = await getStoredMedia(id);
  if (!item) return null;
  const stored = await readStore<StoredThumbnail>('thumbnails', id);
  const sameFile = stored?.size === item.size && stored?.mtime === item.mtime;
  if (stored?.version === THUMBNAIL_VERSION && sameFile && (stored.blob || !retryMissing)) return localThumbnailUrl(id);
  if (stored?.blob && (sameFile || stored.size === undefined) && await validThumbnail(stored.blob)) {
    await writeStore('thumbnails', { ...stored, version: THUMBNAIL_VERSION, size: item.size, mtime: item.mtime });
    return localThumbnailUrl(id);
  }
  // Do not request permissions or block Home while repairing visible artwork.
  const file = await localMediaFile(id);
  const probe = await probeVideo(file);
  const current = await getStoredMedia(id);
  if (!current || current.size !== file.size || current.mtime !== file.lastModified) return null;
  await writeStore('thumbnails', { id, blob: probe.thumbnail, version: THUMBNAIL_VERSION, size: file.size, mtime: file.lastModified });
  await updateStoredMedia(id, media => {
    media.thumbnail_path = probe.thumbnail ? 'browser' : null;
    media.duration = probe.duration ?? media.duration;
    media.width = probe.width ?? media.width;
    media.height = probe.height ?? media.height;
  });
  const oldUrl = thumbnailUrls.get(id);
  if (oldUrl) URL.revokeObjectURL(oldUrl);
  thumbnailUrls.delete(id);
  releaseTitlePoster(id);
  const url=await localThumbnailUrl(id);
  window.dispatchEvent(new CustomEvent('virelo-thumbnail-updated',{detail:{id,url}}));
  return url;
}

export class FolderReconnectError extends Error {}

async function directoryFile(handle:FileSystemDirectoryHandle,path:string) {
  let directory=handle;
  const parts=path.split('/').filter(Boolean);
  for(const part of parts.slice(0,-1))directory=await directory.getDirectoryHandle(part);
  return directory.getFileHandle(parts.at(-1)!);
}

export async function localMediaFile(id: number) {
  if (viewing) throw new Error('Video unavailable');
  let file = sessionFiles.get(id);
  if (!file) {
    const media = await getStoredMedia(id);
    if (!media) throw new Error('Video not found.');
    const library = await readStore<StoredLibrary>('libraries', media.library_id);
    const directoryHandle = library ? library.handle ?? sessionHandles.get(library.id) : undefined;
    if (!library) throw new Error('Library not found.');
    if (!directoryHandle || await permissionState(library) !== 'granted') throw new FolderReconnectError('Select the original folder containing this video.');
    file = await (await directoryFile(directoryHandle,media.source_path||media.filename)).getFile();
    sessionFiles.set(id, file);
  }
  return file;
}

export async function localMediaUrl(id: number) {
  if (viewer) {
    if (!navigator.serviceWorker?.controller) throw new Error('Allow service workers in this browser to play shared videos.');
    return viewer.path+id;
  }
  const cached = mediaUrls.get(id);
  if (cached) return cached;
  const file = await localMediaFile(id);
  const url = URL.createObjectURL(file);
  mediaUrls.set(id, url);
  return url;
}

function releaseMediaUrls(id: number, forgetFile = false) {
  const mediaUrl = mediaUrls.get(id);
  const thumbnailUrl = thumbnailUrls.get(id);
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  if (thumbnailUrl) URL.revokeObjectURL(thumbnailUrl);
  mediaUrls.delete(id);
  thumbnailUrls.delete(id);
  if (forgetFile) sessionFiles.delete(id);
}

export async function readSettings() {
  const stored = await readStore<Partial<Settings>>('settings', 'current');
  return {
    audioAnalysisEnabled: stored?.audioAnalysisEnabled === true,
    shortsIncludeLandscapes: stored?.shortsIncludeLandscapes ?? DEFAULT_SETTINGS.shortsIncludeLandscapes,
    shortsResumePosition: stored?.shortsResumePosition === true,
    queueBehavior: stored?.queueBehavior ?? DEFAULT_SETTINGS.queueBehavior,
    queueResumePosition: typeof stored?.queueResumePosition === 'boolean' ? stored.queueResumePosition : DEFAULT_SETTINGS.queueResumePosition
  };
}

export type PlaybackPolicy=Pick<Settings,'shortsIncludeLandscapes'|'shortsResumePosition'|'queueBehavior'|'queueResumePosition'>;

export function playbackPolicy(settings:PlaybackPolicy):PlaybackPolicy {
  return {
    shortsIncludeLandscapes:settings.shortsIncludeLandscapes,
    shortsResumePosition:settings.shortsResumePosition === true,
    queueBehavior:settings.queueBehavior,
    queueResumePosition:settings.queueResumePosition
  };
}

export async function writeSettings(settings: Partial<Settings>) {
  if (viewer?.collection) {
    await viewer.collection({op:'policy',settings});
    return cacheSettings(settings);
  }
  const next=await cacheSettings(settings);
  if (!viewer && typeof window!=='undefined') {
    window.dispatchEvent(new CustomEvent('virelo-collection',{detail:{owner:'admin',policy:playbackPolicy(next)}}));
  }
  return next;
}

export async function cacheSettings(settings: Partial<Settings>) {
  for (const key of ['queueResumePosition','shortsResumePosition'] as const) {
    if (Object.hasOwn(settings,key) && typeof settings[key] !== 'boolean') throw new Error('Invalid settings.');
  }
  const next = { ...await readSettings(), ...settings };
  next.audioAnalysisEnabled = next.audioAnalysisEnabled === true;
  await writeStore('settings', next, 'current');
  if (!next.audioAnalysisEnabled) cancelAudioAnalysis(true);
  return next;
}

export function browserCapabilities(): BrowserCapabilities {
  return { directoryPicker: pickerAvailable(), secureContext: window.isSecureContext, persistentHandles: pickerAvailable() && window.isSecureContext };
}

window.addEventListener('beforeunload', () => {
  cancelAudioAnalysis();
  audioChannel?.close();
  for (const url of mediaUrls.values()) URL.revokeObjectURL(url);
  for (const url of thumbnailUrls.values()) URL.revokeObjectURL(url);
});
