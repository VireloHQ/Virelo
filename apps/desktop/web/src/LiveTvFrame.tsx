import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readPlaybackVolume, savePlaybackVolume, subscribePlaybackVolume } from '@virelo/web-ui/utils/playback-volume.ts';
import { tvVolume } from './tv-volume';
import { convertFileSrc } from '@tauri-apps/api/core';
import { invoke } from './bridge';
import { cancelPlaybackModeMotion, movePlaybackFrame } from '@virelo/web-ui/utils/playback-mode-motion.ts';
import type { Appearance } from '../../../server/src/appearance';
import { msg, useLocale } from './i18n';
import '@virelo/web-ui/components/PlaybackDock.css';

type Props = {
  minimized: boolean;
  appearance: Appearance;
  onPlaying: () => void;
  onStopped: () => void;
  onRestore: () => void;
};

// Keep the isolated document mounted while the rest of the shell navigates.
// Its stream URL, provider data and storage never cross this boundary.
export function LiveTvFrame({ minimized, appearance, onPlaying, onStopped, onRestore }: Props) {
  const locale = useLocale();
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const dock = useRef<HTMLDivElement>(null);
  const [src] = useState(() => convertFileSrc('tv.html', 'virelotv'));
  const [corner, setCorner] = useState('bottom-right');
  const display = useRef({ minimized, locale, appearance });
  display.current = { minimized, locale, appearance };
  const actions = useRef({ onPlaying, onStopped, onRestore });
  actions.current = { onPlaying, onStopped, onRestore };
  const drag = useRef<{ x: number; y: number; bounds: DOMRect } | undefined>(undefined);
  const picture = useRef<{ bounds: DOMRect; aspect: number } | undefined>(undefined);
  const previous = useRef(false);

  function update() {
    if (!ready.current) return;
    const origin = new URL(src).origin;
    frame.current?.contentWindow?.postMessage(
      { type: 'virelo:tv-view', ...display.current, playback: readPlaybackVolume() },
      origin === 'null' ? '*' : origin
    );
  }

  useLayoutEffect(() => {
    const host = dock.current!;
    if (previous.current !== minimized) {
      previous.current = minimized;
      drag.current = undefined;
      cancelPlaybackModeMotion(host);
      host.style.removeProperty('transform');
      if (minimized && picture.current) {
        movePlaybackFrame(host, picture.current.bounds, undefined, picture.current.aspect);
      }
    }
    update();
  }, [minimized, locale, appearance, src]);

  useEffect(() => {
    const host = dock.current!;
    const source = new URL(src);
    let fromTv = false;
    let floating = false;
    function restore() {
      if (!floating) return;
      floating = false;
      host.removeAttribute('data-tv-pip');
      frame.current?.contentWindow?.postMessage('virelo:tv-pip-restore', source.origin === 'null' ? '*' : source.origin);
    }
    function closePip() {
      if (floating) void invoke('tv_pip', { action: { type: 'restore' } }).then(restore).catch(() => {});
    }
    function receive(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      if (event.origin !== source.origin && event.origin !== source.protocol + '//' + source.host) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      switch (data.type) {
        case 'virelo:tv-pip': {
          const reply = event.ports[0];
          if (!reply) break;
          const action = data.action;
          if (!action || !['enter', 'restore', 'drag', 'resize'].includes(action.type) ||
              (action.type === 'enter' && display.current.minimized)) {
            reply.postMessage(false);
            break;
          }
          void invoke('tv_pip', { action }).then(() => {
            if (action.type === 'enter') {
              floating = true;
              host.setAttribute('data-tv-pip', '');
              if (!host.isConnected) closePip();
            } else if (action.type === 'restore') {
              floating = false;
              host.removeAttribute('data-tv-pip');
            }
            reply.postMessage(true);
          }).catch(() => reply.postMessage(false));
          break;
        }
        case 'virelo:tv-ready':
          closePip();
          ready.current = true;
          update();
          break;
        case 'virelo:tv-volume': {
          const preference = tvVolume(data.playback);
          if (preference) {
            fromTv = true;
            try { savePlaybackVolume(preference); } finally { fromTv = false; }
          }
          break;
        }
        case 'virelo:tv-playing':
          actions.current.onPlaying();
          break;
        case 'virelo:tv-stopped':
        case 'virelo:tv-close':
          closePip();
          actions.current.onStopped();
          break;
        case 'virelo:tv-restore':
          actions.current.onRestore();
          break;
        case 'virelo:tv-picture': {
          if (display.current.minimized || ![data.x, data.y, data.width, data.height, data.aspect].every(Number.isFinite))
            break;
          const bounds = frame.current.getBoundingClientRect();
          picture.current = {
            bounds: new DOMRect(bounds.x + data.x, bounds.y + data.y, data.width, data.height),
            aspect: data.aspect > 0 ? data.aspect : 16 / 9
          };
          break;
        }
        case 'virelo:tv-corner':
          if (
            !display.current.minimized ||
            !['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(data.key)
          )
            break;
          setCorner(current => {
            const [y, x] = current.split('-');
            return (
              (data.key === 'ArrowDown' ? 'bottom' : data.key === 'ArrowUp' ? 'top' : y) +
              '-' +
              (data.key === 'ArrowLeft' ? 'left' : data.key === 'ArrowRight' ? 'right' : x)
            );
          });
          break;
        case 'virelo:tv-drag': {
          if (!display.current.minimized || !Number.isFinite(data.x) || !Number.isFinite(data.y)) break;
          if (data.phase === 'start') {
            drag.current = { x: data.x, y: data.y, bounds: host.getBoundingClientRect() };
          }
          const start = drag.current;
          if (!start) break;
          const dx = Math.min(
            innerWidth - start.bounds.right,
            Math.max(-start.bounds.left, data.x - start.x)
          );
          const dy = Math.min(
            innerHeight - start.bounds.bottom,
            Math.max(-start.bounds.top, data.y - start.y)
          );
          if (data.phase === 'move') host.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
          if (data.phase === 'end' || data.phase === 'cancel') {
            host.style.removeProperty('transform');
            drag.current = undefined;
            if (data.phase === 'end' && Math.hypot(dx, dy) >= 6) {
              const x = start.bounds.left + dx + start.bounds.width / 2;
              const y = start.bounds.top + dy + start.bounds.height / 2;
              setCorner(
                (y < innerHeight / 2 ? 'top' : 'bottom') + '-' + (x < innerWidth / 2 ? 'left' : 'right')
              );
            }
          }
          break;
        }
      }
    }
    window.addEventListener('message', receive);
    window.addEventListener('virelo:tv-pip-restore', restore);
    const unsubscribe = subscribePlaybackVolume(() => { if (!fromTv) update(); });
    return () => {
      closePip();
      window.removeEventListener('virelo:tv-pip-restore', restore);
      unsubscribe();
      window.removeEventListener('message', receive);
      ready.current = false;
    };
  }, [src]);

  return (
    <div
      ref={dock}
      className="playback-dock desktop-tv-dock"
      data-minimized={minimized || undefined}
      data-corner={corner}
    >
      <iframe
        aria-label={msg('Live TV')}
        ref={frame}
        className="tv-frame"
        src={src}
        sandbox="allow-scripts allow-same-origin allow-forms"
        allowFullScreen
        referrerPolicy="no-referrer"
        onLoad={() => {
          ready.current = true;
          update();
        }}
      />
    </div>
  );
}
