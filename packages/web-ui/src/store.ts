import { create } from 'zustand';
import type { SortKey } from '@virelo/core/media';

export type HomeFilter = 'all' | 'movie' | 'series';

interface UIState {
  favoriteSearch: string;
  favoriteSearchOpen: boolean;
  setFavoriteSearchOpen: (value:boolean)=>void;
  setFavoriteSearch: (value:string)=>void;
  favoriteSort: SortKey;
  librarySort: SortKey;
  sortSeed: number;
  homeFilter: HomeFilter;
  setHomeFilter: (value:HomeFilter)=>void;
  search: string;
  setSearch: (value:string)=>void;
  mobileSearchOpen: boolean;
  setMobileSearchOpen: (value:boolean)=>void;
}

export const useUIStore = create<UIState>((set) => ({
  homeFilter: 'all',
  setHomeFilter: (homeFilter) => set({ homeFilter }),
  favoriteSearch: '',
  favoriteSearchOpen: false,
  setFavoriteSearchOpen: favoriteSearchOpen=>set({favoriteSearchOpen}),
  setFavoriteSearch: favoriteSearch=>set({favoriteSearch}),
  favoriteSort: 'newest',
  librarySort: 'title',
  sortSeed: Math.floor(Math.random()*4294967296),
  search: '',
  setSearch: (search) => set({ search }),
  mobileSearchOpen: false,
  setMobileSearchOpen: (mobileSearchOpen) => set({ mobileSearchOpen })
}));
