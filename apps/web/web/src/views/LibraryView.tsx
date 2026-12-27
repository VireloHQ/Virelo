import { viewing } from '../local-library';
import { t, useLocale } from '../i18n';
import { useMemo } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '@heroui/react';
import { Play } from '@phosphor-icons/react';
import { LibraryShortcuts } from '@virelo/web-ui/components/LibraryShortcuts.tsx';
import { MediaEmptyState } from '@virelo/web-ui/components/MediaEmptyState.tsx';
import { api } from '../api';
import { useAddVideoFolder } from '../hooks/useAddVideoFolder';
import { useUIStore } from '@virelo/web-ui/store.ts';
import { MediaCard } from '../components/MediaCard';
import { Select } from '@virelo/web-ui/components/Select.tsx';
import { useLibraryLayout } from '@virelo/web-ui/hooks/useLibraryLayout.ts';
import { LibraryFolderNavigation } from '@virelo/web-ui/components/LibraryFolderNavigation.tsx';
import { libraryFolderChildren, folderDisplayName } from '@virelo/web-ui/utils/library-folder-children.ts';
import { LibraryExplorer } from '@virelo/web-ui/components/LibraryExplorer.tsx';
import { explorerFolders } from '@virelo/web-ui/utils/library-explorer.ts';
import { useLibraryHistory } from '@virelo/web-ui/components/LibraryHistory.tsx';

import type { SortKey } from '../types';

const SORT_OPTIONS = [
  { value: 'title', label: 'Title' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'year', label: 'Year' },
  { value: 'duration', label: 'Longest' },
  { value: 'random', label: 'Random' }
];

export function LibraryView() {
  useLocale();
  const search = useUIStore((s)=>s.search);
  const clearSearch = useUIStore((s)=>s.setSearch);
  const searchQuery = search.trim();
  const searching = searchQuery.length > 0;
  const layout=useLibraryLayout(state=>state.layout);
  const includeSubfolders=useLibraryLayout(state=>state.includeSubfolders);
  const sort=useUIStore(s=>s.librarySort);
  const sortSeed=useUIStore(s=>s.sortSeed);
  const navigate = useNavigate();
  const canRename = !viewing;
  const addFolder = useAddVideoFolder();

  const librariesQ = useQuery({queryKey:['libraries'],queryFn:api.libraries});
  const foldersQ = useQuery({queryKey:['folders'],queryFn:api.folders});
  const {location:{libraryId,folder},goTo,canBack,canForward,onBack,onForward}=useLibraryHistory(librariesQ.data);
  const libraries = librariesQ.data ?? [];
  const explorer=layout==='explorer';
  const activeLibraryId = libraryId ?? (!explorer&&libraries.length === 1 ? libraries[0].id : null);
  const mediaLibraryId = searching ? undefined : (explorer ? activeLibraryId : libraryId) ?? undefined;
  const mediaFolder = searching ? undefined : folder ?? (mediaLibraryId === undefined ? undefined : '');
  const exactFolder = mediaFolder !== undefined && !includeSubfolders;
  const mediaQ = useInfiniteQuery({
    queryKey:['media',searchQuery,mediaLibraryId,mediaFolder,exactFolder,sort,layout,sort==='random'?sortSeed:0],
    initialPageParam:0,
    queryFn:({pageParam})=>api.media({search:searchQuery,limit:200,includeTotal:pageParam===0?1:undefined,offset:pageParam,libraryId:mediaLibraryId,folder:mediaFolder,recursive:exactFolder?0:1,sort,seed:sort==='random'?sortSeed:undefined}),
    getNextPageParam:(last,pages)=>{
      const next=pages.length*200;
      return last.length===200 && next<(pages[0][0]?.result_total??Infinity) ? next : undefined;
    },
    enabled:searching||!explorer||activeLibraryId!==null
  });
  const media = mediaQ.data?.pages.flat() ?? [];
  const folderEntries = foldersQ.data ?? [];

  const segments = folder ? folder.split('/') : [];
  const selected = folderEntries.filter((e)=>libraryId===null||e.library_id===libraryId);

  const tree=useMemo(()=>explorerFolders(librariesQ.data??[],foldersQ.data??[]),[librariesQ.data,foldersQ.data]);
  const currentLibrary = libraries.find(library => library.id === activeLibraryId);
  const rootCount = selected.filter(entry => entry.folder === '').reduce((total,entry) => total + entry.count,0);
  const childFolders = libraryFolderChildren(folderEntries,libraries,activeLibraryId,folder);
  const title = segments.length ? folderDisplayName(currentLibrary,folder!,segments[segments.length-1]) : (folder === ''&&!explorer ? t('Root') : currentLibrary?.label ?? t('Library'));

  const playAll = () => {
    const first = media[0];
    if (!first) return;
    void navigate({to:'/app/watch/$mediaId',params:{mediaId:String(first.id)},search:{
      queue: true,
      folder: mediaFolder,
      libraryId: mediaLibraryId,
      exactFolder: exactFolder||undefined,
      sort,seed:sort==='random'?sortSeed:undefined,
      search: searchQuery || undefined
    }});
  };

  const noLibraries = librariesQ.isSuccess && libraries.length === 0;
  const emptyLibrary = !searching && noLibraries;
  const emptyFolder = !searching && foldersQ.isSuccess && (!explorer || activeLibraryId !== null) && !childFolders.length;
  const videos=<>
    {mediaQ.isError&&!mediaQ.data?<div className="search-empty" role="alert"><h2>{t('Could not load videos')}</h2><p>{t(mediaQ.error.message)}</p><Button onPress={()=>void mediaQ.refetch()}>{t('Try again')}</Button></div>:
      mediaQ.isLoading ? <div className="media-grid" role="status" aria-label={t("Loading videos")} aria-busy="true">{Array.from({length:12},(_,i)=><div className="skeleton grid-skeleton" key={i}/>)}</div> :
      media.length ? <div className="media-grid">{media.map(item=><MediaCard key={item.id} item={item}/>)}</div> :
      (searching || emptyLibrary || emptyFolder) && <MediaEmptyState fill={!explorer || noLibraries} kind={searching?'search':'folder'} title={t(searching?"No matches":"No videos found")}>
        {searching ? <Button variant="secondary" onPress={()=>clearSearch('')}>{t("Clear search")}</Button> :
          emptyLibrary && !viewing && <>
            <p>{t("Videos will appear here after you add a folder.")}</p>
            <Button isPending={addFolder.isPending} onPress={()=>addFolder.mutate()}>{t("Choose folder")}</Button>
            {addFolder.error && addFolder.error.name !== 'AbortError' && <p role="alert" className="error-copy">{t(addFolder.error.message)}</p>}
          </>}
      </MediaEmptyState>}
    {mediaQ.isError&&mediaQ.data&&<p className="error-copy" role="alert">{t('Could not load videos')}</p>}
    {mediaQ.hasNextPage&&<div className="library-more"><Button variant="secondary" isPending={mediaQ.isFetchingNextPage} onPress={()=>void mediaQ.fetchNextPage()}>{t(mediaQ.isFetchNextPageError?'Try again':'Load more')}</Button></div>}
  </>;
  return <div className="content-view library-view" data-layout={layout}>
    <header className="content-heading">
      <div><h1>{searching ? t('Search') : title}</h1><p>{mediaQ.isLoading ? t("Loading…") : t('{count} items',{count:(media[0]?.result_total??media.length)+(!searching&&explorer?(activeLibraryId===null?libraries.length:childFolders.length):0)})}</p></div>
      <div className="heading-controls library-actions">
        <LibraryShortcuts base="/app"/>
        {(searching || libraries.length > 0) && <Select label={t("Sort")} value={sort} options={SORT_OPTIONS.map(option=>({...option,label:t(option.label)}))} onChange={(v)=>useUIStore.setState({librarySort:v as SortKey,...(v==='random'?{sortSeed:Math.floor(Math.random()*4294967296)}:{})})}/>}
        {(searching||explorer||folder !== null) && media.length > 0 && <Button className="play-all-btn" onPress={()=>playAll()}><Play weight="fill"/> {t("Play all")}</Button>}
      </div>
    </header>

    {(librariesQ.isError||foldersQ.isError)&&<div className="error-copy" role="alert"><p>{librariesQ.error?t('Could not load libraries. {value0}',{value0:t(librariesQ.error.message)}):t('Could not load folders. {value0}',{value0:t(foldersQ.error!.message)})}</p><Button variant="secondary" onPress={()=>void Promise.all([librariesQ.refetch(),foldersQ.refetch()])}>{t('Try again')}</Button></div>}
    {explorer&&!noLibraries?<LibraryExplorer roots={tree.roots} nodes={tree.nodes} location={{libraryId:activeLibraryId,folder}} canRename={canRename} searching={searching}
      canBack={canBack} canForward={canForward} onBack={onBack} onForward={onForward}
      onNavigate={goTo}>{videos}</LibraryExplorer>:<>
    {!searching && <LibraryFolderNavigation libraries={libraries} location={{libraryId,folder}}
      currentLibrary={currentLibrary} childFolders={childFolders} rootCount={rootCount} canRename={canRename}
      onNavigate={goTo}/>}
    {videos}</>}
  </div>;
}
