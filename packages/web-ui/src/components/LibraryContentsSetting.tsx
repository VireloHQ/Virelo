import { Switch } from '@heroui/react';
import { t, useLocale } from '@edition/i18n';
import { useLibraryLayout } from '../hooks/useLibraryLayout';

export function LibraryContentsSetting() {
  useLocale();
  const include = useLibraryLayout(state => state.includeSubfolders);
  const setInclude = useLibraryLayout(state => state.setIncludeSubfolders);
  const label = t('Include videos from subfolders');
  return (
    <div className="setting-row library-contents-setting">
      <div className="setting-copy"><div>
        <strong>{label}</strong>
        <p>{t('Show videos from every nested folder when browsing a folder.')}</p>
      </div></div>
      <Switch aria-label={label} isSelected={include} onChange={setInclude}>
        <Switch.Content><Switch.Control><Switch.Thumb /></Switch.Control></Switch.Content>
      </Switch>
    </div>
  );
}
