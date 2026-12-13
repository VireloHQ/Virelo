import { openDatabase, hydrateMediaIds, viewer } from './local-library';
import { getLocalPlaylist } from './local-playlists';
import { parseQueueSession, restrictQueueSession, type QueueSession } from '@virelo/core/queue-session';

const storageKey = 'queue-sessions';
async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore, resolve: (value: T) => void) => void, open = openDatabase) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('settings', mode);
    let result: T;
    operation(tx.objectStore('settings'), value => { result = value; });
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error('Could not save queue.'));
  }).finally(() => db.close());
}
function read(value: unknown): QueueSession[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(entry => { try { return [{ ...parseQueueSession(entry), updatedAt: Number(entry.updatedAt) || 0 }]; } catch { return []; } }).slice(0, 12);
}
export function readQueues(open = openDatabase) {
  return transaction<QueueSession[]>('readonly',(store,resolve)=>{
    const request=store.get(storageKey);
    request.onsuccess=()=>resolve(read(request.result));
  },open);
}

async function all(key?:string) {
  if (!viewer?.collection) return readQueues();
  const result=await viewer.collection({op:'queues',key});
  return result.queues ?? [];
}
export async function localQueueSession(key: string) {
  const session = (await all(key)).find(entry => entry.key === key);
  if (!session) throw new Error('Saved queue not found.');
  const playlist = session.playlistId ? await getLocalPlaylist(session.playlistId) : undefined;
  const items = playlist?.items ?? await hydrateMediaIds(session.state.sourceIds);
  const safe = restrictQueueSession(session, items.map(item => item.id));
  if (!safe) throw new Error('Saved queue not found.');
  return { ...safe, items, label: playlist?.name };
}
export async function localQueueSessions() {
  const result = [];
  for (const entry of await all()) {
    try {
      const playlist = entry.playlistId ? await getLocalPlaylist(entry.playlistId) : undefined;
      let item = playlist ? playlist.items.find(item => item.id === entry.state.selectedId) : (await hydrateMediaIds([entry.state.selectedId]))[0];
      if (!item) {
        const available = playlist?.items ?? await hydrateMediaIds(entry.state.ids);
        const safe = restrictQueueSession(entry, available.map(item => item.id));
        item = available.find(item => item.id === safe?.state.selectedId);
      }
      if (item) result.push({ key: entry.key, playlistId: entry.playlistId, label: playlist?.name, updatedAt: entry.updatedAt, item });
    } catch { /* Removed libraries and playlists have no resumable entry. */ }
  }
  return result;
}
export function writeQueue(key:string, session?:QueueSession, open=openDatabase, valid=()=>true) {
  return transaction<{ok:boolean}>('readwrite',(store,resolve)=>{
    const request=store.get(storageKey);
    request.onsuccess=()=>{
      if (!valid()) { store.transaction.abort(); return; }
      const rows=read(request.result).filter(entry=>entry.key!==key);
      if (session) rows.unshift(session);
      store.put(rows.slice(0,12),storageKey);
      resolve({ok:true});
    };
  },open);
}

async function changeQueue(key:string,session?:QueueSession) {
  if (viewer?.collection) {
    await viewer.collection({op:'queue',key,session});
  } else {
    await writeQueue(key,session);
    if (!viewer && typeof window!=='undefined') {
      window.dispatchEvent(new CustomEvent('virelo-collection',{detail:{owner:'admin',queue:true}}));
    }
  }
  return {ok:true};
}

export async function saveLocalQueueSession(value:QueueSession) {
  const session=parseQueueSession(value);
  return changeQueue(session.key,session);
}

export async function deleteLocalQueueSession(key:string) {
  return changeQueue(key);
}
