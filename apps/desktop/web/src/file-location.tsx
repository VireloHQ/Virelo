import { FolderOpen } from '@phosphor-icons/react';
import { msg } from './i18n';

export function fileLocationAction(id: number, open: (id: number) => void) {
  return { label: msg('Open file location'), icon: <FolderOpen />, action: () => open(id) };
}
