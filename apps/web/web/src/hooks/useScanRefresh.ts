import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';

export function useScanRefresh() {
  const client = useQueryClient();
  const scan = useQuery({ queryKey: ['scan'], queryFn: api.scanStatus, refetchInterval: query => query.state.data?.running ? 1000 : 5000 });
  const finishedAt = scan.data?.finishedAt;
  const lastFinished = useRef<number | null>(null);
  useEffect(() => {
    const refresh = () => {
      void client.invalidateQueries({predicate:query=>[
        'libraries','home','media','related','series-episodes','favorites','search','watch-queue','queue','playlists'
      ].includes(String(query.queryKey[0]))});
      void client.invalidateQueries({predicate:query=>query.queryKey[0]==='shorts' || query.queryKey[0]==='playlist',refetchType:'none'});
    };
    window.addEventListener('virelo-title-metadata-changed',refresh);
    return () => window.removeEventListener('virelo-title-metadata-changed',refresh);
  },[client]);
  useEffect(() => {
    if (!finishedAt || lastFinished.current === finishedAt) return;
    lastFinished.current = finishedAt;
    void client.invalidateQueries({ predicate: query => ['home', 'media', 'folders', 'favorites', 'thumbnail', 'search', 'watch-queue', 'queue', 'related', 'playlists'].includes(String(query.queryKey[0])) || query.queryKey[0] === 'shorts' && query.queryKey[1] === 'row' });
    // Refresh editors and the playing feed on their next visit without resetting unsaved work or playback.
    void client.invalidateQueries({ predicate: query => query.queryKey[0] === 'playlist' || query.queryKey[0] === 'shorts' && query.queryKey[1] !== 'row', refetchType: 'none' });
  }, [client, finishedAt]);
  return scan.data;
}
