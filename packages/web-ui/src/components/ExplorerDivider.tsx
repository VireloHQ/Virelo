import { useLayoutEffect, useRef, useState } from 'react';
import { t, useLocale } from '@edition/i18n';

type DividerProps = {
  className?: string;
  label?: string;
  controls?: string;
  storageKey?: string;
  minimum?: number;
  maximum?: number;
  contentMinimum?: number;
  defaultWidth?: number | ((available: number) => number);
  onWidthChange?: (width: number) => void;
};

function savedWidth(key: string, min: number, max: number) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value >= min && value <= max ? value : null;
  } catch {
    return null;
  }
}

export function ExplorerDivider({
  className = 'explorer-divider',
  label,
  controls = 'library-explorer-folders',
  storageKey = 'virelo.explorer-width',
  minimum = 160,
  maximum = 720,
  contentMinimum = 328,
  defaultWidth = 230,
  onWidthChange
}: DividerProps = {}) {
  useLocale();
  const [saved] = useState(() => savedWidth(storageKey, minimum, maximum));
  const node = useRef<HTMLDivElement>(null);
  const preferred = useRef(saved);
  const current = useRef(saved ?? minimum);
  const limit = useRef(maximum);
  const drag = useRef<{ id: number; x: number; width: number } | null>(null);
  const [size, setSize] = useState({ width: current.current, max: maximum });
  const [dragging, setDragging] = useState(false);

  function apply(value: number) {
    const width = Math.round(Math.max(minimum, Math.min(limit.current, value)));
    current.current = width;
    if (onWidthChange) onWidthChange(width);
    else node.current?.parentElement?.style.setProperty('--explorer-sidebar-width', width + 'px');
    setSize(previous => previous.width === width && previous.max === limit.current
      ? previous : { width, max: limit.current });
  }
  function defaultFor(available: number) {
    return typeof defaultWidth === 'number' ? defaultWidth : defaultWidth(available);
  }
  function save() {
    preferred.current = current.current;
    try { localStorage.setItem(storageKey, String(preferred.current)); }
    catch { /* Keep the width for this visit when storage is unavailable. */ }
  }
  function finish() {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    setDragging(false);
    save();
    if (node.current?.hasPointerCapture(active.id)) node.current.releasePointerCapture(active.id);
  }

  useLayoutEffect(() => {
    const parent = node.current?.parentElement;
    if (!parent) return;
    let previousWidth = 0;
    const resize = () => {
      const width = parent.clientWidth;
      if (!width || width === previousWidth) return;
      previousWidth = width;
      limit.current = Math.max(minimum, Math.min(maximum, width - contentMinimum));
      apply(preferred.current ?? defaultFor(width));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [minimum, maximum, contentMinimum, defaultWidth, onWidthChange]);

  return (
    <div
      ref={node}
      className={className}
      role="separator"
      aria-label={label ?? t("Folders")}
      aria-orientation="vertical"
      aria-controls={controls}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round((size.width - minimum) / Math.max(1, size.max - minimum) * 100)}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        drag.current = { id: event.pointerId, x: event.clientX, width: current.current };
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={event => {
        const active = drag.current;
        if (active?.id === event.pointerId) apply(active.width + event.clientX - active.x);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={() => {
        apply(defaultFor(node.current?.parentElement?.clientWidth ?? innerWidth));
        save();
      }}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const step = event.shiftKey ? 48 : 16;
        const value = event.key === 'ArrowLeft' ? current.current - step
          : event.key === 'ArrowRight' ? current.current + step
          : event.key === 'Home' ? minimum
          : event.key === 'End' ? limit.current : null;
        if (value === null) return;
        event.preventDefault();
        event.stopPropagation();
        apply(value);
        save();
      }}
    />
  );
}
