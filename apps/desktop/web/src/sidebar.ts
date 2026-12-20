import {
  Broadcast, ClockCounterClockwise, FilmStrip, Heart, House, ListBullets, SquaresFour
} from '@phosphor-icons/react';

export const sidebarEntries = {
  home: ['Home', House],
  library: ['Library', SquaresFour],
  favorites: ['Favorites', Heart],
  playlists: ['Playlists', ListBullets],
  history: ['History', ClockCounterClockwise],
  shorts: ['Shorts', FilmStrip],
  tv: ['Live TV', Broadcast]
} as const;

type SidebarId = keyof typeof sidebarEntries;
type SidebarItem = { id: SidebarId; visible: boolean };
export type SidebarPreferences = { items: readonly SidebarItem[]; showFolders: boolean };
export const sidebarStorageKey = 'virelo.desktop.sidebar-items';
export const defaultSidebar: SidebarPreferences = {
  items: (Object.keys(sidebarEntries) as SidebarId[]).map(id => ({ id, visible: true })),
  showFolders: true
};

export function readSidebar(): SidebarPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(sidebarStorageKey) ?? '{}');
    if (!saved || !Array.isArray(saved.items)) return defaultSidebar;
    const remaining = new Set(defaultSidebar.items.map(item => item.id));
    const items: SidebarItem[] = [];
    for (const item of saved.items) {
      if (typeof item?.visible === 'boolean' && remaining.delete(item.id))
        items.push({ id: item.id, visible: item.visible });
    }
    return {
      items: [...items, ...defaultSidebar.items.filter(item => remaining.has(item.id))],
      showFolders: saved.showFolders !== false
    };
  } catch {
    return defaultSidebar;
  }
}
