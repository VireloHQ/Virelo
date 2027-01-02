// The origin-locked full window has access only to scoped viewer commands.
// Its own authenticated viewer remains the sole source for peer blocks.
if (window === window.top) {
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke('plugin:viewer|' + cmd, args);
  // The sharing dialog stops clicks from bubbling. Capture link activations
  // before the dialog and the generic opener, without enabling popups.
  document.addEventListener('click', event => {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0 || event.altKey) return;
    const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);
    if (!link || !link.href || link.hasAttribute('download')) return;
    const report = link.protocol === 'mailto:';
    if (!report && (link.target !== '_blank' || !['https:', 'http:'].includes(link.protocol))) return;
    event.preventDefault();
    const href = link.href;
    void invoke('external_link', { href }).catch(error => {
      if (error === 'access-denied' || !link.isConnected || link.nextElementSibling?.hasAttribute('data-link-fallback')) return;
      const fallback = document.createElement('span');
      fallback.dataset.linkFallback = '';
      fallback.setAttribute('role', 'alert');
      fallback.style.userSelect = 'text';
      fallback.style.overflowWrap = 'anywhere';
      fallback.textContent = report ? 'abuse@virelo.dev' : href;
      link.after(fallback);
    });
  }, true);
  window.__vireloTvPip = action => invoke('tv_pip', { action });
  let current;
  let pending = Promise.resolve();
  const leave = () => {
    if (!current) return;
    const key = current.key;
    current = undefined;
    pending = pending.then(() => invoke('end', { key })).catch(() => {});
  };
  window.addEventListener('pagehide', leave);
  window.__vireloReceive = async (key, event) => {
    if (current?.key !== key) return;
    if (event.type === 'read') {
      let data = '';
      try {
        const bytes = await current.read(event.id, event.offset, event.length);
        if (bytes?.byteLength === event.length) {
          const view = new Uint8Array(bytes);
          if (view.toBase64) {
            data = view.toBase64();
          } else {
            let text = '';
            for (let i = 0; i < view.length; i += 8192)
              text += String.fromCharCode(...view.subarray(i, i + 8192));
            data = btoa(text);
          }
        }
      } catch {
        // A disconnected viewer must wake the pending demux read too.
      } finally {
        if (current?.key === key) void invoke('block', { key, request: event.request, data }).catch(() => {});
      }
    } else {
      const { update } = current;
      if (event.type === 'back' || event.type === 'error') current = undefined;
      update(event);
    }
  };
  window.__vireloDesktop = (options, update, read) => {
    const key = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    current = { key, update, read };
    void invoke('begin', { key, ...options }).catch(() => {
      if (current?.key !== key) return;
      current = undefined;
      update({ type: 'error' });
    });
    return () => { if (current?.key === key) leave(); };
  };
  // Serialize ownership of the one native surface, not network requests.
  // A queue skip or a StrictMode remount may cancel an open before it starts.
  window.__vireloDesktop.inline = (options, update, read) => {
    leave();
    const key = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    current = { key, update, read };
    const ready = pending = pending.then(() => {
      if (current?.key === key) return invoke('begin', { ...options, key });
    }).catch(() => {
      if (current?.key !== key) return;
      current = undefined;
      update({ type: 'error' });
    });
    return {
      send: request => ready.then(() => {
        if (current?.key === key) return invoke('transport', { key, request });
      }),
      close: () => { if (current?.key === key) leave(); }
    };
  };

  const labels = { ja: 'このデバイス', zh: '此设备', ko: '이 기기', ru: 'На этом устройстве' };
  window.__vireloShowSplash = (image, stylesheet) => {
    if (!document.body || document.querySelector('.splash-screen')) return;
    const style = document.createElement('style');
    style.textContent = stylesheet;
    document.head.append(style);
    const screen = document.createElement('div');
    screen.className = 'splash-screen';
    screen.dataset.desktopModeSplash = '';
    screen.setAttribute('role', 'status');
    screen.setAttribute('aria-label', 'Virelo');
    screen.style.setProperty('--splash-exit-duration', '260ms');
    const content = document.createElement('div');
    content.className = 'splash-content';
    content.setAttribute('aria-hidden', 'true');
    const logo = document.createElement('div');
    logo.className = 'splash-logo';
    const picture = new Image();
    picture.alt = '';
    picture.src = image;
    logo.append(picture);
    const wordmark = document.createElement('div');
    wordmark.className = 'splash-wordmark';
    wordmark.textContent = 'Virelo';
    content.append(logo, wordmark);
    screen.append(content);
    document.body.append(screen);
    let timeout;
    Promise.race([
      picture.decode?.().catch(() => {}) ?? Promise.resolve(),
      new Promise(resolve => { timeout = setTimeout(resolve, 300); })
    ]).then(() => {
      clearTimeout(timeout);
      setTimeout(() => {
        screen.classList.add('splash-phase-leaving');
        setTimeout(() => {
          screen.remove();
          style.remove();
        }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260);
      }, 180);
    });
  };
  // Stay in the existing navigation, including on older remote deployments.
  window.addEventListener('DOMContentLoaded', () => {
    // Older server styles let Settings shrink to make room for the extra icon.
    const style = document.createElement('style');
    style.textContent = `@media (min-width:901px) {
      .app-shell[data-navigation="sidebar"] .topbar-actions { gap:8px; justify-content:space-between; }
      .app-shell[data-navigation="sidebar"] .settings-button { flex:0 0 100%; }
    }`;
    document.head.append(style);
    const local = document.createElement('button');
    local.type = 'button';
    // Match the ghost icon button rendered by AppNavigation in the server UI.
    local.className = 'button button--icon-only button--md button--ghost icon-button';
    local.dataset.slot = 'button';
    local.dataset.localPlayer = '';
    local.style.appearance = 'none';
    local.style.border = '0';
    local.onclick = () => {
      document.querySelectorAll('video, audio').forEach(media => media.pause());
      return invoke('switch_mode', {});
    };
    local.innerHTML = '<svg aria-hidden="true" style="width:28px;height:28px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M12 17v3M8 20h8M10 8l4 2.5-4 2.5z"/></svg>';
    function sync() {
      const label = labels[(document.documentElement.lang || navigator.language).split('-')[0]] || 'On this device';
      const header = document.querySelector('.topbar-actions, .account-entry-header');
      if (header) {
        local.setAttribute('aria-label', label);
        local.title = label;
        if (local.parentNode !== header) header.prepend(local);
      }
    }
    sync();
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(sync).observe(document.documentElement, { attributeFilter: ['lang'] });
  }, { once: true });
}
