import { t, useLocale } from '@edition/i18n';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { cssTimeToMilliseconds } from '../utils/motion-time';
import './SplashScreen.css';

export function SplashScreen({ onDone, artwork, className, hold = 600 }: {
  onDone: () => void; artwork?: ReactElement; className?: string; hold?: number;
}) {
  useLocale();
  const [leaving, setLeaving] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    const logo = element.querySelector('img')!;
    let cancelled = false, started = false;
    let logoTimer: number | undefined, leaveTimer: number | undefined;
    let finishTimer: number | undefined;
    const begin = () => {
      if (cancelled || started) return;
      started = true;
      window.clearTimeout(logoTimer);
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const duration = reduced ? 0 : cssTimeToMilliseconds(getComputedStyle(element).getPropertyValue('--splash-exit-duration'));
      leaveTimer = window.setTimeout(() => {
        setLeaving(true);
        finishTimer = window.setTimeout(onDone, duration);
      }, hold);
    };
    // Nonblocking startup CSS can keep the mounted app hidden.
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (logo.complete) begin();
      else {
        logo.addEventListener('load', begin, { once: true });
        logo.addEventListener('error', begin, { once: true });
        logoTimer = window.setTimeout(begin, 1500);
      }
    });
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
      logo.removeEventListener('load', begin);
      logo.removeEventListener('error', begin);
      window.clearTimeout(logoTimer);
      window.clearTimeout(leaveTimer);
      window.clearTimeout(finishTimer);
    };
  }, [hold, onDone]);

  return <div ref={screen} className={`splash-screen${className ? ' ' + className : ''}${leaving ? ' splash-phase-leaving' : ''}`} role="status" aria-label={t("Virelo")}>
    <div className="splash-content">
      <div className="splash-logo" aria-hidden="true">{artwork ?? <picture>
        <source type="image/webp" srcSet="/virelo-icon-512.webp?v=ribbon-4 512w, /virelo-icon.webp?v=ribbon-4 1024w" sizes="(max-width:520px) clamp(180px,56vw,240px), clamp(220px,30vw,320px)" />
        <img src="/virelo-icon-512.png?v=ribbon-4" srcSet="/virelo-icon-512.png?v=ribbon-4 512w, /virelo-icon.png?v=ribbon-4 1024w" sizes="(max-width:520px) clamp(180px,56vw,240px), clamp(220px,30vw,320px)" alt="" width="512" height="512" fetchPriority="high" decoding="async" />
      </picture>}</div>
      <div className="splash-wordmark" aria-hidden="true">{t("Virelo")}</div>
    </div>
  </div>;
}
