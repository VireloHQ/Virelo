import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { removeCollections, type CollectionChange } from './collections';
import { listLocalLibraries, viewer } from '../local-library';
import { accountKey, disabledKey, libraryKey, type Account } from './accounts';
import { resetHosting } from './publication';
import type { Library } from '../types';
import { autoHostKey, publish, reloadSelection, resetSelection, selectedLibraries, selectionKey, stopHosting, unshareLibrary, updateHostAccounts, useHost, useSharedLibraries } from './host';
import { collectionKeys, hostProfile, rotateInvitation, saveHost, unlockHost, type UnlockedHost } from './vault';
import { acceptHostingTerms, acceptedHostingTerms } from './sharing-policy';

function autoHostEnabled() {
  try { return localStorage.getItem(autoHostKey)==='1'; }
  catch { return false; }
}

function readRecord() {
  try { return localStorage.getItem(accountKey); }
  catch { return null; }
}

// The host unlock belongs to this tab and is never written to device storage.
function useAccess() {
  const host = useHost();
  const [record,setRecord] = useState(()=>viewer ? null : readRecord());
  const [vault,setVault] = useState<UnlockedHost|null>(null);
  const accounts = vault?.accounts ?? [];
  const profile = useMemo(()=>hostProfile(record),[record]);
  const [loginOpen,setLoginOpen]=useState(false);
  const [connecting,setConnecting]=useState(false);
  const [enabled,setEnabled] = useState(()=>!!record && !localStorage.getItem(disabledKey));
  const unlocked = !!vault;
  const selection=useSharedLibraries();
  const [auto,setAuto]=useState(autoHostEnabled);
  const [pendingStart,setPendingStart]=useState<Library[]|null>(null);
  const autoHost=auto && selection.length>0;
  function setAutoHost(on:boolean) {
    if (on) localStorage.setItem(autoHostKey,'1');
    else localStorage.removeItem(autoHostKey);
    setAuto(on);
  }
  useEffect(()=>{
    if (!viewer && !selection.length && auto) setAutoHost(false);
  },[selection,auto]);
  const active = host.status === 'live' || host.status === 'reconnecting' || host.status === 'starting';

  useEffect(()=>{
    if (viewer) return;
    function changed(event:StorageEvent) {
      if (event.key===selectionKey) { reloadSelection(); setPendingStart(null); return; }
      if (event.key===autoHostKey) { setAuto(autoHostEnabled()); setPendingStart(null); return; }
      if (event.key && event.key !== accountKey && event.key !== disabledKey) return;
      const next = readRecord();
      setLoginOpen(false);
      setVault(null);
      setPendingStart(null);
      reloadSelection();
      setAuto(autoHostEnabled());
      setRecord(next);
      setEnabled(!!next && !localStorage.getItem(disabledKey));
    }
    const replaced=(event:Event)=>unshareLibrary(libraryKey((event as CustomEvent<Library>).detail));
    window.addEventListener('storage',changed);
    window.addEventListener('virelo-library-replaced',replaced);
    return ()=>{
      window.removeEventListener('storage',changed);
      window.removeEventListener('virelo-library-replaced',replaced);
    };
  },[]);

  function enable(on:boolean) {
    try {
      if (on) localStorage.removeItem(disabledKey);
      else localStorage.setItem(disabledKey,'1');
    } catch { /* Storage errors surface when saving an account. */ }
    setEnabled(on);
    setVault(null);
    setPendingStart(null);
    if (!on) setAutoHost(false);
  }
  async function signIn(password:string,avatar?:string) {
    const next=await unlockHost(localStorage,record,password,avatar);
    if (!record) resetSelection();
    if (!enabled) enable(true);
    reloadSelection();
    const startOnLogin=record && enabled && !active && autoHostEnabled() && isSecureContext && !!globalThis.RTCPeerConnection;
    const libraries=startOnLogin ? selectedLibraries(await listLocalLibraries().catch(()=>[])) : [];
    if (readRecord()!==next.record || localStorage.getItem(disabledKey)) throw new Error('Please sign in again.');
    setRecord(next.record);
    setVault(next);
    setLoginOpen(false);
    if (libraries.length && autoHostEnabled()) {
      if (acceptedHostingTerms()) void publish(next.accounts,libraries,next.secret,next.record,next.grantKey);
      else setPendingStart(libraries);
    }
  }
  async function save(next:Account[],adminPassword?:string) {
    if (readRecord()!==record || (active && !next.length)) throw new Error('Could not update this account.');
    const previousKeys=collectionKeys(record);
    if (next.length) {
      if (!vault || localStorage.getItem(disabledKey)) throw new Error('Please sign in again.');
      const updated=await saveHost(localStorage,vault,next,adminPassword);
      setRecord(updated.record);
      setVault(updated);
    } else {
      resetHosting(localStorage);
      localStorage.removeItem(accountKey);
      setRecord(null);
      enable(false);
    }
    updateHostAccounts(next);
    const kept=new Set(next.slice(1).map(user=>user.collectionId ?? user.salt));
    for (const key of previousKeys) if (!kept.has(key)) removeCollections(key);
  }
  async function regenerateCode() {
    if (!vault || localStorage.getItem(disabledKey)) throw new Error('Please sign in again.');
    const next=await rotateInvitation(localStorage,vault);
    stopHosting();
    setVault(next);
    setRecord(next.record);
  }
  function start(libraries:Library[]) {
    if (vault && acceptedHostingTerms()) return publish(vault.accounts,libraries,vault.secret,vault.record,vault.grantKey);
  }
  function openLogin() {
    setConnecting(false);
    setLoginOpen(true);
  }
  function openConnection() {
    setConnecting(true);
    setLoginOpen(true);
  }
  function dismissLogin() {
    setLoginOpen(false);
  }
  return {host,active,accounts,enabled,enable,unlocked,selection,autoHost,setAutoHost,pendingStart,setPendingStart,save,openLogin,openConnection,connecting,loginOpen,dismissLogin,
    lock:()=>setVault(null),signIn,start,regenerateCode,profile,showManager:enabled && !!record};
}

export type HostingState = ReturnType<typeof useAccess>;

const Context=createContext<HostingState|null>(null);
const HostLogin=lazy(()=>import('./HostingSettings').then(module=>({default:module.HostLogin})));
const Terms=lazy(()=>import('./HostingPolicy').then(module=>({default:module.HostingPolicyDialog})));

export function useHostingSettings() {
  return useContext(Context)!;
}

export function HostAccess({children}:{children:ReactNode}) {
  const settings=useAccess();
  const client=useQueryClient();
  useEffect(()=>{
    const refresh=(event:Event)=>{
      const change=(event as CustomEvent<CollectionChange>).detail;
      if (change.appearance) {
        void client.invalidateQueries({queryKey:['appearance']});
        return;
      }
      if (change.queue) {
        void client.invalidateQueries({queryKey:['queue-sessions']});
        return;
      }
      if (change.policy) {
        void client.invalidateQueries({queryKey:['settings']});
        void client.invalidateQueries({queryKey:['shorts']});
        return;
      }
      if (change.libraryId!==undefined) {
        void client.invalidateQueries({queryKey:['libraries']});
        void client.invalidateQueries({queryKey:change.field==='hideInShorts'?['shorts']:['shorts','row']});
        void client.invalidateQueries({queryKey:['home']});
        return;
      }
      if (change.liked!==undefined) {
        void client.resetQueries({queryKey:['favorite-state',change.id],predicate:q=>!(q.state.data as {pending?:boolean})?.pending});
      }
      const keys=change.id===undefined ? ['playlist','playlists','queue-sessions'] : ['home','media','favorites','playlist','watch-queue'];
      void client.invalidateQueries({
        predicate:q=>keys.includes(String(q.queryKey[0])),
        refetchType:change.progress ? 'none' : 'active'
      });
      if (change.progress) void client.invalidateQueries({queryKey:['home']});
    };
    window.addEventListener('virelo-collection-refresh',refresh);
    return ()=>window.removeEventListener('virelo-collection-refresh',refresh);
  },[client]);
  return <Context.Provider value={settings}>
    {children}
    {settings.loginOpen && <Suspense fallback={null}><HostLogin settings={settings}/></Suspense>}
    {settings.pendingStart && settings.unlocked && <Suspense fallback={null}>
      <Terms step="terms" onClose={()=>settings.setPendingStart(null)} onAccept={()=>{
        acceptHostingTerms();
        if (settings.pendingStart && settings.autoHost) void settings.start(selectedLibraries(settings.pendingStart));
        settings.setPendingStart(null);
      }}/>
    </Suspense>}
  </Context.Provider>;
}
