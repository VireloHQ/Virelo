// The origin-locked full window may request playback of catalog IDs only.
// Its own authenticated viewer remains the sole source for peer blocks.
if (window === window.top) {
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke('plugin:viewer|' + cmd, args);
  let current;
  const leave = () => {
    if (!current) return;
    const key = current.key;
    current = undefined;
    void invoke('end', { key }).catch(() => {});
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
      if (event.type === 'back') current = undefined;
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

  const labels = { ja: '軽量プレイヤーに切り替え', zh: '切换到桌面播放器', ko: '데스크톱 플레이어로 전환', ru: 'Перейти к плееру' };
  window.__vireloMode = {
    label: () => labels[(document.documentElement.lang || navigator.language).split('-')[0]] || 'Switch to desktop player',
    switch: () => invoke('switch_mode', {})
  };
  // Older servers lack the dedicated Settings entry.
  window.addEventListener('DOMContentLoaded', () => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-nav-item';
    button.onclick = window.__vireloMode.switch;
    function sync() {
      if (!location.pathname.endsWith('/settings')) return;
      const sidebar = document.querySelector('.settings-sidebar');
      if (!sidebar || sidebar.querySelector('[data-switch-mode]')) return;
      const label = window.__vireloMode.label();
      if (button.textContent !== label) button.textContent = label;
      if (button.parentNode !== sidebar) sidebar.prepend(button);
    }
    sync();
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(sync).observe(document.documentElement, { attributeFilter: ['lang'] });
  }, { once: true });
}
