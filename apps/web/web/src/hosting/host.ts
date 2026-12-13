import { useSyncExternalStore } from 'react';
import type { Library } from '../types';
import { shareLink } from '../utils/share';
import { accountKey, attemptLimit, disabledKey, type Account } from './accounts';
import { createPeer, signaling, type Signal } from './peer';
import { serve, snapshot } from './serve';

const listeners = new Set<()=>void>();
const subscribe = (notify:()=>void) => { listeners.add(notify); return ()=>{listeners.delete(notify);}; };
type State = {status:'idle'|'starting'|'failed'} | {status:'live'; url:string; ids:Set<number>};
let state:State = {status:'idle'};
let stop:(failed?:boolean)=>void = ()=>{};
const set = (next:State) => { state = next; listeners.forEach(notify=>notify()); };
export const useHost = () => useSyncExternalStore(subscribe,()=>state);
export const stopHosting = () => stop();

export function useInvitation(videoId?:number) {
  const host = useHost();
  if (host.status !== 'live') return;
  return videoId && host.ids.has(videoId) ? host.url + '/' + videoId : host.url;
}

// Owned by the tab, not the settings route. Never resume a publication automatically.
export async function publish(accounts:Account[], libraries:Library[]) {
  if (state.status === 'starting' || state.status === 'live' || !libraries.length || accounts[0]?.name !== 'admin') return;
  const peers = new Map<string,ReturnType<typeof createPeer>>();
  const allow = attemptLimit();
  let socket:WebSocket|undefined, closed = false;
  const changed = (event:StorageEvent) => {
    if (!event.key || event.key === accountKey || event.key === disabledKey) stopHosting();
  };
  const timer = setTimeout(()=>stop(true),20_000);
  stop = (failed=false) => {
    if (closed) return;
    closed = true;
    stop = ()=>{};
    window.removeEventListener('pagehide',stopHosting);
    window.removeEventListener('storage',changed);
    clearTimeout(timer);
    socket?.close();
    peers.forEach(peer=>peer.close());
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
    if (!videos.size) return shutdown(true);
    const ws = socket = signaling('new');
    let room = '';
    ws.onclose = ws.onerror = () => shutdown(true);
    ws.onmessage = ({data}) => {
      if (closed) return;
      const message:Signal & {room?:string} = JSON.parse(data);
      if (!room && message.room) {
        room = message.room;
        clearTimeout(timer);
        set({status:'live',url:shareLink(location.origin,'/',true)+'#share='+room,ids:new Set(videos.keys())});
        return;
      }
      const id = message.peer;
      if (!peers.has(id) && message.sdp && peers.size < 8) {
        const peer = createPeer(ws,id,
          dc=>serve(dc,room,accounts,videos,allow,peer.close),
          ()=>{
            peers.delete(id);
            if (!closed && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({peer:id,close:true}));
          });
        peers.set(id,peer);
      }
      peers.get(id)?.receive(message);
    };
  } catch { shutdown(true); }
}
