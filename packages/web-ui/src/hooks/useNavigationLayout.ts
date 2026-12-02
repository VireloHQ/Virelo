import { create } from 'zustand';
import { DEFAULT_HEADER, parseHeaderPreferences, type HeaderPreferences } from '../utils/header-navigation';

type NavigationLayout = 'header' | 'sidebar';
const storageKey='virelo.navigation-layout';
const headerKey='virelo.header-navigation.v2';

function readLayout():NavigationLayout {
  try { return localStorage.getItem(storageKey)==='sidebar'?'sidebar':'header'; }
  catch { return 'header'; }
}

function readHeader():HeaderPreferences {
  try { return parseHeaderPreferences(localStorage.getItem(headerKey)??localStorage.getItem('virelo.header-navigation.v1')); }
  catch { return DEFAULT_HEADER; }
}

export const useNavigationLayout=create<{
  layout:NavigationLayout; setLayout:(value:NavigationLayout)=>void;
  header:HeaderPreferences; updateHeader:(update:(value:HeaderPreferences)=>HeaderPreferences)=>void;
}>(set=>({
  layout:readLayout(),
  header:readHeader(),
  setLayout:layout=>{
    try { localStorage.setItem(storageKey,layout); } catch { /* Use the layout for this session. */ }
    set({layout});
  },
  updateHeader:update=>set(state=>{
    const header=update(state.header);
    try { localStorage.setItem(headerKey,JSON.stringify(header)); } catch { /* Use preferences for this session. */ }
    return {header};
  }),
}));
