import { t, useLocale } from '../i18n';
import { useRef, useState } from 'react';
import { Button, Input } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ListPlus } from '@phosphor-icons/react';
import { PlaylistPlaybackActions } from '@virelo/web-ui/components/PlaylistPlaybackActions.tsx';
import { MediaEmptyState } from '@virelo/web-ui/components/MediaEmptyState.tsx';
import { api } from '../api';
import { PageSkeleton } from '@virelo/web-ui/components/PageSkeleton.tsx';
import { PlaybackQueue } from '@virelo/web-ui/components/PlaybackQueue.tsx';
import { PlaylistArtwork } from '@virelo/web-ui/components/PlaylistArtwork.tsx';
import { PlaylistVideoPicker } from '@virelo/web-ui/components/PlaylistVideoPicker.tsx';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { usePlaybackQueue } from '@virelo/web-ui/hooks/usePlaybackQueue.ts';
import { MAX_PLAYLIST_ITEMS, playlistName } from '../utils/playlist-values';
import type { PlaylistDetail } from '../types';
import '@virelo/web-ui/components/Playlists.css';

export function PlaylistsView() {
  useLocale();
  const navigate = useNavigate(), client = useQueryClient();
  const [name, setName] = useState('');
  const query = useQuery({ queryKey: ['playlists'], queryFn: api.playlists });
  const create = useMutation({
    mutationFn: () => api.createPlaylist({ name: playlistName(name), mediaIds: [] }),
    onSuccess: async playlist => { await client.invalidateQueries({ queryKey: ['playlists'] }); void navigate({ to: '/app/playlists/$playlistId', params: { playlistId: String(playlist.id) } }); }
  });
  const empty = query.isSuccess && query.data.length === 0;
  const form = <>
    <form className="playlist-create" onSubmit={event => { event.preventDefault(); if (!create.isPending) create.mutate(); }}>
      <label className="playlist-field"><span>{t("New playlist")}</span><Input aria-label={t("New playlist name")} maxLength={100} placeholder={t("Playlist name")} value={name} onChange={event => setName(event.target.value)}/></label>
      <Button type="submit" isPending={create.isPending} isDisabled={create.isPending || !name.trim()}>{t("Create playlist")}</Button>
    </form>
    {create.error && <p className="error-copy" role="alert">{t(create.error.message)}</p>}
  </>;
  return <div className="content-view playlists-view">
    <header className="content-heading"><div><h1>{t("Playlists")}</h1></div><Link to="/app/library">{t("Browse library")}</Link></header>
    {!empty && form}
    {query.isPending ? <p role="status">{t("Loading playlists…")}</p> : query.isError ? <div className="playlist-feedback" role="alert"><p>{t(query.error.message)}</p><Button variant="secondary" onPress={() => void query.refetch()}>{t("Try again")}</Button></div>
      : query.data.length ? <ul className="playlist-collection" aria-label={t("Saved playlists")}>{query.data.map(playlist => <li key={playlist.id}>
        <Link to="/app/playlists/$playlistId" params={{ playlistId: String(playlist.id) }}>
          <PlaylistArtwork playlist={playlist}/><div><h2 title={playlist.name}>{playlist.name}</h2><p>{t('{count} videos',{count:playlist.itemCount})}{playlist.unavailableCount ? ' · '+t('{count} unavailable videos',{count:playlist.unavailableCount}) : ''}</p></div><span>{t("Open")}</span>
        </Link>
      </li>)}</ul> : <MediaEmptyState fill kind="playlists" title={t("No playlists yet")}>{form}</MediaEmptyState>}
  </div>;
}

export function PlaylistView() {
  useLocale();
  const { playlistId } = useParams({ from: '/app/playlists/$playlistId' });
  const id = Number(playlistId);
  const query = useQuery({ queryKey: ['playlist', id], queryFn: () => api.playlist(id), refetchOnWindowFocus: false });
  if (query.isPending) return <PageSkeleton kind="library"/>;
  if (query.isError) return <div className="content-view playlist-feedback" role="alert"><h1>{t("Playlist unavailable")}</h1><p>{t(query.error.message)}</p><Button variant="secondary" onPress={() => void query.refetch()}>{t("Try again")}</Button><Link to="/app/playlists">{t("All playlists")}</Link></div>;
  return <PlaylistEditor key={query.data.id + ':' + query.data.revision} playlist={query.data} reload={() => query.refetch().then(result => { if (result.error) throw result.error; })}/>;
}

function PlaylistEditor({ playlist, reload }: { playlist: PlaylistDetail; reload: () => Promise<unknown> }) {
  useLocale();
  const navigate = useNavigate(), client = useQueryClient();
  const [name, setName] = useState(playlist.name), [notice, setNotice] = useState('');
  const [adding,setAdding] = useState(false);
  const [animatePicker,setAnimatePicker] = useState(false);
  const addVideos=useRef<HTMLButtonElement>(null);
  const { queue, items, update } = usePlaybackQueue(playlist.items, playlist.items[0]?.id ?? 0);
  const dirty = name.trim() !== playlist.name || items.length !== playlist.items.length || items.some((item, index) => item.id !== playlist.items[index]?.id);
  const save = useMutation({
    mutationFn: (additions?:number[]) => api.updatePlaylist(playlist.id, additions&&!dirty
      ? { revision:playlist.revision, mediaIds:additions, append:true }
      : { revision:playlist.revision, name:playlistName(name), mediaIds:[...items.map(item=>item.id),...(additions??[])] }),
    onSuccess: (saved,additions) => {
      client.setQueryData(['playlist',playlist.id],saved);
      void client.invalidateQueries({queryKey:['playlists']});
      if(additions)requestAnimationFrame(()=>document.getElementById('playlist-add-videos')?.focus({preventScroll:true}));
    }
  });
  const closePicker=()=>{
    setAdding(false);
    save.reset();
    requestAnimationFrame(()=>{
      // The trigger can still be inert until the dialog unmounts.
      // Do not take focus from a control activated outside the picker.
      if(document.activeElement===document.body||document.activeElement?.closest('#playlist-video-picker')) {
        addVideos.current?.focus({preventScroll:true});
      }
    });
  };
  const play = (index: number, mode: 'resume' | 'restart' | 'shuffle' = 'resume') => {
    if (dirty) { setNotice('Save your changes before starting playback.'); return; }
    const shuffle = mode === 'shuffle';
    const selected = items[shuffle ? Math.floor(Math.random() * items.length) : index];
    if (selected) void navigate({ to: '/app/watch/$mediaId', params: { mediaId: String(selected.id) }, search: { queue: true, playlistId: playlist.id, restartPlaylist: mode === 'restart' || undefined, sort: shuffle ? 'random' : undefined } });
  };
  return <div className="content-view playlist-editor">
    <Link className="playlist-back" to="/app/playlists">{t("All playlists")}</Link>
    <header className="content-heading"><div><h1>{playlist.name}</h1><p>{t('{count} videos',{count:playlist.itemCount})}</p></div>
      <PlaylistPlaybackActions count={items.length} disabled={dirty || save.isPending}
        onPlay={shuffle => play(0, shuffle ? 'shuffle' : 'restart')}
        onShorts={() => void navigate({ to: '/app/shorts', search: { playlistId: playlist.id } })}/>
    </header>
    <form className="playlist-create" onSubmit={event => { event.preventDefault(); if (dirty && !save.isPending) save.mutate(); }}>
      <label className="playlist-field"><span>{t("Playlist name")}</span><Input aria-label={t("Playlist name")} maxLength={100} value={name} onChange={event => setName(event.target.value)}/></label>
      <Button type="submit" isPending={save.isPending&&!adding} isDisabled={!dirty || save.isPending}>{t("Save changes")}</Button>
    </form>
    {save.error && !adding && <div className="playlist-feedback" role="alert"><p>{t(save.error.message)}</p></div>}
    {notice && <p className="playlist-notice" role="status">{t(notice)}</p>}
    {playlist.unavailableCount > 0 && <p className="playlist-notice">{t('{count} videos are unavailable. Check library access.',{count:playlist.unavailableCount})}</p>}
    <PlaybackQueue editing items={items} activeIndex={-1} repeatMode="off" onRepeatChange={() => {}} onSelect={index => play(index)} state={queue} onEdit={update}
      headerActions={<Button ref={addVideos} id="playlist-add-videos" variant="secondary" className="playlist-add-videos" aria-haspopup="dialog" aria-expanded={adding} aria-controls={adding?'playlist-video-picker':undefined}
        isDisabled={save.isPending} onPressStart={event=>setAnimatePicker(['mouse','touch','pen'].includes(event.pointerType))}
        onPress={()=>adding?closePicker():setAdding(true)}><ListPlus aria-hidden="true"/><span>{t("Add videos")}</span></Button>}
      />
    {adding&&<PlaylistVideoPicker anchorRef={addVideos} animate={animatePicker} items={items} capacity={MAX_PLAYLIST_ITEMS-items.length-playlist.unavailableCount} dirty={dirty}
      pending={save.isPending} error={save.error} onClose={closePicker} onAdd={ids=>save.mutate(ids)}/>}
    <footer className="playlist-management">
      <span role="status">{dirty ? t("Unsaved changes") : t("All changes saved")}</span>
      <div><ConfirmationDialog triggerLabel={t("Reload playlist")} title={t("Reload playlist?")} confirmLabel={t("Reload")} onConfirm={reload}><p>{t("Discard unsaved changes and reload?")}</p></ConfirmationDialog>
      <ConfirmationDialog triggerLabel={t("Delete playlist")} title={t("Delete playlist?")} confirmLabel={t("Delete playlist")} onConfirm={async () => {
        await api.deletePlaylist(playlist.id, playlist.revision); await client.invalidateQueries({ queryKey: ['playlists'] });
        client.removeQueries({ queryKey: ['playlist', playlist.id] }); void navigate({ to: '/app/playlists' });
      }}><p><strong>{playlist.name}</strong></p></ConfirmationDialog></div>
    </footer>
  </div>;
}
