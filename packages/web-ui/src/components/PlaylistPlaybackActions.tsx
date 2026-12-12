import { Button } from '@heroui/react';
import { DeviceMobile, Play, Shuffle } from '@phosphor-icons/react';
import { t } from '@edition/i18n';

export function PlaylistPlaybackActions({ count, disabled, onPlay, onShorts }: {
  count: number;
  disabled: boolean;
  onPlay: (shuffle: boolean) => void;
  onShorts: () => void;
}) {
  return <div className="heading-controls playlist-playback-actions">
    <Button isDisabled={disabled || !count} onPress={() => onPlay(false)}>
      <Play weight="fill" aria-hidden="true"/>{t("Play all")}
    </Button>
    <Button variant="secondary" isDisabled={disabled || !count} onPress={onShorts}>
      <DeviceMobile aria-hidden="true"/>{t("Play as Shorts")}
    </Button>
    <Button variant="secondary" className="playlist-shuffle" isDisabled={disabled || count < 2}
      onPress={() => onPlay(true)} aria-label={t("Shuffle")}>
      <Shuffle aria-hidden="true"/><span>{t("Shuffle")}</span>
    </Button>
  </div>;
}
