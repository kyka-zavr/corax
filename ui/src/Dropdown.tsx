import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export type DropdownOption = {
  value: string;
  label: string;
  note?: string;
};

export function Dropdown({
  value,
  options,
  onChange,
  title,
  className = '',
  placement = 'bottom',
  align = 'left',
}: {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  title?: string;
  className?: string;
  placement?: 'top' | 'bottom';
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }

    const measure = () => {
      const el = triggerRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const width = Math.max(rect.width, 244);
      const margin = 8;
      const gap = 6;
      let left = align === 'right' ? rect.right - width : rect.left;
      left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - width - margin));

      if (placement === 'top') {
        setPos({
          left,
          width,
          bottom: window.innerHeight - rect.top + gap,
          maxHeight: Math.min(340, Math.max(140, rect.top - margin - gap)),
        });
      } else {
        setPos({
          left,
          width,
          top: rect.bottom + gap,
          maxHeight: Math.min(340, Math.max(140, window.innerHeight - rect.bottom - margin - gap)),
        });
      }
    };

    measure();

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onViewport = () => measure();

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewport);
    window.addEventListener('scroll', onViewport, true);

    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewport);
      window.removeEventListener('scroll', onViewport, true);
    };
  }, [open, placement, align]);

  const current = options.find((option) => option.value === value);

  return (
    <div className={`dropdown ${className}`} ref={triggerRef}>
      <button
        type="button"
        className={`dropdown-trigger ${open ? 'open' : ''}`}
        onClick={() => setOpen((state) => !state)}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="dropdown-label">{current?.label ?? value}</span>
        <svg
          className="chevron"
          viewBox="0 0 12 12"
          width="10"
          height="10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
        >
          <path d="M2 4.5 6 8.5 10 4.5" />
        </svg>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            className={`dropdown-menu ${placement}`}
            style={pos}
            role="listbox"
          >
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                className={`dropdown-item ${option.value === value ? 'on' : ''}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span className="dropdown-item-label">{option.label}</span>
                {option.note && <small>{option.note}</small>}
                {option.value === value && <span className="dropdown-check">✓</span>}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
