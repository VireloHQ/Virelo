export type NativeRect = { x: number; y: number; width: number; height: number; radius: number };
export type NativeEvent =
  | { type: 'player-time'; value: NativeTime }
  | { type: 'player-details'; value: NativeDetails }
  | { type: 'surface-context'; value: [number, number] }
  | { type: 'native-input' | 'pip-action'; value: string }
  | { type: 'player-ready' | 'player-ended' | 'player-error' | 'pip-restored' | 'back' | 'error' };
export type NativeSession = {
  send: (request:
    | { type: 'control'; action: { type: string; value: number | boolean | string } }
    | { type: 'place'; rect: NativeRect; cutouts: NativeRect[]; cursorHidden: boolean }
    | { type: 'pip'; active: boolean; aspect: number }
    | { type: 'pipState'; paused: boolean; aspect: number }
  ) => Promise<void>;
  close: () => void;
};
export type InlineOpen = (
  options: object, update: (event: NativeEvent) => void,
  read?: (id: number, offset: number, length: number) => Promise<ArrayBuffer | null>
) => NativeSession;
export type NativeTime = {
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
export type NativeTrack = {
  id: number; kind: string; name: string; codec: string; lang: string;
  isDefault: boolean; forced: boolean; external: boolean; channels: number | null; channelLayout: string;
};
export type NativeDetails = {
  width: number;
  height: number;
  displayAspect: number;
  tracks: NativeTrack[];
  chapters: Array<{ title: string; time: number }>;
  videoCodec: string;
  audioCodec: string;
  fps: number;
  hwdec: string;
  container: string;
};
