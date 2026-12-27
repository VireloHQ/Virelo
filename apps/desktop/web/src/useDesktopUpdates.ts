import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, useEvent } from './bridge';

type Release = { tag: string; version: string };
const automaticKey = 'virelo.desktop.automatic-updates';
const lastCheckKey = 'virelo.desktop.update-check';
const day = 24 * 60 * 60 * 1000;

// Keep update state in the shell, including while the user leaves Settings.
export function useDesktopUpdates(installed: string) {
  const [automatic, setAutomatic] = useState(() => localStorage.getItem(automaticKey) !== 'off');
  const [available, setAvailable] = useState<Release | null>();
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [percent, setPercent] = useState<number>();
  const [failure, setFailure] = useState('');
  const busy = useRef(false);
  const enabled = useRef(automatic);

  const check = useCallback(async (background = false) => {
    if (busy.current || (background && !enabled.current)) return;
    busy.current = true;
    setChecking(true);
    if (!background) setFailure('');
    try {
      const result = await invoke<Release | null>('check_desktop_update');
      if (!background || enabled.current) {
        setAvailable(result);
        setFailure('');
        // Only a negative check can be cached. Never hide a pending update after restart.
        if (result) localStorage.removeItem(lastCheckKey);
        else localStorage.setItem(lastCheckKey, installed + '/' + Date.now());
      }
    } catch {
      if (!background) setFailure('Unable to check for updates.');
    } finally {
      busy.current = false;
      setChecking(false);
    }
  }, [installed]);

  useEffect(() => {
    if (!automatic) return;
    const [version, timestamp] = (localStorage.getItem(lastCheckKey) || '').split('/');
    const age = Date.now() - Number(timestamp);
    const delay = version === installed && age >= 0 && age < day ? day - age : 0;
    let interval: number | undefined;
    const timer = window.setTimeout(() => {
      void check(true);
      interval = window.setInterval(() => void check(true), day);
    }, Math.max(12000, delay));
    return () => { clearTimeout(timer); clearInterval(interval); };
  }, [automatic, check]);

  useEvent<number>('desktop-update-progress', setPercent);
  async function install() {
    if (!available || busy.current) return;
    busy.current = true;
    setFailure('');
    setPercent(undefined);
    setInstalling(true);
    try {
      await invoke('install_desktop_update', { tag: available.tag });
    } catch (e) {
      const code = String(e);
      if (code !== 'cancelled') setFailure(
        code === 'update-verification' ? 'Verification failed. The update was not installed.' :
        code === 'update-download' ? 'Unable to download the update.' :
        'Unable to install the update. Open the release page to install it manually.'
      );
    } finally {
      busy.current = false;
      setInstalling(false);
      setPercent(undefined);
    }
  }
  function toggle(value: boolean) {
    enabled.current = value;
    localStorage.setItem(automaticKey, value ? 'on' : 'off');
    setAutomatic(value);
  }
  return { automatic, toggle, available, checking, installing, check, install, percent, failure };
}
