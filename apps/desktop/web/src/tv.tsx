import { readPlaybackVolume, savePlaybackVolume, subscribePlaybackVolume } from '@virelo/web-ui/utils/playback-volume.ts';
import { tvVolume } from './tv-volume';
import { createRoot } from 'react-dom/client';
import { useEffect, useLayoutEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setInteractionModality } from 'react-aria';
import { LocaleRoot } from '@virelo/web-ui/i18n/LocaleRoot.tsx';
import { LiveTv } from '@virelo/web-ui/components/LiveTv.tsx';
import { PlaybackDockContext } from '@virelo/web-ui/components/PlaybackDock.tsx';
import { localLiveTv } from '../../../web/web/src/iptv-local';
import { AppearanceContext } from './components/AppearanceProvider';
import { appearanceVariables, normalizeAppearance } from '../../../server/src/appearance';
import { languages, setLocale } from './i18n';
import '@fontsource-variable/inter';
import '../../../web/web/src/styles.css';
import '../../../web/web/src/streaming-ui.css';
import '@virelo/web-ui/appearance.css';
import '@virelo/web-ui/ui-motion.css';
import './tv.css';

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 20000, refetchOnWindowFocus: false } }
});

function send(type: string, data = {}) {
  window.parent.postMessage({ type: 'virelo:tv-' + type, ...data }, '*');
}

// The isolated TV document can ask the shell to enter or leave compact
// mode. No stream addresses, cookies or media handles cross the boundary.
window.__vireloTvPip = action => new Promise<void>((resolve, reject) => {
  const { port1, port2 } = new MessageChannel();
  const timeout = window.setTimeout(() => { port1.close(); reject(); }, 5000);
  port1.onmessage = event => {
    clearTimeout(timeout);
    port1.close();
    if (event.data === true) resolve();
    else reject();
  };
  window.parent.postMessage({ type: 'virelo:tv-pip', action }, '*', [port2]);
});

function Tv() {
  const [initialized, setInitialized] = useState(false);
  const [look, setLook] = useState(() => normalizeAppearance({}));
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    let applying = false;
    let connected = false;
    const unsubscribe = subscribePlaybackVolume(() => {
      if (connected && !applying) send('volume', { playback: readPlaybackVolume() });
    });
    function receive(event: MessageEvent) {
      if (event.source !== parent) return;
      if (event.data === 'virelo:tv-pip-restore') {
        window.dispatchEvent(new Event('virelo:tv-pip-restore'));
        return;
      }
      if (event.data?.type !== 'virelo:tv-view') return;
      const preference = tvVolume(event.data.playback);
      if (!preference) return;
      applying = true;
      try {
        savePlaybackVolume(preference);
      } finally {
        applying = false;
      }
      connected = true;
      setInitialized(true);
      const { appearance, minimized, locale } = event.data;
      setMinimized(minimized === true);
      const lang = languages.find(l => l.value === locale);
      if (lang) void setLocale(lang.value, false);
      setLook(normalizeAppearance(appearance));
    }
    function enter(event: PointerEvent) {
      // The first hover in the isolated frame can arrive before its first pointermove.
      if (event.relatedTarget === null && (event.pointerType === 'mouse' || event.pointerType === 'pen'))
        setInteractionModality('pointer');
    }
    window.addEventListener('message', receive);
    document.addEventListener('pointerover', enter, true);
    send('ready');
    return () => {
      unsubscribe();
      window.removeEventListener('message', receive);
      document.removeEventListener('pointerover', enter, true);
    };
  }, []);
  useLayoutEffect(() => {
    for (const [name, value] of Object.entries(appearanceVariables(look.accentColor)))
      document.documentElement.style.setProperty(name, value);
  }, [look]);
  useLayoutEffect(() => {
    if (minimized) {
      window.scrollTo(0, 0);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      return;
    }
    function report() {
      const player = document.querySelector('.live-tv-player');
      if (!player) return;
      const { x, y, width, height } = player.getBoundingClientRect();
      const video = player.querySelector('video');
      const aspect = video?.videoHeight ? video.videoWidth / video.videoHeight : width / height;
      send('picture', { x, y, width, height, aspect });
    }
    report();
    window.addEventListener('scroll', report, true);
    window.addEventListener('resize', report);
    document.addEventListener('playing', report, true);
    return () => {
      window.removeEventListener('scroll', report, true);
      window.removeEventListener('resize', report);
      document.removeEventListener('playing', report, true);
    };
  }, [minimized]);

  useEffect(() => {
    if (!minimized) return;
    // A cross-origin frame cannot move its parent dock directly.
    let drag: number | undefined;
    function pointer(event: PointerEvent) {
      const target = event.target;
      if (event.type === 'pointerdown') {
        if (
          !event.isPrimary ||
          event.button !== 0 ||
          !(target instanceof Element) ||
          !target.closest('.miniplayer-controls') ||
          target.closest('button,input')
        )
          return;
        drag = event.pointerId;
        target.setPointerCapture(drag);
      }
      if (drag !== event.pointerId) return;
      event.stopPropagation();
      const phase =
        event.type === 'pointerdown'
          ? 'start'
          : event.type === 'pointermove'
            ? 'move'
            : event.type === 'pointerup'
              ? 'end'
              : 'cancel';
      send('drag', { phase, x: event.screenX, y: event.screenY });
      if (phase === 'end' || phase === 'cancel') drag = undefined;
    }
    function key(event: KeyboardEvent) {
      if (
        !(event.target instanceof Element) ||
        !event.target.matches('.miniplayer-controls') ||
        !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
      )
        return;
      event.stopPropagation();
      event.preventDefault();
      send('corner', { key: event.key });
    }
    const events = [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'lostpointercapture'
    ] as const;
    events.forEach(type => document.addEventListener(type, pointer, true));
    document.addEventListener('keydown', key, true);
    return () => {
      events.forEach(type => document.removeEventListener(type, pointer, true));
      document.removeEventListener('keydown', key, true);
    };
  }, [minimized]);
  return (
    <AppearanceContext.Provider value={{ value: look }}>
      <PlaybackDockContext.Provider
        value={{
          source: { kind: 'live-tv' },
          minimized,
          onPlaying: () => send('playing'),
          onStopped: () => send('stopped'),
          restore: () => send('restore'),
          close: () => send('close')
        }}
      >
        <div className="app-shell tv-shell live-tv-embed">
          <div className="playback-dock" data-minimized={minimized || undefined}>
            {initialized && <LiveTv service={localLiveTv} />}
          </div>
        </div>
      </PlaybackDockContext.Provider>
    </AppearanceContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <LocaleRoot>
    <QueryClientProvider client={client}>
      <Tv />
    </QueryClientProvider>
  </LocaleRoot>
);
