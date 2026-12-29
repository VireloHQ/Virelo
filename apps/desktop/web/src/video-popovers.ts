const menuSelector = [
  '.player-volume-popover',
  '.playback-settings-menu',
  '.player-action-menu',
  '.player-action-menu-panel',
  '.media-context-menu',
  '.context-playlist-panel'
].join(',');
const selector = menuSelector + ',.desktop-tip,.theater[data-full=true] .screen > .player';

// The native surface is above the WebView. Expose only the DOM popover's
// rounded bounds while the rest of the video keeps rendering in place.
export function watchVideoPopovers(onChange: () => void) {
  let popovers = new Set<HTMLElement>();
  const resize = new ResizeObserver(onChange);
  function sync() {
    const next = new Set(document.querySelectorAll<HTMLElement>(selector));
    for (const el of popovers) {
      if (next.has(el)) continue;
      resize.unobserve(el);
      el.removeAttribute('data-over-native-video');
    }
    for (const el of next) if (!popovers.has(el)) resize.observe(el);
    popovers = next;
  }
  const matches = (node: Node) =>
    node instanceof Element && (node.matches(selector) || !!node.querySelector(selector));
  const observer = new MutationObserver(records => {
    if (records.some(record => record.type === 'childList' &&
      [...record.addedNodes, ...record.removedNodes].some(matches))) {
      sync();
      onChange();
    } else if (records.some(record =>
      record.target instanceof HTMLElement && popovers.has(record.target))) {
      onChange();
    }
  });
  sync();
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['hidden', 'style', 'class']
  });

  return {
    measure(video: DOMRect, scale: number) {
      const cutouts = [];
      let menuOpen = false;
      for (const el of popovers) {
        const style = getComputedStyle(el);
        const bounds = el.getBoundingClientRect();
        const visible = !el.hidden && el.isConnected && bounds.width > 0 && bounds.height > 0 &&
          style.visibility === 'visible';
        menuOpen ||= visible && el.matches(menuSelector);
        const overlap = visible && bounds.left < video.right && bounds.right > video.left
          && bounds.top < video.bottom && bounds.bottom > video.top;
        const changed = el.hasAttribute('data-over-native-video') !== overlap;
        if (changed) el.toggleAttribute('data-over-native-video', overlap);
        if (!overlap) continue;
        const box = changed ? el.getBoundingClientRect() : bounds;
        const x = Math.round(box.left * scale) - Math.round(video.left * scale);
        const y = Math.round(box.top * scale) - Math.round(video.top * scale);
        cutouts.push({
          x,
          y,
          width: Math.round(box.right * scale) - Math.round(box.left * scale),
          height: Math.round(box.bottom * scale) - Math.round(box.top * scale),
          radius: Math.round((parseFloat(style.borderTopLeftRadius) || 0) * scale)
        });
      }
      return { cutouts, menuOpen };
    },
    disconnect() {
      observer.disconnect();
      resize.disconnect();
      for (const el of popovers) el.removeAttribute('data-over-native-video');
    }
  };
}
