import { Trans } from '@virelo/web-ui/i18n/Trans.tsx';
import { t, useLocale } from '../i18n';
import { PageSkeleton } from '@virelo/web-ui/components/PageSkeleton.tsx';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { usePlaybackDock, usePlaybackSource } from '@virelo/web-ui/components/PlaybackDock.tsx';
import { FloppyDisk, ListPlus } from '@phosphor-icons/react';
import { api } from '../api';
import { PlaybackQueue } from '@virelo/web-ui/components/PlaybackQueue.tsx';
import { SavePlaylist, type PlaylistPickerOpen } from '@virelo/web-ui/components/SavePlaylist.tsx';
import { Player } from '../components/Player';
import { WatchInfo, WatchRecommendations } from '../components/WatchInfo';
import { queueDestination, type RepeatMode } from '@virelo/core/playback-repeat';
import { loadFavoriteQueue, loadMediaQueue } from '../utils/favorites';
import { toggleQueueShuffle } from '@virelo/core/playback-queue';
import { sortSeriesEpisodes } from '@virelo/core/series-playback';
import { usePlaybackQueue } from '@virelo/web-ui/hooks/usePlaybackQueue.ts';
import { useQueueSession } from '@virelo/web-ui/hooks/useQueueSession.ts';
import { waitForQueueSessionWrites } from '@virelo/web-ui/utils/queue-session-writes.ts';
import type { SavedQueueState } from '@virelo/core/queue-session';
import { useQueueLayout } from '@virelo/web-ui/hooks/useQueueLayout.ts';
import type { MediaItem, PlaylistDetail, QueueBehavior } from '../types';

export function WatchView() {
  useLocale();
  const client = useQueryClient();
  const { mediaId, search:searchParams } = usePlaybackSource('watch');
  const minimized=usePlaybackDock()?.minimized;
  const seriesQueue = Boolean(searchParams.seriesTitle && searchParams.libraryId);
  const queueEnabled = Boolean(searchParams.queue || searchParams.playlistId || seriesQueue || searchParams.resumeSession);
  const resumeQ = useQuery({ queryKey: ['queue-session', searchParams.resumeSession], queryFn: async ({ signal }) => { await waitForQueueSessionWrites(client, searchParams.resumeSession!); if (signal.aborted) throw signal.reason; return api.queueSession(searchParams.resumeSession!); }, enabled: Boolean(searchParams.resumeSession), staleTime: 0, refetchOnMount: 'always' });
  const playlistId = searchParams.resumeSession ? resumeQ.data?.playlistId : searchParams.playlistId;
  // Play all starts a new run. A saved Continue Watching session always uses normal resume rules.
  const restartPlaylist = Boolean(playlistId && !searchParams.resumeSession && searchParams.restartPlaylist);
  const playlistQ = useQuery({ queryKey: ['playlist', playlistId], queryFn: () => api.playlist(playlistId!), enabled: playlistId !== undefined, ...(searchParams.resumeSession ? { staleTime: 0, refetchOnMount: 'always' as const } : {}) });
  const queueLayout = useQueueLayout(state => state.layout);
  const settingsQ = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  const queueQ = useQuery({
    queryKey: ['watch-queue', searchParams],
    queryFn: async () => {
      const source = await (searchParams.favorites ? loadFavoriteQueue : loadMediaQueue)((offset, limit) => api.media({
        liked: searchParams.favorites ? 1 : undefined, search: searchParams.search, folder: searchParams.folder, recursive: searchParams.exactFolder?0:1,
        libraryId: searchParams.libraryId, kind: seriesQueue ? 'series' : undefined,
        seriesTitle: seriesQueue ? searchParams.seriesTitle : undefined,
        sort: searchParams.sort === 'random' && searchParams.seed===undefined ? 'title' : searchParams.sort, seed:searchParams.seed, offset, limit
      }));
      return seriesQueue ? sortSeriesEpisodes(source, searchParams.seriesTitle!, searchParams.libraryId!) : source;
    },
    enabled: queueEnabled && playlistId === undefined && !searchParams.resumeSession
  });
  const itemQ = useQuery({ queryKey: ['media', Number(mediaId)], queryFn: () => api.mediaById(Number(mediaId)), enabled: !queueEnabled });
  if (queueEnabled) {
    const source = searchParams.resumeSession && !resumeQ.data ? undefined : playlistId ? playlistQ.data?.items : searchParams.resumeSession ? resumeQ.data?.items : queueQ.data;
    const error = searchParams.resumeSession && resumeQ.error ? resumeQ.error : playlistId ? playlistQ.error : queueQ.error;
    const retry = () => { if (searchParams.resumeSession) void resumeQ.refetch(); if (playlistId) void playlistQ.refetch(); else if (!searchParams.resumeSession) void queueQ.refetch(); };
    if (error && (!source || searchParams.resumeSession)) return <div className="watch-empty" role="alert"><h1>{t("Could not load queue")}</h1><p>{t(error.message)}</p><button onClick={retry}>{t("Try again")}</button></div>;
    if (!source || settingsQ.isPending || searchParams.resumeSession && (!resumeQ.isFetchedAfterMount || playlistId && !playlistQ.isFetchedAfterMount)) return <PageSkeleton kind="watch" queueLayout={queueLayout}/>;
    return <QueuedWatch key={JSON.stringify([mediaId, searchParams.search, searchParams.folder, searchParams.exactFolder, searchParams.libraryId, searchParams.seriesTitle, searchParams.sort, searchParams.seed, searchParams.favorites, searchParams.playlistId, searchParams.resumeSession, restartPlaylist])}
      source={source} initialId={Number(mediaId)} behavior={settingsQ.data?.queueBehavior ?? 'auto'} shuffle={searchParams.sort === 'random' && searchParams.seed===undefined}
      saved={resumeQ.data?.state} resumeKey={searchParams.resumeSession} queueResumePosition={settingsQ.data?.queueResumePosition ?? false} restartPlaylist={restartPlaylist}
      playlist={playlistId ? playlistQ.data : undefined} refreshError={error?.message} onRetry={retry}/>;
  }
  if (itemQ.isError) return <div className="watch-empty"><h1>{t("Video unavailable")}</h1><p>{t(itemQ.error.message)}</p><button onClick={() => void itemQ.refetch()}>{t("Try again")}</button></div>;
  if (itemQ.isLoading || !itemQ.data) return <PageSkeleton kind="watch"/>;
  return <div className="watch-view"><Player item={itemQ.data} autoPlay/>{!minimized&&<>
    <WatchInfo item={itemQ.data} actions={<SavePlaylist mediaIds={[itemQ.data.id]}/>}/><WatchRecommendations item={itemQ.data}/>
  </>}</div>;
}

function QueuedWatch({ source, initialId, behavior, shuffle, playlist, refreshError, onRetry, saved, resumeKey, queueResumePosition, restartPlaylist }: { source: MediaItem[]; initialId: number; behavior: QueueBehavior; shuffle: boolean; playlist?: PlaylistDetail; refreshError?: string; onRetry: () => void; saved?: SavedQueueState; resumeKey?: string; queueResumePosition: boolean; restartPlaylist: boolean }) {
  useLocale();
  const { queue, items, activeIndex, update, select } = usePlaybackQueue(source, initialId, shuffle, saved);
  const minimized=usePlaybackDock()?.minimized;
  const session = useQueueSession(queue, playlist?.id, resumeKey);
  const [resumeFromHistory, setResumeFromHistory] = useState(true);
  const selectManually = (index: number) => { setResumeFromHistory(true); select(index); };
  const layout = useQueueLayout(state => state.layout);
  const [repeatOverride, setRepeatOverride] = useState<RepeatMode | null>(null);
  const [saveOpen, setSaveOpen] = useState<PlaylistPickerOpen | null>(null);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => api.updatePlaylist(playlist!.id, { revision: playlist!.revision, mediaIds: items.map(item => item.id) }),
    onSuccess: saved => { client.setQueryData(['playlist', saved.id], saved); void client.invalidateQueries({ queryKey: ['playlists'] }); }
  });
  const dirty = playlist && (items.length !== playlist.items.length || items.some((item, index) => item.id !== playlist.items[index]?.id));
  const repeat = repeatOverride ?? (behavior === 'loop' ? 'queue' : 'off');
  const current = items[activeIndex];
  if (!current) return <div className="watch-empty"><h1>{playlist ? t("No available videos in this playlist") : t("No videos in this queue")}</h1><p>{playlist ? t("Restore library access or add more videos to continue.") : t("The current filter matches no available videos.")}</p>{playlist && <Link to="/app/playlists/$playlistId" params={{playlistId:String(playlist.id)}}>{t("Open playlist")}</Link>}</div>;
  const wraps = repeat === 'queue';
  const advance = (direction: 1 | -1, ended = false) => {
    const next = queueDestination(activeIndex, items.length, direction, repeat, ended, behavior !== 'manual');
    if (next !== null) { setResumeFromHistory(ended ? queueResumePosition : true); select(next); }
    else if (ended && activeIndex === items.length - 1 && repeat === 'off') session.complete();
  };
  return <div className="watch-view has-queue" data-queue-layout={layout}>
    <div className="watch-main">
      <Player item={current} queue={items} queueIndex={activeIndex} onEnded={() => advance(1, true)} resumeFromHistory={!restartPlaylist && resumeFromHistory}
        automatic={behavior!=='manual'} resumeQueue={queueResumePosition&&!restartPlaylist}
        onDesktopSelect={id=>{const index=items.findIndex(item=>item.id===id); if(index>=0&&index!==activeIndex) select(index);}}
        onDesktopEnd={id=>{if(items[items.length-1]?.id===id) session.complete();}}
        onNext={() => advance(1)} onPrev={() => advance(-1)}
        canGoNext={items.length > 1 && (activeIndex < items.length - 1 || wraps)} canGoPrev={items.length > 1 && (activeIndex > 0 || wraps)}
        repeatMode={repeat} onRepeatChange={setRepeatOverride} shuffled={queue.shuffled} onShuffle={()=>update(toggleQueueShuffle)} autoPlay/>
      {!minimized&&<WatchInfo item={current} actions={<SavePlaylist mediaIds={[current.id]}/>}>
        {session.error && <p className="error-copy" role="alert">{t(session.error)}</p>}
        {refreshError && <p className="error-copy" role="alert"><Trans message="Could not refresh the queue. {value0} {value1}" values={{value0:t(refreshError),value1:<button type="button" onClick={onRetry}>{t("Try again")}</button>}}/></p>}
      </WatchInfo>}
    </div>
    {!minimized&&<><PlaybackQueue items={items} activeIndex={activeIndex} repeatMode={repeat} onRepeatChange={setRepeatOverride}
      onSelect={selectManually} state={queue} onEdit={change=>{setResumeFromHistory(true);update(change);}}
      heading={playlist && <Link to="/app/playlists/$playlistId" params={{playlistId:String(playlist.id)}} title={playlist.name}>{playlist.name}</Link>}
      menuActions={[
        ...(playlist ? [{label:t("Save current order"),icon:<FloppyDisk/>,disabled:!dirty || save.isPending,action:()=>save.mutate()}] : []),
        {label:t("Save queue as playlist"),icon:<ListPlus/>,action:(anchor,keyboard)=>{if(anchor)setSaveOpen({anchor,keyboard});}}
      ]}
      feedback={<>
        {save.error && <p className="queue-save-error error-copy" role="alert">{t(save.error.message)}</p>}
        <span className="sr-only" role="status">{save.isPending ? t("Working…") : save.isSuccess && !dirty ? t("Saved") : ''}</span>
        {saveOpen && <SavePlaylist mediaIds={items.map(item=>item.id)} initialOpen={saveOpen} onClose={()=>setSaveOpen(null)}/>}
      </>}/>
    <WatchRecommendations item={current}/></>}
  </div>;
}
