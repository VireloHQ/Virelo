import { useState } from 'react';
import { Button } from '@heroui/react';
import { ArrowsClockwise, DownloadSimple } from '@phosphor-icons/react';
import { checkAppUpdate, type AppUpdateStatus } from '@virelo/web-ui/utils/route-loading.ts';
import { t } from '../i18n';
import { installApp, useInstallState } from '../utils/install-app';

export function AppSettings() {
  const [update, setUpdate] = useState<AppUpdateStatus | 'checking'>();
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const installation = useInstallState();
  const manualInstall = installation === 'unavailable';

  async function checkOrReload() {
    if (update === 'checking') return;
    const target = new URL(window.location.href);
    target.searchParams.set('section', 'web-app');
    if (update === 'available') {
      window.location.replace(target.href);
      return;
    }
    setUpdate('checking');
    setUpdate(await checkAppUpdate(target.href));
  }

  return <section id="settings-panel-web-app" className="settings-card settings-section" aria-labelledby="settings-title-web-app">
    <div className="settings-card-head">
      <div><h2 id="settings-title-web-app" tabIndex={-1}>{t("App")}</h2><p>{t("Updates and installation")}</p></div>
    </div>
    <div className="setting-row settings-action-row">
      <div className="setting-copy">
        <strong>{t("App updates")}</strong>
        <p role="status">{update === 'available' ? t("An update is available. Reloading stops playback in this tab.")
          : update === 'current' ? t("Virelo is up to date.")
          : update === 'unavailable' ? t("Couldn’t check for updates. Try again in a moment.")
          : update === 'checking' ? t("Checking for updates…")
          : t("Check for a newer version without interrupting playback.")}</p>
      </div>
      <Button variant={update === 'available' ? 'primary' : 'secondary'} isPending={update === 'checking'} onPress={() => void checkOrReload()}>
        <ArrowsClockwise aria-hidden="true"/>{update === 'available' ? t("Reload to update") : t("Check for updates")}
      </Button>
    </div>
    <div className="setting-row settings-action-row">
      <div className="setting-copy">
        <strong>{t("Installation")}</strong>
        <p role="status">{installation === 'installed' ? t("Virelo is installed.") : t("Open Virelo from your home screen or app launcher.")}</p>
        <p id="install-app-help" hidden={!manualInstall || !showInstallHelp}>{manualInstall && showInstallHelp ? installHelp() : null}</p>
      </div>
      {installation !== 'installed' && <Button variant="secondary" isPending={installation === 'prompting'}
        aria-expanded={manualInstall ? showInstallHelp : undefined} aria-controls={manualInstall ? 'install-app-help' : undefined}
        onPress={() => manualInstall ? setShowInstallHelp(value => !value) : void installApp()}>
        <DownloadSimple aria-hidden="true"/>{manualInstall ? t("How to install") : t("Install Virelo")}
      </Button>}
    </div>
  </section>;
}

function installHelp() {
  const agent = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) {
    return t("In Safari, open Share and choose Add to Home Screen. Turn on Open as Web App if shown.");
  }
  if (/Macintosh.*Version\/.+Safari\//.test(agent)) {
    return t("In Safari, choose File → Add to Dock. You may need to choose your video folders again in the installed app.");
  }
  return t("Look for an option to install this site in your browser’s menu.");
}
