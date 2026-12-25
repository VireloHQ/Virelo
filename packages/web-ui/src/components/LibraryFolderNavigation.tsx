import { t, useLocale } from '@edition/i18n';
import { FolderSimple } from '@phosphor-icons/react';
import { useRef, type ReactNode } from 'react';
import type { Library } from '@edition/types';
import { useRowWheel } from '../hooks/useRowWheel';
import { folderDisplayName } from '../utils/library-folder-children';
import type { LibraryLocation } from '../utils/library-explorer';
import { LibraryFolderButton, type LibraryFolderButtonProps } from './LibraryFolderButton';

export function LibraryFolderNavigation({
  libraries, location, currentLibrary, childFolders, rootCount, canRename, onNavigate,
  renderFolder = props => <LibraryFolderButton {...props} />
}: {
  libraries: Library[];
  location: LibraryLocation;
  currentLibrary?: Library;
  childFolders: Array<{ libraryId: number; folder: string; name: string; count: number }>;
  rootCount: number;
  canRename: boolean;
  onNavigate: (next: LibraryLocation) => void;
  renderFolder?: (props: LibraryFolderButtonProps) => ReactNode;
}) {
  useLocale();
  if (!libraries.length) return null;
  const { libraryId, folder } = location;
  const segments = folder ? folder.split('/') : [];
  return (
    <>
      <nav className="folder-nav" aria-label={t('Library selection')}>
        <FolderRow>
          {(libraries.length > 1 || libraryId !== null) && (
            <button className={`folder-chip ${libraryId === null ? 'active' : ''}`}
              onClick={() => onNavigate({ libraryId: null, folder: null })}>{t('All libraries')}</button>
          )}
          {libraries.map(library => (
            <FolderItem key={library.id} render={renderFolder} library={library} label={library.label}
              active={currentLibrary?.id === library.id} canRename={canRename}
              onClick={() => onNavigate({ libraryId: library.id, folder: null })} />
          ))}
        </FolderRow>
      </nav>
      <nav className="folder-nav" aria-label={t('Folder navigation')}>
        <FolderRow className="crumbs">
          <button className={`folder-chip crumb ${folder === null ? 'active' : ''}`}
            onClick={() => onNavigate({ libraryId, folder: null })}>{t('All folders')}</button>
          {segments.map((segment, index) => {
            const path = segments.slice(0, index + 1).join('/');
            const label = folderDisplayName(currentLibrary, path, segment);
            const open = () => onNavigate({ libraryId, folder: path });
            return currentLibrary ? (
              <FolderItem key={path} render={renderFolder} library={currentLibrary} folder={path}
                label={label} active={index === segments.length - 1} crumb canRename={canRename} onClick={open} />
            ) : <button key={path} className="folder-chip crumb" onClick={open}>{label}</button>;
          })}
          {folder === '' && <span className="folder-chip crumb active">{t('Root')}</span>}
        </FolderRow>
        {childFolders.length > 0 && <FolderRow>
          {childFolders.map(child => {
            const library = libraries.find(item => item.id === child.libraryId);
            if (!library) return null;
            const label = folderDisplayName(library, child.folder, child.name);
            return (
              <FolderItem key={child.libraryId + ':' + child.folder} render={renderFolder} library={library}
                folder={child.folder} label={label} canRename={canRename}
                onClick={() => onNavigate({ libraryId: child.libraryId, folder: child.folder })}>
                <FolderSimple /><span>{currentLibrary ? '' : library.label + ' / '}{label}</span><em>{child.count}</em>
              </FolderItem>
            );
          })}
        </FolderRow>}
        {rootCount > 0 && folder === null && <FolderRow>
          <button className="folder-chip" onClick={() => onNavigate({ libraryId, folder: '' })}>
            <FolderSimple />{t('Root')}<em>{rootCount}</em>
          </button>
        </FolderRow>}
      </nav>
    </>
  );
}

function FolderItem({ render, ...props }: LibraryFolderButtonProps & {
  render: (props: LibraryFolderButtonProps) => ReactNode;
}) {
  return render(props);
}

function FolderRow({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useRowWheel(ref);
  return <div ref={ref} className={`folder-row ${className}`}>{children}</div>;
}
