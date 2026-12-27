import { t, getLocale } from '@edition/i18n';
import messages from './messages.json';
export { useLocale, setLocale, languages, type Locale } from '@edition/i18n';

// Desktop-specific text uses the same locale and falls back to the existing
// Virelo catalogs for controls and labels shared with the server client.
const extra: Record<string, string[]> = messages;
const errors: Record<string, string> = {
  'startup-unavailable': 'Unable to change the startup setting.',
  'language-unavailable': 'Unable to save the setup language.',
  'file-location-unavailable': 'Could not open the file location.',
  'tray-unavailable': 'The tray icon is unavailable.',
  'playback-error': 'Invalid video or unsupported format.',
  'choose-subfolder': 'Choose a folder inside a drive.',
  overlap: 'This folder overlaps another library.',
  'no-videos': 'No supported videos were selected.',
  'partial-scan': 'Some files could not be read. Previous entries were kept.',
  'watch-missed': 'Some folder changes could not be tracked. Run Scan now to catch up.',
  missing: 'The file is unavailable. Check the drive and access permissions.',
  'access-denied': 'The file is unavailable. Check the drive and access permissions.',
  'unsupported-path': 'The file is unavailable. Check the drive and access permissions.',
  'library-error': 'Unable to update the library.',
  profile: 'Unable to update the library.',
  'engine-missing': 'The native player could not start. Check the installation.',
  'engine-init': 'The native player could not start. Check the installation.',
  'engine-version': 'The native player could not start. Check the installation.',
  surface: 'The native player could not start. Check the installation.',
  'tools-missing': 'The native player could not start. Check the installation.',
  connection: 'Check the server address and try again.',
  'response-too-large': 'Check the server address and try again.',
  stream: 'Check the server address and try again.',
  'server-url': 'Enter a Virelo server address without a path.',
  'not-virelo': 'Enter a Virelo server address without a path.',
  'unsupported-host': 'Enter a Virelo server address without a path.',
  'https-required': 'Use HTTPS for external servers.',
  credentials: 'Check your username and password.',
  'signed-out': 'Your session ended. Sign in again.',
  permission: 'The server did not allow this action.',
  'permission-required': 'The server did not allow this action.',
  busy: 'Please wait and try again.',
  'try-later': 'Please wait and try again.',
  conflict: 'The playlist changed. Reload and try again.',
  'server-changed': 'The server changed. Refresh its status.',
  'already-running': 'The server changed. Refresh its status.',
  'not-running': 'The server changed. Refresh its status.',
  'local-first': 'Start on this PC before sharing.',
  'stop-first': 'Stop the server first.',
  'port-in-use': 'That port is in use. Choose another port.',
  'no-admin': 'This administrator was not found.',
  'server-action-failed': 'Unable to manage this server. Check its profile and logs.',
  'server-runtime': 'The server manager could not start. Check that the desktop installation is complete.',
  'externally-managed': 'Unable to manage this server. Check its profile and logs.',
  'defaults-unavailable': 'Choose Open With in your file manager.',
  browser: 'Choose Open With in your file manager.',
  'invalid-name': 'Enter a valid name.',
  'invalid-action': 'This action is unavailable.'
};
export function msg(key: string) {
  const message = Object.hasOwn(errors, key) ? errors[key] : key;
  if (!Object.hasOwn(extra, message)) return t(message);
  const index = ['ja', 'zh-CN', 'ko', 'ru'].indexOf(getLocale());
  return extra[message][index] ?? message;
}
