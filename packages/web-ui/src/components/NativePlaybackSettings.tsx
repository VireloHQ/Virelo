import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Switch } from '@heroui/react';
import { ArrowCounterClockwise } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import type { RepeatMode } from '@virelo/core/playback-repeat';
import { PLAYBACK_SPEED_KEY, PLAYBACK_SPEEDS, playbackSpeed } from '@virelo/core/playback-speed';
import type { NativeDetails, NativeTime } from '../utils/native-playback';
import { resolvePlaybackTrackSelection, savePlaybackTrackSelection } from '../utils/playback-tracks';
import { DEFAULT_VIDEO_PRESENTATION, normalizeVideoPresentation, type VideoPresentation } from '../utils/video-presentation';
import { PlaybackSettingsMenu } from './PlaybackSettingsMenu';
import { VideoSettingsPanel } from './VideoSettingsPanel';

interface NativeSettings {
  itemId: number;
  details: NativeDetails | undefined;
  state: NativeTime;
  action: (type: string, value: number | boolean | string) => void;
  repeat: RepeatMode;
  changeRepeat: (mode: RepeatMode) => void;
  hasQueue: boolean;
  shorts: boolean;
  subtitleRequest: number;
}

function tracks(details: NativeDetails | undefined, kind: 'audio' | 'sub') {
  return (details?.tracks ?? []).filter(track => track.kind === kind).map((track, typeIndex) => ({
    index: track.id, typeIndex, codec: track.codec, language: track.lang, title: track.name,
    channels: track.channels, channelLayout: track.channelLayout || null, default: track.isDefault,
    forced: track.forced, supported: true, external: track.external
  }));
}

export function useNativePlaybackSettings({
  itemId, details, state, action, repeat, changeRepeat, hasQueue, shorts, subtitleRequest
}: NativeSettings) {
  useLocale();
  const [speed, storeSpeed] = useState(() => {
    try { return playbackSpeed(localStorage.getItem(PLAYBACK_SPEED_KEY) ?? localStorage.getItem('virelo.desktop.rate')); }
    catch { return 1; }
  });
  const [hardware, setHardware] = useState(() => {
    try { return localStorage.getItem('virelo.desktop.hwdec') !== 'no'; }
    catch { return true; }
  });
  const [audioDelay, setAudioDelay] = useState(0);
  const [subtitleDelay, setSubtitleDelay] = useState(0);
  const [subtitleSize, setSubtitleSize] = useState(1);
  const [presentation, setPresentation] = useState(DEFAULT_VIDEO_PRESENTATION);
  const [aspect, setAspect] = useState('-1');
  const [zoom, setZoom] = useState(0);
  const audioTracks = useMemo(() => tracks(details, 'audio'), [details]);
  const subtitleTracks = useMemo(() => tracks(details, 'sub'), [details]);
  const restored = useRef<number | null>(null);
  useEffect(() => {
    if (!details) {
      restored.current = null;
      setPresentation(DEFAULT_VIDEO_PRESENTATION);
      setAspect('-1');
      setZoom(0);
      return;
    }
    // A track-list refresh must not undo the user's selection for the current file.
    if (restored.current === itemId) return;
    restored.current = itemId;
    const audio = resolvePlaybackTrackSelection('audio', audioTracks.filter(track => !track.external), null);
    const subtitle = resolvePlaybackTrackSelection('subtitles', subtitleTracks.filter(track => !track.external), null);
    if (audio !== null) action('audio', audio);
    if (subtitle !== null) action('subtitle', subtitle);
  }, [itemId, details, audioTracks, subtitleTracks, action]);

  function selectTrack(kind: 'audio' | 'subtitles', index: number | null) {
    const options = kind === 'audio' ? audioTracks : subtitleTracks;
    if (!options.some(track => track.index === index && track.external) &&
        !savePlaybackTrackSelection(kind, options.filter(track => !track.external), index)) return;
    action(kind === 'audio' ? 'audio' : 'subtitle', index ?? 0);
  }
  function setSpeed(rate: number) {
    const value = playbackSpeed(Math.min(PLAYBACK_SPEEDS.at(-1)!, Math.max(PLAYBACK_SPEEDS[0], rate)));
    storeSpeed(value);
    try { localStorage.setItem(PLAYBACK_SPEED_KEY, String(value)); } catch { /* Session only. */ }
    action('speed', value);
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
  function adjustment(type: string, label: string, value: number, set: (n: number) => void,
                      min: number, max: number, step: number, suffix = '') {
    return <label className="video-settings-adjustment">
      <span>{label}</span><output>{value}{suffix}</output>
      <input type="range" aria-label={label} aria-valuetext={value + suffix}
        style={{ '--range-fill': (value - min) / (max - min) * 100 + '%' } as CSSProperties}
        min={min} max={max} step={step} value={value} onChange={event => {
          set(event.currentTarget.valueAsNumber);
          action(type, event.currentTarget.valueAsNumber);
        }}/>
    </label>;
  }
  const settings = (context = false) => (
    <PlaybackSettingsMenu key={itemId} context={context} unified={!shorts}
      audioTracks={audioTracks} subtitleTracks={subtitleTracks} selectedAudio={state.audio}
      selectedSubtitle={state.subtitle > 0 ? state.subtitle : null}
      subtitleRequest={context ? undefined : subtitleRequest}
      onSelectAudio={id => selectTrack('audio', id)} onSelectSubtitle={id => selectTrack('subtitles', id)}
      qualityOptions={[]} selectedQuality={null} qualityPreference="source" onSelectQuality={() => {}}
      hasQueue={hasQueue} repeatMode={repeat} onRepeatChange={changeRepeat} speed={speed} onSpeedChange={setSpeed}
      audioControls={audioTracks.length > 0 && <div className="video-settings-content">
        {adjustment('audioDelay', t('Audio delay'), audioDelay, setAudioDelay, -5, 5, .05, 's')}
      </div>}
      subtitleControls={subtitleTracks.length > 0 && <div className="video-settings-content">
        {adjustment('subtitleDelay', t('Subtitle delay'), subtitleDelay, setSubtitleDelay, -10, 10, .1, 's')}
        {adjustment('subtitleSize', t('Subtitle size'), subtitleSize, setSubtitleSize, .5, 3, .1, '×')}
      </div>}
      pictureControls={!shorts && <VideoSettingsPanel settings={presentation} onChange={updatePresentation}
        onReset={() => updatePresentation(DEFAULT_VIDEO_PRESENTATION)}/>}
      advancedPictureControls={!shorts && <div className="video-settings-content">
        <div className="video-settings-rotation">{t('Aspect ratio')}</div>
        <div className="video-settings-fit" role="group" aria-label={t('Aspect ratio')} style={{ flexWrap: 'wrap', marginBottom: 14 }}>
          {['-1', '16:9', '4:3', '1:1', '2.35:1'].map(choice =>
            <button type="button" key={choice} aria-pressed={choice === aspect} onClick={() => {
              setAspect(choice);
              action('aspect', choice);
            }}>{choice === '-1' ? t('Auto') : choice}</button>)}
        </div>
        {adjustment('zoom', t('Zoom'), zoom, setZoom, -1, 2, .05)}
        <Switch style={{ width: '100%' }} isSelected={hardware} aria-label={t('Hardware decoding')} onChange={enabled => {
          setHardware(enabled);
          try { localStorage.setItem('virelo.desktop.hwdec', enabled ? 'yes' : 'no'); } catch { /* Session only. */ }
          action('hardware', enabled);
        }}>
          <Switch.Content className="video-settings-rotation" style={{ width: '100%', fontWeight: 500 }}>
            <span>{t('Hardware decoding')}</span><Switch.Control><Switch.Thumb/></Switch.Control>
          </Switch.Content>
        </Switch>
        <button type="button" className="video-settings-reset" disabled={zoom === 0 && aspect === '-1'} onClick={() => {
          setZoom(0);
          setAspect('-1');
          action('zoom', 0);
          action('aspect', '-1');
        }}><ArrowCounterClockwise/>{t('Reset adjustments')}</button>
      </div>}/>
  );
  return { settings, speed, setSpeed, hardware, audioDelay, subtitleDelay, subtitleSize };
}
