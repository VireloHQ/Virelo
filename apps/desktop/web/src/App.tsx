import { Choice } from './Choice';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowsClockwise,
  Broadcast,
  FilmStrip,
  CaretRight,
  ClockCounterClockwise,
  Desktop,
  FileVideo,
  FolderOpen,
  FolderPlus,
  Gear,
  HardDrives,
  Heart,
  House,
  List,
  ListBullets,
  MonitorPlay,
  MagnifyingGlass,
  MinusCircle,
  Play,
  PlayCircle,
  PencilSimple,
  Plug,
  Plus,
  SignOut,
  SquaresFour,
  SidebarSimple,
  Trash,
  X
} from '@phosphor-icons/react';
import { sources, catalog, folders, files, invoke, useEvent } from './bridge';
import { msg, useLocale } from './i18n';
import { type Filter, type Folder, type Video, type Playlist, readableSize, time } from './model';
import { Art, Grid, Start, CollectionHeader, Empty, Shelf, VideoShelf } from './Library';
import { MediaActionMenu } from '@virelo/web-ui/components/MediaActionMenu.tsx';
import { ExplorerDivider } from '@virelo/web-ui/components/ExplorerDivider.tsx';
import { usePreviewEnabled } from '@virelo/web-ui/hooks/usePreviewEnabled.ts';
import type { MouseEvent } from 'react';
import { type Connection } from './Servers';
import type { FullPlayback } from './Player';
import { libraryFolderChildren } from '@virelo/web-ui/utils/library-folder-children.ts';
import type { FolderEntry } from '@virelo/core/media';
import { AppearanceContext } from './components/AppearanceProvider';
import { appearanceVariables, normalizeAppearance, type Appearance } from '../../../server/src/appearance';
import icon from '../../src-tauri/icons/128x128.png';
import { convertFileSrc } from '@tauri-apps/api/core';
import './shell.css';

const Player = lazy(() => import('./Player').then(m => ({ default: m.Player })));
const Manage = lazy(() => import('./Servers').then(m => ({ default: m.Manage })));
const Full = lazy(() => import('./Servers').then(m => ({ default: m.Full })));
const Connect = lazy(() => import('./Servers').then(m => ({ default: m.Connect })));
const Preferences = lazy(() => import('./Preferences').then(m => ({ default: m.Preferences })));
const defaultSidebarWidth = (available: number) => available <= 1000 ? 192 : 226;
function applySidebarWidth(width: number) {
  document.documentElement.style.setProperty('--desktop-sidebar-width', width + 'px');
}
type Route =
  | 'home'
  | 'library'
  | 'favorites'
  | 'history'
  | 'playlists'
  | 'settings'
  | 'connect'
  | 'server'
  | 'full'
  | 'tv'
  | 'shorts';
const entries = [
  ['home', 'Home', House],
  ['library', 'Library', SquaresFour],
  ['favorites', 'Favorites', Heart],
  ['playlists', 'Playlists', ListBullets],
  ['history', 'History', ClockCounterClockwise],
  ['shorts', 'Shorts', FilmStrip],
  ['tv', 'Live TV', Broadcast]
] as const;
type DialogState = {
  kind: 'details' | 'new' | 'rename' | 'pick' | 'delete' | 'forget' | 'history';
  ids?: number[];
  video?: Video;
  folder?: Folder;
};
type Showing = {
  shorts?: boolean;
  shuffleShorts?: boolean;
  playAll?: boolean;
  sourcePlaylist?: number;
  key: number;
  items: Video[];
  start: number;
  remote?: number;
  fromStart: boolean;
  viewer?: FullPlayback;
  appearance?: Appearance;
};
function tvUrl(lang: string, look: Appearance) {
  const params = new URLSearchParams({ lang, accent: look.accentColor, style: look.controllerStyle });
  return convertFileSrc('tv.html', 'virelotv') + '?' + params;
}
let mediaKey = 0;

function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onCancel={e => {
        e.preventDefault();
        close();
      }}
      onClick={e => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="heading">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label={msg('Close')}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
function appearance() {
  try {
    return normalizeAppearance(JSON.parse(localStorage.getItem('virelo.desktop.appearance') || '{}'));
  } catch {
    return normalizeAppearance(null);
  }
}

export function App() {
  const locale = useLocale();
  const previews = usePreviewEnabled();
  const [look, setLook] = useState(appearance);
  const [page, setPage] = useState<Route>('home'),
    [folder, setFolder] = useState<number>(),
    [playlist, setPlaylist] = useState<number>();
  const [connection, setConnection] = useState<Connection>(),
    [online, setOnline] = useState(false);
  const [address, setAddress] = useState('');
  const remote = online ? connection?.id : undefined;
  const [sourcesList, setSources] = useState<Folder[]>([]),
    [lists, setLists] = useState<Playlist[]>([]);
  const [localFolders, setLocalFolders] = useState<Folder[]>([]);
  const [directory, setDirectory] = useState<string>();
  const [tree, setTree] = useState<FolderEntry[]>([]);
  const [items, setItems] = useState<Video[]>([]),
    [total, setTotal] = useState(0);
  const [resume, setResume] = useState<Video[]>([]);
  const [portrait, setPortrait] = useState<Video[]>([]);
  const [refresh, setRefresh] = useState(0),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [list, setList] = useState(() => localStorage.getItem('virelo.desktop.layout') === 'list');
  const [sort, setSort] = useState('newest'),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState('');
  const [showing, setShowing] = useState<Showing>();
  const activeLook = showing?.appearance ?? look;
  const [mini, setMini] = useState(false);
  const [librarySidebarCollapsed, setLibrarySidebarCollapsed] = useState(
    () =>
      (localStorage.getItem('virelo.desktop.sidebar') ?? (innerWidth < 1050 ? 'closed' : 'open')) === 'closed'
  );
  const [pip, setPip] = useState(false);
  const [hideSidebarOnPlayback, setHideSidebarOnPlayback] = useState(
    () => localStorage.getItem('virelo.desktop.hide-sidebar-on-playback') !== 'no'
  );
  const [playbackSidebar, setPlaybackSidebar] = useState<{ key: number; collapsed: boolean }>();
  const playbackKey = showing && !showing.viewer && !mini && !pip ? showing.key : undefined;
  const collapsed = playbackKey === undefined
    ? librarySidebarCollapsed
    : playbackSidebar?.key === playbackKey
      ? playbackSidebar.collapsed
      : hideSidebarOnPlayback || librarySidebarCollapsed;
  const sidebarToggle = (
    <button
      className="icon sidebar-toggle"
      aria-expanded={!collapsed}
      aria-controls="desktop-sidebar"
      aria-label={msg(collapsed ? 'Show sidebar' : 'Hide sidebar')}
      onClick={() => {
        if (playbackKey !== undefined) {
          setPlaybackSidebar({ key: playbackKey, collapsed: !collapsed });
        } else {
          localStorage.setItem('virelo.desktop.sidebar', collapsed ? 'open' : 'closed');
          setLibrarySidebarCollapsed(!collapsed);
        }
      }}
    >
      <SidebarSimple />
    </button>
  );
  const obscured = !!showing && !mini && (!pip || !!showing.viewer);
  const [dialog, setDialog] = useState<DialogState>();
  const [context, setContext] = useState<{
    video: Video;
    items: Video[];
    index: number;
    anchor: HTMLElement;
    position: { x: number; y: number; keyboard: boolean };
  }>();
  const [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const [scan, setScan] = useState<number>(),
    [drag, setDrag] = useState(false);
  const [serverScan, setServerScan] = useState<{ remote: number }>();
  const input = useRef<HTMLInputElement>(null),
    scroller = useRef<HTMLDivElement>(null),
    timed = useRef(0);
  const portraitRefresh = useRef(0);
  const generation = useRef(0);
  const refreshAll = useCallback(() => setRefresh(n => n + 1), []);
  const inform = useCallback((text: string) => {
    clearTimeout(timed.current);
    setNotice(text);
    timed.current = window.setTimeout(() => setNotice(''), 4800);
  }, []);
  const fail = useCallback(
    (e: unknown) => {
      if (e === 'cancelled') return;
      if (e === 'signed-out') {
        setConnection(undefined);
        setOnline(false);
        setServerScan(undefined);
        setShowing(undefined);
        setDialog(undefined);
        setPage('home');
        setFolder(undefined);
        setPlaylist(undefined);
        setItems([]);
        setSources([]);
        setLists([]);
        setResume([]);
      }
      inform(String(e));
    },
    [inform]
  );
  function updateAppearance(value: Appearance) {
    setLook(value);
    localStorage.setItem('virelo.desktop.appearance', JSON.stringify(value));
  }
  useEffect(() => {
    document.documentElement.lang = locale;
    void invoke('locale', { code: locale });
  }, [locale]);
  useEffect(() => {
    for (const [name, value] of Object.entries(appearanceVariables(activeLook.accentColor)))
      document.documentElement.style.setProperty(name, value);
  }, [activeLook]);
  function go(route: Route, id?: number) {
    if (obscured && !showing?.viewer) setMini(true);
    setContext(undefined);
    setDirectory(undefined);
    setTree([]);
    setNotice('');
    setPage(route);
    setFolder(route === 'library' ? id : undefined);
    setPlaylist(route === 'playlists' ? id : undefined);
    setSearch('');
    setQuery('');
    setError('');
    setDialog(undefined);
    setAddress('');
    scroller.current?.scrollTo(0, 0);
  }
  function switchSource(useServer: boolean) {
    generation.current++;
    setShowing(undefined);
    setMini(false);
    setOnline(useServer);
    setServerScan(undefined);
    setItems([]);
    setResume([]);
    setPortrait([]);
    setSources([]);
    setLists([]);
    setTotal(0);
    setLoading(true);
    go('home');
    refreshAll();
  }
  function connect(value: string) {
    go('connect');
    setAddress(value);
  }
  function enter(server: Connection) {
    setConnection(server);
    switchSource(true);
  }
  function logout() {
    if (connection) void invoke('disconnect', { remote: connection.id }).catch(fail);
    setConnection(undefined);
    switchSource(false);
  }
  useEffect(() => {
    if (!connection || showing?.viewer) return;
    let alive = true,
      pending = false,
      misses = 0;
    async function verify() {
      if (pending) return;
      pending = true;
      try {
        await invoke('check_session', { remote: connection!.id });
        misses = 0;
      } catch (e) {
        if (alive && (e === 'signed-out' || e === 'permission' || ++misses >= 3)) fail('signed-out');
      } finally {
        pending = false;
      }
    }
    const id = setInterval(verify, showing?.remote ? 2500 : 15000);
    window.addEventListener('focus', verify);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener('focus', verify);
    };
  }, [connection, showing?.remote, showing?.viewer, fail]);
  const kind = page === 'favorites' ? 'favorites' : page === 'history' ? 'history' : undefined;
  const browse = page === 'home' || page === 'library' || !!kind || !!playlist;
  const filter: Filter = useMemo(
    () => ({
      kind,
      folder,
      playlist,
      directory,
      search: query,
      sort: page === 'history' ? 'played' : page === 'home' ? (remote ? 'newest' : 'added') : sort,
      limit: page === 'home' ? 12 : 100
    }),
    [kind, folder, playlist, directory, query, page, sort, remote]
  );
  const active = lists.find(l => l.id === playlist);
  const library = sourcesList.find(l => l.id === folder);
  const children = useMemo(
    () => (folder ? libraryFolderChildren(tree, sourcesList, folder, directory ?? null) : []),
    [folder, tree, sourcesList, directory]
  );
  useEffect(() => {
    if (!folder) return;
    let current = true;
    void invoke<FolderEntry[]>('subfolders', { remote, id: folder })
      .then(rows => {
        if (current) setTree(rows);
      })
      .catch(e => {
        if (current) fail(e);
      });
    return () => {
      current = false;
    };
  }, [folder, remote, refresh, fail]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 155);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (obscured || !(browse || page === 'playlists' || page === 'settings')) return;
    const seq = ++generation.current;
    setError('');
    setLoading(true);
    void Promise.all([
      sources(remote),
      browse ? catalog(filter, remote) : null,
      page === 'home' ? catalog({ kind: 'resume', sort: 'played', limit: 8 }, remote) : null,
      remote && page === 'settings' ? sources() : null,
      page === 'home' ? catalog({ kind: 'shorts', sort: 'random', limit: 6 }, remote).catch(() => null) : null
    ])
      .then(([[folders, playlists], data, recent, local, shorts]) => {
        if (seq !== generation.current) return;
        setSources(folders);
        if (local) setLocalFolders(local[0]);
        setLists(playlists);
        setItems(data?.items ?? []);
        setTotal(data?.total ?? 0);
        setResume(recent?.items ?? []);
        setPortrait(shorts?.items ?? []);
      })
      .catch(e => {
        if (seq === generation.current) {
          setError(String(e));
          fail(e);
        }
      })
      .finally(() => {
        if (seq === generation.current) setLoading(false);
      });
    return () => {
      generation.current++;
    };
  }, [filter, remote, refresh, obscured, page, browse, fail]);
  function show(
    videos: Video[],
    index: number,
    source = remote,
    fromStart = false,
    playAll = false,
    shorts = false,
    shuffleShorts = false
  ) {
    if (!videos.length) return;
    if (source && !connection?.play) {
      fail('permission');
      return;
    }
    setDialog(undefined);
    setMini(false);
    const sourcePlaylist =
      active && videos.length === active.count && !filter.search && (videos === items || playAll)
        ? active.id
        : undefined;
    setShowing({
      items: videos,
      start: index,
      key: ++mediaKey,
      remote: source,
      fromStart,
      playAll,
      shorts,
      shuffleShorts,
      sourcePlaylist
    });
  }
  function playShorts(videos: Video[], index: number, shuffle = false) {
    if (!videos.length) {
      inform('No Shorts yet');
      return;
    }
    const fromStart = localStorage.getItem('virelo.desktop.resume-shorts') !== 'yes';
    show(videos, index, remote, fromStart, false, true, shuffle);
  }
  async function shortsFeed() {
    const seq = generation.current;
    try {
      const landscape = localStorage.getItem('virelo.desktop.shorts-landscape') === 'yes';
      const source = await catalog(
        { kind: remote || !landscape ? 'shorts' : undefined, sort: 'random', limit: 200 },
        remote
      );
      if (seq !== generation.current) return;
      if (!source.items.length) {
        go('shorts');
        return;
      }
      const first = source.items[0].id;
      const ordered = [...source.items].sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id);
      playShorts(ordered, ordered.findIndex(video => video.id === first), true);
    } catch (e) {
      fail(e);
    }
  }
  function localOpen(videos: Video[]) {
    if (!videos.length) return;
    setMini(false);
    setDialog(undefined);
    setShowing({ items: videos, start: 0, key: ++mediaKey, fromStart: false });
  }
  function incoming() {
    setDrag(false);
    void invoke<Video[]>('incoming').then(localOpen).catch(fail);
  }
  useEvent('open-request', incoming);
  useEvent<FullPlayback & { items: Video[]; start: number; appearance: Appearance; shorts: boolean }>(
    'full-play',
    data => {
      const { items, start, appearance, shorts, ...viewer } = data;
      setDialog(undefined);
      setMini(false);
      setShowing({
        items,
        start,
        appearance: normalizeAppearance(appearance),
        shorts,
        viewer,
        key: ++mediaKey,
        fromStart: false
      });
    }
  );
  useEvent<number>('full-ended', key => {
    setShowing(old => (old?.viewer?.key === key ? undefined : old));
  });
  useEvent('tauri://drag-enter', () => setDrag(true));
  useEvent('tauri://drag-leave', () => setDrag(false));
  useEvent('tauri://drag-drop', () => setDrag(false));
  useEvent<[number, number]>('scan-progress', ([, count]) => {
    setScan(count);
    if (count === 256 && !online) refreshAll();
  });
  useEvent<[number, string | null]>('scan-finished', ([, issue]) => {
    setScan(undefined);
    if (issue) fail(issue);
    if (!online) refreshAll();
  });
  useEffect(() => {
    if (!serverScan || serverScan.remote !== remote) return;
    let active = true;
    let timer = 0;
    async function checkScan() {
      try {
        const running = await invoke<boolean>('remote_scan_running', { remote });
        if (!active) return;
        if (running) {
          timer = window.setTimeout(checkScan, 1000);
        } else {
          setServerScan(pending => pending === serverScan ? undefined : pending);
          refreshAll();
        }
      } catch (error) {
        if (!active) return;
        setServerScan(pending => pending === serverScan ? undefined : pending);
        fail(error);
      }
    }
    void checkScan();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [serverScan, remote, refreshAll, fail]);
  useEvent<[number, number, number, number]>('metadata', ([id, duration, width, height]) => {
    if (remote) return;
    setItems(old => old.map(v => (v.id === id ? { ...v, duration, width, height } : v)));
    // Portrait eligibility may first become known while the Home cards load.
    if (page === 'home' && !obscured && width > 0 && height >= width) {
      window.clearTimeout(portraitRefresh.current);
      portraitRefresh.current = window.setTimeout(refreshAll, 200);
    }
  });
  useEffect(() => () => window.clearTimeout(portraitRefresh.current), [page, obscured, remote]);
  useEffect(incoming, []);
  async function more(all = false, shorts = false) {
    const seq = generation.current;
    const videos = [...items];
    setBusy(true);
    try {
      let n = total;
      do {
        const part = await catalog({ ...filter, limit: all ? 200 : 100, offset: videos.length }, remote);
        if (seq !== generation.current) return;
        if (!part.items.length) break;
        n = part.total;
        videos.push(...part.items);
      } while (all && videos.length < n && videos.length < 10000);
      if (shorts) playShorts(videos, 0);
      else if (all) show(videos, 0, remote, !!playlist, true);
      else {
        setTotal(n);
        setItems(videos);
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  function open() {
    void files().then(localOpen).catch(fail);
  }
  function add() {
    void folders()
      .then(id => {
        if (id != null) {
          if (online) switchSource(false);
          go('library', id);
          refreshAll();
        }
      })
      .catch(fail);
  }
  function saveServerFolder() {
    if (remote === undefined) return;
    void invoke<boolean>('save_server_folder', { remote })
      .then(saved => {
        if (!saved) return;
        refreshAll();
        setServerScan({ remote });
      })
      .catch(fail);
  }
  function onLike(item: Video, liked = !item.liked, source = remote) {
    void invoke('favorite', { remote: source, id: item.id, liked })
      .then(() => {
        if (source === remote) {
          setItems(old => old.map(v => (v.id === item.id ? { ...v, liked } : v)));
          if (page === 'favorites' && !obscured) refreshAll();
        }
        setShowing(old =>
          old ? { ...old, items: old.items.map(v => (v.id === item.id ? { ...v, liked } : v)) } : undefined
        );
      })
      .catch(fail);
  }
  function edit(
    action: 'create' | 'rename' | 'add' | 'remove' | 'delete' | 'replace',
    target?: Playlist,
    name?: string,
    selection?: number[]
  ) {
    const ids = selection ?? dialog?.ids ?? (dialog?.video ? [dialog.video.id] : []);
    setDialog(undefined);
    void invoke('playlist', { remote, action, id: target?.id, revision: target?.revision, name, ids })
      .then(() => {
        if (action === 'delete') go('playlists');
        inform(action === 'delete' ? 'Playlist deleted' : 'Saved');
        refreshAll();
      })
      .catch(fail);
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (dialog || showing?.viewer || !(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        if (e.shiftKey && !obscured) add();
        else open();
      }
      if (e.key.toLowerCase() === 'f' && !obscured) {
        e.preventDefault();
        go('library');
        requestAnimationFrame(() => input.current?.focus());
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const grid = {
    remote,
    previews: !showing && !dialog && !context && (!remote || !!connection?.play) && previews,
    onLike,
    onPlay: (videos: Video[], index: number) => show(videos, index),
    onMenu: (video: Video, event: MouseEvent<HTMLElement>, items: Video[], index: number) => {
      const anchor =
        event.currentTarget.closest('button') ??
        event.currentTarget.querySelector('button') ??
        event.currentTarget;
      const rect = anchor.getBoundingClientRect();
      const keyboard = !event.clientX && !event.clientY;
      setContext({
        video,
        items,
        index,
        anchor,
        position: {
          x: keyboard ? rect.x + 8 : event.clientX,
          y: keyboard ? rect.y + 10 : event.clientY,
          keyboard
        }
      });
    }
  };
  const action = dialog?.video;
  const waiting = <div className="purpose-loader" role="status" aria-label={msg('Loading…')} />;
  const noLibrary = page === 'home' && !remote && !loading && !sourcesList.length && !error;
  const title = filter.search
    ? msg('Search results')
    : (active?.name ?? library?.name ?? msg(entries.find(e => e[0] === page)?.[1] ?? 'Library'));
  const dialogTitle =
    dialog &&
    msg(
      {
        details: 'Video information',
        new: 'New playlist',
        rename: 'Rename',
        pick: 'Add to playlist',
        delete: 'Delete playlist',
        forget: 'Remove folder',
        history: 'Clear watch history'
      }[dialog.kind]
    );

  return (
    <AppearanceContext.Provider value={{ value: activeLook }}>
      <div
        className="shell app-shell"
        data-collapsed={collapsed}
        hidden={obscured && !!showing?.viewer}
        data-watching={obscured}
        data-mini={!!showing && mini}
      >
        <aside className="sidebar" id="desktop-sidebar" aria-label={msg('Navigation')} inert={collapsed}>
          <div className="sidebar-heading">
            <button className="brand" onClick={() => go('home')}>
              <img src={icon} alt="" />
              Virelo
            </button>
            {sidebarToggle}
          </div>
          <nav>
            {entries.map(([id, label, Icon]) => (
              <button
                key={id}
                aria-current={
                  (showing?.shorts && !mini ? id === 'shorts' : page === id && !folder) ? 'page' : undefined
                }
                onClick={() => (id === 'shorts' ? void shortsFeed() : go(id))}
              >
                <Icon weight={page === id && !folder ? 'fill' : 'regular'} />
                {msg(label)}
              </button>
            ))}
          </nav>
          <div className="sidebar-middle">
            <div className="group-title">
              {msg('Folders')}
              {!remote && (
                <button
                  className="icon"
                  onClick={add}
                  data-tip={msg('Add folder')}
                  aria-label={msg('Add folder')}
                >
                  <Plus />
                </button>
              )}
            </div>
            <nav>
              {sourcesList.map(f => (
                <button
                  aria-current={folder === f.id ? 'page' : undefined}
                  key={f.id}
                  aria-label={f.name}
                  onClick={() => go('library', f.id)}
                >
                  <FolderOpen />
                  <span>{f.name}</span>
                  {f.count >= 0 && <small>{f.count}</small>}
                </button>
              ))}
            </nav>
            {!remote && !sourcesList.length && (
              <button className="muted-action" onClick={add}>
                <FolderPlus />
                {msg('Add folder')}
              </button>
            )}
          </div>
          <nav className="side-bottom">
            <button aria-current={page === 'full' ? 'page' : undefined} onClick={() => go('full')}>
              <MonitorPlay />
              {msg('Full Virelo')}
            </button>
            {connection && (
              <>
                <button aria-current={!online ? 'location' : undefined} onClick={() => switchSource(false)}>
                  <Desktop />
                  {msg('On this device')}
                </button>
                <button aria-current={online ? 'location' : undefined} onClick={() => switchSource(true)}>
                  <span className="online-dot" />
                  <span>{connection.name}</span>
                </button>
              </>
            )}
            <button aria-current={page === 'connect' ? 'page' : undefined} onClick={() => connect('')}>
              <Plug />
              {msg('Connect to server')}
            </button>
            {connection && (
              <button onClick={logout}>
                <SignOut />
                {msg('Disconnect')}
              </button>
            )}
            <button aria-current={page === 'server' ? 'page' : undefined} onClick={() => go('server')}>
              <HardDrives />
              {msg('Local server')}
            </button>
            <button aria-current={page === 'settings' ? 'page' : undefined} onClick={() => go('settings')}>
              <Gear />
              {msg('Settings')}
            </button>
          </nav>
        </aside>
        <ExplorerDivider
          className="sidebar-divider"
          label={msg('Resize sidebar')}
          controls="desktop-sidebar"
          storageKey="virelo.desktop.sidebar-width"
          minimum={180}
          maximum={400}
          contentMinimum={520}
          defaultWidth={defaultSidebarWidth}
          onWidthChange={applySidebarWidth}
        />
        <div className="workspace">
          <div className="top">
            {collapsed && sidebarToggle}
            <div className="search-bar">
              <MagnifyingGlass />
              <input
                ref={input}
                aria-label={msg('Search videos')}
                type="search"
                placeholder={msg('Search videos')}
                value={search}
                onChange={e => {
                  if (page !== 'library' || folder) go('library');
                  setSearch(e.target.value);
                }}
              />
              {!search && <kbd>{navigator.userAgent.includes('Macintosh') ? '⌘ F' : 'Ctrl F'}</kbd>}
              {search && (
                <button
                  className="icon"
                  aria-label={msg('Clear search')}
                  onClick={() => {
                    setSearch('');
                    input.current?.focus();
                  }}
                >
                  <X />
                </button>
              )}
            </div>
            {scan !== undefined && (
              <span className="scan">
                {msg('Scanning…')} {scan}
              </span>
            )}
            {remote && (
              <span className="server-name" data-tip={connection?.address}>
                {connection?.address}
              </span>
            )}
            <button className="btn open" onClick={open}>
              <FileVideo />
              {msg('Open file')}
            </button>
            {!remote && (
              <button
                className="icon"
                onClick={add}
                aria-label={msg('Add folder')}
                data-tip={msg('Add folder')}
              >
                <FolderPlus />
              </button>
            )}
            {remote && connection?.canAdd && (
              <button
                className="icon"
                onClick={saveServerFolder}
                aria-label={msg('Add server folder')}
                data-tip={msg('Add server folder')}
              >
                <FolderPlus />
              </button>
            )}
          </div>
          <main className="content" ref={scroller}>
            <Suspense fallback={waiting}>
              {page === 'shorts' ? (
                <div className="state">
                  <FilmStrip />
                  <h2>{msg('No Shorts yet')}</h2>
                  <button className="btn" onClick={() => go('library')}>
                    {msg('Browse library')}
                  </button>
                  {!remote && (
                    <button className="link" onClick={() => go('settings')}>
                      {msg('Settings')}
                    </button>
                  )}
                </div>
              ) : page === 'tv' && !obscured ? (
                <iframe
                  title={msg('Live TV')}
                  className="tv-frame"
                  sandbox="allow-scripts allow-same-origin allow-forms"
                  allowFullScreen
                  referrerPolicy="no-referrer"
                  src={tvUrl(locale, look)}
                />
              ) : page === 'tv' ? null : page === 'full' ? (
                <Full connection={connection} playing={!!showing} />
              ) : page === 'connect' ? (
                <Connect address={address} onDone={enter} />
              ) : page === 'server' ? (
                <Manage connect={connect} />
              ) : page === 'settings' ? (
                <Preferences
                  folders={remote ? localFolders : sourcesList}
                  full={() => go('full')}
                  add={add}
                  remove={folder => setDialog({ kind: 'forget', folder })}
                  clear={() => setDialog({ kind: 'history' })}
                  error={fail}
                  appearance={look}
                  setAppearance={updateAppearance}
                  hideSidebarOnPlayback={hideSidebarOnPlayback}
                  setHideSidebarOnPlayback={enabled => {
                    localStorage.setItem('virelo.desktop.hide-sidebar-on-playback', enabled ? 'yes' : 'no');
                    setHideSidebarOnPlayback(enabled);
                  }}
                />
              ) : error ? (
                <div className="state">
                  <p>{msg(error)}</p>
                  <button className="btn" onClick={refreshAll}>
                    {msg('Try again')}
                  </button>
                </div>
              ) : loading && items.length === 0 && lists.length === 0 ? (
                waiting
              ) : noLibrary ? (
                <Start open={open} add={add} connect={() => connect('')} />
              ) : page === 'playlists' && !playlist ? (
                <>
                  <CollectionHeader title={title} onCreate={() => setDialog({ kind: 'new' })} />
                  {lists.length ? (
                    <div className="playlists">
                      {lists.map(l => (
                        <button key={l.id} onClick={() => go('playlists', l.id)}>
                          <ListBullets />
                          <span>{l.name}</span>
                          <small>{l.count}</small>
                          <CaretRight />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="state">
                      <ListBullets />
                      <h2>{msg('No playlists yet')}</h2>
                      <button className="btn" onClick={() => setDialog({ kind: 'new' })}>
                        {msg('New playlist')}
                      </button>
                    </div>
                  )}
                </>
              ) : page === 'home' ? (
                <>
                  {resume.length > 0 && (
                    <VideoShelf {...grid} title={msg('Continue watching')} items={resume} />
                  )}
                  {portrait.length > 0 && (
                    <VideoShelf
                      {...grid}
                      title={msg('Shorts')}
                      items={portrait}
                      onPlay={playShorts}
                      portrait
                      action={
                        <button className="link" onClick={() => void shortsFeed()}>
                          {msg('Play as Shorts')}
                          <CaretRight />
                        </button>
                      }
                    />
                  )}
                  <Shelf
                    title={msg('Recently added')}
                    action={
                      <button className="link" onClick={() => go('library')}>
                        {msg('View all')}
                        <CaretRight />
                      </button>
                    }
                  >
                    {items.length ? (
                      <Grid {...grid} items={items} />
                    ) : (
                      <Empty
                        filter={filter}
                        retry={() => (remote ? refreshAll() : void invoke('rescan').catch(fail))}
                        remote={remote}
                      />
                    )}
                  </Shelf>
                </>
              ) : (
                <>
                  <CollectionHeader
                    title={title}
                    count={remote ? undefined : total}
                    onDelete={active ? () => setDialog({ kind: 'delete' }) : undefined}
                    play={items.length && !busy ? () => void more(true) : undefined}
                  />
                  <div className="toolbar">
                    {active && (
                      <button className="btn" onClick={() => setDialog({ kind: 'rename' })}>
                        <PencilSimple />
                        {msg('Rename')}
                      </button>
                    )}
                    {items.length > 0 && (
                      <button className="btn" disabled={busy} onClick={() => void more(true, true)}>
                        <FilmStrip />
                        {msg('Play as Shorts')}
                      </button>
                    )}
                    {!playlist && page !== 'history' && (
                      <Choice
                        label={msg('Sort')}
                        value={sort}
                        onChange={setSort}
                        options={['newest', 'oldest', 'name', 'duration'].map((v, i) => [
                          v,
                          msg(['Newest', 'Oldest', 'Title', 'Longest'][i])
                        ])}
                      />
                    )}
                    <button
                      className="icon"
                      aria-label={msg(remote ? 'Refresh' : 'Scan now')}
                      onClick={() => {
                        refreshAll();
                        if (!remote) void invoke('rescan').catch(fail);
                      }}
                    >
                      <ArrowsClockwise />
                    </button>
                    <div className="toggle">
                      <button
                        className="icon"
                        aria-label={msg('Grid')}
                        aria-pressed={!list}
                        onClick={() => {
                          setList(false);
                          localStorage.setItem('virelo.desktop.layout', 'grid');
                        }}
                      >
                        <SquaresFour />
                      </button>
                      <button
                        className="icon"
                        aria-label={msg('List')}
                        aria-pressed={list}
                        onClick={() => {
                          setList(true);
                          localStorage.setItem('virelo.desktop.layout', 'list');
                        }}
                      >
                        <List />
                      </button>
                    </div>
                  </div>
                  {library && (directory || children.length > 0) && (
                    <section className="directories">
                      {directory && (
                        <nav aria-label={msg('Folders')}>
                          <button onClick={() => setDirectory(undefined)}>{library.name}</button>
                          {directory.split('/').map((part, i, all) => (
                            <span key={i}>
                              <CaretRight aria-hidden="true" />
                              <button
                                aria-current={i === all.length - 1 ? 'location' : undefined}
                                onClick={() => setDirectory(all.slice(0, i + 1).join('/'))}
                              >
                                {part}
                              </button>
                            </span>
                          ))}
                        </nav>
                      )}
                      <div>
                        {children.map(child => (
                          <button key={child.folder} onClick={() => setDirectory(child.folder)}>
                            <FolderOpen />
                            <span>{child.name}</span>
                            <small>{child.count}</small>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {items.length ? (
                    <Grid {...grid} items={items} list={list} />
                  ) : (
                    !children.length && (
                      <Empty
                        filter={filter}
                        retry={() => (remote ? refreshAll() : void invoke('rescan').catch(fail))}
                        remote={remote}
                      />
                    )
                  )}
                  {items.length < total && (
                    <button className="btn more" disabled={busy} onClick={() => void more()}>
                      {msg('Show more')}
                    </button>
                  )}
                </>
              )}
            </Suspense>
          </main>
        </div>
      </div>
      {showing && (
        <Suspense fallback={waiting}>
          <Player
            key={showing.key}
            items={showing.items}
            shorts={showing.shorts}
            shuffleShorts={showing.shuffleShorts}
            addToPlaylist={
              !showing.viewer && showing.remote === remote
                ? video => setDialog({ kind: 'pick', video })
                : undefined
            }
            sidebarToggle={!showing.viewer ? sidebarToggle : null}
            playlistName={showing.sourcePlaylist === active?.id ? active?.name : undefined}
            onSaveQueue={
              !showing.viewer && showing.items.every(item => item.id > 0) && remote === showing.remote
                ? ids => setDialog({ kind: 'new', ids })
                : undefined
            }
            onSaveOrder={
              active && active.id === showing.sourcePlaylist && !showing.viewer && showing.remote === remote
                ? ids => edit('replace', active, undefined, ids)
                : undefined
            }
            playAll={showing.playAll}
            start={showing.start}
            viewer={showing.viewer}
            remote={showing.remote}
            fromStart={showing.fromStart}
            mini={mini}
            onPipChange={setPip}
            onMini={setMini}
            covered={!!dialog || !!context || drag}
            onLike={(video, value) => {
              if (showing.viewer) {
                void invoke('notify_full', {
                  key: showing.viewer.key,
                  event: { type: 'like', id: video.id, liked: value }
                }).catch(fail);
              } else onLike(video, value, showing.remote);
            }}
            onBack={() => {
              if (showing.viewer) {
                void invoke('return_full', { key: showing.viewer.key }).catch(fail);
                return;
              }
              setShowing(undefined);
              refreshAll();
            }}
          />
        </Suspense>
      )}
      {context && (
        <MediaActionMenu
          item={{
            ...context.video,
            progress_position: context.video.position,
            progress_completed: Number(context.video.position >= context.video.duration * 0.92)
          }}
          position={context.position}
          returnFocus={context.anchor}
          onClose={() => setContext(undefined)}
          favorite={context.video.liked}
          onFavorite={() => onLike(context.video)}
          onPlay={() => show(context.items, context.index)}
          onDetails={() => setDialog({ kind: 'details', video: context.video })}
          playlist={(id, _, close) => (
            <div id={id} className="actions-list desktop-playlist-picker">
              {lists.map(l => (
                <button
                  key={l.id}
                  onClick={() => {
                    close();
                    edit('add', l, undefined, [context.video.id]);
                  }}
                >
                  <ListBullets />
                  {l.name}
                </button>
              ))}
              <button
                onClick={() => {
                  close();
                  setDialog({ kind: 'new', video: context.video });
                }}
              >
                <Plus />
                {msg('New playlist')}
              </button>
            </div>
          )}
          extra={[
            {
              label: msg('Play from beginning'),
              icon: <PlayCircle />,
              action: () => show([context.video], 0, remote, true)
            },
            {
              label: msg('Play as Shorts'),
              icon: <FilmStrip />,
              action: () => playShorts(context.items, context.index)
            },
            ...(active
              ? [
                  {
                    label: msg('Remove from playlist'),
                    icon: <MinusCircle />,
                    action: () => edit('remove', active, undefined, [context.video.id])
                  }
                ]
              : []),
            ...(!remote
              ? [
                  {
                    label: msg('Show in folder'),
                    icon: <FolderOpen />,
                    action: () => void invoke('reveal', { id: context.video.id }).catch(fail)
                  }
                ]
              : [])
          ]}
        />
      )}
      {dialog && (
        <Dialog key={dialog.kind} title={dialogTitle!} close={() => setDialog(undefined)}>
          {action && (
            <div className="dialog-video">
              <div className="poster">
                <Art item={action} remote={remote} />
              </div>
              <div>
                <strong>{action.title}</strong>
                <small>{[time(action.duration), readableSize(action.size)].join(' · ')}</small>
              </div>
            </div>
          )}
          {dialog.kind === 'details' && action && (
            <>
              <p className="path">
                {action.filename} · {action.width} × {action.height}
              </p>
              <button className="btn primary" onClick={() => show([action], 0)}>
                <Play />
                {msg('Play')}
              </button>
            </>
          )}
          {dialog.kind === 'pick' && (
            <div className="actions-list">
              {lists.map(l => (
                <button key={l.id} onClick={() => edit('add', l)}>
                  <ListBullets />
                  {l.name}
                </button>
              ))}
              <button onClick={() => setDialog({ kind: 'new', video: action })}>
                <Plus />
                {msg('New playlist')}
              </button>
            </div>
          )}
          {(dialog.kind === 'new' || dialog.kind === 'rename') && (
            <form
              onSubmit={e => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get('name')).trim();
                if (dialog.kind === 'rename') edit('rename', active, name);
                else edit('create', undefined, name);
              }}
            >
              <label>
                {msg('Playlist name')}
                <input
                  name="name"
                  defaultValue={dialog.kind === 'rename' ? active?.name : ''}
                  maxLength={100}
                  required
                  pattern=".*\S.*"
                  autoFocus
                />
              </label>
              <div className="actions">
                <button className="btn primary">
                  {msg(dialog.kind === 'rename' ? 'Save' : 'Create playlist')}
                </button>
              </div>
            </form>
          )}
          {['forget', 'history', 'delete'].includes(dialog.kind) && (
            <>
              <p>
                {dialog.kind === 'forget'
                  ? dialog.folder?.name +
                    ' · ' +
                    msg(
                      'This removes favorites, playlist entries and progress for this folder. Your video files stay on disk.'
                    )
                  : dialog.kind === 'history'
                    ? msg('Remove playback positions from the local library?')
                    : active?.name + ' · ' + msg('Your video files stay on disk.')}
              </p>
              <div className="actions">
                <button className="btn" onClick={() => setDialog(undefined)}>
                  {msg('Cancel')}
                </button>
                <button
                  className="btn danger"
                  onClick={() => {
                    if (dialog.kind === 'delete') return edit('delete', active);
                    if (dialog.kind === 'forget' && showing && !showing.remote) setShowing(undefined);
                    void invoke(dialog.kind === 'forget' ? 'remove_folder' : 'clear_history', {
                      id: dialog.folder?.id
                    })
                      .then(refreshAll)
                      .catch(fail);
                    setDialog(undefined);
                  }}
                >
                  <Trash />
                  {msg('Remove')}
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
      {drag && (
        <div className="drag-area">
          <FileVideo />
          {msg('Open videos')}
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          {msg(notice)}
          <button className="icon" aria-label={msg('Close')} onClick={() => setNotice('')}>
            <X />
          </button>
        </div>
      )}
    </AppearanceContext.Provider>
  );
}
