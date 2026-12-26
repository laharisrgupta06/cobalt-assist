/**
 * Left activity bar: one icon per sidebar view, Settings pinned to the bottom. The active view has an accent
 * edge; arrow keys move between items (one tab stop).
 */
import {
  BookOpenText,
  Files,
  FlaskConical,
  History,
  Search,
  Settings,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import type { Activity } from "../../ide/useIdeLayout";
import { Tooltip } from "../../ui/Tooltip";

const ITEMS: { id: Activity; label: string; icon: LucideIcon; kbd?: string }[] = [
  { id: "explorer", label: "Explorer", icon: Files },
  { id: "search", label: "Search", icon: Search, kbd: "Ctrl+Shift+F" },
  { id: "graph", label: "Dependency graph and impact", icon: Waypoints },
  { id: "dictionary", label: "Data dictionary", icon: BookOpenText },
  { id: "tests", label: "Execution and tests", icon: FlaskConical },
  { id: "history", label: "Changes", icon: History },
];

interface Props {
  active: Activity;
  sidebarOpen: boolean;
  /** Badge count on the Changes item (modified files). */
  changes: number;
  onSelect: (a: Activity) => void;
}

export function ActivityBar({ active, sidebarOpen, changes, onSelect }: Props) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const all = [...ITEMS, { id: "settings" as const, label: "Settings", icon: Settings }];
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    refs.current[(i + d + all.length) % all.length]?.focus();
  };
  const item = (it: (typeof all)[number], i: number) => {
    const on = sidebarOpen && active === it.id;
    const Icon = it.icon;
    return (
      <Tooltip
        key={it.id}
        label={it.label}
        kbd={"kbd" in it ? it.kbd : undefined}
        describes={false}
      >
        <button
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          aria-label={it.label}
          aria-pressed={on}
          tabIndex={active === it.id ? 0 : -1}
          onKeyDown={(e) => onKey(e, i)}
          onClick={() => onSelect(it.id)}
          className={`relative flex h-11 w-12 items-center justify-center ${
            on ? "text-ink" : "text-ink-3 hover:text-ink"
          }`}
        >
          {on ? <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 bg-accent" /> : null}
          <Icon size={20} strokeWidth={1.6} aria-hidden />
          {it.id === "history" && changes > 0 ? (
            <span className="tabular absolute top-1.5 right-1.5 min-w-4 rounded-full bg-accent-fill px-1 text-center text-[10px] leading-4 text-on-accent">
              {changes}
            </span>
          ) : null}
        </button>
      </Tooltip>
    );
  };
  return (
    <nav
      aria-label="Activity bar"
      className="flex w-12 shrink-0 flex-col border-r border-rule bg-sunken"
    >
      {ITEMS.map(item)}
      <div className="mt-auto">
        {item(all[all.length - 1] as (typeof all)[number], all.length - 1)}
      </div>
    </nav>
  );
}
