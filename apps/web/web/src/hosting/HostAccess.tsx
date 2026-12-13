import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { removeCollections, type CollectionChange } from './collections';
import { viewer } from '../local-library';
import { accountKey, disabledKey, type Account } from './accounts';
import { resetHosting } from './publication';
import { resetSelection, updateHostAccounts, useHost, useSharedLibraries } from './host';

function readAccounts():Account[] {
  try {
    const users = JSON.parse(localStorage.getItem(accountKey) || '[]');
    return Array.isArray(users) && users[0]?.name === 'admin' ? users : [];
  } catch { return []; }
}

// The host unlock belongs to this tab and is never written to device storage.
function useAccess() {
  const host = useHost();
  const [accounts,setAccounts] = useState(()=>viewer?[]:readAccounts());
  const [loginOpen,setLoginOpen]=useState(false);
  const [connecting,setConnecting]=useState(false);
  const [enabled,setEnabled] = useState(()=>!!accounts.length && !localStorage.getItem(disabledKey));
  const [unlocked,setUnlocked] = useState(false);
  const selection=useSharedLibraries();
  const active = host.status === 'live' || host.status === 'reconnecting' || host.status === 'starting';

  useEffect(()=>{
    if (viewer) return;
    function changed(event:StorageEvent) {
      if (event.key && event.key !== accountKey && event.key !== disabledKey) return;
      const next = readAccounts();
      setLoginOpen(false);
      setUnlocked(false);
      if (!next.length || localStorage.getItem(disabledKey)) resetSelection();
      setAccounts(next);
      setEnabled(!!next.length && !localStorage.getItem(disabledKey));
    }
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);

  function enable(on:boolean) {
    try {
      if (on) localStorage.removeItem(disabledKey);
      else localStorage.setItem(disabledKey,'1');
    } catch { /* Storage errors surface when saving an account. */ }
    setEnabled(on);
    setUnlocked(false);
    resetSelection();
  }
  function save(next:Account[]) {
    if ((active && !next.length) || (accounts.length && localStorage.getItem(disabledKey)) || JSON.stringify(readAccounts()) !== JSON.stringify(accounts)) throw new Error('This account changed elsewhere. Reload the user before saving.');
    if (next.length) localStorage.setItem(accountKey,JSON.stringify(next));
    else { resetHosting(localStorage); localStorage.removeItem(accountKey); }
    updateHostAccounts(next);
    for (const account of accounts.slice(1)) {
      if (!next.some(user=>(user.collectionId ?? user.salt)===(account.collectionId ?? account.salt))) removeCollections(account);
    }
    setAccounts(next);
    if (!next.length) enable(false);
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
  return {host,active,accounts,enabled,enable,unlocked,selection,save,openLogin,openConnection,connecting,loginOpen,dismissLogin,
    lock:()=>setUnlocked(false),signedIn:()=>{if (!enabled) enable(true);setUnlocked(true);setLoginOpen(false);},
    showManager:enabled && accounts.length>0};
}

export type HostingState = ReturnType<typeof useAccess>;

const Context=createContext<HostingState|null>(null);
const HostLogin=lazy(()=>import('./HostingSettings').then(module=>({default:module.HostLogin})));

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
  </Context.Provider>;
}
