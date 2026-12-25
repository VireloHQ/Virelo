import { useState } from 'react';
import { Input } from '@heroui/react';
import { libraryName } from '@virelo/core/library-names';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import '@virelo/web-ui/components/LibraryFolderButton.css';
import { msg } from './i18n';

export function FolderNameDialog({ name, mode, save, close }: {
  name: string;
  mode: 'pointer' | 'keyboard';
  save: (name: string) => Promise<void>;
  close: () => void;
}) {
  const [value, setValue] = useState(name);
  return (
    <ConfirmationDialog
      triggerLabel={msg('Rename folder')}
      title={msg('Rename folder')}
      confirmLabel={msg('Save')}
      confirmVariant="primary"
      initialOpen={mode}
      onAfterClose={close}
      onConfirm={async () => {
        try {
          await save(libraryName(value));
        } catch (error) {
          throw new Error(msg(error instanceof Error ? error.message : String(error)));
        }
      }}
    >
      <label className="library-name-field">
        <span>{msg('Display name')}</span>
        <Input aria-label={msg('Display name')} value={value} onChange={e => setValue(e.target.value)}
          maxLength={200} autoFocus />
      </label>
    </ConfirmationDialog>
  );
}
