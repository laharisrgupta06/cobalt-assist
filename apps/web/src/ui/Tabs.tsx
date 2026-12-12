/**
 * Tab list with roving focus: Left/Right move between tabs, Home/End jump; panels are rendered by the parent
 * with `tabPanelProps`. The selected tab is a reversed (ink-filled) cell, the chart's header treatment.
 */
import type { KeyboardEvent, ReactNode } from "react";
import { useRef } from "react";

export interface TabItem<T extends string> {
  id: T;
  label: string;
  badge?: ReactNode;
}

interface Props<T extends string> {
  idBase: string;
  label: string;
  items: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  trailing?: ReactNode;
}

export const tabId = (base: string, id: string) => `${base}-tab-${id}`;
export const panelId = (base: string, id: string) => `${base}-panel-${id}`;

export function tabPanelProps(base: string, id: string, active: boolean) {
  return {
    role: "tabpanel" as const,
    id: panelId(base, id),
    "aria-labelledby": tabId(base, id),
    hidden: !active,
  };
}

export function Tabs<T extends string>({
  idBase,
  label,
  items,
  value,
  onChange,
  trailing,
}: Props<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const last = items.length - 1;
    const next =
      e.key === "ArrowRight"
        ? i === last
          ? 0
          : i + 1
        : e.key === "ArrowLeft"
          ? i === 0
            ? last
            : i - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    const item = items[next];
    if (!item) return;
    onChange(item.id);
    refs.current[next]?.focus();
  };
  return (
    <div className="flex shrink-0 items-stretch border-b border-rule bg-surface">
      <div role="tablist" aria-label={label} className="flex w-full">
        {items.map((t, i) => {
          const on = t.id === value;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={tabId(idBase, t.id)}
              aria-selected={on}
              aria-controls={panelId(idBase, t.id)}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={`flex h-12 grow items-center justify-center gap-1 border-b-2 px-2 text-sm font-semibold ${on ? "border-accent text-accent" : "border-transparent text-ink-2 hover:bg-accent-tint hover:text-ink"}`}
            >
              {t.label}
              {t.badge}
            </button>
          );
        })}
      </div>
      {trailing ? <div className="ml-auto flex items-center pr-2">{trailing}</div> : null}
    </div>
  );
}
