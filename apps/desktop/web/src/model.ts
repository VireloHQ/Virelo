export type Video = {
  filename:string;
  id: number;
  title: string;
  folder: string;
  libraryId: number;
  size: number;
  modified: number;
  position: number;
  duration: number;
  played: number;
  liked: boolean;
  width: number;
  height: number;
};
export type Folder = {
  id: number;
  name: string;
  count: number;
  path: string;
  missing: boolean;
  folderLabels: Record<string, string>;
  hideOnHome: boolean;
  hideInShorts: boolean;
};
export type VisibilitySurface = 'home' | 'shorts';
export const visibilityField = { home: 'hideOnHome', shorts: 'hideInShorts' } as const;
export type Playlist = { id: number; name: string; count: number; revision: number };
export type Page = { items: Video[]; total: number };
export type Filter = {
  kind?: string;
  folder?: number;
  directory?: string;
  search?: string;
  sort?: string;
  playlist?: number;
  limit?: number;
  offset?: number;
  seed?: number;
  home?: boolean;
  shorts?: boolean;
  recursive?: boolean;
};
export type Playing = {
  position: number;
  duration: number;
  paused: boolean;
  buffering: boolean;
  audio: number;
  subtitle: number;
  dropped: number;
  speed: number;
  volume: number;
  muted: boolean;
};
export type Track = {
  id: number; kind: string; name: string; codec: string; lang: string;
  isDefault: boolean; forced: boolean; external: boolean; channels: number | null; channelLayout: string;
};
export type Details = {
  width: number;
  height: number;
  displayAspect: number;
  tracks: Track[];
  chapters: Array<{ title: string; time: number }>;
  videoCodec: string;
  audioCodec: string;
  fps: number;
  hwdec: string;
  container: string;
};

export function time(seconds: number) {
  const n = Math.max(0, Math.floor(seconds || 0)),
    h = Math.floor(n / 3600);
  return (
    (h ? h + ':' : '') +
    String(Math.floor(n / 60) % 60).padStart(h ? 2 : 1, '0') +
    ':' +
    String(n % 60).padStart(2, '0')
  );
}
export function resumeQueueItem(serverResume?: boolean) {
  return serverResume ?? localStorage.getItem('virelo.desktop.resume-queue') === 'yes';
}

export const currentPosition = (item: Video) =>
  item.duration > 0 && item.position >= item.duration * 0.92 ? 0 : item.position;
export const readableSize = (bytes: number) =>
  bytes >= 1073741824 ? (bytes / 1073741824).toFixed(2) + ' GB' : (bytes / 1048576).toFixed(1) + ' MB';
