import { DeviceMobile, FolderSimple, Heart, House, ListBullets, MagnifyingGlass, Television } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import './MediaEmptyState.css';

const icons = {
  home: House,
  folder: FolderSimple,
  'live-tv': Television,
  favorites: Heart,
  playlists: ListBullets,
  search: MagnifyingGlass,
  shorts: DeviceMobile
};

export function MediaEmptyState({ kind, title, heading: Heading = 'h2', fill = false, className, children }: {
  kind: keyof typeof icons;
  title: string;
  heading?: 'h1' | 'h2' | 'h3';
  fill?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const Icon = icons[kind];
  return <div className={className ? 'media-empty '+className : 'media-empty'} data-empty-kind={kind} data-fill={fill || undefined}>
    <div className="media-empty__body">
      <Icon className="media-empty__icon" aria-hidden="true" focusable="false"/>
      <Heading>{title}</Heading>
      {children}
    </div>
  </div>;
}
