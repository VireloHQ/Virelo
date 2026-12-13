import { useEffect, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { ArrowLeft, Play, SignOut } from '@phosphor-icons/react';
import { formatDuration } from '@virelo/web-ui/i18n/format.ts';
import { t, useLocale } from '../i18n';
import { shareLink } from '../utils/share';
import { join, type ViewerState } from './viewer';
import type { SharedVideo } from './peer';
import './hosting.css';

type Session = ReturnType<typeof join>;

function Cover({session,video}:{session:Session;video:SharedVideo}) {
  const [src,setSrc] = useState('');
  useEffect(()=>{
    let url = '', cancelled = false;
    void session.thumbnail(video.id).then(data=>{
      if (!data || cancelled) return;
      url = URL.createObjectURL(new Blob([data],{type:'image/jpeg'}));
      setSrc(url);
    });
    return ()=>{cancelled = true; if (url) URL.revokeObjectURL(url);};
  },[session,video.id]);
  return <span className="peer-cover">
    {src?<img src={src} alt=""/>:<Play weight="fill"/>}
    {!!video.duration && <small>{formatDuration(video.duration)}</small>}
  </span>;
}

function Browse({session,videos,start}:{session:Session;videos:SharedVideo[];start:number}) {
  const [playing,play] = useState(videos.find(v=>v.id === start));
  const [search,setSearch] = useState('');
  const [library,select] = useState('');
  const [count,setCount] = useState(12);
  const [failed,setFailed] = useState(false);
  const [controlled,setControlled] = useState(!!navigator.serviceWorker?.controller);
  useEffect(()=>{
    const check = ()=>setControlled(!!navigator.serviceWorker.controller);
    navigator.serviceWorker?.addEventListener('controllerchange',check);
    return ()=>navigator.serviceWorker?.removeEventListener('controllerchange',check);
  },[]);
  if (playing) return <div className="peer-stack">
    <Button variant="secondary" onPress={()=>{play(undefined);setFailed(false);}}><ArrowLeft/>{t("Library")}</Button>
    <h1>{playing.title}</h1>
    {controlled ? <video controls autoPlay playsInline src={session.path+playing.id} onError={()=>setFailed(true)}/> :
      <p role="status">{t("Allow service workers in this browser to play shared videos.")}</p>}
    {failed && <p role="alert">{t("Video playback failed.")}</p>}
  </div>;
  const query = search.trim().toLocaleLowerCase();
  const filtered = videos.filter(video=>(!library || library === video.library) && video.title.toLocaleLowerCase().includes(query));
  return <>
    <div className="peer-tools">
      <h1>{t("Library")}</h1>
      <select aria-label={t("Libraries")} value={library} onChange={event=>{select(event.target.value);setCount(12);}}>
        <option value="">{t("All libraries")}</option>
        {[...new Set(videos.map(video=>video.library))].map(label=><option key={label}>{label}</option>)}
      </select>
      <input type="search" aria-label={t("Search library")} placeholder={t("Search library")} value={search}
        onChange={event=>{setSearch(event.target.value);setCount(12);}}/>
    </div>
    {!filtered.length && <p>{t("No videos found")}</p>}
    <div className="peer-grid">{filtered.slice(0,count).map(video=>
      <button key={video.id} type="button" onClick={()=>play(video)}>
        <Cover session={session} video={video}/><strong>{video.title}</strong><small>{video.library}</small>
      </button>)}</div>
    {filtered.length>count && <Button variant="secondary" onPress={()=>setCount(n=>n+12)}>{t("Load more")}</Button>}
  </>;
}

export default function SharedLibrary() {
  useLocale();
  const [,room,start] = /^#share=([0-9a-f]{32})(?:\/(\d+))?$/.exec(location.hash) ?? [];
  const [state,set] = useState<ViewerState>({status:'connecting'});
  const session = useRef<Session|null>(null);
  useEffect(()=>{
    if (!room) { set({status:'offline'}); return; }
    try {
      const active = session.current = join(room,set);
      const leave = ()=>active.close('offline');
      window.addEventListener('pagehide',leave);
      return ()=>{ active.close(); window.removeEventListener('pagehide',leave); };
    } catch { set({status:'failed'}); }
  },[room]);

  if (state.status === 'ready' && session.current) return <main className="peer-page">
    <header><strong>Virelo</strong><Button variant="ghost" onPress={()=>{session.current?.close();location.reload();}}>
      <SignOut/>{t("Sign out")}</Button></header>
    <Browse session={session.current} videos={state.videos} start={Number(start)}/>
  </main>;

  return <main className="peer-gate"><section className="peer-stack">
    <img src="/virelo-icon-192.png?v=ribbon-1" width="52" height="52" alt="Virelo"/>
    <h1>{t("Shared library")}</h1>
    {state.status === 'login' ? <form className="peer-stack" onSubmit={event=>{
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      session.current?.login(String(form.get('username')).trim(),String(form.get('password')));
    }}>
      <p>{t("Use the account provided by the host. A direct connection reveals your IP address to the host.")}</p>
      <label>{t("Username")}<input name="username" required maxLength={48} autoComplete="off"/></label>
      <label>{t("Password")}<input type="password" name="password" required maxLength={256} autoComplete="off"/></label>
      {state.error && <p role="alert">{t(state.error)}</p>}
      <Button type="submit">{t("Sign in")}</Button>
    </form> : state.status === 'offline' || state.status === 'failed' ? <>
      <p role="status">{state.status==='offline'?t("Hosting has stopped or this link is unavailable."):t("Could not connect directly. Check both networks and try again.")}</p>
      <Button variant="secondary" onPress={()=>location.reload()}>{t("Try again")}</Button>
    </> : <p role="status">{t("Connecting…")}</p>}
    <a href={shareLink(location.origin,'/',true)}>{t("Back to Virelo")}</a>
  </section></main>;
}
