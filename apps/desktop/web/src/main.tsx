import { createRoot } from 'react-dom/client';
import { initializeLocale } from '@edition/i18n';
import { LocaleRoot } from '@virelo/web-ui/i18n/LocaleRoot.tsx';
import '@fontsource-variable/inter';
import './styles.css';
import { App } from './App';

initializeLocale();
createRoot(document.getElementById('root')!).render(
  <LocaleRoot>
    <App />
  </LocaleRoot>
);
