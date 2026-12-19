export interface Destination {
  address: string;
  label: string;
  saved: boolean;
  lastUsed: number;
}
export const storageKey = 'virelo.desktop.servers.v2';
export const oldKey = 'virelo.desktop.servers.v1';

function valid(address: string, saved: boolean) {
  try {
    const url = new URL(address);
    if (url.username || url.password || url.search || !['http:', 'https:'].includes(url.protocol))
      return false;
    if (url.hash)
      return (
        saved &&
        /^https:\/\/(app\.virelo\.dev\/|virelo\.riyo\.me\/app)#share=[0-9a-f]{32}(\/[1-9]\d*)?$/.test(address)
      );
    return url.origin === address || url.origin + '/' === address;
  } catch {
    return false;
  }
}

export function readDestinations(raw: string | null): Destination[] {
  try {
    const list = JSON.parse(raw ?? '[]');
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    return list.flatMap(value => {
      const entry = typeof value === 'string' ? { address: value, saved: true } : value;
      if (!entry || typeof entry.address !== 'string' || !valid(entry.address, entry.saved === true))
        return [];
      const address = entry.address.replace(/\/$/, '');
      if (seen.has(address)) return [];
      seen.add(address);
      return [
        {
          address,
          label: typeof entry.label === 'string' ? entry.label.trim().slice(0, 80) : '',
          saved: entry.saved === true,
          lastUsed: Number.isFinite(entry.lastUsed) ? entry.lastUsed : 0
        }
      ];
    });
  } catch {
    return [];
  }
}
export function remember(list: Destination[], entry: Destination): Destination[] {
  const rest = list.filter(d => d.address !== entry.address);
  if (!valid(entry.address, entry.saved)) return rest;
  let recent = 0;
  return [{ ...entry, label: entry.label.trim().slice(0, 80) }, ...rest].filter(
    d => d.saved || ++recent <= 12
  );
}
