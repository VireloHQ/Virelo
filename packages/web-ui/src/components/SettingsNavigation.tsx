import { t, useLocale } from '@edition/i18n';
import { CaretRight, DeviceMobile, Eye, Folders, Info, MonitorPlay, Palette, PlayCircle, QrCode, UserCircle, type Icon } from '@phosphor-icons/react';
import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import { cssTimeToMilliseconds } from '../utils/motion-time';

export const settingsItems = {
  account: { id:'account', label:'Account', description:'Your name, password and sign-in', icon:UserCircle, group:'General' },
  libraries: { id:'libraries', label:'Libraries', description:'Folders and automatic scanning', icon:Folders, group:'General' },
  playback: { id:'playback', label:'Playback', description:'What plays next', icon:PlayCircle, group:'General' },
  appearance: { id:'appearance', label:'Appearance', description:'Player style and accent color', icon:Palette, group:'General' },
  sharing: { id:'sharing', label:'Sharing', description:'Links and QR codes for other devices', icon:QrCode, group:'General' },
  about: { id:'about', label:'About', description:'Source and license', icon:Info, group:'General' },
  activity: { id:'activity', label:'Activity', description:'Online sessions and activity logs', icon:Eye, group:'Admin' },
  shorts: { id:'shorts', label:'Shorts', description:'Videos in your vertical feed', icon:DeviceMobile, group:'Admin' },
} as const;

interface SettingsSection {
  id: string;
  label: string;
  description: string;
  icon: Icon;
  group?: string;
}

export function SettingsNavigation({ sections, activeSection, detailOpen, onSelect }: {
  sections: readonly SettingsSection[];
  activeSection: string;
  detailOpen: boolean;
  onSelect: (id: string) => void;
}) {
  useLocale();
  const mode = (window as Window & {__vireloMode?: {label:()=>string;switch:()=>void}}).__vireloMode;
  const sidebar = useRef<HTMLElement>(null), selection = useRef<HTMLSpanElement>(null);
  const sectionOrder = sections.map(section => section.id).join(',');
  const pointerSelection = useRef(false);
  const animations = useRef<{ selection?: Animation; panel?: Animation }>({});
  useLayoutEffect(() => {
    const nav = sidebar.current, marker = selection.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !marker || !active) return;
    const tokens = getComputedStyle(document.documentElement);
    const duration = cssTimeToMilliseconds(tokens.getPropertyValue('--dur-short'));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = pointerSelection.current && !reduced;
    pointerSelection.current = false;
    const move = (animate: boolean) => {
      if (!nav.getClientRects().length) return;
      const top = active.offsetTop, height = active.offsetHeight;
      // Scroll only the list, and only as far as needed for deep links, resize
      // or navigation from another panel. Keep a visible row under the pointer.
      if (nav.scrollHeight > nav.clientHeight) {
        const gap = 4;
        if (top < nav.scrollTop) nav.scrollTop = top - gap;
        else if (top + height > nav.scrollTop + nav.clientHeight) nav.scrollTop = top + height - nav.clientHeight + gap;
      }
      const target = `translateY(${top}px) scaleY(${height})`;
      if (marker.style.transform === target) return;
      const current = getComputedStyle(marker).transform, ready = nav.dataset.selectionReady === 'true';
      animations.current.selection?.cancel();
      marker.style.transform = target;
      nav.dataset.selectionReady = 'true';
      if (animate && ready) {
        animations.current.selection = marker.animate([{ transform: current }, { transform: target }],
          { duration, easing: tokens.getPropertyValue('--ease-in-out').trim() });
        void animations.current.selection.finished.catch(() => {});
      }
    };
    move(animate);
    animations.current.panel?.cancel();
    const panel = nav.parentElement?.querySelector<HTMLElement>('.settings-content > .settings-section');
    if (animate && panel) {
      animations.current.panel = panel.animate([{ opacity: 0 }, { opacity: 1 }],
        { duration, easing: tokens.getPropertyValue('--ease-out').trim() });
      void animations.current.panel.finished.catch(() => {});
    }
    const resize = new ResizeObserver(() => move(false));
    // A new admin group or a wrapped label can move the active row without
    // changing the fixed viewport of the list or the active row's height.
    resize.observe(nav);
    nav.querySelectorAll('.settings-nav-item,.settings-nav-group').forEach(row => resize.observe(row));
    return () => resize.disconnect();
  }, [activeSection, detailOpen, sectionOrder]);
  useEffect(() => () => {
    animations.current.selection?.cancel();
    animations.current.panel?.cancel();
  }, []);

  return <nav ref={sidebar} className="settings-sidebar" aria-label={t("Settings sections")}>
    <span ref={selection} className="settings-selection" aria-hidden="true"/>
    {mode&&<button type="button" className="settings-nav-item" data-switch-mode onClick={mode.switch}>
      <MonitorPlay className="settings-nav-icon" aria-hidden="true"/>
      <span className="settings-nav-copy"><strong>{mode.label()}</strong></span>
    </button>}
    {sections.map((section,index) => <Fragment key={section.id}>
    {section.group&&sections[index-1]?.group!==section.group&&<h2 className="settings-nav-group">{t(section.group)}</h2>}<button
      key={section.id}
      id={`settings-nav-${section.id}`}
      type="button"
      aria-label={t(section.label)}
      className={`settings-nav-item${activeSection === section.id ? ' active' : ''}`}
      aria-current={activeSection === section.id ? 'page' : undefined}
      aria-controls={activeSection === section.id ? `settings-panel-${section.id}` : undefined}
      onClick={event => { pointerSelection.current = event.detail > 0 && (section.id !== activeSection || !detailOpen); onSelect(section.id); }}
    >
      <section.icon className="settings-nav-icon" aria-hidden="true"/>
      <span className="settings-nav-copy"><strong>{t(section.label)}</strong><small>{t(section.description)}</small></span>
      <CaretRight className="settings-nav-chevron" aria-hidden="true"/>
    </button></Fragment>)}
  </nav>;
}

