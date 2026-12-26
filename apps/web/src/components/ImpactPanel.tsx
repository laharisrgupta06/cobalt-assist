/**
 * Impact panel: pick a seed (current file, selected lines, a symbol or a node), run the deterministic impact
 * analysis and issue the result as a prepared chart: hazards first, then affected items with why-paths.
 */
import { Waypoints } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { ImpactRequest, ImpactResponse, NodeKind, Origin } from "../api/types";
import { Button } from "../ui/Button";
import { ChartHeader } from "../ui/Chart";
import { EmptyState } from "../ui/EmptyState";
import { ErrorNote } from "../ui/ErrorNote";
import { Pending } from "../ui/Feedback";
import { useDelayed } from "../ui/useDelayed";
import type { LineRange } from "./Editor";
import { HazardRow } from "./impact/HazardRow";
import { Group } from "./impact/AffectedGroup";
import { ChartTable } from "./impact/ChartTable";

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
  /** Completes a request before it is sent (see wholeProgram). */
  expand?: (r: ImpactRequest) => Promise<ImpactRequest>;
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
      const r = await api.impact(p.expand ? await p.expand(s.request) : s.request);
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
  const hazardous = new Set(result?.hazards.map((h) => h.program));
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
                  value: high
                    ? `${result.hazards.length} \u00b7 ${high} high`
                    : result.hazards.length,
                  ...(high
                    ? { tone: "hazard" as const }
                    : result.hazards.length
                      ? {}
                      : { tone: "ok" as const }),
                },
              ]}
            />
            {result.hazards.length ? (
              <section aria-label="Hazards">
                {high > 0 && (
                  <>
                    <h3 className="label-caps mb-1 text-hazard">High ({high})</h3>
                    <ChartTable>
                      {result.hazards
                        .filter((h) => h.severity === "high")
                        .map((h, i) => (
                          <HazardRow key={i} h={h} onJump={p.onJump} />
                        ))}
                    </ChartTable>
                  </>
                )}
                {result.hazards.length > high && (
                  <details>
                    <summary className="label-caps cursor-pointer py-1">
                      Risks ({result.hazards.length - high})
                    </summary>
                    <ChartTable>
                      {result.hazards
                        .filter((h) => h.severity !== "high")
                        .map((h, i) => (
                          <HazardRow key={i} h={h} onJump={p.onJump} />
                        ))}
                    </ChartTable>
                  </details>
                )}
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
                  hazardous={hazardous}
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
