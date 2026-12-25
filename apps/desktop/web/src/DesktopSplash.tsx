import { SplashScreen } from '@virelo/web-ui/components/SplashScreen.tsx';
import smallWebp from '../../../server/web/public/virelo-icon-512.webp';
import largeWebp from '../../../server/web/public/virelo-icon.webp';
import smallPng from '../../../server/web/public/virelo-icon-512.png';
import largePng from '../../../server/web/public/virelo-icon.png';

const sizes = '(max-width:520px) clamp(180px,56vw,240px), clamp(220px,30vw,320px)';
const artwork = (
  <picture>
    <source type="image/webp" srcSet={smallWebp + ' 512w, ' + largeWebp + ' 1024w'} sizes={sizes} />
    <img src={smallPng} srcSet={smallPng + ' 512w, ' + largePng + ' 1024w'} sizes={sizes}
      alt="" width="512" height="512" fetchPriority="high" decoding="async" />
  </picture>
);

export function DesktopSplash({ mode, onDone }: { mode: 'startup' | 'switch'; onDone: () => void }) {
  return <SplashScreen artwork={artwork} onDone={onDone} hold={mode === 'switch' ? 180 : 600}
    className={mode === 'switch' ? 'desktop-switch-splash' : undefined} />;
}
