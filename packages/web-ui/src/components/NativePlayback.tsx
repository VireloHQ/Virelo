import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowsIn, ArrowsOut } from '@phosphor-icons/react';
import { initialPlaybackPosition } from '@virelo/core/playback-initial-position';
import { previousVideoAction } from '@virelo/core/playback-previous';
import type { RepeatMode } from '@virelo/core/playback-repeat';
import { t } from '@edition/i18n';
import { useMediaServices } from '../media-services';
import { useNativeVideoSurface } from '../hooks/useNativeVideoSurface';
import { usePlaybackVolume } from '../hooks/usePlaybackVolume';
import { usePlayerControlsVisibility } from '../hooks/usePlayerControlsVisibility';
import type { ContextMenuPosition } from '../utils/context-menu';
import type { InlineOpen, NativeDetails, NativeEvent, NativeRect, NativeSession, NativeTime } from '../utils/native-playback';
import type { DesktopPlaybackProps } from './DesktopPlayback';
import { FavoriteButton } from './FavoriteButton';
import { LoadingSpinner } from './LoadingSpinner';
import { MiniplayerControls } from './MiniplayerControls';
import { useNativePlaybackSettings } from './NativePlaybackSettings';
import { usePlaybackDock } from './PlaybackDock';
import { PlayerControls } from './PlayerControls';
import { ShortsContextMenu, ShortsPlayerControls } from './ShortsPlayerControls';
import { VideoActionMenu } from './VideoActionMenu';

// The watch route still owns the queue, history, playlists and miniplayer.
// Only the selected catalog item is handed to the desktop decoder.
export function NativePlayback(props: DesktopPlaybackProps & { connect: InlineOpen }) {
  const { item, queue, queueIndex, shorts, onNext, onPrev, canGoPrev = true, canGoNext = true } = props;
  const { api } = useMediaServices();
  const dock = usePlaybackDock();
  const minimized = !!dock?.minimized;
  const container = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<NativeSession | null>(null);
  const { volume, muted, setVolume, setMuted } = usePlaybackVolume();
  const start = initialPlaybackPosition(item.progress_position, props.resumeFromHistory);
  const [state, setState] = useState<NativeTime>(() => ({
    position: start, duration: item.duration || 0, paused: false, buffering: false,
    volume: volume * 100, muted, audio: 0, subtitle: 0, dropped: 0, speed: 1
  }));
  const [details, setDetails] = useState<NativeDetails>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [context, setContext] = useState<ContextMenuPosition | null>(null);
  const [localRepeat, setRepeat] = useState<RepeatMode>('off');
  const [subtitleRequest, requestSubtitles] = useState(0);
  const [pip, setPip] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const repeat = props.repeatMode ?? localRepeat;
  const { position: current, paused } = state;
  const duration = state.duration || item.duration || 0;
  const aspect = details?.displayAspect || (item.width && item.height ? item.width / item.height : 16 / 9);
  const last = useRef<NativeTime | null>(null);
  const saved = useRef(start);
  const action = useCallback((type: string, value: number | boolean | string) => {
    void host.current?.send({ type: 'control', action: { type, value } }).catch(() => {});
  }, []);
  const place = useCallback((rect: NativeRect, cutouts: NativeRect[], cursorHidden: boolean) => {
    void host.current?.send({ type: 'place', rect, cutouts, cursorHidden }).catch(() => {});
  }, []);
  const changeRepeat = props.onRepeatChange ?? setRepeat;
  const { settings, speed, setSpeed, hardware, audioDelay, subtitleDelay, subtitleSize } = useNativePlaybackSettings({
    itemId: item.id, details, state, action, repeat, changeRepeat,
    hasQueue: !!queue?.length, shorts: !!shorts, subtitleRequest
  });
  const { controlsVisible, revealControls, scheduleControlsHide } =
    usePlayerControlsVisibility(null, container, !!shorts && !minimized, paused);
  function reveal() {
    revealControls();
    scheduleControlsHide();
  }
  function save(time: NativeTime) {
    if (time.duration <= 0) return;
    saved.current = time.position;
    props.onActivity?.(item.id, time.position, time.paused);
    void api.progress(item.id, time.position, time.duration).catch(() => {});
  }
  function back() {
    host.current?.close();
    dock?.close();
    if (minimized) return;
    if (history.length > 1) history.back();
    else location.replace((location.pathname.startsWith('/app/') ? '/app' : '/') + location.hash);
  }
  function toggle() { action('pause', !paused); }
  function seek(position: number) {
    const value = Math.max(0, Math.min(duration, position));
    if (last.current) last.current = { ...last.current, position: value };
    setState(previous => ({ ...previous, position: value }));
    action('seek', value);
  }
  function seekBy(seconds: number) { seek(current + seconds); }
  const previous = previousVideoAction(current, Boolean(onPrev && canGoPrev));
  function goBack() {
    if (previous === 'restart') seek(0);
    if (previous === 'previous') onPrev?.();
  }
  function toggleMute() { setMuted(value => !value); }
  function adjustVolume(value: number) { setMuted(false); setVolume(value); }
  function updatePip(on: boolean) {
    setPip(on);
    shorts?.onPipChange(on);
  }
  async function togglePip() {
    const session = host.current;
    if (!session) return;
    try {
      await session.send({ type: 'pip', active: !pip, aspect });
      if (host.current === session) updatePip(!pip);
    } catch { updatePip(false); }
  }
  const fullscreenAction = {
    label: fullscreen ? t("Exit fullscreen") : t("Fullscreen"),
    icon: fullscreen ? <ArrowsIn aria-hidden="true"/> : <ArrowsOut aria-hidden="true"/>,
    action: () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      else void container.current?.requestFullscreen?.().catch(() => {});
    }
  };
  function menu(x?: number, y?: number) {
    const bounds = stage.current?.getBoundingClientRect();
    if (minimized || !bounds) return;
    setContext({ x: bounds.left + (x ?? 24), y: bounds.top + (y ?? 24), keyboard: x === undefined });
    reveal();
  }
  function input(value: string) {
    reveal();
    if (value === 'move') return;
    if (context) { setContext(null); return; }
    if (value === 'toggle') {
      container.current?.focus({ preventScroll: true });
      toggle();
    } else if (value === 'settings') menu();
    else if (value === 'fullscreen') fullscreenAction.action();
    else if (value === 'forward' || value === 'rewind') seekBy(value === 'forward' ? 5 : -5);
    else if (value === 'louder' || value === 'quieter') {
      if (shorts && !minimized) {
        const viewport = container.current?.closest('.shorts-scroller');
        if (viewport) viewport.scrollBy({ top: viewport.clientHeight * (value === 'louder' ? -1 : 1), behavior: 'smooth' });
      } else adjustVolume(volume + (value === 'louder' ? 0.05 : -0.05));
    }
  }
  function receive(event: NativeEvent) {
    switch (event.type) {
      case 'player-ready':
        setReady(true);
        dock?.onPlaying();
        break;
      case 'player-details': setDetails(event.value); break;
      case 'player-time': {
        const time = event.value;
        if (last.current?.paused !== time.paused || Math.abs(time.position - saved.current) >= 5) save(time);
        last.current = time;
        setState(time);
        break;
      }
      case 'player-ended':
        if (repeat === 'one' || shorts) { seek(0); action('pause', false); break; }
        last.current = { ...state, position: duration, duration, paused: true };
        save(last.current);
        setState(last.current);
        props.onEnded?.();
        break;
      case 'native-input': input(event.value); break;
      case 'surface-context': menu(event.value[0] / devicePixelRatio, event.value[1] / devicePixelRatio); break;
      case 'pip-action':
        if (event.value === 'toggle') toggle();
        else if (event.value === 'close') back();
        else if (event.value === 'restore' && pip) void togglePip();
        break;
      case 'pip-restored': updatePip(false); break;
      case 'back': back(); break;
      case 'player-error':
      case 'error':
        host.current?.close();
        updatePip(false);
        setFailed(true);
        setReady(false);
        dock?.onStopped();
        break;
    }
  }
  const latest = useRef({ receive, save });
  latest.current = { receive, save };
  useLayoutEffect(() => {
    let alive = true;
    const { id, title, filename, width, height, size, container } = item;
    const session = props.connect({
      selected: id, rows: [{ id, title, filename, width, height, size, container, duration }],
      repeat, shorts: !!shorts, automatic: props.automatic ?? true, resumeQueue: props.resumeQueue ?? true,
      appearance: {}, inlineOptions: { start, volume: volume * 100, muted, speed, hardware, audioDelay, subtitleDelay, subtitleSize }
    }, event => { if (alive) latest.current.receive(event); }, props.read);
    host.current = session;
    return () => {
      alive = false;
      if (last.current && last.current.position !== saved.current) latest.current.save(last.current);
      host.current = null;
      session.close();
    };
  }, [item.id, attempt]);

  useNativeVideoSurface(container, stage, place, ready && !pip, controlsVisible, minimized);
  useEffect(() => { if (ready) action('repeat', repeat === 'one' || !!shorts); }, [ready, repeat, !!shorts]);
  useEffect(() => { if (ready) action('volume', volume * 100); }, [ready, volume]);
  useEffect(() => { if (ready) action('mute', muted); }, [ready, muted]);
  useEffect(() => {
    if (pip) void host.current?.send({ type: 'pipState', paused, aspect }).catch(() => {});
  }, [paused, pip, aspect]);
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === container.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  useEffect(() => { reveal(); }, [paused, ready, minimized, fullscreen]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || context ||
          (minimized && !container.current?.contains(event.target as Node)) ||
          (event.target instanceof Element && event.target.closest('input,textarea,select,button,[contenteditable=true],[role=menu],[role=dialog]'))) return;
      switch (event.key.toLowerCase()) {
        case ' ': case 'k': case 'enter': toggle(); break;
        case 'arrowright': seekBy(5); break;
        case 'arrowleft': seekBy(-5); break;
        case 'j': seekBy(-10); break;
        case 'l': seekBy(10); break;
        case 'arrowup': case 'arrowdown':
          if (shorts) return;
          adjustVolume(volume + (event.key === 'ArrowUp' ? 0.05 : -0.05)); break;
        case 'f': fullscreenAction.action(); break;
        case 'm': toggleMute(); break;
        case 'n': if (canGoNext) onNext?.(); break;
        case 'p': goBack(); break;
        case 'c': requestSubtitles(n => n + 1); break;
        case '<': setSpeed(speed - 0.25); break;
        case '>': setSpeed(speed + 0.25); break;
        case 'contextmenu': menu(); break;
        case 'escape': if (!fullscreen) back(); else fullscreenAction.action(); break;
        default:
          if (!/^[0-9]$/.test(event.key)) return;
          seek(duration * Number(event.key) / 10);
      }
      event.preventDefault();
      reveal();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  return <div className={['player native-playback', shorts && 'short-player', !!queue?.length && 'has-queue',
    controlsVisible && 'controls-visible'].filter(Boolean).join(' ')} ref={container} data-player-ready={ready}
    tabIndex={0} aria-label={t("{value0} player", { value0: item.title })} onPointerMove={reveal} onFocus={reveal}
    onContextMenu={event => { event.preventDefault(); if (!minimized) setContext({ x: event.clientX, y: event.clientY }); }}>
    <div className="video-stage" ref={stage} onClick={toggle} onDoubleClick={fullscreenAction.action}/>
    {failed ? <div className="player-status error" role="alert"><strong>{t("Video unavailable")}</strong>
      <button onClick={() => { setFailed(false); setDetails(undefined); retry(n => n + 1); }}>{t("Try again")}</button>
      <button onClick={back}>{t("Back")}</button></div>
      : !ready || state.buffering ? <div className="player-status"><LoadingSpinner/>
        <strong>{ready ? t("Buffering…") : t("Opening video…")}</strong></div> : null}
    {minimized ? <MiniplayerControls title={item.title} subtitle={item.series_title ?? undefined} paused={paused}
      onToggle={toggle} timeline={{ current, duration, onSeek: seek }}/>
      : shorts ? <ShortsPlayerControls item={item} current={current} duration={duration} muted={muted} pip={pip}
        pipSupported onSeek={seek} onMute={toggleMute} onPip={togglePip} onNext={shorts.onNext}>
        {settings()}
      </ShortsPlayerControls>
      : <PlayerControls current={current} duration={duration} paused={paused} visible={controlsVisible}
        busy={!ready || state.buffering} volume={volume} muted={muted} pip={pip} pipSupported
        canGoPrev={previous !== 'none'} canGoNext={canGoNext} hasQueue={!!queue?.length}
        queuePosition={queue && queueIndex !== undefined ? [queueIndex + 1, queue.length].join(' / ') : undefined}
        shuffled={props.shuffled} onShuffle={props.onShuffle} repeat={repeat} onRepeat={changeRepeat}
        onToggle={toggle} onSeek={seek} onSeekBy={seekBy} onPrev={goBack} onNext={onNext}
        onVolume={adjustVolume} onMute={toggleMute} fullscreenAction={fullscreenAction} onPip={togglePip}
        favorite={<FavoriteButton item={item} iconOnly/>} settings={settings()}/>}
    {!minimized && context && (shorts
      ? <ShortsContextMenu item={item} position={context} returnFocus={container.current}
        onPlay={() => action('pause', false)} onDetails={shorts.onDetails} onClose={() => setContext(null)}/>
      : <VideoActionMenu position={context} returnFocus={container.current} onClose={() => setContext(null)}
        playing={!paused} toggle={toggle} seekBy={seekBy} muted={muted} toggleMute={toggleMute}
        repeat={repeat} changeRepeat={changeRepeat} settings={settings(true)} pip={pip} togglePip={togglePip}
        extra={props.extra} fullscreenAction={fullscreenAction}/>)}
  </div>;
}
