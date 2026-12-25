import { t } from '@edition/i18n';
import { ArrowUpRight, FileText, GithubLogo, Heart } from '@phosphor-icons/react';
import type { MouseEvent, ReactNode } from 'react';
import './AboutSettings.css';

type AboutLink = 'source' | 'license' | 'support';

export function AboutSettings({ iconSrc = '/virelo-icon-180.png?v=ribbon-3', onOpenLink, children }: {
  iconSrc?: string;
  onOpenLink?: (link: AboutLink) => void;
  children?: ReactNode;
} = {}) {
  const open = (link: AboutLink) => onOpenLink && ((event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onOpenLink(link);
  });
  return <section id="settings-panel-about" className="settings-card settings-section" aria-labelledby="settings-title-about">
    <div className="settings-about-intro">
      <img src={iconSrc} alt="" width="72" height="72" decoding="async"/>
      <div>
        <h2 id="settings-title-about" tabIndex={-1}>{t("About")}</h2>
        <p className="settings-about-name">Virelo</p>
      </div>
    </div>
    <nav className="settings-about-links" aria-label={t("Source and license")}>
      <a href="https://github.com/VireloHQ/Virelo" target="_blank" rel="noreferrer" onClick={open('source')}>
        <GithubLogo aria-hidden="true"/><span>{t("Source code")}</span><ArrowUpRight aria-hidden="true"/>
      </a>
      <a href="/LICENSE.txt" target="_blank" rel="noreferrer" onClick={open('license')}>
        <FileText aria-hidden="true"/><span>{t("AGPL-3.0-only")}</span><ArrowUpRight aria-hidden="true"/>
      </a>
    </nav>
    <a className="settings-about-support" href="https://buymeacoffee.com/riyoway" target="_blank" rel="noreferrer"
      aria-labelledby="settings-about-support-title" aria-describedby="settings-about-support-description"
      onClick={open('support')}>
      <Heart aria-hidden="true"/>
      <span>
        <strong id="settings-about-support-title">{t("Support Virelo")}</strong>
        <small id="settings-about-support-description">{t("Your support helps cover hosting and ongoing maintenance.")}</small>
      </span>
      <ArrowUpRight aria-hidden="true"/>
    </a>
    {children && <p className="settings-about-notice">{children}</p>}
    <p className="settings-about-notice">{t("Copyright (c) 2026 Virelo contributors. No warranty.")}</p>
  </section>;
}
