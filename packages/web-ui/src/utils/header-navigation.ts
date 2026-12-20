export const HEADER_ITEM_LABELS = {
  movies:'Movies', series:'Series', library:'Library', shorts:'Shorts', 'live-tv':'Live TV',
  favorites:'Favorites', playlists:'Playlists',
} as const;

export type HeaderItemId = keyof typeof HEADER_ITEM_LABELS;
export type HeaderItem = { id:HeaderItemId; visible:boolean; inMenu:boolean };
export type HeaderPreferences = { icons:boolean; items:readonly HeaderItem[] };

const ids = Object.keys(HEADER_ITEM_LABELS) as HeaderItemId[];
export const DEFAULT_HEADER:HeaderPreferences = {
  icons:false,
  items:ids.map(id=>({id,visible:true,inMenu:id==='favorites'||id==='playlists'})),
};

export function parseHeaderPreferences(raw:string|null):HeaderPreferences {
  if (!raw) return DEFAULT_HEADER;
  try {
    const value = JSON.parse(raw) as {icons?:unknown;items?:Array<(Partial<HeaderItem>&{placement?:unknown})|null>} | null;
    if (typeof value?.icons!=='boolean'||!Array.isArray(value.items)||value.items.length!==ids.length) return DEFAULT_HEADER;
    const seen = new Set<HeaderItemId>();
    const items:HeaderItem[] = [];
    for (const item of value.items) {
      if (!item||typeof item.id!=='string'||!Object.hasOwn(HEADER_ITEM_LABELS,item.id)||seen.has(item.id)) return DEFAULT_HEADER;
      const {id,visible,inMenu,placement}=item;
      if (typeof visible==='boolean'&&typeof inMenu==='boolean') items.push({id,visible,inMenu});
      else if (visible===undefined&&inMenu===undefined&&(placement==='header'||placement==='menu'||placement==='hidden'))
        items.push({id,visible:placement!=='hidden',inMenu:placement==='menu'});
      else return DEFAULT_HEADER;
      seen.add(id);
    }
    return {icons:value.icons,items};
  } catch { return DEFAULT_HEADER; }
}

export function moveHeaderItem<T extends {id:string}>(items:readonly T[],activeId:string,overId:string) {
  const from=items.findIndex(item=>item.id===activeId),to=items.findIndex(item=>item.id===overId);
  if (from<0||to<0||from===to) return items;
  const next=[...items];
  next.splice(to,0,next.splice(from,1)[0]!);
  return next;
}
