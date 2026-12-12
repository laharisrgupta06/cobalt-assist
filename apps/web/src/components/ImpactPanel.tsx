/**
 * Impact panel: pick a seed (current file, selected lines, a symbol or a node), run the deterministic
 * impact analysis and show hazards first, then affected nodes grouped by kind with their "why" paths.
 */
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type {
  Hazard,
  ImpactRequest,
  ImpactResponse,
  LabelledEntry,
  NodeKind,
  Origin,
} from "../api/types";
import type { LineRange } from "./Editor";

export interface ImpactSeed {
  label: string;
  request: ImpactRequest;
  nonce: number;
}

interface Props {
  currentFile: string | null;
  currentSeedId: string | null;
  selection: LineRange | null;
  pending: ImpactSeed | null;
  highlightOn: boolean;
  onHighlightOn: (on: boolean) => void;
  onResult: (r: ImpactResponse | null) => void;
  onJump: (o: Origin) => void;
}

const ORDER: NodeKind[] = ["program", "copybook", "dataset", "file", "paragraph", "data"];
const TITLE: Record<NodeKind, string> = {
  program: "Programs",
  copybook: "Copybooks",
  dataset: "Datasets",
  file: "Files (FD)",
  paragraph: "Paragraphs",
  data: "Data items",
};

export function ImpactPanel(p: Props) {
  const [seed, setSeed] = useState<ImpactSeed | null>(null);
  const [result, setResult] = useState<ImpactResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (s: ImpactSeed) => {
    setSeed(s);
    setBusy(true);
    setError(null);
    try {
      const r = await api.impact(s.request);
      setResult(r);
      p.onResult(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResult(null);
      p.onResult(null);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (p.pending) void run(p.pending);
  }, [p.pending?.nonce]);

  const lines = (r: LineRange) =>
    Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i);
  const total = result
    ? Object.values(result.affected).reduce((n, l) => n + (l?.length ?? 0), 0)
    : 0;
  const seedButtons: ({ label: string; request: ImpactRequest } | null)[] = [
    p.currentSeedId && p.currentFile
      ? { label: `File ${p.currentFile.split("/").pop()}`, request: { seeds: [p.currentSeedId] } }
      : null,
    p.currentFile && p.selection
      ? {
          label: `Lines ${p.selection.start}-${p.selection.end}`,
          request: { file: p.currentFile, lines: lines(p.selection) },
        }
      : null,
  ];
  const seeds = seedButtons.filter(
    (x): x is { label: string; request: ImpactRequest } => x !== null,
  );

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-slate-700/70 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-slate-400">Seed:</span>
          {seeds.length === 0 ? (
            <span className="text-[12px] text-slate-500">
              Open a file, select lines, or right-click → Impact.
            </span>
          ) : null}
          {seeds.map((b) => (
            <button
              key={b.label}
              type="button"
              disabled={busy}
              onClick={() => void run({ ...b, nonce: Date.now() })}
              className="rounded border border-sky-600/60 bg-sky-600/15 px-2 py-0.5 text-[12px] text-sky-200 hover:bg-sky-600/30 disabled:opacity-50"
            >
              {b.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[12px] text-slate-300">
          <input
            type="checkbox"
            checked={p.highlightOn}
            onChange={(e) => p.onHighlightOn(e.target.checked)}
          />
          Highlight on map
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {busy ? <p className="text-[13px] text-slate-400">Analysing…</p> : null}
        {error ? <p className="text-[13px] text-red-400">Impact failed: {error}</p> : null}
        {!busy && !result && !error ? (
          <p className="text-[13px] text-slate-400">
            Impact analysis is deterministic: it walks the code graph (copybooks, CALL arguments,
            data flow and datasets) and shows why each item is affected.
          </p>
        ) : null}
        {result && seed ? (
          <>
            <p className="mb-2 text-[12px] text-slate-400">
              Seed <span className="font-mono text-slate-200">{seed.label}</span> · {total} affected
            </p>
            {result.hazards.length ? (
              <div className="mb-3 space-y-2">
                {result.hazards.map((h, i) => (
                  <HazardCard key={i} h={h} onJump={p.onJump} />
                ))}
              </div>
            ) : (
              <p className="mb-3 text-[12px] text-emerald-400">No hazards on the affected paths.</p>
            )}
            {ORDER.map((k) => {
              const list = result.affected[k];
              return list?.length ? (
                <Group
                  key={k}
                  title={TITLE[k]}
                  list={list}
                  onJump={p.onJump}
                  open={k !== "data" && k !== "paragraph"}
                />
              ) : null;
            })}
          </>
        ) : null}
      </div>
    </div>
  );
}

function HazardCard({ h, onJump }: { h: Hazard; onJump: (o: Origin) => void }) {
  const high = h.severity === "high";
  return (
    <button
      type="button"
      onClick={() => onJump(h.origin)}
      className={`block w-full rounded border p-2 text-left ${high ? "border-red-500/70 bg-red-500/10" : "border-amber-500/60 bg-amber-500/10"}`}
    >
      <div className={`text-[12px] font-semibold ${high ? "text-red-300" : "text-amber-300"}`}>
        ⚠ {h.kind} · {h.program} {h.origin.file}:{h.origin.line}
      </div>
      <div className="mt-1 text-[12px] text-slate-200">{h.message}</div>
    </button>
  );
}

function Group({
  title,
  list,
  onJump,
  open,
}: {
  title: string;
  list: LabelledEntry[];
  onJump: (o: Origin) => void;
  open: boolean;
}) {
  return (
    <details open={open} className="mb-2">
      <summary className="cursor-pointer text-[12px] font-semibold tracking-wide text-slate-300 uppercase">
        {title} ({list.length})
      </summary>
      <ul className="mt-1 space-y-1">
        {list.map((e) => (
          <li key={e.id} className="rounded bg-slate-800/60 px-2 py-1">
            <button
              type="button"
              disabled={!e.origin}
              onClick={() => e.origin && onJump(e.origin)}
              className="font-mono text-[12px] text-sky-200 hover:underline disabled:text-slate-200 disabled:no-underline"
            >
              {e.label}
              {e.program && e.kind !== "program" ? (
                <span className="text-slate-400"> · {e.program}</span>
              ) : null}
            </button>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px] text-slate-400">
              <span>why:</span>
              {e.why
                .filter((w) => w.kind !== "SEED")
                .map((w, i) => (
                  <span key={i} className="inline-flex items-center gap-1">
                    {i === 0 ? (
                      <span className="font-mono text-slate-300">{w.fromLabel}</span>
                    ) : null}
                    <button
                      type="button"
                      disabled={!w.origin}
                      title={w.origin ? `${w.origin.file}:${w.origin.line}` : undefined}
                      onClick={() => w.origin && onJump(w.origin)}
                      className="rounded bg-slate-700/70 px-1 text-[10px] text-slate-300 enabled:hover:bg-slate-600"
                    >
                      {w.kind}
                    </button>
                    <span className="font-mono text-slate-300">{w.toLabel}</span>
                  </span>
                ))}
              {e.why.every((w) => w.kind === "SEED") ? (
                <span className="text-yellow-300">seed</span>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
