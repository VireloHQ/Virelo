import { useEffect, useState, type ReactNode } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import {
  ClockCounterClockwise,
  DotsThree,
  FilmStrip,
  FolderPlus,
  Heart,
  ListPlus,
  Play,
  PlayCircle,
  Plus,
  Trash,
  Video
} from '@phosphor-icons/react';
import { MediaEmptyState } from '@virelo/web-ui/components/MediaEmptyState.tsx';
import { currentPosition, time, type Filter, type Video as Item } from './model';
import { msg } from './i18n';
import icon from '../../src-tauri/icons/128x128.png';
import './library.css';

export function cover(item: Item, remote?: number) {
  return convertFileSrc((remote || 0) + '_' + item.id + '_' + Math.trunc(item.modified), 'thumbnail');
}
export function Art({ item, remote, priority = false }: { item: Item; remote?: number; priority?: boolean }) {
  const [missing, setMissing] = useState(false);
  const url = cover(item, remote);
  useEffect(() => setMissing(false), [url]);
  return (
    <div className="art">
      <FilmStrip weight="thin" />
      {!missing && (
        <img
          key={url}
          loading={priority ? 'eager' : 'lazy'}
          draggable={false}
          src={url}
          alt=""
          onError={() => setMissing(true)}
        />
      )}
    </div>
  );
}
export function Start({ open, add, connect }: { open: () => void; add: () => void; connect: () => void }) {
  return (
    <section className="start">
      <div className="film-stack" aria-hidden="true">
        <div />
        <div />
        <div>
          <img src={icon} alt="" />
        </div>
      </div>
      <h1>{msg('Your video library')}</h1>
      <p>{msg('Drop videos or folders here to get started.')}</p>
      <div className="actions">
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
    </section>
  );
}

type GridProps = {
  items: Item[];
  remote?: number;
  list?: boolean;
  onPlay: (items: Item[], index: number) => void;
  onMenu: (item: Item) => void;
  onLike: (item: Item) => void;
};
export function Grid({ items, remote, onPlay, onMenu, onLike, list }: GridProps) {
  return (
    <div className={list ? 'movie-list' : 'movie-grid'}>
      {items.map((item, i) => {
        const elapsed = currentPosition(item);
        return (
          <article
            className="video-item"
            key={item.id}
            onContextMenu={e => {
              e.preventDefault();
              onMenu(item);
            }}
          >
            <button
              className="open-video"
              type="button"
              aria-label={item.title}
              onClick={() => onPlay(items, i)}
            >
              <div className="poster">
                <Art item={item} remote={remote} />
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
                onClick={() => onMenu(item)}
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
export function Resume({
  item,
  remote,
  play,
  add
}: {
  item: Item;
  remote?: number;
  play: () => void;
  add: () => void;
}) {
  const pct = item.duration > 0 ? Math.round((item.position / item.duration) * 100) : 0;
  return (
    <section className="resume-feature">
      <Art item={item} remote={remote} priority />
      <div className="resume-copy">
        <div>
          <ClockCounterClockwise size={18} />
          {msg('Continue watching')}
        </div>
        <h1>{item.title}</h1>
        <div className="resume-line">
          <div className="progress">
            <div style={{ width: pct + '%' }} />
          </div>
          {time(item.position)} / {time(item.duration)}
        </div>
        <div className="actions">
          <button className="btn primary" onClick={play}>
            <Play weight="fill" />
            {msg('Resume')}
          </button>
          <button
            className="icon"
            data-tip={msg('Add to playlist')}
            aria-label={msg('Add to playlist')}
            onClick={add}
          >
            <ListPlus />
          </button>
        </div>
      </div>
    </section>
  );
}

export function Empty({ filter, retry, remote }: { filter: Filter; retry: () => void; remote?: number }) {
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
          {msg(remote ? 'Refresh' : 'Scan again')}
        </button>
      )}
    </MediaEmptyState>
  );
}

export function CollectionHeader({
  title,
  count,
  onCreate,
  onDelete,
  play
}: {
  title: string;
  count?: number;
  onCreate?: () => void;
  onDelete?: () => void;
  play?: () => void;
}) {
  return (
    <div className="heading collection-title">
      <h1>
        {title}
        {count !== undefined && <small>{count}</small>}
      </h1>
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
    </div>
  );
}
