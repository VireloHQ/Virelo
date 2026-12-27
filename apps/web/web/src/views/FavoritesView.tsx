import { t, useLocale } from '../i18n';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Play } from '@phosphor-icons/react';
import { Button, buttonVariants } from '@heroui/react';
import { MediaEmptyState } from '@virelo/web-ui/components/MediaEmptyState.tsx';
import { api } from '../api';
import { useUIStore } from '@virelo/web-ui/store.ts';
import { MediaCard } from '../components/MediaCard';
import { PageSkeleton } from '@virelo/web-ui/components/PageSkeleton.tsx';
import { Select } from '@virelo/web-ui/components/Select.tsx';
import { FAVORITES_PAGE_SIZE, nextFavoritesPage } from '../utils/favorites';
import type { SortKey } from '../types';

const SORT_OPTIONS = [
  { value: 'title', label: 'Title' }, { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' }, { value: 'duration', label: 'Longest' }
];

export function FavoritesView() {
  useLocale();
  const navigate = useNavigate();
  const search = useUIStore(s => s.favoriteSearch);
  const clearSearch = useUIStore(s => s.setFavoriteSearch);
  const sort = useUIStore(s=>s.favoriteSort);
  const query = useInfiniteQuery({
    queryKey: ['favorites', search, sort],
    queryFn: ({ pageParam }) => api.media({ liked: 1, search, sort, offset: pageParam, limit: FAVORITES_PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (_page, pages) => nextFavoritesPage(pages)
  });
  const items = query.data?.pages.flat() ?? [];
  const {data:libraries}=useQuery({queryKey:['libraries'],queryFn:api.libraries,enabled:items.some(item=>Boolean(item.width&&item.height&&item.height>item.width))});
  const shortsLibraries=new Set(libraries?.filter(library=>!library.hideInShorts).map(library=>library.id));
  if (query.isLoading) return <PageSkeleton kind="library" />;
  return <div className="content-view favorites-view">
    <div className="content-heading">
      <div><h1>{t("Favorites")}</h1><p>{t("Your saved videos and Shorts.")}</p></div>
      {items.length > 0 && <div className="heading-controls">
        <Select label={t("Sort favorites")} value={sort} options={SORT_OPTIONS.map(option=>({...option,label:t(option.label)}))} onChange={value => useUIStore.setState({favoriteSort:value as SortKey})} />
        <Button className="play-all-btn" onPress={() => void navigate({
          to:'/app/watch/$mediaId', params:{mediaId:String(items[0].id)},
          search:{queue:true,favorites:true,sort,search:search||undefined}
        })}><Play weight="fill"/> {t("Play all")}</Button>
      </div>}
    </div>
    {query.isError && <div className="favorites-feedback" role="alert">
      <p>{t("Could not load favorites. Your saved videos have not been deleted.")}</p>
      <Button variant="secondary" onPress={() => void query.refetch()}>{t("Try again")}</Button>
    </div>}
    {items.length > 0 ? <div className="media-grid">{items.map(item => <MediaCard key={item.id} item={item}
      layout="landscape" short={Boolean(item.width && item.height && item.height > item.width && shortsLibraries.has(item.library_id))} />)}</div>
      : !query.isError && <MediaEmptyState fill kind={search ? 'search' : 'favorites'} title={search ? t("No matching favorites") : t("No favorites yet")}>
        {search
          ? <Button variant="secondary" onPress={() => clearSearch('')}>{t("Clear search")}</Button>
          : <Link to="/app/library" className={buttonVariants({variant:'secondary'})}>{t("Browse library")}</Link>}
      </MediaEmptyState>}
    {query.hasNextPage && <div className="favorites-more"><Button variant="secondary" isPending={query.isFetching}
      onPress={() => void query.fetchNextPage()}>{t("Show more")}</Button></div>}
  </div>;
}
