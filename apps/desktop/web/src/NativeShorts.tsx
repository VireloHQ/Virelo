import { type ReactNode, type RefObject } from 'react';
import { Queue } from '@phosphor-icons/react';
import { FavoriteControl } from '@virelo/web-ui/components/FavoriteControl.tsx';
import { ShortsViewport } from '@virelo/web-ui/components/ShortsViewport.tsx';
import { ShortsTransport } from '@virelo/web-ui/components/ShortsTransport.tsx';
import { PlaybackSettingsMenu } from '@virelo/web-ui/components/PlaybackSettingsMenu.tsx';
import { Art } from './Library';
import { msg } from './i18n';
import type { Details, Playing, Video } from './model';

export function NativeShorts({
  items,
  index,
  navigation,
  select,
  shuffled,
  toggleShuffle,
  viewer,
  playlist,
  surface,
  state,
  details,
  liked,
  like,
  mute,
  seek,
  commit,
  action,
  pip,
  togglePip,
  ready,
  error,
  retry,
  toggle,
  onContext,
  audioControls,
  subtitleControls,
  subtitleRequest
}: {
  items: Video[];
  index: number;
  navigation: RefObject<((i: number) => void) | null>;
  select: (id: number) => void;
  shuffled: boolean;
  toggleShuffle: () => void;
  viewer: boolean;
  playlist?: string;
  surface: RefObject<HTMLDivElement | null>;
  state: Playing;
  details: Details;
  liked: boolean;
  like: () => void;
  mute: () => void;
  seek: (s: number) => void;
  commit: (s: number) => void;
  action: (k: string, v: number) => void;
  pip: boolean;
  togglePip: () => void;
  ready: boolean;
  error: string;
  retry: () => void;
  toggle: () => void;
  onContext: (x: number, y: number) => void;
  audioControls?: ReactNode;
  subtitleControls: ReactNode;
  subtitleRequest: number;
}) {
  const tracks = (kind: string) =>
    details.tracks
      .filter(t => t.kind === kind)
      .map((track, i) => ({
        index: track.id,
        typeIndex: i,
        codec: track.codec,
        language: track.lang,
        title: track.name,
        channels: null,
        channelLayout: null,
        default: i === 0,
        forced: false,
        supported: true
      }));
  const quality = Math.min(details.width, details.height);
  return (
    <ShortsViewport
      items={items}
      activeIndex={index}
      navigation={navigation}
      onSelect={i => select(items[i].id)}
      info={item =>
        playlist ? (
          <span className="short-playlist-link">
            <Queue />
            <span>{playlist}</span>
            <small>
              {index + 1} / {items.length}
            </small>
          </span>
        ) : (
          <p>{item.filename || item.folder}</p>
        )
      }
      clip={(item, i, goTo) =>
        i !== index ? (
          <div className="short-frame">{!viewer && <Art item={item} />}</div>
        ) : (
          <div
            className="player short-player"
            data-player-ready={ready}
            data-paused={state.paused}
            onClick={event => {
              if (!(event.target as Element).closest('button,input,[role=menu],.short-actions')) toggle();
            }}
          >
            <div
              ref={surface}
              className="video-surface"
              role="button"
              tabIndex={0}
              aria-label={msg(state.paused ? 'Play' : 'Pause')}
              onContextMenu={event => {
                event.preventDefault();
                onContext(event.clientX, event.clientY);
              }}
            >
              {!viewer && !ready && !error && <Art item={item} />}
              {error && (
                <button className="btn" onClick={retry}>
                  {msg('Try again')}
                </button>
              )}
              {pip && (
                <button className="btn" onClick={togglePip}>
                  {msg('Restore player')}
                </button>
              )}
            </div>
            <ShortsTransport
              current={state.position}
              duration={state.duration}
              muted={state.muted}
              pip={pip}
              pipSupported
              onMute={mute}
              onPip={togglePip}
              onSeek={seek}
              commitSeek={commit}
              onNext={i < items.length - 1 ? () => goTo(i + 1) : undefined}
              shuffled={shuffled}
              onShuffle={items.length > 1 ? toggleShuffle : undefined}
              favorite={
                item.id > 0 ? <FavoriteControl id={item.id} favorite={liked} toggle={like} short /> : null
              }
            >
              <PlaybackSettingsMenu
                audioTracks={tracks('audio')}
                subtitleTracks={tracks('sub')}
                selectedAudio={state.audio}
                audioControls={audioControls}
                subtitleControls={subtitleControls}
                subtitleRequest={subtitleRequest}
                selectedSubtitle={state.subtitle > 0 ? state.subtitle : null}
                qualityOptions={quality ? [{ height: quality, label: quality + 'p', bitrate: 0 }] : []}
                selectedQuality={null}
                qualityPreference="source"
                onSelectAudio={id => action('audio', id)}
                onSelectSubtitle={id => action('subtitle', id ?? 0)}
                onSelectQuality={() => {}}
              />
            </ShortsTransport>
          </div>
        )
      }
    />
  );
}
