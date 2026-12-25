import { useLocale } from '@edition/i18n';
import type { ReactNode } from 'react';
import { ShortsTransport } from './ShortsTransport';
import { FavoriteButton } from './FavoriteButton';
import { MediaContextMenu } from './MediaContextMenu';
import { useFavorite } from '@edition/hooks/useFavorite';
import { useMediaServices } from '../media-services';
import type { MediaItem } from '@edition/types';

export interface ShortsPlaybackOptions {
  feed?: MediaItem[];
  onNext?: () => void;
  onDetails: () => void;
  pipOn: boolean;
  onPipChange: (on: boolean) => void;
}

export function ShortsPlayerControls({ item, current, duration, muted, pip, pipSupported, onSeek, onMute, onPip, onNext, children }: {
  item: MediaItem; current: number; duration: number; muted: boolean; pip: boolean; pipSupported: boolean;
  onSeek: (position: number) => void; onMute: () => void; onPip: () => void; onNext?: () => void; children: ReactNode;
}) {
  useLocale();
  const { api } = useMediaServices();

  function commitSeek(position: number) {
    if (duration > 0) void api.progress(item.id, Math.min(duration, Math.max(0, position)), duration);
  }
  return <ShortsTransport current={current} duration={duration} muted={muted} pip={pip} pipSupported={pipSupported}
    onSeek={onSeek} onMute={onMute} onPip={onPip} onNext={onNext} commitSeek={commitSeek}
    favorite={<FavoriteButton item={item} short/>}>{children}</ShortsTransport>;
}

export function ShortsContextMenu({ item, position, returnFocus, onPlay, onDetails, onClose }: {
  item: MediaItem; position: { x: number; y: number }; returnFocus: HTMLElement | null;
  onPlay: () => void; onDetails: () => void; onClose: () => void;
}) {
  const { favorite, toggle } = useFavorite(item);
  return <MediaContextMenu item={{ ...item, liked: favorite ? 1 : 0 }} position={position}
    returnFocus={returnFocus} favorite={favorite} onFavorite={() => void toggle()}
    onPlay={onPlay} onDetails={onDetails} onClose={onClose} />;
}
