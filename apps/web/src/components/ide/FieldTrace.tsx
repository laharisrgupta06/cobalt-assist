/**
 * Field tracer on the dependency graph: a search box in the graph toolbar and, once a field is chosen, a
 * panel under the map with its lineage. Picking a field also runs an impact analysis from it, so the map
 * highlights the programs, copybooks and datasets it reaches.
 */
import { Search, X } from "lucide-react";
import { useState } from "react";
import type { SearchHit } from "../../api/types";
import type { TraceState } from "../../ide/useFieldTrace";
import type { Theme } from "../../theme/palette";
import { Spinner } from "../../ui/Feedback";
import { FieldLineageView } from "./FieldLineageView";

interface SearchProps {
  query: string;
  onQuery: (q: string) => void;
  hits: SearchHit[];
  onPick: (h: SearchHit) => void;
}

export function FieldTraceSearch({ query, onQuery, hits, onPick }: SearchProps) {
  const [active, setActive] = useState(0);
  const open = hits.length > 0;
  return (
    <div className="relative">
      <label className="flex items-center gap-1.5 rounded border border-rule bg-paper px-2 focus-within:border-accent">
        <Search size={13} aria-hidden className="text-ink-3" />
        <span className="sr-only">Trace a field</span>
        <input
          value={query}
          onChange={(e) => {
            onQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, hits.length - 1));
            else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
            else if (e.key === "Enter" && hits[active]) onPick(hits[active]);
            else if (e.key === "Escape") onQuery("");
            else return;
            e.preventDefault();
          }}
          role="combobox"
          aria-expanded={open}
          aria-controls="field-trace-hits"
          placeholder="Trace a field, e.g. PAY-NET-MON"
          className="min-h-7 w-60 bg-transparent text-xs text-ink outline-none placeholder:text-ink-3"
        />
      </label>
      {open ? (
        <ul
          id="field-trace-hits"
          role="listbox"
          className="absolute right-0 z-20 mt-1 max-h-72 w-80 overflow-auto rounded border border-rule bg-surface py-1 shadow-lg"
        >
          {hits.map((h, i) => (
            <li key={h.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => onPick(h)}
                className={`flex w-full flex-col px-2.5 py-1 text-left ${i === active ? "bg-accent-tint" : ""}`}
              >
                <span className="font-mono text-xs font-semibold text-ink">{h.label}</span>
                <span className="text-[11px] text-ink-3">
                  {h.program ? `${h.program} · ` : ""}
                  {h.origin ? `${h.origin.file}:${h.origin.line}` : h.id}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

interface PanelProps {
  trace: TraceState;
  theme: Theme;
  onOpen: (file: string, line: number) => void;
  onClose: () => void;
}

export function FieldTracePanel({ trace: t, theme, onOpen, onClose }: PanelProps) {
  return (
    <section
      aria-label={`Lineage of ${t.hit.label}`}
      className="flex h-1/2 min-h-56 shrink-0 flex-col border-t border-rule bg-surface px-3 py-2"
    >
      <header className="mb-1.5 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">
          Lineage of <span className="font-mono">{t.hit.label}</span>
        </h3>
        <span className="text-xs text-ink-3">
          {t.hit.program ? `${t.hit.program} · ` : ""}deterministic analysis, no AI
        </span>
        {t.hit.origin ? (
          <button
            type="button"
            onClick={() => t.hit.origin && onOpen(t.hit.origin.file, t.hit.origin.line)}
            className="text-xs text-accent hover:underline"
          >
            {t.hit.origin.file}:{t.hit.origin.line}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close field lineage"
          className="ml-auto inline-flex size-7 items-center justify-center rounded text-ink-2 hover:bg-sunken"
        >
          <X size={14} aria-hidden />
        </button>
      </header>
      {t.error ? (
        <p className="text-xs text-hazard">Could not trace this field: {t.error}</p>
      ) : t.upstream && t.downstream ? (
        <FieldLineageView
          upstream={t.upstream}
          downstream={t.downstream}
          focus={t.id}
          theme={theme}
          onOpen={onOpen}
          height="min-h-0 flex-1"
        />
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <Spinner /> Tracing where the value comes from and where it goes…
        </p>
      )}
    </section>
  );
}
