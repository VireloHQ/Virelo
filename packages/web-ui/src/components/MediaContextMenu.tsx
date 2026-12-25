import type { ComponentProps } from 'react';
import type { MediaItem } from '@edition/types';
import { PlaylistPicker } from './SavePlaylist';
import { MediaActionMenu } from './MediaActionMenu';

export function MediaContextMenu(props: Omit<ComponentProps<typeof MediaActionMenu>, 'playlist'|'extra'|'item'> & { item: MediaItem }) {
  return <MediaActionMenu {...props} playlist={(id,pending,onSaved)=>
    <PlaylistPicker id={id} mediaIds={[props.item.id]} pending={pending} onSaved={onSaved}/>
  }/>;
}
