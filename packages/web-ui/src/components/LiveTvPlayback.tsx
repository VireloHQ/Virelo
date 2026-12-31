/// <reference path="../hls-light.d.ts" />
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { Pause, PictureInPicture, Play, SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { LoadingSpinner } from './LoadingSpinner';
import { PlayerActionMenu } from './PlayerActionMenu';
import { PlayerControls } from './PlayerControls';
import { LiveTvPipControls, useLiveTvPip } from './LiveTvPip';
import { MiniplayerControls } from './MiniplayerControls';
import { usePlaybackDock } from './PlaybackDock';
import { usePlaybackVolume } from '../hooks/usePlaybackVolume';
import { usePlayerControlsVisibility } from '../hooks/usePlayerControlsVisibility';
import { useFullscreenAction } from '../hooks/useFullscreenAction';
import type { IptvPolicyBlock } from '@virelo/core/iptv';
import type { LiveTvService } from './LiveTv';
import '../player-ui.css';

const emptyTimeline={start:0,current:0,duration:0,rolling:false,atLiveEdge:false};
const timelineEvents=['durationchange','progress'] as const;
const reconnectDelays=[2000,5000,10000];

function streamTimeline(video:HTMLVideoElement,hls:import('hls.js').default|null) {
  const details=hls?.latestLevelDetails;
  const rolling=details?.live??(video.duration===Infinity);
  const seekable=video.seekable, last=seekable.length-1;
  if(last<0)return {...emptyTimeline,rolling};
  // MSE can expose expired parts of a live playlist in its seekable range.
  const start=Math.max(seekable.start(last),details?.live?details.fragmentStart:0);
  const end=Math.min(seekable.end(last),details?.live?details.edge:(Number.isFinite(video.duration)?video.duration:Infinity));
  const duration=end-start;
  if(!Number.isFinite(duration)||duration<=0)return {...emptyTimeline,rolling};
  const atLiveEdge=rolling&&video.currentTime>=Math.min(end,hls?.liveSyncPosition??end)-1;
  return {start,duration,current:Math.max(0,Math.min(duration,video.currentTime-start)),rolling,atLiveEdge};
}

export function LiveTvPlayback({title, service, source, channel, onPlaybackChange, onClose}: {title:string; service:LiveTvService; source:string; channel:number; onPlaybackChange:(playing:boolean)=>void; onClose:()=>void}) {
  useLocale();
  const dock=usePlaybackDock(), minimized=dock?.minimized;
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<import('hls.js').default|null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fullscreenAction = useFullscreenAction(containerRef,videoRef);
  const { controlsVisible, revealControls, scheduleControlsHide } = usePlayerControlsVisibility(videoRef,containerRef);
  const { volume, muted, setVolume, setMuted } = usePlaybackVolume();
  const [attempt,setAttempt] = useState(0), [failure,setFailure] = useState('');
  const [opening,setOpening] = useState(true), [paused,setPaused] = useState(true);
  const [reconnecting,setReconnecting] = useState(false);
  const retries = useRef(0), wantsPlayback = useRef(true);
  const [pip,setPip] = useState(false);
  const [timeline,setTimeline] = useState(emptyTimeline);
  const [menu,setMenu] = useState<{x:number;y:number;keyboard?:boolean}|null>(null);
  const desktopPip = useLiveTvPip(containerRef, videoRef, !!minimized);
  const pipSupported = Boolean(desktopPip.host || (document.pictureInPictureEnabled && HTMLVideoElement.prototype.requestPictureInPicture));
  useLayoutEffect(() => {
    const video = videoRef.current;
    if (video) { video.volume = volume; video.muted = muted; }
  },[volume,muted]);

  const updateTimeline=useCallback(()=>{
    if(!videoRef.current)return;
    const next=streamTimeline(videoRef.current,hlsRef.current);
    setTimeline(previous=>previous.current===next.current&&previous.duration===next.duration&&previous.start===next.start&&previous.rolling===next.rolling&&previous.atLiveEdge===next.atLiveEdge?previous:next);
  },[]);

  useEffect(() => {
    const video = videoRef.current!;
    let disposed = false, failed = false, readingFailure = false, release: (() => void)|undefined;
    let readPolicyBlock: (()=>Promise<IptvPolicyBlock|null>)|undefined;
    let retryTimer:number|undefined, playingSince = 0;
    const disconnect = () => {
      hlsRef.current?.destroy(); hlsRef.current = null;
      release?.(); release = undefined;
    };
    const ready = () => {
      if (disposed || failed) return;
      updateTimeline(); setOpening(false); setReconnecting(false);
      if (wantsPlayback.current) void video.play().catch(() => {});
    };
    const fail = (message = 'Could not play this HLS stream.', retry = false) => {
      if (disposed || failed) return;
      failed = true;
      onPlaybackChange(false);
      disconnect();
      video.pause(); video.removeAttribute('src'); video.load();
      setMenu(null);
      setTimeline(emptyTimeline);
      const delay = retry ? reconnectDelays[retries.current] : undefined;
      if (delay === undefined) {
        setOpening(false); setReconnecting(false); setFailure(message);
        return;
      }
      retries.current++;
      setOpening(true); setReconnecting(true);
      retryTimer = window.setTimeout(() => setAttempt(value => value+1),delay);
    };
    const failPlayback = async (retry:boolean) => {
      if (disposed || failed || readingFailure) return;
      readingFailure = true;
      const block = await readPolicyBlock?.().catch(()=>null);
      if (block==='dns-blocked')fail('The server DNS returned a non-public address for this Live TV source.');
      else if (block==='not-allowed')fail('This Live TV source is not allowed by the server.');
      else fail(undefined,retry);
    };
    const onError = () => { void failPlayback(video.error?.code !== MediaError.MEDIA_ERR_ABORTED); };
    const onPlaying = () => { playingSince = performance.now();onPlaybackChange(true); };
    const onInterrupted = () => { playingSince = 0;onPlaybackChange(false); };
    const onTimeUpdate = () => {
      updateTimeline();
      if (playingSince && performance.now()-playingSince>=10000) { retries.current = 0; playingSince = 0; }
    };
    const enterPip = () => setPip(true), leavePip = () => setPip(false);
    video.addEventListener('loadedmetadata',ready,{once:true});
    for (const event of timelineEvents) video.addEventListener(event,updateTimeline);
    video.addEventListener('error',onError);
    video.addEventListener('playing',onPlaying);
    video.addEventListener('waiting',onInterrupted);
    video.addEventListener('pause',onInterrupted);
    video.addEventListener('ended',onInterrupted);
    video.addEventListener('timeupdate',onTimeUpdate);
    video.addEventListener('enterpictureinpicture',enterPip);
    video.addEventListener('leavepictureinpicture',leavePip);
    void (async () => {
      const stream = await service.play(source,channel);
      if (disposed) { stream.release?.(); return; }
      release = stream.release;
      readPolicyBlock = stream.readPolicyBlock;
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Native playback can embed cross-origin media without exposing its data to scripts.
        if (new URL(stream.url,location.href).origin!==location.origin) video.removeAttribute('crossorigin');
        else video.crossOrigin='anonymous';
        video.src = stream.url;
      } else {
        video.crossOrigin='anonymous';
        const { default:Hls } = await import('hls.js/light');
        if (disposed) return;
        if (!Hls.isSupported()) { fail('HLS playback is not available in this browser.'); return; }
        const player = new Hls({lowLatencyMode:false,maxBufferLength:20});
        hlsRef.current = player;
        player.on(Hls.Events.LEVEL_UPDATED,updateTimeline);
        player.on(Hls.Events.ERROR,(_event,data) => {
          if (!data.fatal) return;
          const status = data.response?.code;
          const retry = status !== 401 && status !== 403
            && data.details !== Hls.ErrorDetails.MANIFEST_PARSING_ERROR && data.details !== Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR
            && (data.type === Hls.ErrorTypes.NETWORK_ERROR || data.type === Hls.ErrorTypes.MEDIA_ERROR);
          void failPlayback(retry);
        });
        player.loadSource(stream.url);
        player.attachMedia(video);
      }
    })().catch(error => fail(error instanceof Error?error.message:undefined,error instanceof TypeError));
    return () => {
      disposed = true;
      onPlaybackChange(false);
      window.clearTimeout(retryTimer);
      disconnect();
      video.removeEventListener('loadedmetadata',ready);
      for (const event of timelineEvents) video.removeEventListener(event,updateTimeline);
      video.removeEventListener('error',onError);
      video.removeEventListener('playing',onPlaying);
      video.removeEventListener('waiting',onInterrupted);
      video.removeEventListener('pause',onInterrupted);
      video.removeEventListener('ended',onInterrupted);
      video.removeEventListener('timeupdate',onTimeUpdate);
      video.removeEventListener('enterpictureinpicture',enterPip);
      video.removeEventListener('leavepictureinpicture',leavePip);
      video.pause(); video.removeAttribute('src'); video.load();
    };
  },[service,source,channel,attempt,updateTimeline,onPlaybackChange]);

  const seek = (position:number) => {
    const video=videoRef.current;
    if(!video||!Number.isFinite(position))return;
    const range=streamTimeline(video,hlsRef.current);
    if(!range.duration)return;
    const end=range.start+range.duration-(range.rolling ? .05 : 0);
    const target=range.rolling&&position>=timeline.duration-.1 ? hlsRef.current?.liveSyncPosition??end : timeline.start+position;
    video.currentTime=Math.max(range.start,Math.min(end,target));
    updateTimeline();
  };

  const toggle = () => {
    const video = videoRef.current;
    if (!video || opening || failure) return;
    wantsPlayback.current = video.paused;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  };
  const mute = () => setMuted(value => !value);
  const togglePip = () => {
    if (!pipSupported) return;
    if (desktopPip.host) {
      setMenu(null);
      void desktopPip.change(!desktopPip.active);
      return;
    }
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {});
    else void videoRef.current?.requestPictureInPicture().catch(() => {});
  };
  return <div className={`player live-tv-player${controlsVisible?' controls-visible':''}`} ref={containerRef} tabIndex={0} aria-label={t("{value0} player",{value0:title})}
    data-tv-pip={desktopPip.active || undefined}
    onPointerMove={event => { if (event.pointerType === 'mouse') { revealControls(); scheduleControlsHide(); } }}
    onPointerLeave={() => scheduleControlsHide(300)} onFocusCapture={revealControls} onBlurCapture={() => scheduleControlsHide(300)}
    onDoubleClick={minimized ? dock.restore : fullscreenAction.action}
    onContextMenu={event => { event.preventDefault(); if (!desktopPip.active && !minimized && !opening && !failure) { revealControls(); setMenu({x:event.clientX,y:event.clientY}); } }}
    onKeyDown={event => {
      if (desktopPip.active && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); togglePip(); return; }
      if (event.target !== event.currentTarget) return;
      if (event.key === ' ' || event.key === 'k') { event.preventDefault(); toggle(); }
      if (!desktopPip.active && !minimized && !opening && !failure && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
        event.preventDefault();
        const bounds = event.currentTarget.getBoundingClientRect();
        setMenu({x:bounds.left+24,y:bounds.top+24,keyboard:true});
      }
    }}>
    <video className="video-presentation" ref={videoRef} aria-label={title} playsInline crossOrigin="anonymous" disablePictureInPicture={!!desktopPip.host}
      onClick={minimized ? undefined : () => { if (controlsVisible) toggle(); else { revealControls(); scheduleControlsHide(); } }}
      onPlay={() => { setPaused(false); revealControls(); scheduleControlsHide(); }}
      onPlaying={dock?.onPlaying}
      onPause={() => { setPaused(true); revealControls(); }}/>
    {opening && <div className="player-status" role="status"><LoadingSpinner/><strong>{reconnecting?t("Reconnecting to the stream…"):t("Opening video…")}</strong></div>}
    {failure ? <div className="player-status error" role="alert"><strong>{t("Playback unavailable")}</strong><span>{t(failure)}</span>
      <Button variant="secondary" onPress={() => { containerRef.current?.focus(); retries.current = 0; wantsPlayback.current = true; setFailure(''); setPaused(true); setOpening(true); setTimeline(emptyTimeline); setAttempt(value => value+1); }}>{t("Try again")}</Button>
    </div> : !opening && !minimized && !desktopPip.active && <PlayerControls live timeline={{...timeline,onSeek:seek}} paused={paused} busy={false} visible={controlsVisible} volume={volume} muted={muted} pip={pip} pipSupported={pipSupported}
      onToggle={toggle} onVolume={value => { setMuted(false); setVolume(value); }} onMute={mute} fullscreenAction={fullscreenAction} onPip={togglePip}/>}
    {desktopPip.unavailable && <div className="player-status" role="alert">{t('Unavailable')}</div>}
    {desktopPip.active && desktopPip.host && <LiveTvPipControls host={desktopPip.host} paused={paused}
      toggle={toggle} restore={togglePip} close={()=>void desktopPip.change(false).then(exited=>{if(exited)onClose();})}/>}
    {minimized && <MiniplayerControls title={title} paused={paused} onToggle={toggle} timeline={{...timeline,onSeek:seek}}/>}
    {!minimized && menu && <PlayerActionMenu label={t("Video actions")} position={menu} returnFocus={containerRef.current} onClose={() => setMenu(null)}
      actions={[
        {label:paused?'Play':'Pause',icon:paused?<Play/>:<Pause/>,action:toggle},
        {label:muted?'Unmute':'Mute',icon:muted?<SpeakerSlash/>:<SpeakerHigh/>,action:mute},
        ...(pipSupported?[{label:pip?'Exit Picture in Picture':'Picture in Picture',icon:<PictureInPicture/>,action:togglePip}]:[]),
        fullscreenAction
      ]}/>}
  </div>;
}
