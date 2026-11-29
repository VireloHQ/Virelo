import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { contextMenuPlacement, type ContextMenuPosition } from '../utils/context-menu';

export function useContextMenuPlacement(ref: RefObject<HTMLDivElement | null>, point: ContextMenuPosition,
  returnFocus?: HTMLElement | null, expanded = false) {
  const keyboard = Boolean(point.keyboard || (point.x === 0 && point.y === 0));
  const [placement, setPlacement] = useState(() => contextMenuPlacement(point,
    { width: 280, height: 0 }, { width: window.innerWidth, height: window.innerHeight }));
  // Reposition expanded content before paint, rather than waiting for the observer.
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const content = menu.querySelector<HTMLElement>('.context-popover-content');
    const bounds = keyboard && point.x === 0 && point.y === 0 ? returnFocus?.getBoundingClientRect() : null;
    const anchor = bounds ? { x: bounds.left + 24, y: bounds.top + 24 } : point;
    const measure = (afterResize = false) => {
      // Layout dimensions do not shrink while the entry transition is running.
      const height = menu.offsetHeight + (content ? content.scrollHeight - content.clientHeight : 0);
      const next = contextMenuPlacement(anchor, { width: menu.offsetWidth, height },
        { width: window.innerWidth, height: window.innerHeight });
      const update = () => setPlacement(previous => previous.left === next.left && previous.top === next.top && previous.width === next.width
        && previous.anchor === next.anchor && previous.side === next.side && previous.maxHeight === next.maxHeight ? previous : next);
      // Late picker content can grow past the viewport before a deferred React update paints.
      if (afterResize && next.top < Number.parseFloat(menu.style.top)) flushSync(update);
      else update();
    };
    measure();
    const resize = new ResizeObserver(() => measure(true));
    resize.observe(menu);
    if (content) resize.observe(content);
    return () => resize.disconnect();
  }, [ref, point.x, point.y, point.keyboard, keyboard, returnFocus, expanded]);
  return {
    side: placement.side, animate: !keyboard, left: placement.left, top: placement.top, width: placement.width,
    style: { left: placement.left, top: placement.top, maxHeight: placement.maxHeight,
      '--popover-anchor-y': placement.anchor + 'px' } as CSSProperties
  };
}
