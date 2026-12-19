// Shared folder and playback controls only need the presentation types.
export type { FolderEntry, MediaItem, PlaybackTrack, PlaybackQuality } from '@virelo/core/media';
export type Library = import('./model').Folder & { folderLabels?: Record<string, string> };
