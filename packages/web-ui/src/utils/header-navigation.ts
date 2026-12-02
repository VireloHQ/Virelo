export const HEADER_ITEM_LABELS = {
  movies:'Movies', series:'Series', library:'Library', shorts:'Shorts', 'live-tv':'Live TV',
  favorites:'Favorites', playlists:'Playlists',
} as const;

export type HeaderItemId = keyof typeof HEADER_ITEM_LABELS;
export type HeaderPlacement = 'header' | 'menu' | 'hidden';
export type HeaderItem = { id:HeaderItemId; placement:HeaderPlacement };
export type HeaderPreferences = { icons:boolean; items:readonly HeaderItem[] };

const ids = Object.keys(HEADER_ITEM_LABELS) as HeaderItemId[];
export const DEFAULT_HEADER:HeaderPreferences = {
  icons:false,
  items:ids.map(id=>({id,placement:id==='favorites'||id==='playlists'?'menu':'header'})),
};

export function parseHeaderPreferences(raw:string|null):HeaderPreferences {
  if (!raw) return DEFAULT_HEADER;
  try {
    const value = JSON.parse(raw) as Partial<HeaderPreferences> | null;
    if (typeof value?.icons!=='boolean'||!Array.isArray(value.items)||value.items.length!==ids.length) return DEFAULT_HEADER;
    const seen = new Set<HeaderItemId>();
    for (const item of value.items) {
      if (!item||typeof item.id!=='string'||!Object.hasOwn(HEADER_ITEM_LABELS,item.id)||seen.has(item.id)
        ||!['header','menu','hidden'].includes(item.placement)) return DEFAULT_HEADER;
      seen.add(item.id);
    }
    return {icons:value.icons,items:value.items.map(({id,placement})=>({id,placement}))};
  } catch { return DEFAULT_HEADER; }
}

export function reorderHeaderItems(items:readonly HeaderItem[],id:HeaderItemId,offset:-1|1) {
  const from=items.findIndex(item=>item.id===id),to=from+offset;
  if (from<0||to<0||to>=items.length) return items;
  const next=[...items];
  [next[from],next[to]]=[next[to],next[from]];
  return next;
}
