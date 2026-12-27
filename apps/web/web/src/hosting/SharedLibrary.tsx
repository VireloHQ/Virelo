import { useEffect, useState, useRef, type ReactNode } from 'react';
import { Button } from '@heroui/react';
import './hosting.css';
import { useQueryClient } from '@tanstack/react-query';
import { AccountEntry, SignInFields } from '@virelo/web-ui/components/AccountEntry.tsx';
import { t, useLocale } from '../i18n';
import { shareLink } from '../utils/share';
import { join, type ViewerState } from './viewer';
import { holdViewerCatalog, mountCatalog } from './catalog';
import { ViewerSharingPolicy } from './HostingPolicy';
import { cacheLibraryVisibility, cacheSettings, playbackPolicy, clearViewerThumbnail, updateStoredMedia } from '../local-library';

export default function SharedLibrary({children}:{children:ReactNode}) {
  useLocale();
  const room = /^#share=([0-9a-f]{32})$/.exec(location.hash)?.[1];
  const [forgotten,setForgotten]=useState(false);
  const [state,set] = useState<ViewerState>({status:'connecting'});
  const session = useRef<ReturnType<typeof join>|null>(null);
  const client=useQueryClient();
  useEffect(()=>{
    if (!room) { set({status:'offline'}); return; }
    let disposed=false;
    let visible:Set<number>|undefined;
    let pending=Promise.resolve();
    let release:ReturnType<typeof holdViewerCatalog>|undefined;
    function clearCatalog() {
      const cleanup=release;
      release=undefined;
      if (cleanup) void pending.then(cleanup,cleanup).catch(()=>{ /* Best effort during page shutdown. */ });
    }
    try {
      const active = session.current = join(room,next=>{
        if (disposed) return;
        if (next.status!=='ready') {
          if (next.status==='offline'||next.status==='failed'||next.status==='expired') {
            disposed=true;
            clearCatalog();
            client.clear();
            visible?.forEach(clearViewerThumbnail);
          }
          set(next);
          return;
        }
        pending=pending.then(async()=>{
          if (disposed) return;
          if (active.collection && !release) release=holdViewerCatalog(room,next.name);
          await mountCatalog(active,next);
          if (disposed) return;
          const ids=new Set(next.videos.map(video=>video.id));
          if (visible) {
            // Multiple tabs share IndexedDB, but each has its own query cache.
            const removed=new Set([...visible].filter(id=>!ids.has(id)));
            removed.forEach(id=>{
              clearViewerThumbnail(id);
              client.removeQueries({queryKey:['thumbnail',id]});
            });
            // Reset restricted detail/player queries instead of retaining their
            // previous success value when the new lookup returns "not found".
            if (removed.size) await client.resetQueries({predicate:query=>{
              const [key,id]=query.queryKey;
              return (key==='media' && removed.has(Number(id))) || ['playlist','watch-queue','queue-session','shorts'].includes(String(key));
            }});
            await client.invalidateQueries({predicate:query=>query.queryKey[0]!=='thumbnail'});
          }
          visible=ids;
          if (!disposed) set(next);
        }).catch(()=>active.close('failed'));
      },change=>{
        pending=pending.then(async()=>{
          if (disposed) return;
          const {id,liked,progress,libraryId,field,hidden}=change;
          if (id!==undefined) await updateStoredMedia(id,item=>{
            if (typeof liked==='boolean') {
              item.liked=Number(liked);
              item.liked_at=liked ? change.likedAt : undefined;
            }
            if (progress) {
              item.progress_position=progress.position;
              item.progress_duration=progress.duration;
              item.progress_completed=Number(progress.completed);
              item.progress_updated_at=progress.updatedAt;
            }
          },{skipMissing:true});
          if (change.policy) await cacheSettings(playbackPolicy(change.policy));
          if (libraryId!==undefined && field && hidden!==undefined) await cacheLibraryVisibility(libraryId,field,hidden);
          window.dispatchEvent(new CustomEvent('virelo-collection-refresh',{detail:change}));
        }).catch(()=>active.close('failed'));
      });
      const leave = ()=>active.close('offline');
      window.addEventListener('pagehide',leave);
      return ()=>{ disposed=true; active.close(); clearCatalog(); window.removeEventListener('pagehide',leave); };
    } catch { set({status:'failed'}); }
  },[room,client]);

  useEffect(()=>{
    if (!room || state.status!=='offline') return;
    // Retry when a viewer returns to the tab, without polling a stopped host.
    const retry=()=>{ if (document.visibilityState==='visible') location.reload(); };
    document.addEventListener('visibilitychange',retry);
    window.addEventListener('online',retry);
    return ()=>{
      document.removeEventListener('visibilitychange',retry);
      window.removeEventListener('online',retry);
    };
  },[room,state.status]);

  if (state.status==='ready') return children;
  return <AccountEntry home={shareLink(location.origin,'/',true)} connecting={state.status!=='login'}>
    {state.status==='login' ? <form className="account-entry-form account-form" onSubmit={event=>{
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      session.current?.login(String(form.get('username')).trim(),String(form.get('password')),form.has('remember'));
    }}>
      <h1>{t("Welcome back")}</h1>
      <p>{t("Connecting can reveal your IP address before sign-in. The host saves your viewing progress and favorites.")}</p>
      <SignInFields invitation/>
      <label className="remember-viewer">
        <input type="checkbox" name="remember" defaultChecked/>
        {t("Remember this device for 7 days")}
      </label>
      {state.error && <p className="error-copy" role="alert">{t(state.error)}</p>}
      <Button type="submit">{t("Sign in")}</Button>
    </form> : <div className="account-status">
      {state.status==='expired' ? <>
        <p>{t("Your sign-in has expired.")}</p>
        <Button onPress={()=>location.reload()}>{t("Sign in")}</Button>
      </> : state.status==='offline'||state.status==='failed' ? <>
        <p role="status">{state.status==='offline'?t("Hosting has stopped or this link is unavailable."):t("Could not connect directly. Check both networks and try again.")}</p>
        <Button onPress={()=>location.reload()}>{t("Try again")}</Button>
        {state.remembered && !forgotten && <Button variant="secondary" onPress={async()=>{
          await session.current?.forget();
          setForgotten(true);
        }}>{t("Forget this login on this device")}</Button>}
      </> : <p role="status">{t("Connecting to your server…")}</p>}
    </div>}
    {room && <ViewerSharingPolicy room={room}/>}
  </AccountEntry>;
}
