import { createRoot } from 'react-dom/client';
import { deviceLocale, initializeLocale, isLocale, setLocale } from '@edition/i18n';
import { invoke } from './bridge';
import { LocaleRoot } from '@virelo/web-ui/i18n/LocaleRoot.tsx';
import { LibraryHistoryProvider } from '@virelo/web-ui/components/LibraryHistory.tsx';
import '@fontsource-variable/inter';
import './styles.css';
import { App } from './App';

import { Hints } from './Hints';
import './controls.css';
async function start() {
  // Windows setup and the player share one per-user language preference.
  if (navigator.userAgent.includes('Windows')) {
    try {
      const code = await invoke<string | null>('setup_language');
      if (isLocale(code) && deviceLocale() !== code) await setLocale(code);
    } catch { /* Fall back to the saved or system language. */ }
  }
  initializeLocale();
  await setLocale(deviceLocale(), false).catch(() => setLocale('en', false));
  createRoot(document.getElementById('root')!).render(
    <LocaleRoot>
      <LibraryHistoryProvider><App /></LibraryHistoryProvider>
      <Hints />
    </LocaleRoot>
  );
}
void start();
