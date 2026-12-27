import { Component, createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useLocation, useRouter } from '@tanstack/react-router';
import type { SortKey } from '@virelo/core/media';
import { t } from '@edition/i18n';
import { canAnimatePlaybackMode, cancelPlaybackModeMotion, movePlaybackFrame, playbackBounds } from '../utils/playback-mode-motion';
import './PlaybackDock.css';

export interface WatchRouteSearch {
  resumeSession?: string;
  queue?: boolean;
  favorites?: boolean;
  playlistId?: number;
  restartPlaylist?: boolean;
  seriesTitle?: string;
  folder?: string;
  exactFolder?: boolean;
  libraryId?: number;
  sort?: SortKey;
  seed?: number;
  search?: string;
}

export type PlaybackSource =
  | { kind: 'watch'; mediaId: string; search: WatchRouteSearch }
  | { kind: 'shorts'; startId?: number; playlistId?: number }
  | { kind: 'live-tv' };

export interface PlaybackDockState {
  source: PlaybackSource;
  minimized: boolean;
  onPlaying: () => void;
  onStopped: () => void;
  restore: () => void;
  close: () => void;
}

export const PlaybackDockContext = createContext<PlaybackDockState | null>(null);
export const usePlaybackDock = () => useContext(PlaybackDockContext);
const MiniplayerOpenContext=createContext(false);
export const useMiniplayerOpen = () => useContext(MiniplayerOpenContext);

export function usePlaybackSource<K extends PlaybackSource['kind']>(kind: K) {
  const source = usePlaybackDock()?.source;
  if (source?.kind !== kind) throw new Error(t("The page could not be displayed. You can try opening it again."));
  return source as Extract<PlaybackSource, {kind: K}>;
}

type Location = ReturnType<typeof useLocation>;
type Session = {key: string; source: PlaybackSource; location: Location};
type DockLayoutProps = {host: RefObject<HTMLDivElement|null>; minimized: boolean; children: ReactNode};
const activePlayer = '.short-slot[data-active="true"] .player, .watch-view .player, .live-tv-player';

class PlaybackDockLayout extends Component<DockLayoutProps, object, DOMRect|null> {
  private waiting?: MutationObserver;

  getSnapshotBeforeUpdate(previous: DockLayoutProps) {
    const {host,minimized}=this.props, node=host.current;
    if (!node||previous.minimized===minimized||!canAnimatePlaybackMode(node)) return null;
    const frame=node.querySelector<HTMLIFrameElement>('.live-tv-frame');
    const picture=previous.minimized?node:(frame?.contentDocument??node).querySelector<HTMLElement>(activePlayer);
    return picture?playbackBounds(picture):null;
  }

  componentDidUpdate(previous: DockLayoutProps, _state: object, from?: DOMRect|null) {
    const {host,minimized}=this.props, node=host.current;
    if (previous.minimized===minimized) return;
    this.waiting?.disconnect();
    if (!node||!from) return;
    const frame=node.querySelector<HTMLIFrameElement>('.live-tv-frame');
    const doc=frame?.contentDocument;
    const player=(doc??node).querySelector<HTMLElement>(activePlayer);
    if (!player) return;
    cancelPlaybackModeMotion(node);
    cancelPlaybackModeMotion(player);
    if (!frame||!doc) {
      movePlaybackFrame(minimized?node:player,from);
      return;
    }
    cancelPlaybackModeMotion(frame);
    const innerDock=doc.querySelector('.playback-dock'), root=doc.getElementById('root');
    if(!innerDock||!root)return;
    const whenFrameReady=()=>{
      if(innerDock.hasAttribute('data-minimized')!==minimized)return;
      this.waiting?.disconnect();
      // Match the frame's new height before moving it; the regular resize observer follows.
      frame.style.height=Math.ceil(root.getBoundingClientRect().height)+'px';
      if(minimized)movePlaybackFrame(node,from);
      else movePlaybackFrame(frame,from,player);
    };
    this.waiting=new MutationObserver(whenFrameReady);
    this.waiting.observe(innerDock,{attributes:true,attributeFilter:['data-minimized']});
    whenFrameReady();
  }

  componentWillUnmount() { this.waiting?.disconnect(); }

  render() {
    const {host,minimized,children}=this.props;
    return <div className="playback-dock" data-minimized={minimized || undefined} ref={host}>{children}</div>;
  }
}

export function PlaybackDock({ source, playbackPath, render, children }: {
  source: PlaybackSource | null;
  playbackPath?: string;
  render: (kind: PlaybackSource['kind']) => ReactNode;
  children: ReactNode;
}) {
  const router = useRouter(), location = useLocation();
  const [saved, setSaved] = useState<Session | null>(null);
  const [played, setPlayed] = useState<string | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const incoming = source && {key: JSON.stringify(source), source, location};
  // The new URL can arrive before its match. Never save that URL as the previous player's address.
  if (incoming && playbackPath?.replace(/\/$/,'') === location.pathname.replace(/\/$/,'') &&
    (saved?.key !== incoming.key || saved.location.href !== location.href)) setSaved(incoming);
  const session = incoming ?? (saved?.key === played ? saved : null);
  const minimized = Boolean(session && !source);

  useEffect(() => {
    if (minimized && document.fullscreenElement && host.current?.contains(document.fullscreenElement))
      void document.exitFullscreen().catch(() => {});
  }, [minimized]);

  // Keep the same DOM and decoder while the route changes; only the surrounding layout moves.
  return <>
    <MiniplayerOpenContext.Provider value={minimized}>{children}</MiniplayerOpenContext.Provider>
    {session && <PlaybackDockContext.Provider key={session.key} value={{
      source: session.source, minimized,
      onPlaying: () => setPlayed(session.key),
      onStopped: () => setPlayed(previous=>previous===session.key ? null : previous),
      restore: () => void router.navigate({to: session.location.pathname, search: () => session.location.search as never, hash: session.location.hash}),
      close: () => { setSaved(null); setPlayed(null); }
    }}>
      <PlaybackDockLayout minimized={minimized} host={host}>
        {render(session.source.kind)}
      </PlaybackDockLayout>
    </PlaybackDockContext.Provider>}
  </>;
}
