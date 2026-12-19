import { useEffect, useRef } from 'react';

// Keep hints in the webview, including controls shared with the browser player.
export function Hints() {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tip.current!;
    function context(e: MouseEvent) {
      if (!(
        e.target instanceof Element &&
        e.target.closest(
          'input:not([type=range],[type=checkbox]),textarea,[contenteditable=true],.logs,.path,code'
        )
      ))
        e.preventDefault();
    }
    function invalid(event: Event) {
      const field = event.target;
      if (!(field instanceof HTMLInputElement)) return;
      event.preventDefault();
      if (field.form?.querySelector(':invalid') !== field) return;
      field.focus();
      field.setAttribute('aria-invalid', 'true');
      const message = document.createElement('div');
      message.className = 'validation-note';
      message.role = 'alert';
      message.textContent = field.validationMessage;
      const parent = field.closest('label') ?? field;
      parent.nextElementSibling?.matches('.validation-note') && parent.nextElementSibling.remove();
      parent.after(message);
      field.addEventListener(
        'input',
        () => {
          field.removeAttribute('aria-invalid');
          message.remove();
        },
        { once: true }
      );
    }
    document.addEventListener('contextmenu', context);
    document.addEventListener('invalid', invalid, true);
    let timer = 0;
    const hide = () => {
      clearTimeout(timer);
      el.hidden = true;
    };
    function show(e: Event) {
      hide();
      const node =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>('[data-tip],[title],button[aria-label]')
          : null;
      if (!node) return;
      if (node.title) {
        node.dataset.tip = node.title;
        node.removeAttribute('title');
      }
      const text = node.dataset.tip || node.getAttribute('aria-label');
      if (
        !text ||
        node.matches('.choice,.playback-queue-item,.favorite-button,.short-actions button') ||
        (text === node.innerText?.trim() && node.scrollWidth <= node.clientWidth)
      )
        return;
      timer = window.setTimeout(() => {
        if (!node.isConnected) return;
        const box = node.getBoundingClientRect();
        el.textContent = text;
        el.hidden = false;
        el.style.left =
          Math.max(
            6,
            Math.min(innerWidth - el.offsetWidth - 6, box.left + (box.width - el.offsetWidth) / 2)
          ) + 'px';
        el.style.top =
          (box.top > el.offsetHeight + 10 ? box.top - el.offsetHeight - 6 : box.bottom + 6) + 'px';
      }, 450);
    }
    document.addEventListener('pointerover', show);
    document.addEventListener('focusin', show);
    const off = ['pointerout', 'pointerdown', 'scroll', 'keydown', 'focusout'];
    off.forEach(type => document.addEventListener(type, hide, true));
    return () => {
      document.removeEventListener('contextmenu', context);
      document.removeEventListener('invalid', invalid, true);
      hide();
      off.forEach(type => document.removeEventListener(type, hide, true));
      document.removeEventListener('pointerover', show);
      document.removeEventListener('focusin', show);
    };
  }, []);
  return <div ref={tip} className="desktop-tip" hidden aria-hidden="true" />;
}
