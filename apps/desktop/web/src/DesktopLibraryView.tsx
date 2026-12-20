import { t } from '@edition/i18n';
import type { ReactNode } from 'react';
import { LibraryExplorer } from '@virelo/web-ui/components/LibraryExplorer.tsx';
import type { LibraryFolderButtonProps } from '@virelo/web-ui/components/LibraryFolderButton.tsx';
import { LibraryFolderNavigation } from '@virelo/web-ui/components/LibraryFolderNavigation.tsx';
import { useLibraryLayout } from '@virelo/web-ui/hooks/useLibraryLayout.ts';
import { explorerFolders, type LibraryLocation } from '@virelo/web-ui/utils/library-explorer.ts';
import { libraryFolderChildren } from '@virelo/web-ui/utils/library-folder-children.ts';
import type { FolderEntry, Library } from './types';
import './desktop-library-view.css';

export function DesktopLibraryView({
  title, count, libraries, entries, location, searching, toolbar, children,
  canBack, canForward, onBack, onForward, onNavigate, renderFolder
}: {
  title: string;
  count: number;
  libraries: Library[];
  entries: FolderEntry[];
  location: LibraryLocation;
  searching: boolean;
  toolbar: ReactNode;
  children: ReactNode;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onNavigate: (location: LibraryLocation) => void;
  renderFolder: (props: LibraryFolderButtonProps) => ReactNode;
}) {
  const layout = useLibraryLayout(state => state.layout);
  const explorer = layout === 'explorer';
  const childFolders = libraryFolderChildren(entries, libraries, location.libraryId, location.folder);
  const currentLibrary = libraries.find(library => library.id === location.libraryId);
  const rootCount = entries.filter(entry =>
    !entry.folder && (location.libraryId === null || location.libraryId === entry.library_id)
  ).reduce((sum, entry) => sum + entry.count, 0);
  const tree = explorer ? explorerFolders(libraries, entries) : undefined;
  const folderCount = !searching && explorer
    ? location.libraryId === null ? libraries.length : childFolders.length
    : 0;
  return (
    <section className="library-view desktop-library-view" data-layout={layout}>
      <header className="content-heading">
        <div><h1>{title}</h1><p>{t('{count} items', { count: count + folderCount })}</p></div>
        {toolbar}
      </header>
      {tree && libraries.length ? (
        <LibraryExplorer roots={tree.roots} nodes={tree.nodes} location={location} canRename={false}
          canBack={canBack} canForward={canForward} onBack={onBack} onForward={onForward}
          onNavigate={onNavigate} renderFolder={renderFolder} searching={searching}>
          {children}
        </LibraryExplorer>
      ) : (
        <>
          {!searching && (
            <LibraryFolderNavigation libraries={libraries} location={location} currentLibrary={currentLibrary}
              childFolders={childFolders} rootCount={rootCount} canRename={false}
              onNavigate={onNavigate} renderFolder={renderFolder} />
          )}
          {children}
        </>
      )}
    </section>
  );
}
