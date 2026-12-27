import { createRootRoute, createRoute, createRouter, Outlet, useMatch } from '@tanstack/react-router';
import { createRouteView, RouteErrorView, RouteNavigationGuard, RoutePendingView } from './components/RouteRecovery';
import { Header } from './components/Header';
import { AppearanceProvider } from './components/AppearanceProvider';
import { MobileNav } from './components/MobileNav';
import { useNavigationLayout } from '@virelo/web-ui/hooks/useNavigationLayout.ts';
import { NotFoundView } from './views/NotFoundView';
import type { SortKey } from './types';
import { validateShortsSearch } from '@virelo/core/shorts-navigation';
import { PlaybackAccess, useAccount } from './components/AccountSession';
import { ActivityDisclosure } from './components/ActivityDisclosure';
import { useScanRefresh } from './hooks/useScanRefresh';
import { MediaServicesProvider } from '@virelo/web-ui/media-services.tsx';
import { PlaybackDock, type PlaybackSource, type WatchRouteSearch } from '@virelo/web-ui/components/PlaybackDock.tsx';
import { api, artwork } from './api';
const mediaServices = { api, artwork };

const HomeRouteView = createRouteView(() => import('./views/HomeView'), 'HomeView', 'home');
const FavoritesRouteView = createRouteView(() => import('./views/FavoritesView'), 'FavoritesView', 'library');
const PlaylistsRouteView = createRouteView(() => import('./views/PlaylistsView'), 'PlaylistsView', 'library');
const PlaylistRouteView = createRouteView(() => import('./views/PlaylistsView'), 'PlaylistView', 'library');
const LibraryRouteView = createRouteView(() => import('./views/LibraryView'), 'LibraryView', 'library');
const SettingsRouteView = createRouteView(() => import('./views/SettingsView'), 'SettingsView', 'settings');
const WatchRouteView = createRouteView(() => import('./views/WatchView'), 'WatchView', 'watch');
const DetailRouteView = createRouteView(() => import('./views/DetailView'), 'DetailView', 'detail');
const ShortsRouteView = createRouteView(() => import('./views/ShortsView'), 'ShortsView', 'shorts');
const LiveTvRouteView = createRouteView(() => import('./views/LiveTvView'), 'LiveTvView', 'library');

function viewForPath(pathname: string) {
  const path = pathname.replace(/\/$/, '') || '/';
  if (path === '/') return HomeRouteView;
  if (path === '/favorites') return FavoritesRouteView;
  if (path === '/playlists') return PlaylistsRouteView;
  if (/^\/playlists\/[^/]+$/.test(path)) return PlaylistRouteView;
  if (path === '/library') return LibraryRouteView;
  if (path === '/settings') return SettingsRouteView;
  if (path === '/shorts') return ShortsRouteView;
  if (path === '/live-tv') return LiveTvRouteView;
  if (/^\/watch\/[^/]+$/.test(path)) return WatchRouteView;
  if (/^\/title\/[^/]+$/.test(path)) return DetailRouteView;
}

function validateWatchSearch(input: Record<string, unknown>): WatchRouteSearch {
  return {
    resumeSession: typeof input.resumeSession === 'string' && /^(queue|playlist)-[a-zA-Z0-9-]{1,80}$/.test(input.resumeSession) ? input.resumeSession : undefined,
    queue: input.queue === true || input.queue === '1' || input.queue === 'true',
    favorites: input.favorites === true || input.favorites === '1' || input.favorites === 'true',
    restartPlaylist: input.restartPlaylist === true || input.restartPlaylist === '1' || input.restartPlaylist === 'true' || undefined,
    playlistId: (typeof input.playlistId === 'number' || typeof input.playlistId === 'string' && /^\d+$/.test(input.playlistId)) && Number.isSafeInteger(Number(input.playlistId)) && Number(input.playlistId) > 0 ? Number(input.playlistId) : undefined,
    seriesTitle: typeof input.seriesTitle === 'string' ? input.seriesTitle.trim() || undefined : undefined,
    folder: typeof input.folder === 'string' ? input.folder.slice(0, 4096) : undefined,
    exactFolder: input.exactFolder === true || input.exactFolder === '1' || input.exactFolder === 'true' || undefined,
    libraryId: Number.isSafeInteger(Number(input.libraryId)) && Number(input.libraryId)>0 ? Number(input.libraryId) : undefined,
    seed: typeof input.seed==='number' && Number.isInteger(input.seed) && input.seed>=0 && input.seed<=4294967295 ? input.seed : undefined,
    sort: (['title', 'newest', 'oldest', 'year', 'duration', 'random'] as string[]).includes(String(input.sort ?? '')) ? input.sort as SortKey : undefined,
    search: typeof input.search === 'string' && input.search !== '' ? input.search.slice(0, 200) : undefined
  };
}

const playbackViews = {'watch':WatchRouteView,'shorts':ShortsRouteView,'live-tv':LiveTvRouteView};
function renderPlayback(kind:PlaybackSource['kind']) {
  const View=playbackViews[kind];
  return <View/>;
}
function PlaybackRoutes() {
  const watch=useMatch({from:'/watch/$mediaId',shouldThrow:false});
  const shorts=useMatch({from:'/shorts',shouldThrow:false});
  const live=useMatch({from:'/live-tv',shouldThrow:false});
  const source:PlaybackSource|null=watch?{kind:'watch',mediaId:watch.params.mediaId,search:watch.search}
    :shorts?{kind:'shorts',startId:shorts.search.startId,playlistId:shorts.search.playlistId}:live?{kind:'live-tv'}:null;
  const allowed=useAccount()?.user.permissions.play !== false;
  if(!allowed)return <>{source&&<PlaybackAccess>{null}</PlaybackAccess>}<Outlet/></>;
  return <PlaybackDock source={source} playbackPath={(watch??shorts??live)?.pathname} render={renderPlayback}><Outlet/></PlaybackDock>;
}

function Shell() {
  useScanRefresh();
  const policy=useAccount()?.monitoring;
  const layout=useNavigationLayout(s=>s.layout);
  return <MediaServicesProvider services={mediaServices}><AppearanceProvider><div className={'app-shell'+(policy?.enabled?' activity-monitored':'')} data-navigation={layout}><RouteNavigationGuard viewForPath={viewForPath} /><Header /><main className="page-shell"><ActivityDisclosure policy={policy} compact/><PlaybackRoutes/></main><MobileNav /></div></AppearanceProvider></MediaServicesProvider>;
}

const rootRoute = createRootRoute({ component: Shell, notFoundComponent: NotFoundView, errorComponent: RouteErrorView });
const indexRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/', component:HomeRouteView });
const libraryRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/library', component:LibraryRouteView });
const favoritesRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/favorites', component:FavoritesRouteView });
const playlistsRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/playlists', component:PlaylistsRouteView });
const playlistRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/playlists/$playlistId', component:PlaylistRouteView });
const settingsRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/settings', component:SettingsRouteView });
const watchRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/watch/$mediaId', component:()=>null, validateSearch: validateWatchSearch });
const detailRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/title/$mediaId', component:DetailRouteView });
const shortsRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/shorts', component:()=>null, validateSearch:validateShortsSearch });
const liveTvRoute = createRoute({ getParentRoute:()=>rootRoute, path:'/live-tv', component:()=>null });
const routeTree = rootRoute.addChildren([indexRoute, libraryRoute, favoritesRoute, playlistsRoute, playlistRoute, settingsRoute, watchRoute, detailRoute, shortsRoute,liveTvRoute]);
export const router = createRouter({
  routeTree, defaultPreload: 'intent', scrollRestoration: true,
  defaultErrorComponent: RouteErrorView,
  defaultPendingComponent: () => <RoutePendingView viewForPath={viewForPath} />,
  defaultPendingMs: 150
});
declare module '@tanstack/react-router' { interface Register { router: typeof router } }
