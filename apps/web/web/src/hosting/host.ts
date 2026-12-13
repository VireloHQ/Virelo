import { viewer } from '../local-library';
import { useSyncExternalStore } from 'react';
import type { Library } from '../types';
import { shareLink } from '../utils/share';
import { accountKey, attemptLimit, disabledKey, type Account } from './accounts';
import { createPeer, signaling, type Signal } from './peer';
import { hostKey, startPublication } from './publication';
import type { OnlineSession } from '@virelo/web-ui/components/OnlineSessions.tsx';
import { serve, snapshot } from './serve';

const listeners = new Set<()=>void>();
const subscribe = (notify:()=>void) => { listeners.add(notify); return ()=>{listeners.delete(notify);}; };
type State = {status:'idle'|'starting'|'failed'|'empty'} | {status:'live'|'reconnecting'; url:string; ids:Set<number>};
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
let revoke:((id:string)=>void)|undefined;
export async function signOutViewer(id:string) {
  if (!revoke) throw new Error('Account not found.');
  revoke(id);
}

export function useInvitation(videoId?:number) {
  const host = useHost();
  if (viewer) return shareLink(location.origin,'/',true)+'#share='+viewer.room+(videoId?'/'+videoId:'');
  if (host.status !== 'live' && host.status !== 'reconnecting') return;
  return videoId && host.ids.has(videoId) ? host.url + '/' + videoId : host.url;
}

// Owned by the tab, not the settings route. Never resume a publication automatically.
export async function publish(accounts:Account[], libraries:Library[]) {
  if (state.status === 'starting' || state.status === 'live' || state.status === 'reconnecting' || !libraries.length || accounts[0]?.name !== 'admin') return;
  const peers = new Map<string,ReturnType<typeof createPeer>>();
  // Several peer connections can share a single revocable browser login.
  const logins = new Map<string,{row:OnlineSession; peers:Map<string,string|undefined>}>();
  function refreshOnline() {
    updateSessions(Array.from(logins.values(),({row,peers})=>({...row,ip:Array.from(peers.values()).at(-1)})));
  }
  const allow = attemptLimit();
  let socket:WebSocket|undefined, closed = false;
  const changed = (event:StorageEvent) => {
    if (!event.key || event.key === accountKey || event.key === disabledKey ||
      (event.key===hostKey && event.newValue===localStorage.getItem(hostKey))) stopHosting();
  };
  let timer = setTimeout(()=>stop(true),20_000);
  let heartbeat:ReturnType<typeof setInterval>|undefined;
  stop = (failed=false) => {
    if (closed) return;
    closed = true;
    stop = ()=>{};
    revoke=undefined;
    window.removeEventListener('pagehide',stopHosting);
    window.removeEventListener('storage',changed);
    clearTimeout(timer);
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
    if (localStorage.getItem(disabledKey) || JSON.stringify(accounts) !== localStorage.getItem(accountKey)) return shutdown(true);
    const videos = await snapshot(libraries);
    if (closed) return;
    if (!videos.size) { shutdown(); set({status:'empty'}); return; }
    const sessions=startPublication(localStorage,accounts);
    revoke=id=>{
      const digest=[...logins].find(([,login])=>login.row.id===id)?.[0];
      const saved=digest && sessions.sessions.get(digest);
      if (!digest || !saved) throw new Error('Account not found.');
      sessions.sessions.delete(digest);
      try { sessions.persist(); }
      catch {
        sessions.sessions.set(digest,saved);
        throw new Error('Could not update this account.');
      }
      const login=logins.get(digest)!;
      logins.delete(digest);
      for (const key of login.peers.keys()) peers.get(key)?.stop('expired');
      refreshOnline();
    };
    const {secret}=sessions;
    const ids = new Set(videos.keys());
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
      ws.onclose = ws.onerror = retry;
      ws.onmessage = ({data}) => {
        if (closed || socket !== ws) return;
        if (data==='pong') { acknowledged=true; return; }
        const message:Signal & {room?:string} = JSON.parse(data);
        if (message.room) {
          if (room && room!==message.room) return shutdown(true);
          room=message.room;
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
        if (!peers.has(id) && message.sdp && peers.size < 8) {
          let loginKey:string|undefined;
          const peer = createPeer(ws,id,
            dc=>serve(dc,room,accounts,videos,allow,peer.close,sessions,(username,digest)=>{
              if (!closed && peers.get(id)===peer && peer.connected) {
                loginKey=digest;
                const login=logins.get(digest)??{row:{id,username,connectedAt:Date.now()},peers:new Map()};
                login.peers.set(id,message.ip);
                logins.set(digest,login);
                refreshOnline();
              }
            }),
            ()=>{
              peers.delete(id);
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
