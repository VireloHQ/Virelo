import { invoke } from './bridge';
import { msg } from './i18n';

const trayKey = 'virelo.desktop.close-to-tray';
export const closeToTray = () => localStorage.getItem(trayKey) === 'yes';

export async function configureTray(enabled: boolean) {
  await invoke('configure_tray', { enabled, open: msg('Open Virelo'), quit: msg('Quit Virelo') });
  localStorage.setItem(trayKey, enabled ? 'yes' : 'no');
}
