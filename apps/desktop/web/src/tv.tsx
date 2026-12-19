import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LocaleRoot } from '@virelo/web-ui/i18n/LocaleRoot.tsx';
import { LiveTv } from '@virelo/web-ui/components/LiveTv.tsx';
import { localLiveTv } from '../../../web/web/src/iptv-local';
import { AppearanceContext } from './components/AppearanceProvider';
import { appearanceVariables, normalizeAppearance } from '../../../server/src/appearance';
import { languages, setLocale } from './i18n';
import '@fontsource-variable/inter';
import '../../../web/web/src/styles.css';
import '../../../web/web/src/streaming-ui.css';
import '@virelo/web-ui/appearance.css';
import '@virelo/web-ui/ui-motion.css';
import './tv.css';

const params = new URLSearchParams(location.search);
const look = normalizeAppearance({ accentColor: params.get('accent'), controllerStyle: params.get('style') });
for (const [name, value] of Object.entries(appearanceVariables(look.accentColor)))
  document.documentElement.style.setProperty(name, value);
const locale = languages.find(l => l.value === params.get('lang'))?.value ?? 'en';
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 20000, refetchOnWindowFocus: false } }
});
void setLocale(locale, false).then(() => {
  createRoot(document.getElementById('root')!).render(
    <LocaleRoot>
      <QueryClientProvider client={client}>
        <AppearanceContext.Provider value={{ value: look }}>
          <div className="app-shell tv-shell">
            <LiveTv service={localLiveTv} />
          </div>
        </AppearanceContext.Provider>
      </QueryClientProvider>
    </LocaleRoot>
  );
});
