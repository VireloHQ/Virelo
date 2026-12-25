import { createRoot } from 'react-dom/client';
import { initializeLocale } from '@edition/i18n';
import { LocaleRoot } from '@virelo/web-ui/i18n/LocaleRoot.tsx';
import { LibraryHistoryProvider } from '@virelo/web-ui/components/LibraryHistory.tsx';
import '@fontsource-variable/inter';
import './styles.css';
import { App } from './App';

import { Hints } from './Hints';
import './controls.css';
initializeLocale();
createRoot(document.getElementById('root')!).render(
  <LocaleRoot>
    <LibraryHistoryProvider><App /></LibraryHistoryProvider>
    <Hints />
  </LocaleRoot>
);
