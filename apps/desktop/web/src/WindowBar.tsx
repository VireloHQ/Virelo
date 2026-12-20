import { useEffect, useState, type ReactNode, type Ref } from 'react';
import { CopySimple, Minus, Square, X } from '@phosphor-icons/react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import icon from '../../src-tauri/icons/128x128.png';
import { msg } from './i18n';
import './window-bar.css';

const mac = navigator.userAgent.includes('Macintosh');
const mainWindow = isTauri() ? getCurrentWindow() : null;

export function WindowBar({ navigationRef, sidebar, onHome, onError }: {
  navigationRef: Ref<HTMLDivElement>;
  sidebar: ReactNode;
  onHome: () => void;
  onError: (error: unknown) => void;
}) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!mainWindow || mac) return;
    let timer = 0;
    let active = true;
    const sync = () => {
      void mainWindow.isMaximized().then(value => {
        if (active) setMaximized(value);
      }).catch(onError);
    };
    const resize = () => {
      clearTimeout(timer);
      timer = window.setTimeout(sync, 60);
    };
    sync();
    window.addEventListener('resize', resize);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('resize', resize);
    };
  }, [onError]);

  const maximizeLabel = msg(maximized ? 'Restore window' : 'Maximize window');
  return (
    <header className="desktop-window-bar" data-mac={mac}>
      <div ref={navigationRef} className="desktop-window-navigation" />
      <button type="button" className="desktop-window-brand" onClick={onHome}>
        <img src={icon} alt="" />
        <span>Virelo</span>
      </button>
      {sidebar}
      <div className="desktop-window-drag" data-tauri-drag-region />
      {mainWindow && !mac && (
        <div className="desktop-window-controls">
          <button type="button" aria-label={msg('Minimize window')} onClick={() => void mainWindow.minimize().catch(onError)}>
            <Minus />
          </button>
          <button type="button" aria-label={maximizeLabel} onClick={() => void mainWindow.toggleMaximize().catch(onError)}>
            {maximized ? <CopySimple /> : <Square />}
          </button>
          <button type="button" className="desktop-window-close" aria-label={msg('Close window')} onClick={() => void mainWindow.close().catch(onError)}>
            <X />
          </button>
        </div>
      )}
    </header>
  );
}
