import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { initializeLocale } from '@edition/i18n';
import { msg, useLocale } from './i18n';
import './pip.css';

function act(action: 'restore' | 'toggle' | 'close' | 'drag') {
  void invoke('pip_action', { action }).catch(() => {});
}

function Pip() {
  useLocale();
  const [paused, setPaused] = useState(false);
  const [shown, setShown] = useState(false);
  const [pointerInside, setPointerInside] = useState<boolean | null>(null);
  const [nativeHover, setNativeHover] = useState(false);
  const [hover, setHover] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [visible, setVisible] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; width: number; ratio: number } | null>(null);
  const raf = useRef(0);
  const hovering = (pointerInside ?? nativeHover) || hover || keyboard || resizing;

  useEffect(() => {
    Object.assign(window, {
      renderPip: (paused: boolean) => { setPaused(paused); setShown(true); },
      pipHover: setNativeHover,
      pipReset: () => {
        setShown(false);
        setPointerInside(null);
        setHover(false);
        setNativeHover(false);
        setKeyboard(false);
        setResizing(false);
        setVisible(false);
      }
    });
    return () => cancelAnimationFrame(raf.current);
  }, []);

  useEffect(() => {
    if (hovering) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(false), 100);
    return () => clearTimeout(timer);
  }, [hovering]);
  useEffect(() => {
    void invoke('pip_controls', { visible }).catch(() => {});
  }, [visible]);
  useEffect(() => {
    if (!shown) return;
    let active = true;
    let timer = 0;
    async function checkPointer() {
      try {
        const inside = await invoke<boolean | null>('pip_pointer_inside');
        if (!active || inside === null) return;
        setPointerInside(inside);
        if (!inside) setHover(false);
        timer = window.setTimeout(checkPointer, 150);
      } catch {
        // Native enter and leave events remain available.
      }
    }
    timer = window.setTimeout(checkPointer, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [shown]);

  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.screenX, y: event.screenY, width: innerWidth, ratio: innerWidth / innerHeight };
    setResizing(true);
  }
  function resize(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const dx = event.screenX - active.x;
    const dy = event.screenY - active.y;
    const inverse = 1 / active.ratio;
    const width = active.width + (dx + dy * inverse) / (1 + inverse * inverse);
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => void invoke('pip_resize', { width }).catch(() => {}));
  }
  function endResize() {
    drag.current = null;
    setResizing(false);
  }

  return (
    <main
      className="pip-player"
      data-controls-visible={visible}
      onPointerEnter={() => setHover(true)}
      onPointerMove={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocusCapture={event => setKeyboard(event.target.matches(':focus-visible'))}
      onBlurCapture={() => setKeyboard(false)}
      onPointerDown={event => {
        if (event.target === event.currentTarget && event.button === 0) act('drag');
      }}
    >
      <button className="pip-restore" aria-label={msg('Restore player')} onClick={() => act('restore')} />
      <button className="pip-close" aria-label={msg('Close')} onClick={() => act('close')} />
      <button className="pip-play" aria-label={msg(paused ? 'Play' : 'Pause')} onClick={() => act('toggle')} />
      <div className="pip-resize" onPointerDown={startResize} onPointerMove={resize}
        onPointerUp={endResize} onPointerCancel={endResize} onLostPointerCapture={endResize} />
    </main>
  );
}

initializeLocale();
window.addEventListener('contextmenu', event => event.preventDefault());
window.addEventListener('keydown', event => {
  if (event.key === 'Escape') act('restore');
  if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    act('toggle');
  }
});
createRoot(document.getElementById('root')!).render(<Pip />);
