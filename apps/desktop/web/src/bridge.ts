import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useRef } from 'react';
import type { Video, Page, Filter, Folder, Playlist } from './model';
export { invoke };
export function useEvent<T>(name: string, callback: (data: T) => void) {
  const latest = useRef(callback);
  latest.current = callback;
  useEffect(() => {
    let active = true;
    const pending = listen<T>(name, event => {
      if (active) latest.current(event.payload);
    });
    return () => {
      active = false;
      void pending.then(off => off());
    };
  }, [name]);
}
export const files = () => invoke<Video[]>('pick_files');
export const sources = (remote?: number) => invoke<[Folder[], Playlist[]]>('sources', { remote });
export const catalog = (filter: Filter, remote?: number) => invoke<Page>('catalog', { filter, remote });
export const folders = () => invoke<number | null>('pick_library');
export const playControl = (session: number, type: string, value?: number | boolean | string) =>
  invoke('control', { session, action: { type, value } });
