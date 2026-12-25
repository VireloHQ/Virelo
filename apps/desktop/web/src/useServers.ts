import { useRef, useState } from 'react';
import { invoke, useEvent } from './bridge';
import {
  oldKey,
  storageKey,
  readDestinations,
  remember,
  serverAddress,
  type Destination
} from './connections';
import { hostingInvitation } from '../../../web/web/src/hosting/sharing-policy';

function readAddresses() {
  try {
    return readDestinations(localStorage.getItem(storageKey) ?? localStorage.getItem(oldKey));
  } catch {
    return [];
  }
}

export function invitation(value: string) {
  const parsed = hostingInvitation(value);
  if (!parsed) return;
  const video = value.trim().match(/#share=[a-f0-9]{32}(\/[1-9]\d*)$/i)?.[1] ?? '';
  const path = parsed.origin === 'https://app.virelo.dev' ? '/' : '/app';
  return parsed.origin + path + '#share=' + parsed.room + video;
}

type ServerRequest = {
  address: string;
  identity?: string;
  label?: string;
  save?: boolean;
  trust?: boolean;
};

export function useServers(onOpen: () => void, report: (error: unknown) => void) {
  const [destinations, setDestinations] = useState(readAddresses);
  const [active, setActive] = useState<Destination>();
  const [busy, setBusy] = useState(false);
  const opening = useRef(false);
  useEvent('server-closed', () => setActive(undefined));

  function store(next: Destination[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      localStorage.removeItem(oldKey);
      setDestinations(next);
      return true;
    } catch {
      report('Unable to save this connection.');
      return false;
    }
  }

  async function open(request: ServerRequest) {
    if (opening.current) return;
    opening.current = true;
    setBusy(true);
    try {
      const share = invitation(request.address);
      const target = request.identity
        ? { identity: request.identity }
        : share
          ? { share }
          : { address: request.address, acceptInsecure: request.trust === true };
      const opened = await invoke<string>('full_ui', target);
      const address = serverAddress(opened);
      const existing = destinations.find(entry => entry.address === address);
      const entry = {
        address,
        label: request.label?.trim() || existing?.label || '',
        saved: request.save ?? existing?.saved ?? false,
        lastUsed: Date.now()
      };
      if (!share || entry.saved) store(remember(destinations, entry));
      setActive(entry);
      onOpen();
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }
  async function resume() {
    if (active) await open({ ...active, save: active.saved });
  }
  function rename(entry: Destination) {
    const next = remember(destinations, { ...entry, saved: true });
    if (store(next) && active?.address === entry.address) setActive(next[0]);
  }
  function remove(entry: Destination) {
    if (
      store(destinations.filter(item => item.address !== entry.address)) &&
      active?.address === entry.address
    ) {
      setActive({ ...active, saved: false, label: '' });
    }
  }
  async function disconnect() {
    if (opening.current) return;
    opening.current = true;
    setBusy(true);
    try {
      await invoke('close_server');
      setActive(undefined);
    } catch (error) {
      report(error);
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }
  return { destinations, active, busy, open, resume, rename, remove, disconnect };
}

export type ServerList = ReturnType<typeof useServers>;
