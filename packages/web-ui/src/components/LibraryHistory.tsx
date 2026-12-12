import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { navigateLibraryHistory, type LibraryLocation } from '../utils/library-explorer';

type LibraryHistory = {items:LibraryLocation[];index:number};
const root:LibraryLocation = {libraryId:null,folder:null};
const Context = createContext<[LibraryHistory, Dispatch<SetStateAction<LibraryHistory>>] | null>(null);
const missingProvider = 'LibraryHistoryProvider is required';

export function LibraryHistoryProvider({children}:{children:ReactNode}) {
  // Keep folder history for this app session, independent of route mounts.
  const state = useState<LibraryHistory>(()=>({items:[root],index:0}));
  return <Context.Provider value={state}>{children}</Context.Provider>;
}

export function useLibraryHistory(libraries:readonly {id:number}[] | undefined) {
  const state = useContext(Context);
  if (!state) throw new Error(missingProvider);
  const [history,setHistory] = state;
  const current = history.items[history.index];
  const location = current.libraryId!==null && libraries && !libraries.some(library=>library.id===current.libraryId) ? root : current;
  return {
    location,
    goTo:(next:LibraryLocation)=>setHistory(previous=>navigateLibraryHistory(previous,next)),
    canBack:history.index>0,
    canForward:history.index<history.items.length-1,
    onBack:()=>setHistory(previous=>({...previous,index:Math.max(0,previous.index-1)})),
    onForward:()=>setHistory(previous=>({...previous,index:Math.min(previous.items.length-1,previous.index+1)}))
  };
}
