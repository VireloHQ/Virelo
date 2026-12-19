// No IPC or credentials are exposed to the page. The host intercepts the
// same-origin return path before it can make a network request.
if (window === window.top) {
  window.addEventListener('DOMContentLoaded', () => {
    const button = document.createElement('button');
    const labels = { ja: 'プレイヤーに戻る', zh: '返回播放器', ko: '플레이어로 돌아가기', ru: 'К плееру' };
    const translate = () => {
      const language = (document.documentElement.lang || navigator.language).split('-')[0];
      button.textContent = '← ' + (labels[language] || 'Back to player');
    };
    translate();
    new MutationObserver(translate).observe(document.documentElement, { attributeFilter: ['lang'] });
    const style = document.createElement('style');
    style.textContent = 'body:has(.player,dialog[open],[role="dialog"]) > .virelo-return {display:none!important}';
    document.head.append(style);
    button.className = 'virelo-return';
    button.type = 'button';
    button.style.cssText = 'position:fixed;bottom:14px;right:18px;z-index:9999;background:#202024ed;color:#f7f4ff;border:1px solid #ffffff26;border-radius:20px;box-shadow:0 2px 12px #0004;padding:8px 14px;font:500 13px system-ui;cursor:pointer';
    button.onclick = () => location.assign('/__virelo_return_player__');
    document.body.append(button);
  }, { once: true });
}
