import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem {
  id: string;
  label: ReactNode;
  /** Accessible name when the visible label (a badge, a count) is not enough on its own. */
  ariaLabel?: string;
}

export const tabDomId = (base: string, id: string) => `${base}-tab-${id}`;
export const panelDomId = (base: string, id: string) => `${base}-panel-${id}`;

/**
 * An ARIA tab strip: one tab stop, arrow keys / Home / End move between tabs, and each tab points
 * at its panel (give the panel `role="tabpanel"`, `id={panelDomId(...)}` and `aria-labelledby`).
 */
export function TabList({
  tabs,
  value,
  onChange,
  label,
  idBase,
  className,
  tabClassName,
  as: Tag = 'div',
}: {
  tabs: TabItem[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  idBase: string;
  className: string;
  tabClassName: string;
  as?: 'div' | 'nav';
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = tabs[next];
    onChange(target.id);
    refs.current[target.id]?.focus();
  }

  return (
    <Tag className={className} role="tablist" aria-label={label}>
      {tabs.map((t, i) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={tabDomId(idBase, t.id)}
            aria-selected={active}
            aria-controls={panelDomId(idBase, t.id)}
            aria-label={t.ariaLabel}
            tabIndex={active ? 0 : -1}
            className={`${tabClassName}${active ? ' active' : ''}`}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
          </button>
        );
      })}
    </Tag>
  );
}
