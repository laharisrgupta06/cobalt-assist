/**
 * Presentational pieces of the workbench shell: the server-unreachable screen, the editor tab strip and the
 * collapsible dependency-map dock.
 */
import type { ReactNode } from "react";

interface LoadErrorProps {
  message: string;
  onRetry: () => void;
}

export function LoadError({ message, onRetry }: LoadErrorProps) {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="max-w-lg rounded border border-red-600/60 bg-red-500/10 p-4 text-[14px] text-red-200">
        <p className="font-semibold">Cannot reach the CobaltAssist server.</p>
        <p className="mt-1 text-red-300">{message}</p>
        <p className="mt-2 text-slate-300">
          Start it with <code className="font-mono">pnpm --filter @cobalt/server start</code> (port
          8787), then retry.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded bg-red-600 px-3 py-1 text-white hover:bg-red-500"
        >
          Retry
        </button>
      </div>
    </div>
  );
}

interface EditorTabsProps {
  tabs: string[];
  current: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
}

export function EditorTabs({ tabs, current, onSelect, onClose }: EditorTabsProps) {
  return (
    <div className="flex h-8 shrink-0 items-end gap-0.5 overflow-x-auto border-b border-slate-700/70 bg-slate-950 px-1">
      {tabs.map((t) => (
        <div
          key={t}
          className={`flex items-center gap-1 rounded-t px-2 py-1 text-[12px] ${t === current ? "bg-[#0f1520] text-slate-100" : "text-slate-400 hover:text-slate-200"}`}
        >
          <button type="button" onClick={() => onSelect(t)} className="font-mono">
            {t.split("/").pop()}
          </button>
          <button
            type="button"
            aria-label={`Close ${t}`}
            onClick={() => onClose(t)}
            className="text-slate-500 hover:text-slate-200"
          >
            ×
          </button>
        </div>
      ))}
      {current ? (
        <span className="ml-auto self-center truncate pr-2 text-[11px] whitespace-nowrap text-slate-500">
          read-only · editing arrives in the change workbench
        </span>
      ) : null}
    </div>
  );
}

interface MapDockProps {
  open: boolean;
  onToggle: () => void;
  highlighted: boolean;
  children: ReactNode;
}

export function MapDock({ open, onToggle, highlighted, children }: MapDockProps) {
  return (
    <div
      className={`shrink-0 border-t border-slate-700/70 ${open ? "h-[34%] min-h-[180px]" : "h-7"}`}
    >
      <div className="flex h-7 items-center gap-2 overflow-hidden bg-slate-950 px-2 text-[11px] whitespace-nowrap text-slate-400">
        <button
          type="button"
          onClick={onToggle}
          className="font-semibold tracking-wider uppercase hover:text-slate-200"
        >
          {open ? "▾" : "▸"} Map
        </button>
        <span className="truncate">
          programs · copybooks · datasets
          {highlighted ? " — impact highlighted (yellow = seed, red = hazard)" : ""}
        </span>
      </div>
      {open ? <div className="h-[calc(100%-1.75rem)]">{children}</div> : null}
    </div>
  );
}

export type PanelTab = "explain" | "impact" | "symbol";

const PANEL_TABS: readonly (readonly [PanelTab, string])[] = [
  ["explain", "Explain"],
  ["impact", "Impact"],
  ["symbol", "Data dictionary"],
];

interface PanelTabsProps {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
}

export function PanelTabs({ tab, onTab }: PanelTabsProps) {
  return (
    <nav className="flex shrink-0 border-b border-slate-700/70 text-[13px]">
      {PANEL_TABS.map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => onTab(k)}
          className={`px-3 py-2 ${tab === k ? "border-b-2 border-sky-400 text-sky-200" : "text-slate-400 hover:text-slate-200"}`}
        >
          {label}
        </button>
      ))}
      <span
        className="ml-auto self-center pr-3 text-[11px] whitespace-nowrap text-slate-600"
        title="Change and Tests panels arrive in Gate 7"
      >
        Change · Tests: Gate 7
      </span>
    </nav>
  );
}
