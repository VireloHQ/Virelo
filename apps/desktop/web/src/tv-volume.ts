import type { PlaybackVolume } from '@virelo/web-ui/utils/playback-volume.ts';

// The isolated TV frame can share these two preferences, never arbitrary storage.
export function tvVolume(value: unknown): PlaybackVolume | undefined {
  if (!value || typeof value !== 'object') return;
  const { volume, muted } = value as Partial<PlaybackVolume>;
  if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 1 ||
      typeof muted !== 'boolean') return;
  return { volume, muted };
}
