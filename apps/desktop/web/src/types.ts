// Shared folder and playback controls only need the presentation types.
export type { FolderEntry, MediaItem, PlaybackTrack, PlaybackQuality } from '@virelo/core/media';
export type Library = import('./model').Folder & { folderLabels?: Record<string, string> };
export type { PlaylistSummary, PlaylistWrite } from '../../../server/src/playlist-values';
