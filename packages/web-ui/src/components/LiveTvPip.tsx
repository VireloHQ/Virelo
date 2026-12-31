import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { ArrowsOutSimple, Pause, Play, X } from '@phosphor-icons/react';
import { t } from '@edition/i18n';
import './LiveTvPip.css';

export type TvPipAction = {type:'enter'; aspect:number} | {type:'restore'} | {type:'drag'} | {type:'resize'; width:number};
export type TvPipHost = (action:TvPipAction) => Promise<void>;

declare global {
  interface Window {
    __vireloTvPip?: TvPipHost;
  }
}

function desktopHost() {
  if (window.__vireloTvPip) return window.__vireloTvPip;
  // WebRTC hosts its player in a same-origin frame. The isolated Desktop
  // frame instead receives its own message adapter from tv.tsx.
  if (window.frameElement?.matches('.live-tv-frame')) return window.parent.__vireloTvPip;
}

export function useLiveTvPip(player:RefObject<HTMLDivElement|null>, video:RefObject<HTMLVideoElement|null>, minimized:boolean) {
  const host = desktopHost();
  const [active, setActive] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const busy = useRef(false);
  const entered = useRef(false);

  useLayoutEffect(() => {
    if (!host) return;
    const parent = window.frameElement?.matches('.live-tv-frame') ? window.parent : window;
    const restore = () => {
      entered.current = false;
      setActive(false);
    };
    parent.addEventListener('virelo:tv-pip-restore', restore);
    return () => {
      parent.removeEventListener('virelo:tv-pip-restore', restore);
      if (entered.current) void host({ type: 'restore' }).catch(() => {});
      entered.current = false;
    };
  }, [host]);

  useLayoutEffect(() => {
    if (!active) return;
    const frame = window.frameElement;
    if (frame?.matches('.live-tv-frame')) frame.setAttribute('data-tv-pip', '');
    player.current?.focus({preventScroll:true});
    return () => frame?.removeAttribute('data-tv-pip');
  }, [active, player]);

  async function change(enable:boolean) {
    if (!host || !video.current || busy.current) return false;
    busy.current = true;
    try {
      setUnavailable(false);
      if (enable) {
        if (document.fullscreenElement) await document.exitFullscreen();
        const media = video.current;
        if (!media) return false;
        entered.current = true;
        await host({type:'enter', aspect:media.videoHeight ? media.videoWidth / media.videoHeight : 16/9});
        if (!entered.current) {
          await host({type:'restore'});
          return false;
        }
      } else {
        await host({type:'restore'});
        entered.current = false;
      }
      setActive(enable);
      return true;
    } catch {
      if (enable) entered.current = false;
      setUnavailable(true);
      return false;
    } finally { busy.current = false; }
  }
  useEffect(() => {
    if (active && minimized) void change(false);
  }, [active, minimized]);
  useEffect(() => {
    if (!unavailable) return;
    const timeout = window.setTimeout(() => setUnavailable(false), 2500);
    return () => window.clearTimeout(timeout);
  }, [unavailable]);
  return { host, active, change, unavailable };
}

export function LiveTvPipControls({ host, paused, toggle, restore, close }: {
  host: TvPipHost; paused: boolean; toggle: () => void; restore: () => void; close: () => void;
}) {
  const drag=useRef<{id:number; x:number; y:number; width:number; ratio:number} | null>(null);
  const frame=useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function startResize(event:PointerEvent<HTMLDivElement>) {
    if (event.button!==0 || !event.isPrimary) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current={id:event.pointerId,x:event.screenX,y:event.screenY,width:innerWidth,ratio:innerHeight/innerWidth};
  }
  function resize(event:PointerEvent<HTMLDivElement>) {
    const start=drag.current;
    if (!start || event.pointerId!==start.id) return;
    const width=start.width+(event.screenX-start.x+(event.screenY-start.y)*start.ratio)/(1+start.ratio**2);
    cancelAnimationFrame(frame.current);
    frame.current=requestAnimationFrame(() => void host({type:'resize',width}).catch(()=>{}));
  }
  return <div className="tv-pip-controls" role="group" aria-label={t('Picture in Picture')}
    onDoubleClick={event=>{event.stopPropagation();if(event.target===event.currentTarget)restore();}}
    onPointerDown={event=>{
      if (event.target===event.currentTarget && event.isPrimary && event.button===0)
        void host({type:'drag'}).catch(()=>{});
    }}>
    <button type="button" className="tv-pip-restore" aria-label={t('Exit Picture in Picture')} onClick={restore}><ArrowsOutSimple/></button>
    <button type="button" className="tv-pip-close" aria-label={t('Close miniplayer')} onClick={close}><X/></button>
    <button type="button" className="tv-pip-toggle" aria-label={paused?t('Play'):t('Pause')} onClick={toggle}>
      {paused ? <Play weight="fill"/> : <Pause weight="fill"/>}
    </button>
    <div className="tv-pip-resize" onPointerDown={startResize} onPointerMove={resize}
      onLostPointerCapture={()=>{drag.current=null;}}/>
  </div>;
}
