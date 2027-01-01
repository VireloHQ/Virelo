import { useEffect, useRef, useState, type ReactNode, type MouseEvent } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import {
  CaretLeft,
  CaretRight,
  DotsThree,
  FilmStrip,
  FolderPlus,
  Heart,
  Play,
  PlayCircle,
  Plus,
  Trash,
  Video
} from '@phosphor-icons/react';
import { t } from '@edition/i18n';
import { MediaEmptyState } from '@virelo/web-ui/components/MediaEmptyState.tsx';
import { useRowWheel } from '@virelo/web-ui/hooks/useRowWheel.ts';
import { currentPosition, time, type Filter, type Video as Item } from './model';
import { msg } from './i18n';
import { acquireThumbnail, cachedThumbnail } from './thumbnail-cache';
import './library.css';

export function cover(item: Item) {
  return convertFileSrc('0_' + item.id + '_' + Math.trunc(item.modified), 'thumbnail');
}
function thumbnailKey(item: Item) {
  return [item.id, item.modified, item.size].join(':');
}
export function Art({ item, priority = false }: { item: Item; priority?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ key: string; url: string | null }>();
  const key = thumbnailKey(item);
  const url = result?.key === key ? result.url : cachedThumbnail(key);
  useEffect(() => {
    let active = true;
    let request: ReturnType<typeof acquireThumbnail> | undefined;
    const load = () => {
      request = acquireThumbnail(key, item.id);
      void request.ready.then(url => {
        if (active) setResult({ key, url });
      });
    };
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      load();
    }, { rootMargin: '200px' });
    if (priority || cachedThumbnail(key)) load();
    else observer.observe(ref.current!);
    return () => {
      active = false;
      observer.disconnect();
      request?.release();
    };
  }, [key, item.id, priority]);
  return (
    <div className="art" ref={ref}>
      <FilmStrip weight="thin" />
      {url && (
        <img
          key={url}
          loading={priority ? 'eager' : 'lazy'}
          draggable={false}
          src={url}
          alt=""
          onError={() => setResult({ key, url: null })}
        />
      )}
    </div>
  );
}
export function Start({ open, add, connect }: { open: () => void; add: () => void; connect: () => void }) {
  return (
    <MediaEmptyState kind="folder" heading="h1" className="start" title={msg('Your video library')}>
      <p>{msg('Drop videos or folders here to get started.')}</p>
      <div className="media-empty__actions">
        <button className="btn primary" onClick={open}>
          <Play weight="fill" />
          {msg('Open file')}
        </button>
        <button className="btn" onClick={add}>
          <FolderPlus />
          {msg('Add folder')}
        </button>
      </div>
      <button className="link" onClick={connect}>
        {msg('Connect to a server')}
      </button>
    </MediaEmptyState>
  );
}

type GridProps = {
  items: Item[];
  list?: boolean;
  onPlay: (items: Item[], index: number) => void;
  onMenu: (item: Item, event: MouseEvent<HTMLElement>, items: Item[], index: number) => void;
  previews: boolean;
  onLike: (item: Item) => void;
};
function Preview({ item }: { item: Item }) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <img
        className="hover-preview"
        data-ready="true"
        alt=""
        src={convertFileSrc('0_' + item.id + '_preview', 'thumbnail')}
        onError={e => {
          e.currentTarget.hidden = true;
        }}
      />
    );
  const start = currentPosition(item);
  return (
    <video
      className="hover-preview"
      data-ready={ready}
      muted
      playsInline
      autoPlay
      disablePictureInPicture
      src={convertFileSrc('0_' + item.id, 'preview')}
      onLoadedMetadata={({ currentTarget: v }) => {
        if (start > 0 && start < v.duration) v.currentTime = start;
      }}
      onPlaying={() => setReady(true)}
      onTimeUpdate={({ currentTarget: v }) => {
        if (v.currentTime > start + 15) v.currentTime = start;
      }}
      onEnded={({ currentTarget: v }) => {
        v.currentTime = start;
        void v.play().catch(() => {});
      }}
      onError={() => setFailed(true)}
    />
  );
}

export function Grid({ items, onPlay, onMenu, onLike, list, previews }: GridProps) {
  const timer = useRef(0);
  const [hover, setHover] = useState<number>();
  function leave() {
    window.clearTimeout(timer.current);
    setHover(undefined);
  }
  function enter(id: number) {
    if (!previews) return;
    leave();
    timer.current = window.setTimeout(() => setHover(id), 420);
  }
  useEffect(() => {
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('blur', leave);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('blur', leave);
    };
  }, []);
  return (
    <div className={list ? 'movie-list' : 'movie-grid'}>
      {items.map((item, i) => {
        const elapsed = currentPosition(item);
        return (
          <article
            className="video-item"
            key={item.id}
            onPointerEnter={event => {
              if (event.pointerType === 'mouse') enter(item.id);
            }}
            onPointerLeave={leave}
            onPointerDown={leave}
            onContextMenu={e => {
              e.preventDefault();
              leave();
              onMenu(item, e, items, i);
            }}
          >
            <button
              className="open-video"
              type="button"
              aria-label={item.title}
              onFocus={e => {
                if (e.currentTarget.matches(':focus-visible')) enter(item.id);
              }}
              onBlur={leave}
              onClick={() => onPlay(items, i)}
            >
              <div className="poster">
                <Art item={item} />
                {previews && hover === item.id && <Preview item={item} />}
                <PlayCircle className="hover-play" weight="fill" />
                {item.duration > 0 && <span className="duration">{time(item.duration)}</span>}
                {elapsed > 0 && item.duration > 0 && (
                  <div className="progress">
                    <div style={{ width: (elapsed / item.duration) * 100 + '%' }} />
                  </div>
                )}
              </div>
              <div className="video-copy">
                <strong data-tip={item.title}>{item.title}</strong>
                <small>
                  {[
                    item.folder,
                    item.height > 0 && Math.min(item.width, item.height) + 'p',
                    elapsed > 0 && time(elapsed) + ' / ' + time(item.duration)
                  ]
                    .filter(Boolean)
                    .join(' · ') || '\u00A0'}
                </small>
              </div>
            </button>
            <div className="card-tools">
              <button
                className={'icon heart' + (item.liked ? ' active' : '')}
                aria-label={msg('Favorites') + ' · ' + item.title}
                aria-pressed={item.liked}
                onClick={() => onLike(item)}
              >
                <Heart weight={item.liked ? 'fill' : 'regular'} />
              </button>
              <button
                className="icon"
                aria-label={msg('More') + ' · ' + item.title}
                onClick={event => onMenu(item, event, items, i)}
              >
                <DotsThree weight="bold" />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function Shelf({
  title,
  children,
  action
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="shelf">
      <div className="heading">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function VideoShelf({ title, action, shorts, ...grid }: GridProps & {
  title: string;
  action?: ReactNode;
  shorts?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const scrollBy = useRowWheel(ref, grid.items.length);
  const scroll = (direction: number) => {
    if (ref.current) scrollBy(direction * Math.min(ref.current.clientWidth * 0.86, 1000));
  };
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const update = () => {
      const left = row.scrollLeft > 2;
      const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 2;
      setEdges(previous => previous.left === left && previous.right === right ? previous : { left, right });
    };
    const observer = new ResizeObserver(update);
    observer.observe(row);
    row.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      row.removeEventListener('scroll', update);
    };
  }, [grid.items.length]);

  return (
    <Shelf title={title} action={
      <div className="shelf-actions">
        {action}
        {(edges.left || edges.right) && (
          <div className="shelf-scroll-buttons">
            <button type="button" className="icon" disabled={!edges.left} onClick={() => scroll(-1)}
              aria-label={t('Scroll {value0} left', { value0: title })}><CaretLeft /></button>
            <button type="button" className="icon" disabled={!edges.right} onClick={() => scroll(1)}
              aria-label={t('Scroll {value0} right', { value0: title })}><CaretRight /></button>
          </div>
        )}
      </div>
    }>
      <div
        className={shorts ? 'shelf-row shorts-shelf' : 'shelf-row continue-shelf'}
        ref={ref}
        role="region"
        aria-label={t('{value0} titles', { value0: title })}
        tabIndex={0}
        onKeyDown={event => {
          if (event.target !== event.currentTarget || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
          event.preventDefault();
          scroll(event.key === 'ArrowRight' ? 1 : -1);
        }}
      >
        <Grid {...grid} list={false} />
      </div>
    </Shelf>
  );
}

export function Empty({ filter, retry }: { filter: Filter; retry: () => void }) {
  const type = filter.search
    ? 'search'
    : filter.playlist
      ? 'playlists'
      : filter.kind === 'favorites'
        ? 'favorites'
        : 'folder';
  return (
    <MediaEmptyState
      kind={type}
      title={msg(
        filter.search
          ? 'No matching videos'
          : filter.playlist
            ? 'No videos in this playlist'
            : filter.kind === 'history'
              ? 'No playback history'
              : filter.kind === 'favorites'
                ? 'No favorites yet'
                : 'No videos yet'
      )}
    >
      {!filter.search && type === 'folder' && filter.kind !== 'history' && (
        <button className="btn" onClick={retry}>
          <Video />
          {msg('Scan again')}
        </button>
      )}
    </MediaEmptyState>
  );
}

export function CollectionHeader({
  title,
  count,
  children,
  onCreate,
  onDelete,
  play
}: {
  title: string;
  count?: number | null;
  children?: ReactNode;
  onCreate?: () => void;
  onDelete?: () => void;
  play?: () => void;
}) {
  return (
    <header className="content-heading collection-title">
      <div>
        <h1>{title}</h1>
        {count !== undefined && <p>{count === null ? msg('Loading…') : t('{count} items', { count })}</p>}
      </div>
      <div className="heading-controls">
        {play && (
          <button className="btn primary" onClick={play}>
            <Play weight="fill" />
            {msg('Play all')}
          </button>
        )}
        {onCreate && (
          <button className="btn" onClick={onCreate}>
            <Plus />
            {msg('New playlist')}
          </button>
        )}
        {onDelete && (
          <button
            className="icon"
            onClick={onDelete}
            data-tip={msg('Delete playlist')}
            aria-label={msg('Delete playlist')}
          >
            <Trash />
          </button>
        )}
        {children}
      </div>
    </header>
  );
}
