import { create } from 'zustand';

export type LibraryLayout = 'grid' | 'explorer';
const storageKey = 'virelo.library-layout';
const descendantsKey = 'virelo.library-include-subfolders';
function readLayout():LibraryLayout {
  try { return localStorage.getItem(storageKey)==='explorer'?'explorer':'grid'; }
  catch { return 'grid'; }
}
function readDescendants():boolean {
  try { return localStorage.getItem(descendantsKey)==='yes'; }
  catch { return false; }
}
export const useLibraryLayout=create<{
  layout:LibraryLayout;setLayout:(layout:LibraryLayout)=>void;
  includeSubfolders:boolean;setIncludeSubfolders:(includeSubfolders:boolean)=>void;
}>(set=>({
  layout:readLayout(),
  includeSubfolders:readDescendants(),
  setLayout:layout=>{
    try { localStorage.setItem(storageKey,layout); } catch { /* Keep the preference for this session when storage is unavailable. */ }
    set({layout});
  },
  setIncludeSubfolders:includeSubfolders=>{
    try { localStorage.setItem(descendantsKey,includeSubfolders?'yes':'no'); } catch { /* Keep the in-session preference. */ }
    set({includeSubfolders});
  }
}));
