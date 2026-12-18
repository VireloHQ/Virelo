import type { MediaItem, QueueBehavior } from '@virelo/core/media';
export type { MediaItem, MediaKind, SortKey, QueueBehavior, FolderEntry, HomeData, ShortItem, ShortsFeed, PlaybackTrack, PlaybackQuality, PlaybackInfo } from '@virelo/core/media';

export type { PlaylistSummary, PlaylistWrite } from './utils/playlist-values';
export type PlaylistDetail = import('./utils/playlist-values').PlaylistSummary & { items: MediaItem[] };

export interface Library {
  id: number;
  path: string;
  label: string;
  created_at: number;
  connected: boolean;
  persistent: boolean;
  folderLabels?: Record<string,string>;
  hideOnHome?: boolean;
  hideInShorts?: boolean;
  metadataEnabled?: boolean;
}
export interface Settings {
  audioAnalysisEnabled: boolean;
  shortsIncludeLandscapes: boolean;
  shortsResumePosition: boolean;
  queueBehavior: QueueBehavior;
  queueResumePosition: boolean;
}
export interface ScanStatus {
  playbackWarnings?: number;
  audioTotal?: number;
  audioAnalyzed?: number;
  running:boolean; startedAt:number|null; finishedAt:number|null; total:number; scanned:number; added:number; updated:number; skipped:number; errors:number; message:string;
}

export interface BrowserCapabilities {
  directoryPicker: boolean;
  secureContext: boolean;
  persistentHandles: boolean;
}
