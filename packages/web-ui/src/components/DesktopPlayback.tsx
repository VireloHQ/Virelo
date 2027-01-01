import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { t } from '@edition/i18n';
import { useMediaServices } from '../media-services';
import { useAppearance } from '@edition/components/AppearanceProvider';
import type { MediaItem } from '@virelo/core/media';
import type { RepeatMode } from '@virelo/core/playback-repeat';
import type { ShortsPlaybackOptions } from './ShortsPlayerControls';
import type { PlayerAction } from './PlayerActionMenu';
import type { InlineOpen } from '../utils/native-playback';
import { NativePlayback } from './NativePlayback';

type Feedback =
  | { type: 'selected'; id: number }
  | { type: 'progress'; id: number; position: number; duration: number; paused: boolean }
  | { type: 'like'; id: number; liked: boolean }
  | { type: 'ended'; id: number }
  | { type: 'back' | 'error' };
type ReadBlock = (id: number, offset: number, length: number) => Promise<ArrayBuffer | null>;
type Open = {
  (request: object, update: (event: Feedback) => void, read?: ReadBlock): () => void;
  inline?: InlineOpen;
};

export function desktopPlayback() {
  return (window as Window & { __vireloDesktop?: Open }).__vireloDesktop;
}

export interface DesktopOptions {
  automatic?: boolean;
  resumeQueue?: boolean;
  onDesktopEnd?: (id: number) => void;
  onDesktopSelect?: (id: number) => void;
}

export interface DesktopPlaybackProps extends DesktopOptions {
  shorts?: ShortsPlaybackOptions;
  queueIndex?: number;
  shuffled?: boolean;
  onShuffle?: () => void;
  onEnded?: () => void;
  onNext?: () => void;
  onPrev?: () => void;
  canGoNext?: boolean;
  canGoPrev?: boolean;
  onRepeatChange?: (mode: RepeatMode) => void;
  extra?: PlayerAction[];
  open: Open;
  item: MediaItem;
  queue?: MediaItem[];
  repeatMode?: RepeatMode;
  resumeFromHistory?: boolean;
  read?: ReadBlock;
  onActivity?: (mediaId: number, position: number, paused: boolean) => void;
}

// No HTML media element is mounted in desktop mode. The host keeps the
// decoder and transport, the web session retains its own catalog and identity.
export function DesktopPlayback(props: DesktopPlaybackProps) {
  return props.open.inline
    ? <NativePlayback key={props.item.id} {...props} connect={props.open.inline}/>
    : <LegacyDesktopPlayback {...props}/>;
}

// Hosts through 0.1.5 own both the transport and the queue.
function LegacyDesktopPlayback(props: DesktopPlaybackProps) {
  const client = useQueryClient();
  const { api } = useMediaServices();
  const { value } = useAppearance();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const latest = useRef(props);
  latest.current = props;
  const back = () => {
    if (history.length > 1) history.back();
    else location.replace(location.pathname.startsWith('/app/') ? '/app' + location.hash : '/' + location.hash);
  };
  // The queue owner tracks the selected item as native playback advances.
  // Only a new playback route or an explicit retry should reopen that queue.
  const source = props.queue ? 'queue' : props.item.id;
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let alive = true;
    // A development StrictMode remount must not issue a second open request.
    queueMicrotask(() => {
      if (!alive) return;
      const { item, queue, repeatMode, resumeFromHistory, automatic, resumeQueue, read, open } = latest.current;
      const shorts=latest.current.shorts;
      const rows = (shorts?.feed ?? queue ?? [item]).map(video => ({
        id: video.id, title: video.title, filename:video.filename, duration: video.duration, size: video.size,
        width: video.width, height: video.height, container: video.container, liked: video.liked,
        progress_position: (shorts || video.id === item.id) && resumeFromHistory === false ? 0 : video.progress_position
      }));
      setFailed(false);
      dispose = open({
        selected: item.id, rows, appearance: value, repeat: repeatMode ?? 'off', shorts:!!shorts,
        automatic: automatic ?? true, resumeQueue: resumeQueue ?? true
      }, event => {
        if (!alive) return;
        switch (event.type) {
          case 'selected':
            latest.current.onDesktopSelect?.(event.id);
            break;
          case 'progress':
            latest.current.onActivity?.(event.id, event.position, event.paused);
            void api.progress(event.id, event.position, event.duration).catch(() => {});
            break;
          case 'like':
            void api.setLike(event.id, event.liked).then(() => client.invalidateQueries({ queryKey: ['favorite-state'] })).catch(() => {});
            break;
          case 'ended':
            latest.current.onDesktopEnd?.(event.id);
            break;
          case 'back':
            back();
            break;
          case 'error':
            setFailed(true);
            break;
        }
      }, read);
    });
    return () => { alive = false; dispose?.(); };
  }, [source, attempt, client, api]);

  return <div className="watch-empty" role={failed ? 'alert' : 'status'}>
    <strong>{failed ? t("Video unavailable") : t("Opening video…")}</strong>
    {failed && <button onClick={() => retry(n => n + 1)}>{t("Try again")}</button>}
    <button onClick={back}>{t("Back")}</button>
  </div>;
}
