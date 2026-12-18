export type QualityPreference = 'auto' | 'source' | number;
const STORAGE_KEY = 'virelo-playback-quality:v1';
const REMOTE_KEY = 'virelo-webrtc-quality:v1';
const LEGACY_KEY = 'virelo-playback-quality';
let sessionPreference: QualityPreference | undefined;

function parsePreference(value: string | null): QualityPreference | undefined {
  if (value === 'auto' || value === 'source') return value;
  const height = Number(value);
  return Number.isInteger(height) && height > 0 ? height : undefined;
}

export function readQualityPreference(allowAuto: boolean): QualityPreference {
  let preference = sessionPreference;
  if (preference === undefined) {
    try {
      preference = parsePreference(window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_KEY));
    } catch { /* Storage can be unavailable; keep the session choice. */ }
  }
  if (preference === 'auto' && !allowAuto) return 'source';
  return preference ?? 'source';
}

export function saveQualityPreference(preference: QualityPreference | null) {
  sessionPreference = preference === null ? 'auto' : preference;
  try { window.localStorage.setItem(STORAGE_KEY, String(sessionPreference)); }
  catch { /* Still retain the preference across videos in this tab. */ }
}

export function resolvePreferredQuality(qualities: readonly {height: number}[], preference: QualityPreference): number | null {
  if (preference === 'auto') return null;
  const heights = qualities.map(quality => quality.height).filter(height => Number.isFinite(height) && height > 0);
  if (preference === 'source') return heights.length ? Math.max(...heights) : null;
  const eligible = heights.filter(height => height <= preference);
  if (!eligible.length) throw new Error(`No quality at or below ${qualityLabel(preference)} is available. Choose another quality to continue; the quality will not be increased automatically.`);
  return Math.max(...eligible);
}

export function qualityLabel(height: number) { return height >= 2160 ? '4K' : `${height}p`; }

export function playbackQualities(sourceHeight: number | null, includeLowerQualities: boolean) {
  if (!sourceHeight || sourceHeight < 1) return [];
  return [sourceHeight, ...(includeLowerQualities ? [2160, 1440, 1080, 720, 480, 360] : [])]
    .filter((height, index, values) => height <= sourceHeight && values.indexOf(height) === index)
    .sort((a, b) => b - a).map(height => ({ height, label: qualityLabel(height), bitrate: qualityBitrate(height) }));
}
export function qualityBitrate(height: number) {
  if (height >= 2160) return 12_000_000;
  if (height >= 1440) return 8_000_000;
  if (height >= 1080) return 5_000_000;
  if (height >= 720) return 2_800_000;
  if (height >= 480) return 1_400_000;
  return 800_000;
}

// Portrait HLS streams advertise their long side as height. Virelo labels the short side.
export function boundedQualityLevel(levels: readonly {width: number; height: number}[], ceiling: number): number {
  let selected = -1;
  let resolution = 0;
  levels.forEach((level, index) => {
    const size = Math.min(level.width || Infinity, level.height || Infinity);
    if (Number.isFinite(size) && size > 0 && size <= ceiling && size > resolution) {
      selected = index;
      resolution = size;
    }
  });
  if (selected < 0) throw new Error(`No stream at or below ${qualityLabel(ceiling)} is available.`);
  return selected;
}

// WebRTC links have a different bandwidth budget from the local player.
export function readPeerQuality():QualityPreference {
  try { return parsePreference(window.localStorage.getItem(REMOTE_KEY)) ?? 'auto'; }
  catch { return 'auto'; }
}

export function savePeerQuality(value:QualityPreference) {
  try { window.localStorage.setItem(REMOTE_KEY,String(value)); } catch { /* Use this selection in memory. */ }
}

export function preferredPeerHeight(item:{size:number;duration:number|null},heights:number[],preference:QualityPreference) {
  const original=heights[0];
  if (preference==='source' || !item.duration || !original) return original;
  const bitrate=item.size*8/item.duration;
  if (preference==='auto' && bitrate<=4_000_000) return original;
  const ceiling=preference==='auto' ? 480 : preference;
  return heights.find(height=>height<=ceiling) ?? original;
}
