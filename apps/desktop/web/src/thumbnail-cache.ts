import { invoke } from './bridge';

type Entry = {
  users: number;
  bytes: number;
  url?: string;
  ready: Promise<string | null>;
};

const entries = new Map<string, Entry>();
const maxBytes = 24 * 1024 * 1024;
const maxEntries = 128;
let bytes = 0;

function trim() {
  for (const [key, entry] of entries) {
    if (bytes <= maxBytes && entries.size <= maxEntries) break;
    if (entry.users || !entry.url) continue;
    URL.revokeObjectURL(entry.url);
    bytes -= entry.bytes;
    entries.delete(key);
  }
}

export function cachedThumbnail(key: string) {
  return entries.get(key)?.url;
}

export function acquireThumbnail(key: string, id: number) {
  let entry = entries.get(key);
  if (entry) {
    entries.delete(key);
    entries.set(key, entry);
    entry.users++;
  } else {
    const pending: Entry = {
      users: 1,
      bytes: 0,
      ready: invoke<ArrayBuffer>('thumbnail', { id }).then(data => {
        const blob = new Blob([data], { type: 'image/jpeg' });
        pending.url = URL.createObjectURL(blob);
        pending.bytes = blob.size;
        bytes += blob.size;
        trim();
        return pending.url;
      }).catch(() => {
        entries.delete(key);
        return null;
      })
    };
    entries.set(key, pending);
    entry = pending;
  }
  const retained = entry;
  return {
    ready: retained.ready,
    release() {
      retained.users--;
      trim();
    }
  };
}
