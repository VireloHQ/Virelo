import { t, useLocale } from '../i18n';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Input } from '@heroui/react';
import { api } from '../api';
import { useUIStore } from '@virelo/web-ui/store.ts';
import { activateQueueSessionWrites, stopQueueSessionWrites } from '@virelo/web-ui/utils/queue-session-writes.ts';
import type { Account, AuthStatus } from '../../../src/auth-types';
import '../accounts.css';
import { ActivityDisclosure, ActivityReporter } from './ActivityDisclosure';
import { AccountLanguage } from './AccountLanguage';
import { AccountEntry, SignInFields, AvatarPicker } from '@virelo/web-ui/components/AccountEntry.tsx';

interface SessionContext { user: Account; localAccess: boolean; monitoring?:AuthStatus['monitoring']; refresh: () => Promise<void>; logout: () => Promise<void> }
const Context = createContext<SessionContext | null>(null);
export const useAccount = () => useContext(Context);
export function PlaybackAccess({children}:{children:ReactNode}) {
  useLocale();
  const session = useAccount();
  return session?.user.permissions.play === false ? <div className="watch-empty"><h1>{t("Playback is disabled")}</h1><p>{t("Ask an administrator to allow video playback for your account.")}</p></div> : children;
}
const sessionKey = ['account-session'];

function PrivateSession({ session, children, queueClientRef }: { session: SessionContext; children: ReactNode; queueClientRef: RefObject<QueryClient | null> }) {
  // Never reuse another account's query cache, including in-flight optimistic saves.
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime:20_000, refetchOnWindowFocus:false, retry:1 } } }));
  useEffect(() => {
    // Pull changes from other sessions when the user comes back to this tab.
    const refreshCollections = () => {
      if (document.visibilityState !== 'visible') return;
      void client.resetQueries({queryKey:['favorite-state'],predicate:q=>!(q.state.data as {pending?:boolean})?.pending});
      void client.invalidateQueries({predicate:q=>
        ['home','media','favorites','playlist','playlists','libraries','queue-sessions','settings','shorts'].includes(String(q.queryKey[0]))});
    };
    window.addEventListener('visibilitychange',refreshCollections);
    return () => window.removeEventListener('visibilitychange',refreshCollections);
  },[client]);
  useLayoutEffect(() => {
    queueClientRef.current = client;
    return () => {
      stopQueueSessionWrites(client);
      if (queueClientRef.current === client) queueClientRef.current = null;
    };
  }, [client, queueClientRef]);
  useEffect(() => () => {
    void client.cancelQueries();
    client.clear();
    useUIStore.setState({search:'',favoriteSearch:'',favoriteSort:'newest',librarySort:'title',
      mobileSearchOpen:false,favoriteSearchOpen:false,homeFilter:'all'});
  }, [client]);
  return <Context.Provider value={session}><QueryClientProvider client={client}><AccountLanguage/><ActivityReporter policy={session.monitoring}/>{children}</QueryClientProvider></Context.Provider>;
}

export function AccountSession({ children }: {children:ReactNode}) {
  useLocale();
  const client = useQueryClient();
  const query = useQuery({ queryKey:sessionKey, queryFn:api.authStatus, retry:false, staleTime:0, refetchOnWindowFocus:true, refetchInterval:60_000 });
  const channel = useRef<BroadcastChannel | null>(null);
  const queueClientRef = useRef<QueryClient | null>(null);
  const notify = () => {
    try { if (channel.current) { channel.current.postMessage('changed'); return; } } catch { /* Fall back when browser messaging is blocked. */ }
    try { localStorage.setItem('virelo-account-changed', Date.now() + ':' + Math.random()); } catch { /* Focus also rechecks the session. */ }
  };
  const refresh = async () => { await client.invalidateQueries({queryKey:sessionKey}); };
  useEffect(() => {
    const expired = () => {
      if (queueClientRef.current) stopQueueSessionWrites(queueClientRef.current);
      client.setQueryData<AuthStatus>(sessionKey, previous => previous ? {...previous,user:null} : undefined);
      void client.invalidateQueries({queryKey:sessionKey});
    };
    const storage = (event:StorageEvent) => { if (event.key === 'virelo-account-changed') expired(); };
    window.addEventListener('virelo-auth-expired', expired);
    window.addEventListener('storage', storage);
    try {
      if ('BroadcastChannel' in window) { channel.current = new BroadcastChannel('virelo-account'); channel.current.onmessage = expired; }
    } catch { channel.current = null; }
    return () => { window.removeEventListener('virelo-auth-expired',expired); window.removeEventListener('storage',storage); channel.current?.close(); channel.current = null; };
  }, [client]);
  const logout = async () => {
    const owner = queueClientRef.current, user = client.getQueryData<AuthStatus>(sessionKey)?.user;
    if (owner) stopQueueSessionWrites(owner);
    try { await api.signOut(); }
    catch (error) {
      const current = client.getQueryData<AuthStatus>(sessionKey)?.user;
      if (owner && owner === queueClientRef.current && user && current?.id === user.id && current.revision === user.revision)
        activateQueueSessionWrites(owner);
      throw error;
    }
    client.setQueryData<AuthStatus>(sessionKey, previous => previous ? {...previous,user:null} : undefined);
    notify();
  };
  if (query.data?.user) return <PrivateSession key={query.data.user.id + ':' + query.data.user.revision}
    queueClientRef={queueClientRef}
    session={{user:query.data.user,localAccess:query.data.localAccess,monitoring:query.data.monitoring,refresh,logout}}>{children}</PrivateSession>;
  const connectionError = query.isError || (query.isPending && query.errorUpdatedAt > 0);
  return <AccountEntry home="/" connecting={query.isPending || connectionError}>
    {connectionError
      ? <section className="account-status" aria-labelledby="connection-error-title"><h1 id="connection-error-title">{t("Cannot reach your server")}</h1><p>{t("Check that Virelo is running, then try again.")}</p><Button isPending={query.isFetching} onPress={()=>void query.refetch()}>{query.isFetching ? t("Connecting…") : t("Try again")}</Button></section>
      : query.isPending ? <div className="account-status"><p role="status">{t("Connecting to your server…")}</p></div>
      : query.data && <SignIn key={String(query.data.setupRequired)} status={query.data} onDone={status=>{client.setQueryData(sessionKey,status);notify();}}/>}
  </AccountEntry>;
}

function SignIn({ status, onDone }: {status:AuthStatus;onDone:(status:AuthStatus)=>void}) {
  useLocale();
  const [avatar,setAvatar]=useState<string>();
  const [username,setUsername] = useState(''), [displayName,setDisplayName] = useState('');
  const [password,setPassword] = useState(''), [confirmation,setConfirmation] = useState('');
  const [pending,setPending] = useState(false), [error,setError] = useState('');
  const busy = useRef(false), setup = status.setupRequired;
  if (setup && !status.localAccess) return <div className="account-entry-form">
    <h1>{t("Set up Virelo on the server PC")}</h1>
    <p>{t("The first administrator must be created on the PC running Virelo. Open its localhost address there, then return here to sign in.")}</p>
    <Button variant="secondary" onPress={()=>location.reload()}>{t("Check again")}</Button>
  </div>;
  const submit = async () => {
    if (busy.current) return;
    setError('');
    if (!username.trim() || !password) { setError('Enter your username and password.'); return; }
    if (setup && password !== confirmation) { setError('The passwords do not match.'); return; }
    busy.current = true; setPending(true);
    try { onDone(await (setup ? api.setupAccount({avatar,username,displayName:displayName.trim() || username,password}) : api.signIn({username,password,noticeVersion:status.monitoring?.revision}))); }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not sign in. Try again.'); }
    finally { busy.current = false; setPending(false); }
  };
  return <form className="account-entry-form account-form" noValidate onSubmit={event=>{event.preventDefault();void submit();}}>
    <h1>{setup?t("Create administrator"):t("Welcome back")}</h1>
    <p>{setup?t("Create the administrator who manages accounts and library access. Existing favorites and watch history will belong to this account."):t("Sign in to your Virelo server. Accounts are stored on this PC, not in the cloud.")}</p>
    <ActivityDisclosure policy={status.monitoring}/>
    {setup && <AvatarPicker value={avatar} name={username} disabled={pending} onChange={setAvatar}/>}
    <SignInFields pending={pending} setup={setup} username={username} password={password} onUsername={setUsername} onPassword={setPassword}>
    {setup && <><label htmlFor="sign-in-name">{t("Display name")}</label><Input id="sign-in-name" autoComplete="nickname" maxLength={80} value={displayName} onChange={event=>setDisplayName(event.target.value)} disabled={pending}/></>}
    </SignInFields>
    {setup && <><label htmlFor="sign-in-confirm">{t("Confirm password")}</label><Input id="sign-in-confirm" type="password" autoComplete="new-password" value={confirmation} onChange={event=>setConfirmation(event.target.value)} disabled={pending}/></>}
    {error && <p className="error-copy" role="alert">{t(error)}</p>}
    <Button type="submit" isPending={pending} isDisabled={pending}>{setup?t("Create administrator"):t("Sign in")}</Button>
    {!setup&&<p className="account-help">{t("Forgot your password? Ask your server administrator to reset it.")}</p>}
    <p className="account-help">{t("Use HTTPS or a trusted VPN when connecting over an untrusted network.")}</p>
  </form>;
}
