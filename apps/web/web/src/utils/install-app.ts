import { useSyncExternalStore } from 'react';

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type InstallState = 'unavailable' | 'available' | 'prompting' | 'installed';
let state: InstallState = 'unavailable';
let offer: InstallPrompt | undefined;
const listeners = new Set<() => void>();

function setState(next: InstallState) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useInstallState() {
  return useSyncExternalStore(subscribe, () => state);
}

export function captureInstallPrompt() {
  if (matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone) {
    setState('installed');
    return;
  }
  // The browser usually offers installation before Settings is opened.
  window.addEventListener('beforeinstallprompt', event => {
    const prompt = event as InstallPrompt;
    if (state === 'installed' || typeof prompt.prompt !== 'function') return;
    event.preventDefault();
    offer = prompt;
    setState('available');
  });
  window.addEventListener('appinstalled', () => {
    offer = undefined;
    setState('installed');
  });
}

export async function installApp() {
  if (!offer) return;
  const prompt = offer;
  offer = undefined; // Each offer is single-use, even if dismissed.
  setState('prompting');
  try {
    if ((await prompt.prompt()).outcome === 'accepted') setState('installed');
  } catch {
    // If the browser refuses the prompt, fall back to its menu instructions.
  } finally {
    if (state === 'prompting') setState('unavailable');
  }
}
