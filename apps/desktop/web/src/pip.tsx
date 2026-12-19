import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { ArrowsOutSimple, Pause, Play, SpeakerHigh, SpeakerSlash, X, DotsSix } from '@phosphor-icons/react';
import { invoke } from '@tauri-apps/api/core';
import { initializeLocale } from '@edition/i18n';
import { msg, useLocale } from './i18n';
import './pip.css';

function act(action: string) {
  void invoke('pip_action', { action });
}
function Pip() {
  useLocale();
  const [state, set] = useState({ paused: false, muted: false });
  Object.assign(window, { renderPip: (paused: boolean, muted: boolean) => set({ paused, muted }) });
  const { paused, muted } = state;
  return (
    <footer>
      <button aria-label={msg('Restore player')} onClick={() => act('restore')}>
        <ArrowsOutSimple />
      </button>
      <button aria-label={msg(paused ? 'Play' : 'Pause')} onClick={() => act('toggle')}>
        {paused ? <Play weight="fill" /> : <Pause weight="fill" />}
      </button>
      <div className="move" onPointerDown={() => act('drag')}>
        <DotsSix />
      </div>
      <button aria-label={msg(muted ? 'Unmute' : 'Mute')} onClick={() => act('mute')}>
        {muted ? <SpeakerSlash /> : <SpeakerHigh />}
      </button>
      <button aria-label={msg('Close')} onClick={() => act('close')}>
        <X />
      </button>
      <div className="resize" onPointerDown={() => act('resize')} />
    </footer>
  );
}
initializeLocale();
window.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') act('restore');
  if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    act('toggle');
  }
});
createRoot(document.getElementById('root')!).render(<Pip />);
