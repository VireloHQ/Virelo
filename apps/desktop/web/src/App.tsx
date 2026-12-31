import { Choice } from './Choice';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowsClockwise,
  FilmStrip,
  CaretRight,
  Eye,
  EyeSlash,
  PlugsConnected,
  FileVideo,
  FolderOpen,
  FolderPlus,
  DownloadSimple,
  Gear,
  HardDrives,
  List,
  ListBullets,
  MagnifyingGlass,
  MinusCircle,
  Play,
  PlayCircle,
  PencilSimple,
  Plug,
  Plus,
  SquaresFour,
  SidebarSimple,
  Trash,
  X
} from '@phosphor-icons/react';
import { sources, catalog, folders, files, invoke, useEvent } from './bridge';
import { msg, useLocale } from './i18n';
import { fileLocationAction } from './file-location';
import { useDesktopUpdates } from './useDesktopUpdates';
import { version } from '../../package.json';
import { closeToTray, configureTray } from './integration';
import {
  type Filter, type Folder, type Video, type Playlist, type VisibilitySurface,
  readableSize, time, visibilityField
} from './model';
import { Art, Grid, Start, CollectionHeader, Empty, Shelf, VideoShelf } from './Library';
import { MediaActionMenu } from '@virelo/web-ui/components/MediaActionMenu.tsx';
import { PlayerActionMenu, type PlayerAction } from '@virelo/web-ui/components/PlayerActionMenu.tsx';
import { LibraryFolderButton, type LibraryFolderButtonProps } from '@virelo/web-ui/components/LibraryFolderButton.tsx';
import { useLibraryHistory } from '@virelo/web-ui/components/LibraryHistory.tsx';
import { t } from '@edition/i18n';
import { ExplorerDivider } from '@virelo/web-ui/components/ExplorerDivider.tsx';
import { MediaEmptyState } from '@virelo/web-ui/components/MediaEmptyState.tsx';
import { usePreviewEnabled } from '@virelo/web-ui/hooks/usePreviewEnabled.ts';
import { useLibraryLayout } from '@virelo/web-ui/hooks/useLibraryLayout.ts';
import type { MouseEvent } from 'react';
import { useServers } from './useServers';
import { destinationTitle } from './connections';
import type { FullPlayback } from './Player';
import { folderDisplayName, libraryFolderChildren } from '@virelo/web-ui/utils/library-folder-children.ts';
import { FolderNameDialog } from './FolderNameDialog';
import { DesktopLibraryView } from './DesktopLibraryView';
import type { FolderEntry } from '@virelo/core/media';
import { AppearanceContext } from './components/AppearanceProvider';
import { appearanceVariables, normalizeAppearance, type Appearance } from '../../../server/src/appearance';
import { WindowBar } from './WindowBar';
import { LiveTvFrame } from './LiveTvFrame';
import { DesktopConfirmation, useDesktopConfirmations } from './DesktopConfirmation';
import { DesktopSplash } from './DesktopSplash';
import { showStartupSplash } from '@virelo/web-ui/components/StartupSplashSetting.tsx';
import { readSidebar, sidebarEntries, sidebarStorageKey, type SidebarPreferences } from './sidebar';
import './shell.css';

const loadPlayer = () => import('./Player').then(m => ({ default: m.Player }));
const Player = lazy(loadPlayer);
const Manage = lazy(() => import('./Servers').then(m => ({ default: m.Manage })));
const Connect = lazy(() => import('./Servers').then(m => ({ default: m.Connect })));
const Preferences = lazy(() => import('./Preferences').then(m => ({ default: m.Preferences })));
const shortsLimitFor = (width: number) => Math.min(64, Math.max(18, Math.ceil(width / 135) + 5));
async function readCatalogPrefix(filter: Filter, count: number) {
  const data = await catalog({ ...filter, limit: Math.min(500, count) });
  while (data.items.length < Math.min(data.total, count)) {
    const part = await catalog({
      ...filter, offset: data.items.length, limit: Math.min(500, count - data.items.length)
    });
    data.total = part.total;
    if (!part.items.length) break;
    data.items.push(...part.items);
  }
  return data;
}
const defaultSidebarWidth = (available: number) => (available <= 1000 ? 192 : 226);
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
  | 'tv'
  | 'shorts';
type DialogState = {
  kind: 'details' | 'new' | 'rename' | 'pick' | 'delete' | 'forget' | 'history';
  ids?: number[];
  video?: Video;
  folder?: Folder;
};
type FolderTarget = { folder: Folder; directory?: string; name: string };
type FolderContext = {
  target: FolderTarget;
  anchor: HTMLButtonElement;
  position: { x: number; y: number; keyboard: boolean };
};
type Showing = {
  shorts?: boolean;
  shuffleShorts?: boolean;
  playAll?: boolean;
  sourcePlaylist?: number;
  key: number;
  items: Video[];
  start: number;
  fromStart: boolean;
  viewer?: FullPlayback;
  appearance?: Appearance;
};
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
  const includeSubfolders = useLibraryLayout(state => state.includeSubfolders);
  const layout = useLibraryLayout(state => state.layout);
  const [look, setLook] = useState(appearance);
  const [splash, setSplash] = useState<'startup' | 'switch' | undefined>(
    () => showStartupSplash() ? 'startup' : undefined
  );
  const finishSplash = useCallback(() => setSplash(undefined), []);
  const [page, setPage] = useState<Route>('home'),
    [playlist, setPlaylist] = useState<number>();
  const [sourcesList, setSources] = useState<Folder[]>([]),
    [lists, setLists] = useState<Playlist[]>([]);
  const [sidebar, setSidebar] = useState(readSidebar);
  const [foldersOpen, setFoldersOpen] = useState(() => localStorage.getItem('virelo.desktop.folders-open') !== 'no');
  const updates = useDesktopUpdates(version);
  const [settingsVisit, setSettingsVisit] = useState(0);
  const [settingsSection, setSettingsSection] = useState('appearance');
  const navigation = useLibraryHistory(sourcesList);
  const folder = page === 'library' ? navigation.location.libraryId ?? undefined : undefined;
  const directory = page === 'library' ? navigation.location.folder ?? undefined : undefined;
  const librarySources = useMemo(() => sourcesList.map(source => ({ ...source, label: source.name })), [sourcesList]);
  const [tree, setTree] = useState<FolderEntry[]>([]);
  const [items, setItems] = useState<Video[]>([]),
    [total, setTotal] = useState(0);
  const [pageOffset, setPageOffset] = useState(0);
  const [pagination, setPagination] = useState<'idle' | 'loading' | 'failed'>('idle');
  const loadedPage = useRef<{ filter: Filter; offset: number } | undefined>(undefined);
  const catalogTail = useRef<HTMLDivElement>(null);
  const [loadedFilter, setLoadedFilter] = useState<Filter>();
  const [homeItems, setHomeItems] = useState<Video[] | null>(null);
  const shortsSeed = useRef(Math.floor(Date.now() / 86400000)).current;
  const [resume, setResume] = useState<Video[]>([]);
  const [homeShorts, setHomeShorts] = useState<Video[]>([]);
  const [homeShortsLimit, setHomeShortsLimit] = useState(() => shortsLimitFor(window.innerWidth));
  const [landscapeShorts, setLandscapeShorts] = useState(
    () => localStorage.getItem('virelo.desktop.shorts-landscape') === 'yes'
  );
  const shortsKind = landscapeShorts ? undefined : 'shorts';
  useEffect(() => {
    const resize = () => setHomeShortsLimit(limit => Math.max(limit, shortsLimitFor(window.innerWidth)));
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const [refresh, setRefresh] = useState(0),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [list, setList] = useState(() => localStorage.getItem('virelo.desktop.layout') === 'list');
  const [librarySort, setLibrarySort] = useState('newest'),
    [favoriteSort, setFavoriteSort] = useState('newest'),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState('');
  const [showing, setShowing] = useState<Showing>();
  const [windowNavigation, setWindowNavigation] = useState<HTMLDivElement | null>(null);
  const activeLook = showing?.appearance ?? look;
  const [mini, setMini] = useState(false);
  const [tvPlaying, setTvPlaying] = useState(false);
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
  const collapsed =
    playbackKey === undefined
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
  useLayoutEffect(() => {
    // Automatic sidebar changes happen behind the player. Settle them before
    // measuring the destination of a minimize or restore animation.
    const shell = scroller.current?.closest('.shell');
    for (const animation of shell?.getAnimations() ?? []) {
      if (animation instanceof CSSTransition && animation.transitionProperty === 'grid-template-columns') {
        animation.finish();
      }
    }
  }, [obscured]);
  const [dialog, setDialog] = useState<DialogState>();
  const confirmations = useDesktopConfirmations();
  const [folderContext, setFolderContext] = useState<FolderContext>();
  const [folderName, setFolderName] = useState<{ target: FolderTarget; keyboard: boolean }>();
  const [context, setContext] = useState<{
    video: Video;
    items: Video[];
    index: number;
    anchor: HTMLElement;
    position: { x: number; y: number; keyboard: boolean };
  }>();
  const [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const [scan, setScan] = useState<{ id: number; count: number }>(),
    [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    scroller = useRef<HTMLDivElement>(null),
    timed = useRef(0);
  const portraitRefresh = useRef(0);
  const scanRefresh = useRef(0);
  const lastWarmup = useRef(-Infinity);
  const generation = useRef(0);
  const refreshAll = useCallback(() => setRefresh(n => n + 1), []);
  const warmPlayback = useCallback(() => {
    if (performance.now() - lastWarmup.current < 30000) return;
    lastWarmup.current = performance.now();
    void loadPlayer().catch(() => {});
    void invoke('warm_player').catch(() => {});
  }, []);
  const hasPlayableItems = Boolean(items.length || homeItems?.length || homeShorts.length);
  useEffect(() => {
    if (!hasPlayableItems) return;
    const timer = window.setTimeout(warmPlayback, 0);
    return () => clearTimeout(timer);
  }, [hasPlayableItems, warmPlayback]);
  const inform = useCallback((text: string) => {
    clearTimeout(timed.current);
    setNotice(text);
    timed.current = window.setTimeout(() => setNotice(''), 4800);
  }, []);
  const fail = useCallback(
    (e: unknown) => {
      if (e === 'cancelled') return;
      inform(String(e));
    },
    [inform]
  );
  function openFileLocation(id: number) {
    void invoke('reveal', { id }).catch(fail);
  }
  function updateAppearance(value: Appearance) {
    setLook(value);
    localStorage.setItem('virelo.desktop.appearance', JSON.stringify(value));
  }
  useEffect(() => {
    document.documentElement.lang = locale;
    void invoke('locale', { code: locale }).catch(fail);
    if (closeToTray()) void configureTray(true).catch(fail);
  }, [locale, fail]);
  useEffect(() => {
    for (const [name, value] of Object.entries(appearanceVariables(activeLook.accentColor)))
      document.documentElement.style.setProperty(name, value);
  }, [activeLook]);
  function go(route: Route, id?: number, path: string | null = null) {
    if (obscured && !showing?.viewer) setMini(true);
    setContext(undefined);
    setFolderContext(undefined);
    setNotice('');
    setPage(route);
    if (route === 'library') navigation.goTo({ libraryId: id ?? null, folder: path });
    setPlaylist(route === 'playlists' ? id : undefined);
    setSearch('');
    setQuery('');
    setError('');
    setDialog(undefined);
    scroller.current?.scrollTo(0, 0);
  }
  function openSettings(section = 'appearance') {
    setSettingsVisit(n => n + 1);
    setSettingsSection(section);
    go('settings');
  }
  const servers = useServers(() => {
    if (page === 'tv') go('home');
    setTvPlaying(false);
    setShowing(undefined);
    setMini(false);
    setDialog(undefined);
    setContext(undefined);
  }, fail);
  const activeServerName = servers.active && (
    servers.active.label || (servers.active.address.includes('#') ? 'WebRTC' : destinationTitle(servers.active))
  );
  useEvent('server-parked', () => {
    setSplash('switch');
    if (page === 'connect' || page === 'server') go('home');
  });
  const [sort,setSort] = page === 'favorites' ? [favoriteSort,setFavoriteSort] as const : [librarySort,setLibrarySort] as const;
  const kind = page === 'favorites' ? 'favorites' : page === 'history' ? 'history' : undefined;
  const browse = page === 'home' || page === 'library' || !!kind || !!playlist;
  const explorerOverview = page === 'library' && layout === 'explorer' && folder === undefined && !query;
  const filter: Filter = useMemo(
    () => ({
      kind,
      folder: query ? undefined : folder,
      playlist,
      directory: page === 'library' && !query ? directory ?? (folder === undefined ? undefined : '') : undefined,
      recursive: includeSubfolders,
      search: query,
      home: page === 'home',
      sort: page === 'history' ? 'played' : page === 'home' ? 'added' : sort,
      limit: page === 'home' ? 12 : 100
    }),
    [kind, folder, playlist, directory, query, page, sort, includeSubfolders]
  );
  const active = lists.find(l => l.id === playlist);
  const waitingForPage = page === 'home' ? !homeItems : browse && !explorerOverview && loadedFilter !== filter;
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || obscured || waitingForPage || tvPlaying ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Animate the page body only. The title, count and controls stay at their final positions.
    const surfaces = node.querySelectorAll<HTMLElement>(
      '.movie-grid, .movie-list, .playlists, .media-empty:not(:has(h1)), .prefs-grid, .server-state, .connect-view > .form-section'
    );
    const animations = Array.from(surfaces, surface => surface.animate(
      [{ opacity: 0.82, translate: '0 5px' }, { opacity: 1, translate: '0 0' }],
      { duration: 180, easing: 'cubic-bezier(.2,.7,.25,1)' }
    ));
    return () => animations.forEach(animation => animation.cancel());
  }, [page, folder, directory, playlist, obscured, waitingForPage, tvPlaying]);
  const library = librarySources.find(l => l.id === folder);
  const children = useMemo(
    () => libraryFolderChildren(tree, librarySources, folder ?? null, directory ?? null),
    [folder, tree, librarySources, directory]
  );
  useEffect(() => {
    if (page !== 'library') return;
    let current = true;
    void invoke<FolderEntry[]>('subfolders')
      .then(rows => {
        if (current) setTree(rows);
      })
      .catch(e => {
        if (current) fail(e);
      });
    return () => {
      current = false;
    };
  }, [page, refresh, fail]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 155);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (obscured || !(browse || page === 'playlists' || page === 'settings')) return;
    const seq = ++generation.current;
    const count = filter === loadedPage.current?.filter
      ? Math.max(filter.limit ?? 100, loadedPage.current.offset)
      : filter.limit ?? 100;
    setError('');
    setLoading(true);
    void Promise.all([
      sources(),
      browse && !explorerOverview ? readCatalogPrefix(filter, count) : null,
      page === 'home' ? catalog({ kind: 'resume', home: true, sort: 'played', limit: 8 }) : null
    ])
      .then(([[folders, playlists], data, recent]) => {
        if (seq !== generation.current) return;
        setSources(folders);
        setLists(playlists);
        setItems(data?.items ?? []);
        setTotal(data?.total ?? 0);
        const offset = data?.items.length ?? 0;
        loadedPage.current = data ? { filter, offset } : undefined;
        setPageOffset(offset);
        setPagination('idle');
        setLoadedFilter(data ? filter : undefined);
        if (page === 'home') {
          setHomeItems(data?.items ?? []);
          setResume(recent?.items ?? []);
        }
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
  }, [filter, refresh, obscured, page, browse, explorerOverview, fail]);
  useEffect(() => {
    const root = scroller.current;
    const tail = catalogTail.current;
    if (!root || !tail || loading || busy || obscured || pagination !== 'idle' ||
      loadedFilter !== filter || pageOffset >= total) return;

    const seq = generation.current;
    let requested = false;
    const observer = new IntersectionObserver(entries => {
      if (requested || seq !== generation.current || !entries.some(entry => entry.isIntersecting)) return;
      requested = true;
      observer.disconnect();
      setPagination('loading');
      void catalog({ ...filter, offset: pageOffset }).then(part => {
        if (seq !== generation.current) return;
        const offset = part.items.length ? pageOffset + part.items.length : part.total;
        setItems(previous => {
          const known = new Set(previous.map(item => item.id));
          return [...previous, ...part.items.filter(item => !known.has(item.id))];
        });
        loadedPage.current = { filter, offset };
        setPageOffset(offset);
        setTotal(part.total);
        setPagination('idle');
      }).catch(error => {
        if (seq !== generation.current) return;
        setPagination('failed');
        fail(error);
      });
    }, { root, rootMargin: '0px 0px 360px 0px' });
    observer.observe(tail);
    return () => observer.disconnect();
  }, [filter, loadedFilter, pageOffset, total, loading, busy, obscured, pagination, fail]);
  useEffect(() => {
    if (page !== 'home' || obscured) return;
    let current = true;
    void catalog({
      kind: shortsKind, home: true, shorts: true, sort: 'random', seed: shortsSeed, limit: homeShortsLimit
    }).then(({ items }) => {
      if (current) setHomeShorts(items);
    }).catch(() => {});
    return () => { current = false; };
  }, [page, obscured, refresh, shortsKind, shortsSeed, homeShortsLimit]);
  function show(
    videos: Video[],
    index: number,
    fromStart = false,
    playAll = false,
    shorts = false,
    shuffleShorts = false
  ) {
    if (!videos.length) return;
    setDialog(undefined);
    setMini(false);
    const sourcePlaylist =
      active && videos.length === active.count && !filter.search && (videos === items || playAll)
        ? active.id
        : undefined;
    setTvPlaying(false);
    setShowing({
      items: videos,
      start: index,
      key: ++mediaKey,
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
    show(videos, index, fromStart, false, true, shuffle);
  }
  async function shortsFeed() {
    const seq = generation.current;
    try {
      const source = await catalog({
        kind: shortsKind, shorts: true, sort: 'random', limit: 200
      });
      if (seq !== generation.current) return;
      if (!source.items.length) {
        go('shorts');
        return;
      }
      const first = source.items[0].id;
      const ordered = [...source.items].sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id);
      playShorts(
        ordered,
        ordered.findIndex(video => video.id === first),
        true
      );
    } catch (e) {
      fail(e);
    }
  }
  function localOpen(videos: Video[]) {
    if (!videos.length) return;
    setMini(false);
    setDialog(undefined);
    setTvPlaying(false);
    setShowing({ items: videos, start: 0, key: ++mediaKey, fromStart: false });
  }
  function incoming() {
    setDrag(false);
    void invoke<Video[]>('incoming').then(localOpen).catch(fail);
  }
  useEvent('open-request', incoming);
  useEvent<string>('open-error', fail);
  const playbackActive = !!showing || tvPlaying;
  useEffect(() => {
    void invoke('playback_active', { active: playbackActive }).catch(fail);
  }, [playbackActive, fail]);
  useEvent<FullPlayback & { items: Video[]; start: number; appearance: Appearance; shorts: boolean }>(
    'full-play',
    data => {
      const { items, start, appearance, shorts, ...viewer } = data;
      setDialog(undefined);
      setMini(false);
      setTvPlaying(false);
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
  useEvent<[number, number]>('scan-progress', ([id, count]) => {
    setScan({ id, count });
    const now = performance.now();
    if (count > 0 && (count <= 24 || now - scanRefresh.current >= 750)) {
      scanRefresh.current = now;
      refreshAll();
    }
  });
  useEvent<[number, string | null]>('scan-finished', ([, issue]) => {
    setScan(undefined);
    if (issue) fail(issue);
    refreshAll();
  });
  useEvent('library-changed', refreshAll);
  useEvent('library-watch-missed', () => fail('watch-missed'));
  useEvent<[number, number, number, number]>('metadata', ([id, duration, width, height]) => {
    const update = (videos: Video[]) => {
      const item = videos.find(video => video.id === id);
      if (!item || (duration === item.duration && width === item.width && height === item.height)) return videos;
      return videos.map(video => video === item ? { ...item, duration, width, height } : video);
    };
    setItems(update);
    setHomeItems(old => old && update(old));
    setHomeShorts(update);
    // Portrait eligibility may first become known while the Home cards load.
    if (page === 'home' && !obscured && !landscapeShorts && width > 0 && height >= width) {
      window.clearTimeout(portraitRefresh.current);
      portraitRefresh.current = window.setTimeout(refreshAll, 200);
    }
  });
  useEffect(() => () => window.clearTimeout(portraitRefresh.current), [page, obscured]);
  useEffect(incoming, []);
  async function playEntireCatalog(shorts = false) {
    const seq = generation.current;
    const videos = shorts ? [] : [...items];
    let offset = shorts ? 0 : pageOffset;
    setBusy(true);
    try {
      let n = total;
      do {
        const part = await catalog({ ...filter, shorts, limit: 200, offset });
        if (seq !== generation.current) return;
        if (!part.items.length) break;
        n = part.total;
        offset += part.items.length;
        videos.push(...part.items);
      } while (offset < n && videos.length < 10000);
      if (shorts) playShorts(videos, 0);
      else show(videos, 0, !!playlist, true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  function open() {
    warmPlayback();
    void files().then(localOpen).catch(fail);
  }
  function add() {
    void folders()
      .then(id => {
        if (id != null) {
          go('library', id);
          refreshAll();
        }
      })
      .catch(fail);
  }
  function onLike(item: Video, liked = !item.liked) {
    void invoke('favorite', { id: item.id, liked })
      .then(() => {
        setItems(old => old.map(v => (v.id === item.id ? { ...v, liked } : v)));
        setHomeItems(old => old?.map(v => (v.id === item.id ? { ...v, liked } : v)) ?? null);
        setHomeShorts(old => old.map(v => (v.id === item.id ? { ...v, liked } : v)));
        if (page === 'favorites' && !obscured) refreshAll();
        setShowing(old =>
          old ? { ...old, items: old.items.map(v => (v.id === item.id ? { ...v, liked } : v)) } : undefined
        );
      })
      .catch(fail);
  }
  async function setFolderVisibility(id: number, surface: VisibilitySurface, hidden: boolean) {
    await invoke('set_visibility', { id, surface, hidden });
    setSources(old => old.map(folder => folder.id === id ? { ...folder, [visibilityField[surface]]: hidden } : folder));
    refreshAll();
  }
  function updateSidebar(value: SidebarPreferences) {
    setSidebar(value);
    localStorage.setItem(sidebarStorageKey, JSON.stringify(value));
  }
  function folderMenu(target: FolderTarget) {
    function open(anchor: HTMLButtonElement, keyboard: boolean, x: number, y: number) {
      const rect = anchor.getBoundingClientRect();
      setContext(undefined);
      setFolderContext({
        target,
        anchor,
        position: { x: keyboard ? rect.right : x, y: keyboard ? rect.top + rect.height / 2 : y, keyboard }
      });
    }
    return {
      'aria-haspopup': 'menu' as const,
      onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        open(event.currentTarget, !event.clientX && !event.clientY, event.clientX, event.clientY);
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        event.stopPropagation();
        open(event.currentTarget, true, 0, 0);
      }
    };
  }
  function folderActions(target: FolderTarget): PlayerAction[] {
    return [
      {
        label: msg('Open folder'),
        icon: <FolderOpen />,
        action: () => go('library', target.folder.id, target.directory ?? null)
      },
      {
        label: msg('Rename'),
        icon: <PencilSimple />,
        action: (_, keyboard) => setFolderName({ target, keyboard })
      },
      {
        label: msg('Open in file manager'),
        icon: <FileVideo />,
        disabled: target.folder.missing,
        action: () => void invoke('reveal_folder', {
          id: target.folder.id, directory: target.directory
        }).catch(fail)
      },
      ...(!target.directory ? [
        ...(['home', 'shorts'] as const).map(surface => {
          const hidden = target.folder[visibilityField[surface]];
          return {
            label: msg(surface === 'home'
              ? hidden ? 'Show on Home' : 'Hide from Home'
              : hidden ? 'Show in Shorts' : 'Hide from Shorts'),
            icon: hidden ? <Eye /> : <EyeSlash />,
            action: () => void setFolderVisibility(target.folder.id, surface, !hidden).catch(fail)
          };
        }),
        {
          label: msg('Remove folder'),
          icon: <Trash />,
          action: () => setDialog({ kind: 'forget', folder: target.folder })
        }
      ] : [])
    ];
  }
  function renderFolder(props: LibraryFolderButtonProps) {
    return <LibraryFolderButton {...props} actions={folderActions({
      folder: props.library,
      directory: props.folder || undefined,
      name: props.label
    })} />;
  }
  function canShowInShorts(video: Video) {
    return !sourcesList.find(source => source.id === video.libraryId)?.hideInShorts;
  }
  function edit(
    action: 'create' | 'rename' | 'add' | 'remove' | 'delete' | 'replace',
    target?: Playlist,
    name?: string,
    selection?: number[]
  ) {
    const ids = selection ?? dialog?.ids ?? (dialog?.video ? [dialog.video.id] : []);
    setDialog(undefined);
    void invoke('playlist', { action, id: target?.id, name, ids })
      .then(() => {
        if (action === 'delete') go('playlists');
        inform(action === 'delete' ? 'Playlist deleted' : 'Saved');
        refreshAll();
      })
      .catch(fail);
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (splash || dialog || folderName || confirmations.prompt || showing?.viewer || !(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        if (e.shiftKey && !obscured) add();
        else open();
      }
      if (e.key.toLowerCase() === 'f' && !obscured) {
        e.preventDefault();
        if (page !== 'favorites') go('library');
        requestAnimationFrame(() => input.current?.focus());
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const grid = {
    previews: !tvPlaying && !showing && !dialog && !context && previews,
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
  const noLibrary = page === 'home' && homeItems !== null && !sourcesList.length && !error;
  const emptyHome =
    page === 'home' && homeItems?.length === 0 && !resume.length && !homeShorts.length &&
    sourcesList.some(source => source.count > 0);
  const title = filter.search
    ? msg('Search results')
    : (active?.name ?? (library && directory
        ? folderDisplayName(library, directory, directory.split('/').at(-1) || library.name)
        : library?.name) ?? msg(page in sidebarEntries
        ? sidebarEntries[page as keyof typeof sidebarEntries][0] : 'Library'));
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

  const toolbar = (
    <div className="toolbar">
      {active && (
        <button className="btn" onClick={() => setDialog({ kind: 'rename' })}>
          <PencilSimple />
          {msg('Rename')}
        </button>
      )}
      {!waitingForPage && items.length > 0 && (
        <button className="btn" disabled={busy} onClick={() => void playEntireCatalog(true)}>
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
        aria-label={msg('Scan now')}
        onClick={() => {
          refreshAll();
          void invoke('rescan').catch(fail);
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
  );
  const videos = !explorerOverview && (
    <>
      {loadedFilter !== filter ? waiting : items.length ? (
        <Grid {...grid} items={items} list={list} />
      ) : page === 'library' && scan && (folder === undefined || folder === scan.id) ? (
        waiting
      ) : (page !== 'library' || !children.length) && (
        <Empty filter={filter} retry={() => void invoke('rescan').catch(fail)} />
      )}
      {loadedFilter === filter && pageOffset < total && (
        <div className="catalog-tail" ref={catalogTail}>
          {pagination === 'loading' && <div className="purpose-loader" role="status" aria-label={msg('Loading…')} />}
          {pagination === 'failed' && <button className="btn" onClick={() => setPagination('idle')}>{msg('Try again')}</button>}
        </div>
      )}
    </>
  );

  return (
    <AppearanceContext.Provider value={{ value: activeLook }}>
      <WindowBar
        navigationRef={setWindowNavigation}
        sidebar={obscured && showing?.viewer ? null : sidebarToggle}
        onHome={() => go('home')}
        onError={fail}
      />
      <div
        className="shell app-shell"
        data-collapsed={collapsed}
        hidden={obscured && !!showing?.viewer}
        data-watching={obscured}
        data-mini={(!!showing && mini) || (tvPlaying && page !== 'tv')}
      >
        <aside className="sidebar" id="desktop-sidebar" aria-label={msg('Navigation')} inert={collapsed}>
          <nav>
            {sidebar.items.filter(item => item.visible).map(({ id }) => {
              const [label, Icon] = sidebarEntries[id];
              return (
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
              );
            })}
          </nav>
          <div className="sidebar-middle" hidden={!sidebar.showFolders}>
            <div className="group-title">
              <button type="button" className="sidebar-folders-toggle" aria-expanded={foldersOpen}
                aria-controls="desktop-sidebar-folders" onClick={() => {
                  localStorage.setItem('virelo.desktop.folders-open', foldersOpen ? 'no' : 'yes');
                  setFoldersOpen(!foldersOpen);
                }}>
                <CaretRight aria-hidden="true" />{msg('Folders')}
              </button>
              <button
                className="icon"
                onClick={add}
                data-tip={msg('Add folder')}
                aria-label={msg('Add folder')}
              >
                <Plus />
              </button>
            </div>
            <nav id="desktop-sidebar-folders" hidden={!foldersOpen} aria-label={msg('Folders')}>
              {sourcesList.map(f => (
                <button
                  aria-current={folder === f.id ? 'page' : undefined}
                  key={f.id}
                  aria-label={f.name}
                  {...folderMenu({ folder: f, name: f.name })}
                  onClick={() => go('library', f.id)}
                >
                  <FolderOpen />
                  <span>{f.name}</span>
                  {f.count >= 0 && <small>{f.count}</small>}
                </button>
              ))}
            </nav>
            {foldersOpen && !sourcesList.length && (
              <button className="muted-action" onClick={add}>
                <FolderPlus />
                {msg('Add folder')}
              </button>
            )}
          </div>
          <nav className="side-bottom">
            <button aria-current={page === 'connect' ? 'page' : undefined} onClick={() => go('connect')}>
              <Plug />
              {msg('Connect to server')}
            </button>
            <button aria-current={page === 'server' ? 'page' : undefined} onClick={() => go('server')}>
              <HardDrives />
              {msg('Local server')}
            </button>
            {updates.available && (
              <button onClick={() => openSettings('about')} className="update-available">
                <DownloadSimple />
                <span>{msg('Updates')}</span>
                <small>{updates.installing && updates.percent !== undefined ? updates.percent + '%' : 'v' + updates.available.version}</small>
              </button>
            )}
            <button aria-current={page === 'settings' ? 'page' : undefined} onClick={() => openSettings()}>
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
            <div className="search-bar">
              <MagnifyingGlass />
              <input
                ref={input}
                aria-label={msg('Search videos')}
                type="search"
                placeholder={msg('Search videos')}
                value={search}
                onChange={e => {
                  if (page !== 'library' && page !== 'favorites') go('library');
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
            {scan && (
              <span className="scan">
                {msg('Scanning…')} {scan.count}
              </span>
            )}
            {servers.active && (
              <button
                className="btn resume-server"
                disabled={servers.busy}
                data-tip={msg('Open connected server')}
                aria-label={msg('Open connected server') + ' · ' + activeServerName}
                onClick={() => void servers.resume().catch(fail)}
              >
                <PlugsConnected aria-hidden="true" />
                <bdi>{activeServerName}</bdi>
              </button>
            )}
            <button className="btn open" onClick={open}>
              <FileVideo />
              {msg('Open file')}
            </button>
            <button
              className="icon"
              onClick={add}
              aria-label={msg('Add folder')}
              data-tip={msg('Add folder')}
            >
              <FolderPlus />
            </button>
          </div>
          <main className="content" ref={scroller} onPointerOver={event => {
            if (event.target instanceof Element && event.target.closest('.open-video')) warmPlayback();
          }} onFocus={event => {
            if (event.target.classList.contains('open-video')) warmPlayback();
          }}>
            {((page === 'tv' && !obscured) || tvPlaying) && (
              <LiveTvFrame
                minimized={page !== 'tv'}
                appearance={look}
                onPlaying={() => {
                  setShowing(undefined);
                  setMini(false);
                  setTvPlaying(true);
                }}
                onStopped={() => setTvPlaying(false)}
                onRestore={() => go('tv')}
              />
            )}
            <Suspense fallback={waiting}>
              {page === 'shorts' ? (
                <div className="state">
                  <FilmStrip />
                  <h2>{msg('No Shorts yet')}</h2>
                  <button className="btn" onClick={() => go('library')}>
                    {msg('Browse library')}
                  </button>
                  <button className="link" onClick={() => openSettings('shorts')}>
                    {msg('Settings')}
                  </button>
                </div>
              ) : page === 'tv' ? null : page === 'connect' ? (
                <Connect servers={servers} />
              ) : page === 'server' ? (
                <Manage servers={servers} />
              ) : page === 'settings' ? (
                <Preferences
                  key={settingsVisit}
                  initialSection={settingsSection}
                  updates={updates}
                  folders={sourcesList}
                  add={add}
                  remove={folder => setDialog({ kind: 'forget', folder })}
                  clear={() => setDialog({ kind: 'history' })}
                  error={fail}
                  appearance={look}
                  setAppearance={updateAppearance}
                  hideSidebarOnPlayback={hideSidebarOnPlayback}
                  landscapeShorts={landscapeShorts}
                  setLandscapeShorts={enabled => {
                    localStorage.setItem('virelo.desktop.shorts-landscape', enabled ? 'yes' : 'no');
                    setLandscapeShorts(enabled);
                  }}
                  sidebar={sidebar}
                  setSidebar={updateSidebar}
                  setFolderVisibility={setFolderVisibility}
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
              ) : page === 'home' && !homeItems ? (
                waiting
              ) : noLibrary ? (
                <Start open={open} add={add} connect={() => go('connect')} />
              ) : page === 'playlists' && !playlist ? (
                <>
                  <CollectionHeader title={title} onCreate={() => setDialog({ kind: 'new' })} />
                  {loading && !lists.length ? waiting : lists.length ? (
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
              ) : emptyHome ? (
                <MediaEmptyState fill kind="home" heading="h1" title={msg('Nothing to show on Home')}>
                  <button className="btn" onClick={() => openSettings('libraries')}>{msg('Settings')}</button>
                  <button className="link" onClick={() => go('library')}>{msg('Browse library')}</button>
                </MediaEmptyState>
              ) : page === 'home' ? (
                <>
                  {resume.length > 0 && (
                    <VideoShelf {...grid} title={msg('Continue watching')} items={resume} />
                  )}
                  {homeShorts.length > 0 && (
                    <VideoShelf
                      {...grid}
                      title={msg('Shorts')}
                      items={homeShorts}
                      onPlay={playShorts}
                      shorts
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
                    {homeItems?.length ? (
                      <Grid {...grid} items={homeItems} />
                    ) : (
                      <Empty filter={filter} retry={() => void invoke('rescan').catch(fail)} />
                    )}
                  </Shelf>
                </>
              ) : page === 'library' ? (
                <DesktopLibraryView
                  title={title}
                  count={explorerOverview ? 0 : waitingForPage ? null : total}
                  libraries={librarySources}
                  entries={tree}
                  location={navigation.location}
                  searching={!!filter.search}
                  toolbar={
                    <>
                      {!waitingForPage && items.length > 0 && (
                        <button className="btn primary" disabled={busy} onClick={() => void playEntireCatalog()}>
                          <Play weight="fill" />{msg('Play all')}
                        </button>
                      )}
                      {toolbar}
                    </>
                  }
                  canBack={navigation.canBack}
                  canForward={navigation.canForward}
                  onBack={navigation.onBack}
                  onForward={navigation.onForward}
                  onNavigate={({ libraryId, folder }) => go('library', libraryId ?? undefined, folder)}
                  renderFolder={renderFolder}
                >{videos}</DesktopLibraryView>
              ) : (
                <>
                  <CollectionHeader
                    title={title}
                    count={waitingForPage ? null : total}
                    onDelete={active ? () => setDialog({ kind: 'delete' }) : undefined}
                    play={!waitingForPage && items.length && !busy ? () => void playEntireCatalog() : undefined}
                  >{toolbar}</CollectionHeader>
                  {videos}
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
            addToPlaylist={!showing.viewer ? video => setDialog({ kind: 'pick', video }) : undefined}
            onOpenFileLocation={showing.viewer ? undefined : openFileLocation}
            navigationTarget={windowNavigation}
            playlistName={showing.sourcePlaylist === active?.id ? active?.name : undefined}
            onSaveQueue={
              !showing.viewer && showing.items.every(item => item.id > 0)
                ? ids => setDialog({ kind: 'new', ids })
                : undefined
            }
            onSaveOrder={
              active && active.id === showing.sourcePlaylist && !showing.viewer
                ? ids => edit('replace', active, undefined, ids)
                : undefined
            }
            playAll={showing.playAll}
            start={showing.start}
            viewer={showing.viewer}

            fromStart={showing.fromStart}
            mini={mini}
            onPipChange={setPip}
            onMini={setMini}
            covered={!!splash || !!dialog || !!folderName || !!confirmations.prompt || drag}
            onLike={(video, value) => {
              if (showing.viewer) {
                void invoke('notify_full', {
                  key: showing.viewer.key,
                  event: { type: 'like', id: video.id, liked: value }
                }).catch(fail);
              } else onLike(video, value);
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
      {folderContext && (
        <PlayerActionMenu
          label={t('{value0} actions', { value0: folderContext.target.name })}
          position={folderContext.position}
          returnFocus={folderContext.anchor}
          onClose={() => setFolderContext(undefined)}
          actions={folderActions(folderContext.target)}
        />
      )}
      {folderName && (
        <FolderNameDialog
          name={folderName.target.name}
          mode={folderName.keyboard ? 'keyboard' : 'pointer'}
          close={() => setFolderName(undefined)}
          save={async name => {
            await invoke('rename_folder', {
              id: folderName.target.folder.id, directory: folderName.target.directory, name
            });
            refreshAll();
          }}
        />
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
          playbackActions={[
            {
              label: msg('Play from beginning'),
              icon: <PlayCircle />,
              action: () => show([context.video], 0, true)
            },
            ...(canShowInShorts(context.video) ? [{
              label: msg('Play as Shorts'),
              icon: <FilmStrip />,
              action: () => {
                const queue = context.items.filter(canShowInShorts);
                playShorts(queue, queue.findIndex(video => video.id === context.video.id));
              }
            }] : [])
          ]}
          extra={[
            fileLocationAction(context.video.id, openFileLocation),
            ...(active
              ? [
                  {
                    label: msg('Remove from playlist'),
                    icon: <MinusCircle />,
                    action: () => edit('remove', active, undefined, [context.video.id])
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
                <Art item={action} />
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
                    if (dialog.kind === 'forget' && showing && !showing.viewer) setShowing(undefined);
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
      {!dialog && !folderName && confirmations.prompt && (
        <DesktopConfirmation
          key={confirmations.prompt.id}
          prompt={confirmations.prompt}
          refresh={confirmations.refresh}
        />
      )}
      {drag && (
        <div className="drag-area">
          <FileVideo />
          {msg('Open videos')}
        </div>
      )}
      {splash && <DesktopSplash key={splash} mode={splash} onDone={finishSplash} />}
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
