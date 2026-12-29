import { Switch } from '@heroui/react';
import { t } from '@edition/i18n';
import { useEffect, useState } from 'react';

const key = 'virelo-startup-splash:v1';

export function showStartupSplash() {
  try { return localStorage.getItem(key) !== 'false'; }
  catch { return true; }
}

export function StartupSplashSetting({ desktop = false }: { desktop?: boolean }) {
  const [enabled, setEnabled] = useState(showStartupSplash);
  const [failed, setFailed] = useState(false);
  const label = t('Show splash screen on startup');
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.key === key || event.key === null) setEnabled(showStartupSplash());
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  function save(value: boolean) {
    try {
      localStorage.setItem(key, String(value));
      setEnabled(value);
      setFailed(false);
    } catch { setFailed(true); }
  }
  return <>
    <div className={desktop ? 'pref-line' : 'setting-row'}>
      {desktop ? <span>{label}</span> : <div className="setting-copy"><strong>{label}</strong></div>}
      <Switch aria-label={label} isSelected={enabled} onChange={save}>
        <Switch.Content><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content>
      </Switch>
    </div>
    {failed && <p className="error-copy" role="alert">{t('Could not save this setting.')}</p>}
  </>;
}
