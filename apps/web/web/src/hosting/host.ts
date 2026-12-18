import { hasLibraryAccess, listLocalLibraries, viewer } from '../local-library';
import { useSyncExternalStore } from 'react';
import type { Library } from '../types';
import { shareLink } from '../utils/share';
import { accountKey, attemptLimit, disabledKey, libraryKey, type Account } from './accounts';
import { createPeer, signaling, type Signal } from './peer';
import { hostKey, savedGrants, saveGrants, sessionsKey, startPublication } from './publication';
import type { OnlineSession } from '@virelo/web-ui/components/OnlineSessions.tsx';
import { serve, snapshot } from './serve';

const listeners = new Set<()=>void>();
const subscribe = (notify:()=>void) => { listeners.add(notify); return ()=>{listeners.delete(notify);}; };
type State = {status:'idle'|'starting'|'failed'|'empty'|'unavailable'} | {status:'live'|'reconnecting'; url:string; ids:Set<number>};
let state:State = {status:'idle'};
let stop:(failed?:boolean)=>void = ()=>{};
const set = (next:State) => { state = next; listeners.forEach(notify=>notify()); };
export const useHost = () => useSyncExternalStore(subscribe,()=>state);
let online:OnlineSession[]=[];
export const useOnlineSessions = () => useSyncExternalStore(subscribe,()=>online);
function updateSessions(next:OnlineSession[]) {
  online=next;
  listeners.forEach(notify=>notify());
}
export const stopHosting = () => stop();
// Only explicit choices persist. Connection state and credentials stay in the host tab.
export const selectionKey='virelo-web-host-libraries:v1';
export const autoHostKey='virelo-web-auto-host:v1';
function savedSelection():readonly string[] {
  try {
    const keys:unknown=JSON.parse(localStorage.getItem(selectionKey) ?? '[]');
    if (Array.isArray(keys) && keys.every(key=>typeof key==='string' && /^\d+\/\d+$/.test(key))) return keys;
  } catch { /* Unreadable preferences never grant access. */ }
  return [];
}
let selection:readonly string[]=savedSelection();
export function selectedLibraries(libraries:Library[],keys=selection) {
  return libraries.filter(lib=>lib.connected && keys.includes(libraryKey(lib)));
}
const pendingLibraries=new Map<string,symbol>();
export function lastSessionIp(id:string) {
  return live?.lastIp(id);
}
let live:{
  lastIp:(id:string)=>string|undefined;
  accounts:(next:Account[])=>void;
  replace:(keys:readonly string[],items?:Awaited<ReturnType<typeof snapshot>>)=>void;
}|undefined;
export const useSharedLibraries=()=>useSyncExternalStore(subscribe,()=>selection);
function setSelection(keys:readonly string[]) {
  selection=keys;
  listeners.forEach(notify=>notify());
}
export function reloadSelection() {
  const keys=savedSelection();
  if (keys.length===selection.length && keys.every(key=>selection.includes(key))) return;
  // Never silently add folders to a running or starting publication from another tab.
  stopHosting();
  pendingLibraries.clear();
  setSelection(keys);
}
export function resetSelection() {
  if (!live) {
    localStorage.removeItem(selectionKey);
    localStorage.removeItem(autoHostKey);
    pendingLibraries.clear();
    setSelection([]);
  }
}
export function updateHostAccounts(next:Account[]) {
  if (!next.length) { stopHosting(); resetSelection(); return; }
  try { live?.accounts(next); }
  catch { stop(true); }
}

export function unshareLibrary(key:string) {
  pendingLibraries.delete(key);
  if (!selection.includes(key)) return;
  live?.replace([key]);
  const remaining=selection.filter(item=>item!==key);
  setSelection(remaining);
  if (!remaining.length) localStorage.removeItem(autoHostKey);
  try { localStorage.setItem(selectionKey,JSON.stringify(remaining)); }
  catch (error) { localStorage.removeItem(selectionKey); throw error; }
}

export async function setLibraryShared(library:Library,on:boolean) {
  const key=libraryKey(library);
  if (!on) return unshareLibrary(key);
  if (state.status==='starting' || selection.includes(key)) return;
  const current=live;
  if (current) {
    const pending=Symbol();
    pendingLibraries.set(key,pending);
    try {
      const items=await snapshot([library]);
      if (!await hasLibraryAccess(library.id,library.created_at)) throw new Error('Folder access needs to be restored.');
      if (current!==live || pendingLibraries.get(key)!==pending) return;
      localStorage.setItem(selectionKey,JSON.stringify([...selection,key]));
      current.replace([key],items);
    } finally {
      if (pendingLibraries.get(key)===pending) pendingLibraries.delete(key);
    }
  } else localStorage.setItem(selectionKey,JSON.stringify([...selection,key]));
  setSelection([...selection,key]);
}

// A manual rescan can change a shared catalog. Never publish a newly added
// folder, or overwrite a newer switch action with an older scan result.
async function refreshSharedCatalog() {
  const current=live, keys=selection;
  if (!current || !keys.length) return;
  const libraries=selectedLibraries(await listLocalLibraries(),keys);
  const refreshed=await snapshot(libraries);
  if (live!==current || keys!==selection) return;
  current.replace(keys,refreshed);
}
let revoke:((id:string)=>void)|undefined;
export async function signOutViewer(id:string) {
  if (revoke) return revoke(id);
  if (live || state.status==='starting') throw new Error('Could not update this account.');
  const records=JSON.parse(localStorage.getItem(sessionsKey) || '[]');
  saveGrants(localStorage,records.filter((record:{digest:string})=>record.digest!==id));
}

export function useInvitation(videoId?:number) {
  const host = useHost();
  if (viewer) return shareLink(location.origin,'/',true)+'#share='+viewer.room+(videoId?'/'+videoId:'');
  if (host.status !== 'live' && host.status !== 'reconnecting') return;
  return videoId && host.ids.has(videoId) ? host.url + '/' + videoId : host.url;
}

// Only manual start or an opted-in administrator sign-in may start a publication.
export async function publish(accounts:Account[], libraries:Library[],secret:string,record:string,grantKey:string) {
  if (state.status === 'starting' || state.status === 'live' || state.status === 'reconnecting' || !libraries.length || accounts[0]?.name !== 'admin') return;
  const peers = new Map<string,ReturnType<typeof createPeer>>();
  // Several peer connections can share a single revocable browser login.
  const logins = new Map<string,{row:OnlineSession; peers:Map<string,string|undefined>}>();
  const refreshers=new Map<string,(keys:string[])=>void>();
  function refreshOnline() {
    updateSessions(Array.from(logins.values(),({row,peers})=>({...row,ip:Array.from(peers.values()).at(-1)})));
  }
  function disconnect(digest:string) {
    const login=logins.get(digest);
    if (!login) return;
    logins.delete(digest);
    for (const key of login.peers.keys()) peers.get(key)?.stop('expired');
    refreshOnline();
  }
  const allow = attemptLimit();
  let socket:WebSocket|undefined, closed = false;
  const rescan=()=>{void refreshSharedCatalog().catch(()=>{if (!closed) stop(true);});};
  let metadataTimer:ReturnType<typeof setTimeout>|undefined;
  function metadataChanged() {
    clearTimeout(metadataTimer);
    metadataTimer=setTimeout(rescan,500);
  }
  let publication:ReturnType<typeof startPublication>|undefined;
  const checkExpiry=()=>publication?.expire();
  const changed = (event:StorageEvent) => {
    if (event.key===sessionsKey && publication) {
      const saved=new Set(savedGrants(localStorage,publication.accounts).map(record=>record.digest));
      for (const [id,session] of publication.sessions) {
        if (!session.temporary && !saved.has(id)) {
          publication.sessions.delete(id);
          disconnect(id);
        }
      }
    }
    if (!event.key || event.key === accountKey || event.key === disabledKey ||
      (event.key===hostKey && event.newValue===localStorage.getItem(hostKey))) stopHosting();
  };
  let timer = setTimeout(()=>stop(true),20_000);
  let heartbeat:ReturnType<typeof setInterval>|undefined;
  let leaseTimer:ReturnType<typeof setTimeout>|undefined;
  let leaseDeadline = 0;
  let leaseElapsedDeadline = 0;
  // Allow missed heartbeats during a short outage while bounding disconnected sharing.
  const leaseDuration = 135_000;
  const canServe = () => !closed && Date.now()<leaseDeadline && performance.now()<leaseElapsedDeadline;
  function renewLease() {
    leaseDeadline=Date.now()+leaseDuration;
    leaseElapsedDeadline=performance.now()+leaseDuration;
    clearTimeout(leaseTimer);
    leaseTimer=setTimeout(()=>{if (!closed && !canServe()) unavailable();},leaseDuration);
  }
  function unavailable() {
    shutdown();
    set({status:'unavailable'});
  }
  stop = (failed=false) => {
    if (closed) return;
    closed = true;
    stop = ()=>{};
    revoke=undefined;
    publication?.dispose();
    document.removeEventListener('visibilitychange',checkExpiry);
    window.removeEventListener('pageshow',checkExpiry);
    live=undefined;
    window.removeEventListener('pagehide',stopHosting);
    window.removeEventListener('storage',changed);
    window.removeEventListener('virelo-library-rescanned',rescan);
    window.removeEventListener('virelo-title-metadata-changed',metadataChanged);
    clearTimeout(metadataTimer);
    clearTimeout(timer);
    clearTimeout(leaseTimer);
    clearInterval(heartbeat);
    socket?.close();
    updateSessions([]);
    peers.forEach(peer=>peer.stop());
    set({status:failed?'failed':'idle'});
  };
  const shutdown = stop;
  window.addEventListener('pagehide',stopHosting);
  window.addEventListener('storage',changed);
  set({status:'starting'});
  try {
    if (localStorage.getItem(disabledKey) || record !== localStorage.getItem(accountKey)) return shutdown(true);
    const videos = await snapshot(libraries);
    if (closed) return;
    if (record!==localStorage.getItem(accountKey)) return shutdown(true);
    for (const [id,item] of videos) if (!selection.includes(libraryKey(item.library))) videos.delete(id);
    if (!videos.size) { shutdown(); set({status:'empty'}); return; }
    const sessions=startPublication(localStorage,accounts,grantKey,disconnect);
    publication=sessions;
    document.addEventListener('visibilitychange',checkExpiry);
    window.addEventListener('pageshow',checkExpiry);
    revoke=sessions.revoke;
    let ids = new Set(videos.keys());
    live={
      lastIp:id=>sessions.current(id)?.lastIp,
      accounts(next) {
        sessions.updateAccounts(next);
      },
      replace(keys,items) {
        const replacing=new Set(keys), changed=new Set<string>();
        for (const [id,entry] of videos) {
          const key=libraryKey(entry.library);
          if (replacing.has(key) && !items?.has(id)) {
            videos.delete(id);
            changed.add(key);
          }
        }
        items?.forEach((entry,id)=>{
          const previous=videos.get(id);
          if (previous?.mtime===entry.mtime && JSON.stringify(previous.video)===JSON.stringify(entry.video)) return;
          videos.set(id,entry);
          changed.add(libraryKey(entry.library));
        });
        if (!changed.size) return;
        ids=new Set(videos.keys());
        if (state.status==='live'||state.status==='reconnecting') set({...state,ids});
        const affected=[...changed];
        refreshers.forEach(refresh=>refresh(affected));
      }
    };
    window.addEventListener('virelo-library-rescanned',rescan);
    window.addEventListener('virelo-title-metadata-changed',metadataChanged);
    let room = '', url = '', retries = 0;
    function connect() {
      if (closed) return;
      const ws = socket = signaling('new',secret);
      let acknowledged = true;
      const retry = () => {
        if (closed || socket !== ws) return;
        socket = undefined;
        ws.close();
        clearTimeout(timer);
        clearInterval(heartbeat);
        if (!room && retries>=3) return shutdown(true);
        if (room) set({status:'reconnecting',url,ids});
        timer=setTimeout(connect,Math.min(15000,1000*2**retries++));
      };
      clearTimeout(timer);
      timer=setTimeout(retry,15000);
      ws.onerror = retry;
      ws.onclose = event => {
        if (closed || socket!==ws) return;
        if (event.code===4403) unavailable();
        else retry();
      };
      ws.onmessage = ({data}) => {
        if (closed || socket !== ws) return;
        if (data==='pong') {
          if (room) renewLease();
          acknowledged=true;
          return;
        }
        const message:Signal & {room?:string; type?:string} = JSON.parse(data);
        if (message.type==='hosting-disabled') return unavailable();
        if (message.room) {
          if (room && room!==message.room) return shutdown(true);
          room=message.room;
          renewLease();
          url=shareLink(location.origin,'/',true)+'#share='+room;
          clearTimeout(timer);
          retries=0;
          heartbeat=setInterval(()=>{
            if (!acknowledged || ws.readyState!==WebSocket.OPEN) return retry();
            acknowledged=false;
            ws.send('ping');
          },45000);
          set({status:'live',url,ids});
          return;
        }
        const id = message.peer;
        if (message.close && peers.get(id)?.connected) return;
        if (!peers.has(id) && message.sdp && peers.size < 8 && canServe()) {
          let loginKey:string|undefined;
          const peer = createPeer(ws,id,
            dc=>refreshers.set(id,serve(dc,room,videos,allow,peer.close,sessions,canServe,(account,digest)=>{
              if (!closed && peers.get(id)===peer && peer.connected) {
                loginKey=digest;
                const session=sessions.current(digest);
                if (session && message.ip) session.lastIp=message.ip;
                const login=logins.get(digest)??{row:{id:digest,username:account.name,displayName:account.displayName,connectedAt:Date.now()},peers:new Map()};
                login.peers.set(id,message.ip);
                logins.set(digest,login);
                refreshOnline();
              }
            })),
            ()=>{
              peers.delete(id);
              refreshers.delete(id);
              if (!closed && loginKey) {
                const login=logins.get(loginKey);
                login?.peers.delete(id);
                if (!login?.peers.size) logins.delete(loginKey);
                refreshOnline();
              }
              if (!closed && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({peer:id,close:true}));
            });
          peers.set(id,peer);
        }
        peers.get(id)?.receive(message);
      };
    }
    connect();
  } catch { shutdown(true); }
}
