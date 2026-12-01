import { DeviceMobile, FolderSimple, Heart, House, ListBullets, MagnifyingGlass } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import './MediaEmptyState.css';

const icons = {
  home: House,
  folder: FolderSimple,
  favorites: Heart,
  playlists: ListBullets,
  search: MagnifyingGlass,
  shorts: DeviceMobile
};

export function MediaEmptyState({ kind, title, heading: Heading = 'h2', className, children }: {
  kind: keyof typeof icons;
  title: string;
  heading?: 'h1' | 'h2' | 'h3';
  className?: string;
  children?: ReactNode;
}) {
  const Icon = icons[kind];
  return <div className={className ? 'media-empty '+className : 'media-empty'} data-empty-kind={kind}>
    <div className="media-empty__body">
      <Icon className="media-empty__icon" aria-hidden="true" focusable="false"/>
      <Heading>{title}</Heading>
      {children}
    </div>
  </div>;
}
