import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, Check } from '@phosphor-icons/react';

type Value = string | number;
type Props = {
  label: string;
  value: Value;
  options: [Value, string][];
  disabled?: boolean;
  onChange: (value: string) => void;
};

// A portal keeps the list inside the viewport even in a scrolling sidebar.
export function Choice({ label, value, options, disabled, onChange }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const current = options.findIndex(([key]) => key === value);
  const [index, setIndex] = useState<number | null>(null);
  const open = index !== null && !disabled;
  const active = Math.min(index ?? 0, options.length - 1);
  const search = useRef({ time: 0, query: '' });
  function close() {
    setIndex(null);
  }
  function pick(i: number) {
    if (options[i]) onChange(String(options[i][0]));
    close();
  }
  useLayoutEffect(() => {
    const button = trigger.current,
      menu = panel.current;
    if (!open || !button || !menu) return;
    function update() {
      const r = button!.getBoundingClientRect();
      const clip = button!.closest('.panel-body,.content')?.getBoundingClientRect();
      if (clip && (r.bottom < clip.top || r.top > clip.bottom)) {
        close();
        return;
      }
      const below = innerHeight - r.bottom - 14,
        above = r.top - 14;
      const up = below < Math.min(300, menu!.scrollHeight) && above > below;
      Object.assign(menu!.style, {
        left: r.left + 'px',
        width: r.width + 'px',
        maxHeight: Math.min(300, up ? above : below) + 'px',
        top: up ? 'auto' : r.bottom + 6 + 'px',
        bottom: up ? innerHeight - r.top + 6 + 'px' : 'auto'
      });
    }
    function outside(e: PointerEvent) {
      if (!menu!.contains(e.target as Node) && !button!.contains(e.target as Node)) close();
    }
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    window.addEventListener('blur', close);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('blur', close);
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [open, options.length]);
  useLayoutEffect(() => {
    if (open) panel.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const n = options.length;
    if (e.key === 'Tab') {
      close();
      return;
    }
    if (e.key === 'Escape' && open) close();
    else if (e.key === 'Enter' || e.key === ' ') {
      if (open) pick(active);
      else setIndex(Math.max(0, current));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      setIndex(open ? (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n : Math.max(0, current));
    else if (e.key === 'Home' || e.key === 'End') setIndex(e.key === 'Home' ? 0 : n - 1);
    else if (open && e.key.length === 1) {
      const now = performance.now();
      const query = (now - search.current.time > 600 ? '' : search.current.query) + e.key.toLocaleLowerCase();
      search.current = { time: now, query };
      const found = options.findIndex(([, name]) => name.toLocaleLowerCase().startsWith(query));
      if (found >= 0) setIndex(found);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="choice"
        role="combobox"
        data-value={value}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? id + '-' + active : undefined}
        disabled={disabled || !options.length}
        onKeyDown={key}
        onBlur={close}
        onClick={() => (open ? close() : setIndex(Math.max(0, current)))}
      >
        <span>{options[current]?.[1] ?? options[0]?.[1]}</span>
        <CaretDown weight="bold" />
      </button>
      {open &&
        createPortal(
          <div
            className="choice-menu"
            ref={panel}
            role="listbox"
            id={id}
            aria-label={label}
            onMouseDown={e => e.preventDefault()}
          >
            {options.map(([v, text], i) => (
              <div
                role="option"
                key={v}
                id={id + '-' + i}
                data-value={v}
                aria-selected={i === current}
                data-active={active === i}
                onPointerMove={() => setIndex(i)}
                onClick={() => pick(i)}
              >
                <span>{text}</span>
                {i === current && <Check weight="bold" />}
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
