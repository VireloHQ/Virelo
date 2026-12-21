import { type ComponentType, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { buttonVariants } from '@heroui/react';
import { Queue } from '@phosphor-icons/react';
import { api } from '@edition/api';
import { t, useLocale } from '@edition/i18n';
import type { MediaItem } from '@virelo/core/media';
import { MediaEmptyState } from './MediaEmptyState';
import { PageSkeleton } from './PageSkeleton';
import { usePlaybackDock, usePlaybackSource } from './PlaybackDock';
import './ShortsFeed.css';

const PAGE_SIZE = 40;
const RENDER_WINDOW = 2;

export interface ShortsClipProps {
  item: MediaItem;
  resumeFromHistory: boolean;
  onSkip?: () => void;
  pipOn: boolean;
  onPip: (on: boolean) => void;
}

type FeedProps = { base: '' | '/app'; Clip: ComponentType<ShortsClipProps> };
type FeedWithPreference = FeedProps & { resumeFromHistory: boolean };

export function ShortsFeed(props: FeedProps) {
  useLocale();
  const { startId, playlistId } = usePlaybackSource('shorts');
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  if (settings.isPending) return <PageSkeleton kind="shorts"/>;
  const resumeFromHistory = settings.data?.shortsResumePosition === true;
  return playlistId !== undefined
    ? <PlaylistFeed {...props} playlistId={playlistId} resumeFromHistory={resumeFromHistory}/>
    : <DiscoveryFeed {...props} startId={startId} resumeFromHistory={resumeFromHistory}/>;
}

function PlaylistFeed({ base, Clip, playlistId, resumeFromHistory }: FeedWithPreference & { playlistId: number }) {
  // A deliberate playlist selection uses its accessible items in saved order, not the discovery filters.
  const query = useQuery({
    queryKey: ['playlist', playlistId, 'shorts'],
    queryFn: () => api.playlist(playlistId),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false
  });
  if (query.isPending) return <PageSkeleton kind="shorts"/>;
  if (query.isError) return <MediaEmptyState fill kind="playlists" heading="h1" title={t("Playlist unavailable")}>
    <button className={buttonVariants({variant:'secondary'})} onClick={() => void query.refetch()}>{t("Try again")}</button>
    <Link to={base + '/playlists'}>{t("All playlists")}</Link>
  </MediaEmptyState>;

  const { name, items } = query.data;
  const to = base + '/playlists/' + playlistId;
  if (!items.length) return <MediaEmptyState fill kind="playlists" heading="h1" title={t("No available videos in this playlist")}>
    <Link to={to} className={buttonVariants({variant:'secondary'})}>{t("Open playlist")}</Link>
  </MediaEmptyState>;
  return <ShortsScroller Clip={Clip} items={items} playlist={{ name, to }} resumeFromHistory={resumeFromHistory}/>;
}

function DiscoveryFeed({ base, Clip, startId, resumeFromHistory }: FeedWithPreference & { startId?: number }) {
  const [seed] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]);

  const query = useInfiniteQuery({
    queryKey: ['shorts', seed, startId],
    queryFn: ({ pageParam }) => api.shorts({ limit: PAGE_SIZE, offset: pageParam, seed, startId }),
    initialPageParam: 0,
    gcTime: 0,
    getNextPageParam: (page, all) => {
      const loaded = all.reduce((n, p) => n + p.items.length, 0);
      return loaded < page.total ? loaded : undefined;
    }
  });
  const items = query.data?.pages.flatMap(page => page.items) ?? [];
  if (query.isError && items.length === 0) return <div className="shorts-empty"><p>{t("Shorts could not be loaded.")}</p><button onClick={() => void query.refetch()}>{t("Try again")}</button></div>;
  if (query.isLoading) return <PageSkeleton kind="shorts" />;
  if (startId !== undefined && query.data && items[0]?.id !== (query.data.pages[0]?.startId??startId)) {
    return <div className="shorts-empty"><p>{t("This Short is no longer available in your Shorts feed.")}</p>
      <button onClick={() => history.back()}>{t("Back")}</button></div>;
  }
  if (!query.isFetching && !query.data?.pages[0]?.total && items.length === 0) {
    return <MediaEmptyState fill kind="shorts" heading="h1" title={t("No Shorts yet")}>
      <Link to={base + '/library'} className={buttonVariants({variant:'secondary'})}>{t("Browse library")}</Link>
    </MediaEmptyState>;
  }
  return <ShortsScroller Clip={Clip} items={items} loadMore={query.hasNextPage ? query.fetchNextPage : undefined} resumeFromHistory={resumeFromHistory}/>;
}

function ShortsScroller({ Clip, items, playlist, loadMore, resumeFromHistory }: {
  Clip: FeedProps['Clip'];
  items: MediaItem[];
  resumeFromHistory: boolean;
  playlist?: { name: string; to: string };
  loadMore?: () => Promise<unknown>;
}) {
  const minimized=usePlaybackDock()?.minimized;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  const scrollerHeight = useRef(0);
  activeIndexRef.current = activeIndex;
  const [pipOn, setPipOn] = useState(false);
  const activeItem = items[activeIndex];

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (minimized || !el || el.clientHeight < 1 || scrollerHeight.current !== el.clientHeight) return;
    const index = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / el.clientHeight)));
    setActiveIndex((prev) => (prev === index ? prev : index));
  }, [items.length, minimized]);

  const goTo = useCallback((index: number) => {
    const el = scrollerRef.current;
    if (minimized || !el || items.length === 0) return;
    const clamped = Math.max(0, Math.min(index, items.length - 1));
    el.scrollTo({ top: clamped * el.clientHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [items.length,minimized]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || minimized) return;
    const align = () => {
      scrollerHeight.current = el.clientHeight;
      el.scrollTo({ top: activeIndexRef.current * el.clientHeight, behavior: 'instant' });
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(el);
    return () => observer.disconnect();
  }, [minimized]);

  useEffect(() => {
    if (loadMore && items.length - activeIndex < 4) void loadMore();
  }, [activeIndex, items.length, loadMore]);

  useEffect(() => {
    if (minimized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target instanceof Element && e.target.closest('input, textarea, select, button, [role="menu"], [role="dialog"]'))) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); goTo(activeIndex + 1); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); goTo(activeIndex - 1); }
      else if (e.key === 'Home') { e.preventDefault(); goTo(0); }
      else if (e.key === 'End') { e.preventDefault(); goTo(items.length - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo, activeIndex, items.length,minimized]);

  return (
    <div className="shorts-view">
      <div className="shorts-scroller" ref={scrollerRef} onScroll={onScroll}>
        {items.map((item, i) => (
          <div className="short-slot" data-active={i === activeIndex || undefined} key={item.id}>
            {i === activeIndex || !minimized && Math.abs(i - activeIndex) <= RENDER_WINDOW
              ? <div className="short-stage">
                  {i === activeIndex
                    ? <Clip item={item} resumeFromHistory={resumeFromHistory}
                        onSkip={playlist && i === items.length - 1 ? undefined : () => goTo(i + 1)}
                        pipOn={pipOn} onPip={setPipOn}/>
                    : <div className="short-frame" aria-hidden="true"/>}
                </div>
              : <div className="short-slot-placeholder" />}
          </div>
        ))}
      </div>
      {!minimized && activeItem && (
        <div className="short-info" aria-live="polite">
          <h2>{activeItem.title}</h2>
          {playlist ? <Link to={playlist.to} className="short-playlist-link">
            <Queue aria-hidden="true"/>
            <span>{playlist.name}</span>
            <small>{activeIndex + 1} / {items.length}</small>
          </Link> : <p>{activeItem.filename}</p>}
        </div>
      )}
    </div>
  );
}
