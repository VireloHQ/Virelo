import { useEffect, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { usePlaybackDock } from '@virelo/web-ui/components/PlaybackDock.tsx';
import { t, useLocale } from '../i18n';
import { viewer } from '../local-library';
import type { TvFrame } from '../hosting/viewer-tv';
import '../live-tv-frame.css';
import '@virelo/web-ui/components/LiveTvPip.css';

export function LiveTvView() {
  useLocale();
  const playback=usePlaybackDock();
  const frameRef=useRef<HTMLIFrameElement>(null);
  const cleanupFrame = useRef<(() => void) | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => cleanupFrame.current?.(), []);
  useEffect(() => {
    if (!playback) return;
    const onFrameMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frameRef.current?.contentWindow) return;
      switch (event.data) {
        case 'virelo:live-tv:playing': playback.onPlaying(); break;
        case 'virelo:live-tv:stopped': playback.onStopped(); break;
        case 'virelo:live-tv:restore': playback.restore(); break;
        case 'virelo:live-tv:close': playback.close(); break;
      }
    };
    window.addEventListener('message',onFrameMessage);
    return () => window.removeEventListener('message',onFrameMessage);
  },[playback]);

  return <div className="content-view live-tv-host">
    {failed ? <>
      <p role="alert">{t("The page could not be displayed. You can try opening it again.")}</p>
      <Button variant="secondary" onPress={() => setFailed(false)}>{t("Try again")}</Button>
    </> : <iframe ref={(frame:TvFrame|null)=>{
      frameRef.current=frame;
      if(frame && viewer?.name==='admin')frame.hostTv=viewer.liveTv;
    }} className="live-tv-frame" src="/media/iptv/" title={t("Live TV")} allowFullScreen data-minimized={playback?.minimized || undefined}
      onLoad={({ currentTarget: frame }) => {
        cleanupFrame.current?.();
        const doc = frame.contentDocument, root = doc?.getElementById('root');
        if (!doc || !root) { setFailed(true); return; }
        const shell = frame.closest('.app-shell');
        const header = shell?.querySelector('.topbar'), dock = shell?.querySelector('.mobile-nav');
        const viewport = window.visualViewport;
        // In-frame dialogs must fit the visible part of the frame, above the app's mobile dock.
        const position = () => {
          const bounds = frame.getBoundingClientRect(), bar = header?.getBoundingClientRect();
          const dockTop = dock?.getClientRects().length ? dock.getBoundingClientRect().top : Infinity;
          const viewportTop = viewport?.offsetTop ?? 0;
          const headerBottom = bar && bar.right > bounds.left && bar.left < bounds.right ? bar.bottom : 0;
          const top = Math.max(bounds.top, viewportTop, headerBottom);
          const bottom = Math.min(viewportTop + (viewport?.height ?? window.innerHeight), dockTop);
          doc.documentElement.style.setProperty('--live-tv-viewport-top', `${top - bounds.top}px`);
          doc.documentElement.style.setProperty('--live-tv-viewport-height', `${Math.max(0, bottom - top)}px`);
        };
        // Keep scrolling in the app; only the frame's document can connect to stream providers.
        const resize = () => {
          // Size the heading against the same viewport as Library and Favorites.
          doc.documentElement.style.setProperty('--app-viewport-width', window.innerWidth + 'px');
          const empty = Boolean(root.querySelector('.media-empty[data-fill]'));
          frame.toggleAttribute('data-empty',empty);
          if (empty) {
            // Reserve the same visible page area without sizing the frame from its own viewport.
            const top = frame.getBoundingClientRect().top + window.scrollY;
            const dockHeight = dock?.getBoundingClientRect().height ?? 0;
            const height = Math.max(0, (viewport?.height ?? window.innerHeight) - top - dockHeight);
            doc.documentElement.style.setProperty('--live-tv-page-height',`${height}px`);
          } else doc.documentElement.style.removeProperty('--live-tv-page-height');
          const height = Math.ceil(root.getBoundingClientRect().height);
          if (height > 0) frame.style.height = height + 'px';
          position();
        };
        const observer = new ResizeObserver(resize);
        observer.observe(root);
        window.addEventListener('scroll', position, { passive: true });
        window.addEventListener('resize', resize);
        viewport?.addEventListener('resize', resize);
        viewport?.addEventListener('scroll', position);
        cleanupFrame.current = () => {
          observer.disconnect();
          window.removeEventListener('scroll', position);
          window.removeEventListener('resize', resize);
          viewport?.removeEventListener('resize', resize);
          viewport?.removeEventListener('scroll', position);
        };
        resize();
      }}/>}
  </div>;
}
