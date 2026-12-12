/**
 * Impact panel: pick a seed (current file, selected lines, a symbol or a node), run the deterministic impact
 * analysis and issue the result as a prepared chart: hazards first, then affected items with why-paths.
 */
import { ChevronRight, Waypoints } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { ImpactRequest, ImpactResponse, LabelledEntry, NodeKind, Origin } from "../api/types";
import { Button } from "../ui/Button";
import { ChartHeader, StatusCell } from "../ui/Chart";
import { EmptyState } from "../ui/EmptyState";
import { ErrorNote } from "../ui/ErrorNote";
import { Pending } from "../ui/Feedback";
import { useDelayed } from "../ui/useDelayed";
import type { LineRange } from "./Editor";
import { HazardRow } from "./impact/HazardRow";
import { WhyPath } from "./impact/WhyPath";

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
  /** A seed to offer from the empty state when nothing is open (the demo's copybook). */
  starter: { label: string; request: ImpactRequest } | null;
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

const lines = (r: LineRange) => Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i);

export function ImpactPanel(p: Props) {
  const [seed, setSeed] = useState<ImpactSeed | null>(null);
  const [result, setResult] = useState<ImpactResponse | null>(null);
  const [at, setAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const slow = useDelayed(busy !== null, 100);
  const [error, setError] = useState<string | null>(null);

  const run = async (s: ImpactSeed) => {
    setSeed(s);
    setBusy(s.label);
    setError(null);
    try {
      const r = await api.impact(s.request);
      setResult(r);
      setAt(new Date());
      p.onResult(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResult(null);
      p.onResult(null);
    } finally {
      setBusy(null);
    }
  };

  const runStarter = (st: NonNullable<Props["starter"]>) =>
    void run({ label: st.label, request: st.request, nonce: Date.now() });

  useEffect(() => {
    if (p.pending) void run(p.pending);
  }, [p.pending?.nonce]);

  const name = p.currentFile?.split("/").pop();
  const seeds: { label: string; text: string; request: ImpactRequest }[] = [];
  if (p.currentSeedId && name)
    seeds.push({ label: name, text: `Analyse ${name}`, request: { seeds: [p.currentSeedId] } });
  if (p.currentFile && p.selection)
    seeds.push({
      label: `${name}:${p.selection.start}-${p.selection.end}`,
      text: `Analyse lines ${p.selection.start}–${p.selection.end}`,
      request: { file: p.currentFile, lines: lines(p.selection) },
    });
  const total = result
    ? Object.values(result.affected).reduce((n, l) => n + (l?.length ?? 0), 0)
    : 0;
  const high = result?.hazards.filter((h) => h.severity === "high").length ?? 0;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-rule p-4">
        {seeds.map((b) => (
          <Button
            key={b.label}
            icon={Waypoints}
            loading={slow && busy === b.label}
            disabled={busy !== null}
            onClick={() => void run({ label: b.label, request: b.request, nonce: Date.now() })}
          >
            {b.text}
          </Button>
        ))}
        <label className="ml-auto flex h-8 cursor-pointer items-center gap-2 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={p.highlightOn}
            onChange={(e) => p.onHighlightOn(e.target.checked)}
            className="size-4 accent-[var(--c-accent-fill)]"
          />
          Highlight on map
        </label>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {!result && !busy && !error ? (
          <EmptyState
            icon={Waypoints}
            title="Blast radius"
            actions={
              !seeds.length && p.starter ? (
                <Button
                  variant="primary"
                  icon={Waypoints}
                  onClick={() => p.starter && runStarter(p.starter)}
                >
                  Analyse {p.starter.label}
                </Button>
              ) : undefined
            }
          >
            <p>
              Impact is computed, not guessed. The analyser walks copybooks, CALL arguments, data
              flow and datasets, and shows why each item is affected.
            </p>
            {seeds.length ? (
              <p className="mt-2 text-ink-3">Choose a seed above.</p>
            ) : (
              <p className="mt-2 text-ink-3">
                Open a file or select lines, or pick a dataset in the explorer.
              </p>
            )}
          </EmptyState>
        ) : null}
        {busy && !result ? <Pending lines={6} label="Analysing impact" /> : null}
        {error ? (
          <ErrorNote
            title="Impact analysis did not run."
            recovery="Check that the server is running, then choose the seed again."
            detail={error}
          />
        ) : null}
        {result && seed ? (
          <>
            <ChartHeader
              title="Impact chart"
              subject={seed.label}
              source="analyser"
              preparedAt={at ?? undefined}
              fields={[
                { label: "Affected", value: total },
                { label: "Programs", value: result.affected.program?.length ?? 0 },
                {
                  label: "Hazards",
                  value: high ? `${result.hazards.length} · ${high} high` : result.hazards.length,
                  tone: high ? "hazard" : "ok",
                },
              ]}
            />
            {result.hazards.length ? (
              <section aria-label="Hazards" className="space-y-2">
                {high ? (
                  <>
                    <h3 className="label-caps mb-1 text-hazard">High hazards ({high})</h3>
                    <ul className="divide-y divide-rule border border-rule bg-surface">
                      {result.hazards
                        .filter((h) => h.severity === "high")
                        .map((h, i) => (
                          <HazardRow key={i} h={h} onJump={p.onJump} />
                        ))}
                    </ul>
                  </>
                ) : null}
                {result.hazards.length > high ? (
                  <details className="group" open={!high}>
                    <summary className="label-caps mb-1 flex cursor-pointer list-none items-center gap-1 text-warn hover:text-accent">
                      <ChevronRight
                        size={16}
                        strokeWidth={1.75}
                        className="transition-transform duration-150 group-open:rotate-90"
                        aria-hidden
                      />
                      Risks ({result.hazards.length - high})
                    </summary>
                    <ul className="divide-y divide-rule border border-rule bg-surface">
                      {result.hazards
                        .filter((h) => h.severity !== "high")
                        .map((h, i) => (
                          <HazardRow key={i} h={h} onJump={p.onJump} />
                        ))}
                    </ul>
                  </details>
                ) : null}
              </section>
            ) : (
              <p className="text-sm text-ok">No hazards on the affected paths.</p>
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
                  hazardPrograms={new Set(result.hazards.map((h) => h.program))}
                />
              ) : null;
            })}
          </>
        ) : null}
      </div>
    </div>
  );
}

function Group({
  title,
  list,
  onJump,
  open,
  hazardPrograms,
}: {
  hazardPrograms: Set<string>;
  title: string;
  list: LabelledEntry[];
  onJump: (o: Origin) => void;
  open: boolean;
}) {
  return (
    <details open={open} className="group">
      <summary className="label-caps mb-1 flex cursor-pointer list-none items-center gap-1 text-ink hover:text-accent">
        <ChevronRight
          size={16}
          strokeWidth={1.75}
          className="transition-transform duration-150 group-open:rotate-90"
          aria-hidden
        />
        {title}
        <span className="tabular font-mono text-xs font-normal text-ink-3">{list.length}</span>
      </summary>
      <ul className="divide-y divide-rule border border-rule bg-surface">
        {list.map((e) => {
          const hop = e.why.find((w) => w.kind !== "SEED");
          const isSeed = !hop;
          const hazard = e.kind === "program" && hazardPrograms.has(e.label);
          return (
            <li
              key={e.id}
              className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-2"
            >
              <span>
                <StatusCell kind={isSeed ? "seed" : hazard ? "hazard" : "edge"}>
                  {isSeed ? "Seed" : hazard ? "Hazard" : hop.kind}
                </StatusCell>
              </span>
              <div className="min-w-0 space-y-1">
                <div>
                  <span className="block truncate font-mono text-sm text-ink">
                    {e.label}
                    {e.program && e.kind !== "program" ? (
                      <span className="text-ink-3"> · {e.program}</span>
                    ) : null}
                  </span>
                </div>
                {isSeed ? null : <WhyPath steps={e.why} onJump={onJump} />}
              </div>
              {e.origin ? (
                <button
                  type="button"
                  onClick={() => e.origin && onJump(e.origin)}
                  className="inline-flex min-h-6 items-center font-mono whitespace-nowrap text-xs text-accent hover:underline"
                >
                  {e.origin.file.split("/").pop()}:{e.origin.line}
                </button>
              ) : null}
              {e.origin ? null : <span />}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
