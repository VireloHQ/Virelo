import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CompactPlayer } from './CompactPlayer';
import { watchVideoPopovers } from './video-popovers';
import { NativeShorts } from './NativeShorts';
import { fileLocationAction } from './file-location';
import { cancelPlaybackModeMotion, frameWithAspect, movePlaybackFrame } from '@virelo/web-ui/utils/playback-mode-motion.ts';
import { cssTimeToMilliseconds } from '@virelo/web-ui/utils/motion-time.ts';
import { useQueueLayout } from '@virelo/web-ui/hooks/useQueueLayout.ts';
import {
  ArrowLeft,
  ListPlus,
  FloppyDisk,
  ArrowsIn,
  ArrowsOut,
  Info,
  ListNumbers,
  PictureInPicture,
  PushPin,
  PushPinSlash,
  X
} from '@phosphor-icons/react';
import { createQueue, toggleQueueShuffle } from '@virelo/core/playback-queue';
import { PlaybackQueue } from '@virelo/web-ui/components/PlaybackQueue.tsx';
import { VideoActionMenu } from '@virelo/web-ui/components/VideoActionMenu.tsx';
import { MediaActionMenu } from '@virelo/web-ui/components/MediaActionMenu.tsx';
import { FavoriteControl } from '@virelo/web-ui/components/FavoriteControl.tsx';
import { PlaybackSettingsMenu } from '@virelo/web-ui/components/PlaybackSettingsMenu.tsx';
import { VideoSettingsPanel } from '@virelo/web-ui/components/VideoSettingsPanel.tsx';
import {
  DEFAULT_VIDEO_PRESENTATION,
  normalizeVideoPresentation,
  type VideoPresentation
} from '@virelo/web-ui/utils/video-presentation.ts';
import { cover } from './Library';
import { queueDestination, type RepeatMode } from '@virelo/core/playback-repeat';
import { previousVideoAction } from '@virelo/core/playback-previous';
import { PlayerControls } from '@virelo/web-ui/components/PlayerControls.tsx';
import { useQueueResume } from '@virelo/web-ui/hooks/usePlaybackQueue.ts';
import { readPlaybackVolume, savePlaybackVolume } from '@virelo/web-ui/utils/playback-volume.ts';
import { resolvePlaybackTrackSelection, savePlaybackTrackSelection } from '@virelo/web-ui/utils/playback-tracks.ts';
import { PLAYBACK_SPEED_KEY, PLAYBACK_SPEEDS, playbackSpeed } from '@virelo/core/playback-speed';
import {
  currentPosition,
  resumeQueueItem,
  readableSize,
  time,
  type Video,
  type Playing,
  type Details
} from './model';
import { invoke, useEvent, playControl } from './bridge';
import { msg, useLocale } from './i18n';
import '@virelo/web-ui/video-settings.css';
import './player.css';

export type FullPlayback = { key: number; repeat: RepeatMode; automatic: boolean; resumeQueue: boolean };
type Props = {
  addToPlaylist?: (item: Video) => void;
  onPipChange: (active: boolean) => void;
  navigationTarget: HTMLElement | null;
  playlistName?: string;
  shorts?: boolean;
  shuffleShorts?: boolean;
  onSaveQueue?: (ids: number[]) => void;
  onSaveOrder?: (ids: number[]) => void;
  onOpenFileLocation?: (id: number) => void;
  playAll?: boolean;
  viewer?: FullPlayback;
  items: Video[];
  start: number;
  onBack: () => void;
  onLike: (item: Video, liked: boolean) => void;
  fromStart?: boolean;
  mini: boolean;
  covered: boolean;
  onMini: (mini: boolean) => void;
};
type Pane = 'info';
type Event<T> = { session: number; value: T };
const blank: Playing = {
  position: 0,
  duration: 0,
  paused: true,
  buffering: false,
  audio: 0,
  subtitle: 0,
  dropped: 0,
  speed: 1,
  volume: 100,
  muted: false
};
const empty: Details = {
  width: 0,
  height: 0,
  displayAspect: 0,
  fps: 0,
  tracks: [],
  chapters: [],
  audioCodec: '',
  videoCodec: '',
  hwdec: '',
  container: ''
};
const zero = { x: 0, y: 0, width: 0, height: 0 };
type VideoRect = typeof zero & { radius?: number };
type VideoPlacement = { rect: VideoRect; cutouts: VideoRect[]; cursorHidden?: boolean };
let placingVideo = Promise.resolve();
function placeVideo(placement: VideoPlacement, isCurrent = () => true) {
  const placed = placingVideo.then(async () => {
    if (!isCurrent()) return false;
    await invoke('place', placement);
    return true;
  });
  placingVideo = placed.then(() => {}, () => {});
  return placed;
}
let nextSession = 0;

export function Player({
  addToPlaylist,
  onPipChange,
  navigationTarget,
  playlistName,
  shorts = false,
  shuffleShorts = false,
  onSaveQueue,
  onSaveOrder,
  onOpenFileLocation,
  playAll,
  items,
  start,
  onBack,
  onLike,
  fromStart,
  mini,
  onMini,
  covered,
  viewer
}: Props) {
  useLocale();
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const [queue, setQueue] = useState(() =>
    createQueue(
      items.map(v => v.id),
      items[start].id,
      shuffleShorts
    )
  );
  const index = queue.ids.indexOf(queue.selectedId),
    item = byId.get(queue.selectedId)!;
  const [pane, setPane] = useState<Pane | null>(null);
  const [subtitleRequest, requestSubtitles] = useState(0);
  const [queueOpen, setQueueOpen] = useState(
    !shorts &&
      (!viewer || !!playAll || items.length > 1) &&
      localStorage.getItem('virelo.desktop.queue-panel') !== 'closed'
  );
  const [pip, setPip] = useState(false);
  const [popup, setPopup] = useState(false);
  useEffect(() => {
    onPipChange(pip);
    return () => onPipChange(false);
  }, [pip, onPipChange]);
  const pipActive = useRef(false);
  const pipPending = useRef(false);
  const shortNavigation = useRef<((i: number) => void) | null>(null);
  const [miniOverlay, setMiniOverlay] = useState(false);
  const [miniFrame, setMiniFrame] = useState<number>();
  const onFrameReady = useCallback(() => setMiniFrame(item.id), [item.id]);
  const useMiniFrame = mini && miniOverlay && miniFrame === item.id;
  useLayoutEffect(() => {
    if (!mini || !miniOverlay) setMiniFrame(undefined);
  }, [mini, miniOverlay]);
  const miniMotion = useRef<Animation | undefined>(undefined);
  useEffect(() => {
    if (!mini) {
      setMiniOverlay(false);
      return;
    }
    const dock = theater.current!;
    let timer = 0;
    let active = true;
    const interacting = () => dock.matches(':hover') || dock.querySelector(':focus-visible,[data-dragging]');
    const motion = miniMotion.current;
    const idle = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!interacting()) setMiniOverlay(false);
      }, 420);
    };
    const show = () => {
      if (motion?.playState === 'running') return;
      setMiniOverlay(true);
      idle();
    };
    // Keep native playback in view throughout the transition. Hover controls
    // can switch to the canvas once the dock has reached its corner.
    if (motion) {
      void motion.finished.then(() => {
        if (active && interacting()) show();
      }, () => {});
    } else if (interacting()) show();
    dock.addEventListener('pointerenter', show);
    dock.addEventListener('focusin', show);
    dock.addEventListener('pointerleave', idle);
    dock.addEventListener('focusout', idle);
    return () => {
      active = false;
      clearTimeout(timer);
      dock.removeEventListener('pointerenter', show);
      dock.removeEventListener('focusin', show);
      dock.removeEventListener('pointerleave', idle);
      dock.removeEventListener('focusout', idle);
    };
  }, [mini]);
  const lastBounds = useRef<{ mini: boolean; rect: DOMRect } | undefined>(undefined);
  const shortItems = useMemo(() => queue.ids.map(id => byId.get(id)!), [queue.ids, byId]);
  const [fullscreenQueue, setFullscreenQueue] = useState(false);
  const queueRows = useMemo(
    () =>
      queue.ids.map(id => {
        const video = byId.get(id)!;
        return {
          id,
          title: video.title,
          duration: video.duration,
          thumbnailUrl: viewer ? null : cover(video)
        };
      }),
    [queue.ids, byId, viewer]
  );
  const [state, setState] = useState(blank),
    latest = useRef(blank);
  const [details, setDetails] = useState(empty);
  const [error, setError] = useState('');
  const [loadedId, setLoadedId] = useState<number>();
  const ready = loadedId === item.id;
  const [advanceMode] = useState(() => localStorage.getItem('virelo.desktop.advance') ?? 'auto');
  const [repeat, setRepeat] = useState<RepeatMode>(
    shorts
      ? 'one'
      : (viewer?.repeat ?? (advanceMode === 'loop' && (playAll || items.length > 1) ? 'queue' : 'off'))
  );
  const resumeFromHistory = useQueueResume(item.id, () => !!shorts || resumeQueueItem(viewer?.resumeQueue));
  const [full, setFull] = useState(false),
    [idle, setIdle] = useState(false),
    [pin, setPin] = useState(false);
  const [step, setStep] = useState(0);
  const [notice, setNotice] = useState('');
  const [audioDelay, setAudioDelay] = useState(0),
    [subDelay, setSubDelay] = useState(0);
  const [captionSize, setCaptionSize] = useState(1);
  const [presentation, setPresentation] = useState(DEFAULT_VIDEO_PRESENTATION);
  const [zoom, setZoom] = useState(0);
  const [aspect, setAspect] = useState('-1');
  const [hardware, setHardware] = useState(() => localStorage.getItem('virelo.desktop.hwdec') !== 'no');
  const [speed, setSpeed] = useState(() => {
    try { return playbackSpeed(localStorage.getItem(PLAYBACK_SPEED_KEY) ?? localStorage.getItem('virelo.desktop.rate')); }
    catch { return 1; }
  });
  const [liked, setLiked] = useState(item.liked);
  const [attempt, setAttempt] = useState(0);
  const surface = useRef<HTMLDivElement>(null),
    lastNativeRect = useRef<VideoRect>(zero),
    session = useRef(0);
  const restoredTracks = useRef(0);
  const lastFullscreenPointer = useRef<[number, number] | null>(null);
  const readingPointer = useRef(false);
  const timer = useRef<number>(0),
    lastSaved = useRef(0),
    statusTimer = useRef(0);
  const showQueue = !mini && !pane && (full ? fullscreenQueue : queueOpen);
  const theater = useRef<HTMLDivElement>(null);
  const [movingQueue, setMovingQueue] = useState(false);
  const queueLayout = useQueueLayout(state => state.layout);
  const queueMotion = useRef<Animation | null>(null);
  const renderQueue = showQueue || (movingQueue && !mini && !pane);
  useLayoutEffect(() => {
    if (!movingQueue) return;
    const panel = theater.current?.querySelector<HTMLElement>(':scope > .playback-queue');
    if (!panel || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      queueMotion.current?.cancel();
      queueMotion.current = null;
      setMovingQueue(false);
      return;
    }
    panel.inert = !showQueue;
    // Reverse the current slide in place when the shortcut is pressed again.
    if (queueMotion.current) {
      queueMotion.current.reverse();
      return;
    }
    const vertical = panel.dataset.layout === 'vertical';
    const style = getComputedStyle(panel);
    // Slide the intact panel out of the flex layout. ResizeObserver then
    // expands the picture continuously instead of resizing it on unmount.
    const closed = vertical
      ? { marginRight: -(panel.offsetWidth + parseFloat(style.marginLeft)) + 'px' }
      : { marginBottom: -(panel.offsetHeight + parseFloat(style.marginTop)) + 'px' };
    const slide = panel.animate(
      [
        { opacity: 1 },
        { ...closed, opacity: 0 }
      ],
      {
        duration: cssTimeToMilliseconds(style.getPropertyValue('--dur-long')) || 250,
        easing: style.getPropertyValue('--ease-in-out-soft').trim() || 'ease-in-out',
        direction: showQueue ? 'reverse' : 'normal',
        fill: 'both'
      }
    );
    queueMotion.current = slide;
    slide.onfinish = () => {
      if (queueMotion.current !== slide) return;
      queueMotion.current = null;
      setMovingQueue(false);
      if (!panel.inert) slide.cancel();
    };
  }, [movingQueue, showQueue, renderQueue]);
  const [actions, setActions] = useState<{ x: number; y: number; keyboard?: boolean }>();
  const overlay = popup || !!actions;
  const hidden = full && ready && !pane && !overlay && !showQueue && idle && !state.paused;
  function openActions(x?: number, y?: number, keyboard = false) {
    const el = surface.current;
    if (!el || pip) return;
    const box = el.getBoundingClientRect();
    wake();
    setActions({ x: x ?? box.left + box.width / 2, y: y ?? box.top + box.height / 2, keyboard });
  }
  useEvent<[number, number]>('surface-context', ([x, y]) => {
    const native = lastNativeRect.current;
    if (native.width && native.height) {
      openActions((native.x + x) / devicePixelRatio, (native.y + y) / devicePixelRatio);
    }
  });
  const hasQueue = queue.ids.length > 1;
  const canPrev = hasQueue && (index > 0 || repeat === 'queue');
  const canNext = hasQueue && (index < queue.ids.length - 1 || repeat === 'queue');
  const lastScroll = useRef(-Infinity);
  function skipShort(dir: 1 | -1) {
    const now = performance.now();
    if (now - lastScroll.current < 280) return;
    lastScroll.current = now;
    const next = queue.ids[index + dir];
    if (next !== undefined) {
      if (shortNavigation.current) shortNavigation.current(index + dir);
      else choose(next);
    }
  }
  function flash(value: string) {
    setNotice(value);
    clearTimeout(statusTimer.current);
    statusTimer.current = window.setTimeout(() => setNotice(''), 1600);
  }
  function wake() {
    setIdle(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setIdle(true), 2500);
  }
  function recordFullscreenPointer(point: [number, number] | null, reveal: boolean) {
    if (!surface.current) return;
    const previous = lastFullscreenPointer.current;
    if (previous && point && Math.abs(previous[0] - point[0]) <= 1 &&
      Math.abs(previous[1] - point[1]) <= 1) return;
    lastFullscreenPointer.current = point;
    if (reveal) wake();
  }
  function sampleFullscreenPointer(reveal: boolean) {
    if (readingPointer.current) return;
    readingPointer.current = true;
    void invoke<[number, number] | null>('video_pointer')
      .then(point => recordFullscreenPointer(point, reveal), () => recordFullscreenPointer(null, reveal))
      .finally(() => { readingPointer.current = false; });
  }
  function toggle(p: Pane) {
    if (mini) onMini(false);
    setPane(old => (old === p ? null : p));
    wake();
  }
  function toggleQueue() {
    setMovingQueue(true);
    if (mini) onMini(false);
    setPane(null);
    if (full) setFullscreenQueue(!showQueue);
    else {
      setQueueOpen(!showQueue);
      localStorage.setItem('virelo.desktop.queue-panel', showQueue ? 'closed' : 'open');
    }
    wake();
  }
  function changeRepeat(mode: RepeatMode) {
    setRepeat(mode);
    action('repeat', mode === 'one');
  }
  function minimize() {
    if (viewer || pip) return;
    if (full) {
      void invoke('fullscreen', { active: false });
      setFull(false);
    }
    setPane(null);
    onMini(true);
    wake();
  }
  async function togglePip() {
    if (pipPending.current) return;
    const enabled = !pipActive.current;
    pipPending.current = true;
    try {
      if (full) {
        await invoke('fullscreen', { active: false });
        setFull(false);
      }
      await invoke('picture_in_picture', { active: enabled, aspect: pipAspect });
      pipActive.current = enabled;
      setPip(enabled);
    } catch {
      flash(msg('Unavailable'));
    } finally {
      pipPending.current = false;
    }
  }
  useEvent('pip-restored', () => {
    pipActive.current = false;
    setPip(false);
  });
  useEvent<string>('pip-action', input => {
    if (!pipActive.current) return;
    if (input === 'close') close();
    if (input === 'restore') void togglePip();
    if (input === 'toggle') togglePlay();
  });
  const pipAspect = [details.displayAspect, details.width / details.height, item.width / item.height]
    .find(ratio => Number.isFinite(ratio) && ratio >= 0.2 && ratio <= 5) ?? 16 / 9;
  useEffect(() => {
    if (!pip) return;
    const sync = () => void invoke('pip_state', { paused: state.paused, aspect: pipAspect });
    sync();
    const timer = setTimeout(sync, 400);
    return () => clearTimeout(timer);
  }, [pip, state.paused, pipAspect]);
  function action(type: string, value: number | boolean | string) {
    void playControl(session.current, type, value).catch(() => flash(msg('Unavailable')));
  }
  function updatePresentation(patch: Partial<VideoPresentation>) {
    const next = normalizeVideoPresentation({ ...presentation, ...patch });
    setPresentation(next);
    if (patch.fit !== undefined) action('fill', next.fit === 'cover');
    if (patch.rotation !== undefined) action('rotate', next.rotation);
    for (const key of ['brightness', 'contrast', 'saturation'] as const) {
      if (patch[key] !== undefined) action(key, next[key] - 100);
    }
  }
  function choose(id: number) {
    if (id === item.id) {
      seek(0);
      action('pause', false);
      return;
    }
    setQueue(q => ({ ...q, selectedId: id }));
    wake();
  }
  function advance(dir: 1 | -1, ended = false) {
    if (dir === -1 && !shorts && previousVideoAction(latest.current.position, canPrev) === 'restart') {
      seek(0);
      return;
    }
    const target = queueDestination(
      index,
      queue.ids.length,
      dir,
      repeat,
      ended,
      viewer?.automatic ?? localStorage.getItem('virelo.desktop.advance') !== 'manual'
    );
    if (target !== null) {
      choose(queue.ids[target]);
    } else if (viewer && ended && repeat === 'off') {
      void invoke('notify_full', { key: viewer.key, event: { type: 'ended', id: item.id } }).catch(() => {});
    }
  }
  function seek(position: number) {
    const next = Math.max(0, Math.min(latest.current.duration, position));
    setState(s => ({ ...s, position: next }));
    action('seek', next);
  }
  function volume(level: number) {
    const vol = Math.max(0, Math.min(1, level));
    savePlaybackVolume({ volume: vol, muted: false });
    action('volume', vol * 100);
    if (state.muted) action('mute', false);
    setState(s => ({ ...s, muted: false, volume: vol * 100 }));
  }
  function mute() {
    savePlaybackVolume({ muted: !state.muted });
    action('mute', !state.muted);
  }
  function rate(value: number) {
    const v = playbackSpeed(Math.min(PLAYBACK_SPEEDS.at(-1)!, Math.max(PLAYBACK_SPEEDS[0], value)));
    setSpeed(v);
    try { localStorage.setItem(PLAYBACK_SPEED_KEY, String(v)); } catch { /* Playback still works in this session. */ }
    action('speed', v);
  }
  function toggleFull() {
    if (pip) {
      void togglePip();
      return;
    }
    setFullscreenQueue(false);
    if (mini) {
      onMini(false);
      return;
    }
    void invoke('fullscreen', { active: !full })
      .then(() => {
        if (!full) {
          setPane(null);
          if (!shorts) sampleFullscreenPointer(false);
        }
        setFull(!full);
        wake();
      })
      .catch(() => flash(msg('Unavailable')));
  }
  function back() {
    if (actions) setActions(undefined);
    else if (pip) void togglePip();
    else if (pane) setPane(null);
    else if (full && fullscreenQueue) toggleQueue();
    else if (full) toggleFull();
    else if (mini) onMini(false);
    else close();
  }
  function togglePlay() {
    const paused = !latest.current.paused;
    latest.current = { ...latest.current, paused };
    action('pause', paused);
    wake();
  }
  useEffect(() => {
    if (!shorts || mini || pip) return;
    const scroller = theater.current?.querySelector<HTMLElement>('.shorts-scroller');
    if (!scroller) return;
    let delta = 0,
      last = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      const now = performance.now();
      if (now - last > 150 || delta * event.deltaY < 0) delta = 0;
      last = now;
      delta += event.deltaY;
      if (event.deltaMode || Math.abs(delta) >= 16) {
        skipShort(delta > 0 ? 1 : -1);
        delta = 0;
      }
    };
    scroller.addEventListener('wheel', wheel, { passive: false });
    return () => scroller.removeEventListener('wheel', wheel);
  }, [shorts, mini, pip, index, pane]);
  function handleInput(input: string) {
    if (full && !shorts && input === 'move') {
      // Changing the native window region can report the same cursor position again.
      sampleFullscreenPointer(true);
      return;
    }
    if (mini && input === 'move' && miniMotion.current?.playState !== 'running') setMiniOverlay(true);
    wake();
    if (shorts && !mini && !pip && !pane && (input === 'louder' || input === 'quieter')) {
      skipShort(input === 'louder' ? -1 : 1);
      return;
    }
    switch (input) {
      case 'toggle':
        if (actions || popup) {
          surface.current?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          setActions(undefined);
          break;
        }
        togglePlay();
        break;
      case 'fullscreen':
        toggleFull();
        break;
      case 'back':
        back();
        break;
      case 'settings':
        void invoke<[number, number] | null>('video_pointer')
          .then(point => {
            const box = surface.current?.getBoundingClientRect();
            const x = point && point[0] / devicePixelRatio,
              y = point && point[1] / devicePixelRatio;
            if (
              box &&
              x != null &&
              y != null &&
              x >= box.left &&
              x <= box.right &&
              y >= box.top &&
              y <= box.bottom
            )
              openActions(x, y);
            else openActions();
          })
          .catch(() => openActions());
        break;
      case 'louder':
        volume(state.volume / 100 + 0.05);
        break;
      case 'quieter':
        volume(state.volume / 100 - 0.05);
        break;
      case 'forward':
        action('skip', 5);
        break;
      case 'rewind':
        action('skip', -5);
        break;
    }
  }
  function save(video: Video, s: Playing) {
    if (s.duration <= 0 || s.position < 0) return;
    const progress = { id: video.id, position: s.position, duration: s.duration };
    const write = viewer
      ? invoke('notify_full', { key: viewer.key, event: { type: 'progress', ...progress, paused: s.paused } })
      : invoke('progress', progress);
    void write.catch(() => flash(msg('Unable to save progress')));
  }
  function close() {
    if (viewer && loadedId === item.id) save(item, latest.current);
    onBack();
  }
  useEvent<string>('native-input', handleInput);
  useEvent('close-video', close);
  useEvent<number>('control-unavailable', id => {
    if (id === session.current) flash(msg('Unavailable'));
  });
  useEvent<Event<number>>('player-ready', data => {
    if (data.session !== session.current) return;
    if (viewer && loadedId !== item.id) {
      void invoke('notify_full', { key: viewer.key, event: { type: 'selected', id: item.id } }).catch(
        () => {}
      );
      lastSaved.current = 0;
    }
    setLoadedId(item.id);
    setStep(data.value);
    wake();
  });
  useEvent<Event<Details>>('player-details', data => {
    if (data.session !== session.current) return;
    setDetails(data.value);
    if (restoredTracks.current === data.session) return;
    restoredTracks.current = data.session;
    const audio = resolvePlaybackTrackSelection('audio', tracks('audio', data.value), null);
    const subtitle = resolvePlaybackTrackSelection('subtitles', tracks('sub', data.value), null);
    if (audio !== null) action('audio', audio);
    if (subtitle !== null) action('subtitle', subtitle);
  });
  useEvent<Event<string>>('player-error', data => {
    if (data.session === session.current) setError(data.value);
  });
  useEvent<number>('player-ended', id => {
    if (id !== session.current) return;
    if (viewer) {
      latest.current = { ...latest.current, position: latest.current.duration, paused: true };
      save(item, latest.current);
    }
    advance(1, true);
  });
  useEvent<Event<Playing>>('player-time', data => {
    if (data.session !== session.current) return;
    const s = data.value;
    if (s.paused !== latest.current.paused || Date.now() - lastSaved.current > 5000) {
      save(item, s);
      lastSaved.current = Date.now();
    }
    latest.current = s;
    setState(s);
  });
  useEffect(() => {
    const id = ++nextSession;
    session.current = id;
    const vol = readPlaybackVolume();
    setError('');
    setLoadedId(undefined);
    setDetails(empty);
    setPresentation(DEFAULT_VIDEO_PRESENTATION);
    setZoom(0);
    setAspect('-1');
    setLiked(item.liked);
    setStep(0);
    const start = !fromStart && resumeFromHistory ? currentPosition(item) : 0;
    latest.current = {
      ...blank,
      position: start,
      duration: item.duration,
      volume: vol.volume * 100,
      muted: vol.muted
    };
    setState(latest.current);
    lastSaved.current = Date.now();
    void invoke(viewer ? 'play_full' : 'play', {
      key: viewer?.key,
      id: item.id,
      session: id,
      options: {
        start, volume: vol.volume * 100, muted: vol.muted, speed, hardware,
        audioDelay, subtitleDelay: subDelay, subtitleSize: captionSize
      }
    })
      .then(() => {
        if (session.current === id) {
          action('repeat', repeat === 'one');
        }
      })
      .catch(e => {
        if (session.current === id) setError(String(e));
      });
    return () => {
      session.current = 0;
      if (!viewer || latest.current.position !== start) save(item, latest.current);
      void invoke('stop', { session: id });
    };
  }, [item.id, attempt, viewer?.key]);
  useEffect(() => {
    if (!viewer || !ready) return;
    const current = session.current;
    let pending = false,
      misses = 0;
    const timer = setInterval(async () => {
      if (pending || current !== session.current) return;
      pending = true;
      try {
        await invoke('check_full', { key: viewer.key, session: current, id: item.id });
        misses = 0;
      } catch (e) {
        if (session.current === current && (e !== 'connection' || ++misses >= 3)) close();
      } finally {
        pending = false;
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [viewer, ready, item.id, attempt]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(statusTimer.current);
      if (pipActive.current) void invoke('picture_in_picture', { active: false });
      void invoke('fullscreen', { active: false });
      void invoke('always_on_top', { active: false });
    },
    []
  );
  useLayoutEffect(() => () => {
    void placeVideo({ rect: zero, cutouts: [] }).catch(() => {});
  }, []);
  useLayoutEffect(() => {
    const el = surface.current;
    if (!el || pip) return;
    const previous = lastBounds.current;
    const dock = el.closest<HTMLElement>('.theater')!;
    const aspectLocked = presentation.fit === 'contain' && !zoom && aspect === '-1';
    if (previous && previous.mini !== mini) {
      // The dock survives a rapid restore. Its unfinished transform would
      // otherwise be applied on top of the new video surface animation.
      cancelPlaybackModeMotion(dock);
      if (mini) movePlaybackFrame(dock, previous.rect, el, pipAspect);
      else movePlaybackFrame(el, previous.rect, undefined, pipAspect);
    }
    const motion = (mini ? dock : el).getAnimations().find(animation => animation.id === 'virelo-playback-mode');
    miniMotion.current = mini ? motion : undefined;
    let raf = 0;
    let previousPlacement = '';
    let placementRevision = 0;
    let appliedRevision = -1;
    let disposed = false;
    const panel = dock.querySelector<HTMLElement>(':scope > .playback-queue');
    function updateQueueVisibility() {
      if (!panel) return;
      const rect = lastNativeRect.current;
      const bounds = panel.getBoundingClientRect();
      const vertical = panel.dataset.layout === 'vertical';
      const overlap = vertical
        ? (rect.x + rect.width) / devicePixelRatio - bounds.left
        : (rect.y + rect.height) / devicePixelRatio - bounds.top;
      if (overlap > 0.5) {
        // Clip just the leading edge while the native window catches up.
        // A delayed placement must never flash the whole queue on and off.
        if (queueMotion.current && panel.dataset.videoClear === panel.dataset.layout) {
          panel.style.clipPath = vertical ? `inset(0 0 0 ${overlap}px)` : `inset(${overlap}px 0 0)`;
        } else {
          delete panel.dataset.videoClear;
        }
      } else {
        panel.style.clipPath = '';
        if (appliedRevision !== placementRevision) return;
        panel.dataset.videoClear = panel.dataset.layout;
      }
    }
    const size = () => {
      if (disposed) return;
      cancelAnimationFrame(raf);
      const bounds = el.getBoundingClientRect();
      const moving = motion?.playState === 'running';
      // Keep the native child within the visible picture while animating. Its
      // surrounding letterbox can extend past the window during a uniform scale.
      const r = (moving || mini) && aspectLocked ? frameWithAspect(bounds, pipAspect) : bounds;
      const scale = devicePixelRatio;
      // Read the source before React changes the dock's layout on restore.
      if (bounds.width && bounds.height) lastBounds.current = { mini, rect: bounds };
      const x = Math.round(r.left * scale);
      const y = Math.round(r.top * scale);
      const viewport = el.closest('.shorts-scroller');
      const inTransit = !moving && viewport && Math.abs(bounds.top - viewport.getBoundingClientRect().top) > 1;
      const rect =
        error || covered || inTransit || useMiniFrame || (shorts && !ready)
          ? zero
          : {
              x,
              y,
              width: Math.round(r.right * scale) - x,
              height: Math.round(r.bottom * scale) - y,
              radius: mini
                ? Math.round(9 * scale)
                : shorts
                  ? Math.round(14 * scale)
                  : !full
                    ? Math.round(15 * scale)
                    : 0
            };
      const { cutouts, menuOpen } = popovers.measure(r, scale);
      setPopup(menuOpen);
      const placement = { rect, cutouts, cursorHidden: hidden && !shorts && rect.width > 0 && rect.height > 0 };
      const key = JSON.stringify(placement);
      if (key !== previousPlacement) {
        previousPlacement = key;
        const revision = ++placementRevision;
        const current = () => !disposed && revision === placementRevision;
        void placeVideo(placement, current).then(applied => {
          if (!applied) return;
          lastNativeRect.current = rect;
          if (current()) {
            appliedRevision = revision;
            updateQueueVisibility();
          }
        }).catch(() => {
          if (current()) previousPlacement = '';
        });
      }
      updateQueueVisibility();
      if (moving)
        raf = requestAnimationFrame(size);
    };
    const resize = () => {
      if (disposed) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(size);
    };
    const popovers = watchVideoPopovers(size);
    const observer = new ResizeObserver(size);
    observer.observe(el);
    observer.observe(dock);
    if (panel) observer.observe(panel);
    const scroller = el.closest('.shorts-scroller');
    scroller?.addEventListener('scroll', resize);
    void motion?.finished.then(resize, () => {});
    window.addEventListener('resize', resize);
    size();
    return () => {
      disposed = true;
      popovers.disconnect();
      observer.disconnect();
      scroller?.removeEventListener('scroll', resize);
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(raf);
    };
  }, [error, covered, mini, useMiniFrame, pip, shorts, shorts ? item.id : 0, shorts && ready, full, hidden, renderQueue, queueLayout, Boolean(actions), presentation.fit, zoom, aspect, pipAspect]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (covered || e.defaultPrevented) return;
      if (
        !mini &&
        (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) &&
        !(e.target instanceof Element && e.target.closest('.playback-queue,button,input'))
      ) {
        e.preventDefault();
        openActions(undefined, undefined, true);
        return;
      }
      if (
        document.querySelector(
          '.player-action-menu,.media-context-menu,.player-volume-popover,.playback-settings-menu:not([hidden])'
        ) ||
        (e.target instanceof Element &&
          e.target.closest('.playback-queue') &&
          ([' ', 'Enter'].includes(e.key) || e.key.startsWith('Arrow')))
      )
        return;
      if (mini && e.target instanceof HTMLElement && e.target.closest('input,textarea,dialog,select,button'))
        return;
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
        return;
      }
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.target instanceof HTMLInputElement ||
        (e.target instanceof Element && e.target.closest('.choice[aria-expanded=true]'))
      )
        return;
      if (
        e.target instanceof HTMLButtonElement &&
        [' ', 'Enter'].includes(e.key) &&
        e.target.matches(':focus-visible')
      )
        return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'k') togglePlay();
      else if (k === 'arrowleft' || k === 'arrowright')
        action('skip', (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 30 : 5));
      else if (k === 'j' || k === 'l') action('skip', k === 'j' ? -10 : 10);
      else if (shorts && (k === 'arrowup' || k === 'arrowdown')) skipShort(k === 'arrowup' ? -1 : 1);
      else if (k === 'arrowup' || k === 'arrowdown')
        volume(state.volume / 100 + (k === 'arrowup' ? 0.05 : -0.05));
      else if (k === 'm') mute();
      else if (k === 'f' || k === 'enter') toggleFull();
      else if (k === ',' || k === '.') action('frame', k === ',' ? -1 : 1);
      else if (k === '[' || k === ']') rate(speed + (k === '[' ? -0.25 : 0.25));
      else if (k === 'p' || k === 'n') advance(k === 'p' ? -1 : 1);
      else if (k === 'c' && !mini) requestSubtitles(value => value + 1);
      else if (k === 'q') toggleQueue();
      else if (k === 'i') toggle('info');
      else if (k === 'd') {
        if (mini) onMini(false);
        else minimize();
      } else if (/^[0-9]$/.test(k)) seek((Number(k) * state.duration) / 10);
      else return;
      e.preventDefault();
      wake();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const onToggleLike = () => {
    onLike(item, !liked);
    setLiked(!liked);
  };
  const ratio = (
    type: string,
    title: string,
    value: number,
    change: (n: number) => void,
    min: number,
    max: number,
    increment: number,
    suffix: string
  ) => (
    <label className="adjust">
      <span>
        {msg(title)}
        <output>
          {Math.round(value * 100) / 100}
          {suffix}
        </output>
      </span>
      <input
        type="range"
        aria-label={msg(title)}
        style={{ '--range-fill': ((value - min) / (max - min)) * 100 + '%' } as React.CSSProperties}
        min={min}
        max={max}
        step={increment}
        value={value}
        onChange={e => {
          const n = e.currentTarget.valueAsNumber;
          change(n);
          action(type, n);
        }}
      />
    </label>
  );
  const tracks = (kind: string, inventory = details) =>
    inventory.tracks
      .filter(t => t.kind === kind)
      .map((track, i) => ({
        index: track.id,
        typeIndex: i,
        codec: track.codec,
        language: track.lang,
        title: track.name,
        channels: track.channels,
        channelLayout: track.channelLayout || null,
        default: track.isDefault,
        forced: track.forced,
        supported: true,
        external: track.external
      }));
  function selectTrack(kind: 'audio' | 'subtitles', index: number | null) {
    const options = tracks(kind === 'audio' ? 'audio' : 'sub');
    if (!options.some(track => track.index === index && track.external)) {
      if (!savePlaybackTrackSelection(kind, options.filter(track => !track.external), index)) return;
    }
    action(kind === 'audio' ? 'audio' : 'subtitle', index ?? 0);
  }
  const audioControls = details.tracks.some(track => track.kind === 'audio') ? (
    <div className="native-settings native-track-controls">
      {ratio('audioDelay', 'Audio delay', audioDelay, setAudioDelay, -5, 5, 0.05, 's')}
    </div>
  ) : undefined;
  const subtitleControls = (
    <div className="native-settings native-track-controls">
      <button type="button" className="btn" disabled={!ready} onClick={() =>
        void invoke('pick_subtitle', { session: session.current }).catch(() => flash(msg('Unavailable')))
      }>{msg('Open subtitle file')}</button>
      {ratio('subtitleDelay', 'Subtitle delay', subDelay, setSubDelay, -10, 10, 0.1, 's')}
      {ratio('subtitleSize', 'Subtitle size', captionSize, setCaptionSize, 0.5, 3, 0.1, '×')}
    </div>
  );
  const pictureControls = (
    <VideoSettingsPanel
      settings={presentation}
      onChange={updatePresentation}
      onReset={() => updatePresentation(DEFAULT_VIDEO_PRESENTATION)}
    />
  );
  const advancedPictureControls = (
    <div className="video-settings-content native-settings">
      <div className="native-picture-options" role="group" aria-label={msg('Aspect ratio')}>
        <strong>{msg('Aspect ratio')}</strong>
        <div>
          {['-1', '16:9', '4:3', '1:1', '2.35:1'].map(choice => (
            <button type="button" key={choice} aria-pressed={aspect === choice} onClick={() => {
              setAspect(choice);
              action('aspect', choice);
            }}>{choice === '-1' ? msg('Original') : choice}</button>
          ))}
        </div>
      </div>
      {ratio('zoom', 'Zoom', zoom, setZoom, -1, 2, 0.05, '')}
      <label className="check">
        <input type="checkbox" checked={hardware} onChange={event => {
          setHardware(event.target.checked);
          localStorage.setItem('virelo.desktop.hwdec', event.target.checked ? 'yes' : 'no');
          action('hardware', event.target.checked);
        }} />
        {msg('Hardware decoding')}
      </label>
      <button type="button" className="video-settings-reset" disabled={!zoom && aspect === '-1'} onClick={() => {
        action('zoom', 0);
        action('aspect', '-1');
        setZoom(0);
        setAspect('-1');
      }}>{msg('Reset adjustments')}</button>
    </div>
  );
  const fullscreenAction = {
    label: msg(full ? 'Exit fullscreen' : 'Fullscreen'),
    icon: full ? <ArrowsIn /> : <ArrowsOut />,
    action: toggleFull
  };
  const settings = (context = false) => (
    <PlaybackSettingsMenu
      key={item.id}
      context={context}
      unified
      audioTracks={tracks('audio')}
      subtitleTracks={tracks('sub')}
      audioControls={audioControls}
      subtitleControls={subtitleControls}
      subtitleRequest={context ? undefined : subtitleRequest}
      selectedAudio={state.audio}
      selectedSubtitle={state.subtitle > 0 ? state.subtitle : null}
      qualityOptions={[]}
      selectedQuality={null}
      qualityPreference="source"
      onSelectAudio={v => selectTrack('audio', v)}
      onSelectSubtitle={v => selectTrack('subtitles', v)}
      onSelectQuality={() => {}}
      speed={speed}
      onSpeedChange={rate}
      hasQueue={hasQueue}
      repeatMode={repeat}
      onRepeatChange={changeRepeat}
      pictureControls={pictureControls}
      advancedPictureControls={advancedPictureControls}
    />
  );
  const title = msg('Video information');
  const fileActions = (id: number) => onOpenFileLocation ? [fileLocationAction(id, onOpenFileLocation)] : [];
  return (
    <div
      className={
        'theater app-shell' +
        (hidden && !shorts ? ' hidden-transport' : '') +
        (mini ? ' mini playback-dock' : '')
      }
      data-minimized={mini || undefined}
      data-native-mini={mini && !useMiniFrame}
      data-pip={pip}
      hidden={pip && !viewer}
      data-shorts={shorts}
      ref={theater}
      data-local-shell={!viewer}
      data-full={full}
      data-actions={overlay}
      onMouseMove={event => {
        if (full && !shorts) {
          recordFullscreenPointer([event.clientX * devicePixelRatio, event.clientY * devicePixelRatio], true);
        } else wake();
      }}
      data-player-ready={ready}
      data-latency={step}
    >
      {navigationTarget && !mini && (!pip || viewer) && !full && createPortal(
        <button type="button" className="icon" onClick={close} data-tip={msg('Back')} aria-label={msg('Back')}>
          <ArrowLeft />
        </button>,
        navigationTarget
      )}
      {mini ? (
        <CompactPlayer
          overlay={miniOverlay}
          onFrameReady={onFrameReady}
          item={item}
          state={state}
          session={session}
          close={close}
          restore={() => onMini(false)}
          toggle={togglePlay}
          seek={seek}
          surface={surface}
        />
      ) : shorts ? (
        <>
          <NativeShorts
            items={shortItems}
            index={index}
            navigation={shortNavigation}
            select={choose}
            shuffled={queue.shuffled}
            toggleShuffle={() => setQueue(current => toggleQueueShuffle(current))}
            playlist={playlistName}
            surface={surface}
            state={state}
            details={details}
            liked={liked}
            like={onToggleLike}
            mute={mute}
            seek={seek}
            commit={position => save(item, { ...latest.current, position })}
            action={action}
            audioControls={audioControls}
            subtitleControls={subtitleControls}
            subtitleRequest={subtitleRequest}
            pip={pip}
            togglePip={togglePip}
            ready={ready}
            error={error}
            retry={() => setAttempt(n => n + 1)}
            toggle={togglePlay}
            onContext={openActions}
          />
        </>
      ) : (
        <main
          className="screen"
          onContextMenu={event => {
            event.preventDefault();
            event.stopPropagation();
            openActions(event.clientX, event.clientY);
          }}
        >
          {!full && <header>
            <strong data-tip={item.title}>{item.title}</strong>
            <div className="feedback" role="status">
              {notice || (state.buffering ? msg('Buffering…') : !ready && !error ? msg('Opening…') : '')}
            </div>
            <button
              className={'icon' + (pin ? ' active' : '')}
              aria-pressed={pin}
              aria-label={msg('Always on top')}
              onClick={() => void invoke('always_on_top', { active: !pin }).then(() => setPin(!pin))}
            >
              {pin ? <PushPinSlash /> : <PushPin />}
            </button>
            <button className="icon" aria-label={msg('Video information')} onClick={() => toggle('info')}>
              <Info />
            </button>
            <button
              className={'icon' + (showQueue ? ' active' : '')}
              aria-label={msg(showQueue ? 'Queue' : 'Show queue')}
              aria-expanded={showQueue}
              onClick={toggleQueue}
            >
              <ListNumbers />
            </button>
          </header>}
          <div
            className="video-surface"
            ref={surface}
            onClick={togglePlay}
            onDoubleClick={toggleFull}
            tabIndex={0}
          >
            {pip && (
              <button
                className="btn"
                onClick={e => {
                  e.stopPropagation();
                  void togglePip();
                }}
              >
                <PictureInPicture />
                {msg('Restore player')}
              </button>
            )}
            {!!error && (
              <section role="alert" onClick={e => e.stopPropagation()}>
                <h2>{msg('Playback failed')}</h2>
                <p>{msg(error)}</p>
                <button className="btn" onClick={() => setAttempt(a => a + 1)}>
                  {msg('Try again')}
                </button>
              </section>
            )}
          </div>
          {!mini && (
            <div className="player controls-visible" data-inline-transport>
              {(!ready || state.buffering) && !error && <span className="player-opening" aria-hidden="true" />}
              <PlayerControls
                paused={state.paused}
                busy={!ready || state.buffering}
                visible={!hidden}
                volume={state.volume / 100}
                muted={state.muted}
                pip={pip}
                pipSupported
                onPip={togglePip}
                onToggle={togglePlay}
                onVolume={volume}
                onMute={mute}
                fullscreenAction={fullscreenAction}
                canGoPrev={canPrev || state.position >= 3}
                canGoNext={canNext}
                hasQueue={hasQueue}
                queuePosition={hasQueue ? index + 1 + ' / ' + queue.ids.length : undefined}
                shuffled={queue.shuffled}
                onShuffle={() => setQueue(toggleQueueShuffle(queue))}
                repeat={repeat}
                onRepeat={changeRepeat}
                current={state.position}
                duration={state.duration}
                onSeek={seek}
                onSeekBy={by => action('skip', by)}
                onPrev={() => advance(-1)}
                onNext={() => advance(1)}
                favorite={
                  item.id > 0 ? (
                    <FavoriteControl id={item.id} favorite={liked} toggle={onToggleLike} iconOnly />
                  ) : null
                }
                settings={settings()}
              />
            </div>
          )}
        </main>
      )}
      {actions && shorts && item.id > 0 && (
        <MediaActionMenu
          position={actions}
          returnFocus={surface.current}
          onClose={() => setActions(undefined)}
          item={{ ...item, progress_position: state.position }}
          favorite={liked}
          onFavorite={onToggleLike}
          onPlay={() => action('pause', false)}
          onDetails={() => setPane('info')}
          playbackActions={[]}
          collectionActions={
            addToPlaylist
              ? [{ label: msg('Add to playlist'), icon: <ListPlus />, action: () => addToPlaylist(item) }]
              : []
          }
          extra={fileActions(item.id)}
        />
      )}
      {actions && (!shorts || item.id <= 0) && (
        <VideoActionMenu
          position={actions}
          returnFocus={surface.current}
          onClose={() => setActions(undefined)}
          playing={!state.paused}
          toggle={togglePlay}
          seekBy={by => action('skip', by)}
          muted={state.muted}
          toggleMute={mute}
          repeat={repeat}
          changeRepeat={changeRepeat}
          settings={settings(true)}
          displayFirst
          extra={fileActions(item.id)}
          pip={pip}
          togglePip={togglePip}
          fullscreenAction={fullscreenAction}
        />
      )}
      {renderQueue && (
        <PlaybackQueue
          headerActions={
            <button aria-label={msg('Hide queue')} onClick={toggleQueue}>
              <X />
            </button>
          }
          items={queueRows}
          activeIndex={index}
          state={queue}
          repeatMode={repeat}
          onRepeatChange={changeRepeat}
          onSelect={i => choose(queue.ids[i])}
          onEdit={setQueue}
          itemMenuActions={onOpenFileLocation ? fileActions : undefined}
          menuActions={[
            ...(onSaveQueue
              ? [
                  {
                    label: msg('Save queue as playlist'),
                    icon: <ListPlus />,
                    action: () => onSaveQueue(queue.ids)
                  }
                ]
              : []),
            ...(onSaveOrder
              ? [
                  {
                    label: msg('Save current order'),
                    icon: <FloppyDisk />,
                    action: () => onSaveOrder(queue.ids)
                  }
                ]
              : [])
          ]}
        />
      )}
      {pane && (
        <aside className="player-panel" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button className="icon" onClick={() => setPane(null)} aria-label={msg('Close')}>
              <X />
            </button>
          </header>
          <div className="panel-body">
            {pane === 'info' && (
              <>
                <dl>
                  {[
                    [msg('Format'), details.container],
                    [msg('Size'), readableSize(item.size)],
                    [msg('Video'), details.videoCodec],
                    [msg('Resolution'), details.width + ' × ' + details.height],
                    [msg('Frame rate'), details.fps.toFixed(2) + ' fps'],
                    [msg('Audio'), details.audioCodec],
                    [msg('Hardware decoding'), details.hwdec || '—'],
                    [msg('Dropped frames'), state.dropped],
                    [msg('Duration'), time(state.duration)]
                  ].map(([label, v]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                {details.chapters.length > 0 && (
                  <section>
                    <h3>{msg('Chapters')}</h3>
                    {details.chapters.map((c, i) => (
                      <button className="chapter" key={i} onClick={() => seek(c.time)}>
                        <span>{time(c.time)}</span>
                        {c.title || '#' + (i + 1)}
                      </button>
                    ))}
                  </section>
                )}
              </>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
