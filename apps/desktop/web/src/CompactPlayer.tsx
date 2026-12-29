import { useEffect, useRef, type RefObject } from 'react';
import { MiniplayerControls } from '@virelo/web-ui/components/MiniplayerControls.tsx';
import { PlaybackDockContext } from '@virelo/web-ui/components/PlaybackDock.tsx';
import { invoke } from './bridge';
import type { Playing, Video } from './model';

export function CompactFrame({
  item,
  state,
  session,
  onReady
}: {
  item: Video;
  state: Playing;
  session: RefObject<number>;
  onReady: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current!,
      ctx = target.getContext('2d', { alpha: false })!;
    let alive = true,
      busy = false,
      raf = 0,
      timer = 0;
    // Backpressure: the next read only starts after the last frame has been
    // painted. No polling while the app is hidden.
    async function draw() {
      if (!alive || document.hidden || busy) return;
      busy = true;
      const id = session.current;
      try {
        if (!id) return;
        const data = await invoke<ArrayBuffer>('compact_frame', { session: id });
        if (!alive || session.current !== id) return;
        const header = new DataView(data);
        const width = header.getUint16(0, true),
          height = header.getUint16(2, true);
        if (target.width !== width || target.height !== height) {
          target.width = width;
          target.height = height;
        }
        ctx.putImageData(new ImageData(new Uint8ClampedArray(data, 4), width, height), 0, 0);
        if (!target.dataset.ready) {
          target.dataset.ready = 'true';
          onReady();
        }
      } catch {
        /* The first frame can arrive after the dock mounted. */
      } finally {
        busy = false;
        if (alive && !document.hidden) {
          if (state.paused) timer = window.setTimeout(draw, 250);
          else raf = requestAnimationFrame(draw);
        }
      }
    }
    const visible = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      if (!document.hidden) void draw();
    };
    void draw();
    document.addEventListener('visibilitychange', visible);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [item.id, state.paused, session, onReady]);
  return <canvas ref={canvas} />;
}

export function CompactPlayer({
  overlay,
  onFrameReady,
  item,
  state,
  session,
  close,
  restore,
  toggle,
  seek,
  surface
}: {
  item: Video;
  state: Playing;
  session: RefObject<number>;
  close: () => void;
  restore: () => void;
  toggle: () => void;
  seek: (value: number) => void;
  surface: RefObject<HTMLDivElement | null>;
  overlay: boolean;
  onFrameReady: () => void;
}) {
  return (
    <PlaybackDockContext.Provider
      value={{
        source: { kind: 'watch', mediaId: String(item.id), search: {} },
        minimized: true,
        onPlaying: () => {},
        onStopped: () => {},
        restore,
        close
      }}
    >
      <div className="player">
        <div className="video-stage">
          <div ref={surface} className="mini-video-surface">
            {overlay && <CompactFrame item={item} state={state} session={session} onReady={onFrameReady} />}
          </div>
        </div>
        <MiniplayerControls
          title={item.title}
          subtitle={item.folder}
          paused={state.paused}
          onToggle={toggle}
          timeline={{ current: state.position, duration: state.duration, onSeek: seek }}
        />
      </div>
    </PlaybackDockContext.Provider>
  );
}
