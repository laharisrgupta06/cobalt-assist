/**
 * Field decisions for a business change policy. Each output field says where it came from (the AI's
 * policy, the deterministic lineage engine, or a literal mention in the request), shows its source-backed
 * dependency path, and takes the developer's own decision. Suggested fields are never preselected.
 */
import { ChevronRight, Waypoints } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { PolicyReview } from "../../api/v1";
import type { Decision } from "../../ide/usePolicyReview";

type Evidence = PolicyReview["dependencyEvidence"][number];
type Open = (file: string, line: number) => void;

export function SourceTag({ kind }: { kind: "ai" | "analysis" | "you" | "mentioned" }) {
  const t = {
    ai: ["AI proposed", "border-copybook/70 text-copybook"],
    analysis: ["Found by analysis", "border-ok/60 text-ok"],
    you: ["Your decision", "border-accent/60 text-accent"],
    mentioned: ["Named in request", "border-rule-strong text-ink-3"],
  }[kind];
  return (
    <span className={`inline-block rounded-sm border px-1 text-[10px] whitespace-nowrap ${t[1]}`}>
      {t[0]}
    </span>
  );
}

function Path({ e, onOpen }: { e: Evidence; onOpen: Open }) {
  return (
    <ol className="mt-1 space-y-0.5 border-l border-rule pl-2">
      {e.evidence.map((x, i) => (
        <li key={i} className="text-[11px]">
          <span className="font-mono text-ink-2">{x.operation}</span>{" "}
          <button
            type="button"
            className="font-mono text-accent hover:underline"
            onClick={() => onOpen(x.origin.file, x.origin.line)}
          >
            {x.origin.file.split("/").pop()}:{x.origin.line}
          </button>{" "}
          <span className={x.quality === "conservative" ? "text-warn" : "text-ink-3"}>
            {x.quality}
          </span>
          {x.condition ? <span className="text-warn"> · if {x.condition}</span> : null}
          <div className="font-mono break-all text-ink">{x.statement}</div>
        </li>
      ))}
    </ol>
  );
}

interface Props {
  review: PolicyReview;
  decisions: Record<string, Decision>;
  onDecide: (key: string, d: Partial<Decision>) => void;
  /** The policy is confirmed; decisions are shown but cannot change. */
  locked?: boolean;
  onInspect: (key: string, id: string) => void;
  inspecting: string | null;
  onOpen: Open;
}

export function PolicyFields({
  review,
  decisions,
  onDecide,
  locked = false,
  onInspect,
  inspecting,
  onOpen,
}: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const evidence = new Map<string, Evidence[]>();
  for (const e of review.dependencyEvidence) {
    const k = `${e.dataset}.${e.field}`;
    evidence.set(k, [...(evidence.get(k) ?? []), e]);
  }
  const rows = [
    ...review.proposedFields.map((k) => ({ key: k, ai: true })),
    ...review.potentiallyMissingFields.map((k) => ({ key: k, ai: false })),
  ];
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-ink-3">
          <th className="pb-1 font-normal">Output field</th>
          <th className="pb-1 font-normal">Source</th>
          <th className="pb-1 font-normal">Why it may change</th>
          <th className="pb-1 font-normal">Decision</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, ai }) => {
          const d = decisions[key];
          const ev = evidence.get(key) ?? [];
          const first = ev[0];
          return (
            <tr key={key} className="border-t border-rule align-top">
              <td className="py-1.5 pr-2">
                <div className="font-mono text-ink">{key}</div>
                {first ? (
                  <button
                    type="button"
                    onClick={() => onInspect(key, first.id)}
                    className={`mt-0.5 inline-flex items-center gap-1 hover:underline ${inspecting === first.id ? "text-ink" : "text-accent"}`}
                  >
                    <Waypoints size={11} aria-hidden /> Upstream and downstream
                  </button>
                ) : null}
              </td>
              <td className="space-y-0.5 py-1.5 pr-2">
                <div>{ai ? <SourceTag kind="ai" /> : <SourceTag kind="analysis" />}</div>
                {ai && review.discovered.includes(key) ? <SourceTag kind="analysis" /> : null}
                {review.mentionedFields.includes(key) ? <SourceTag kind="mentioned" /> : null}
              </td>
              <td className="py-1.5 pr-2">
                {ev.length ? (
                  <>
                    <button
                      type="button"
                      onClick={() => toggle(key)}
                      aria-expanded={open.has(key)}
                      className="inline-flex items-center gap-1 text-ink-2 hover:text-ink"
                    >
                      <ChevronRight
                        size={11}
                        aria-hidden
                        className={open.has(key) ? "rotate-90" : ""}
                      />
                      {ev[0]!.evidence.length}-step source path
                      {ev[0]!.evidence.some((x) => x.quality === "conservative")
                        ? " (conservative)"
                        : ""}
                    </button>
                    {open.has(key)
                      ? ev.map((e, i) => <Path key={i} e={e} onOpen={onOpen} />)
                      : null}
                  </>
                ) : (
                  <span className="text-ink-3">
                    {ai ? "No dependency path found from the policy's roots." : "—"}
                  </span>
                )}
              </td>
              <td className="py-1.5">
                <fieldset disabled={locked} className="flex gap-1">
                  {ai ? (
                    <>
                      <Choice
                        on={d?.accept !== false}
                        onClick={() => onDecide(key, { accept: null })}
                      >
                        Keep
                      </Choice>
                      <Choice
                        on={d?.accept === false}
                        danger
                        onClick={() => onDecide(key, { accept: false })}
                      >
                        Remove
                      </Choice>
                    </>
                  ) : (
                    <>
                      <Choice
                        on={d?.accept === true}
                        onClick={() => onDecide(key, { accept: true })}
                      >
                        Include
                      </Choice>
                      <Choice
                        on={d?.accept === false}
                        danger
                        onClick={() => onDecide(key, { accept: false })}
                      >
                        Exclude
                      </Choice>
                    </>
                  )}
                </fieldset>
                {(!ai && d?.accept != null) || (ai && d?.accept === false) ? (
                  <input
                    value={d?.reason ?? ""}
                    readOnly={locked}
                    onChange={(e) => onDecide(key, { reason: e.target.value })}
                    aria-label={`Reason for ${key}`}
                    placeholder="Reason (required)"
                    className="mt-1 h-6 w-full min-w-40 rounded-sm border border-rule-strong bg-surface px-1.5"
                  />
                ) : !ai ? (
                  <p className="mt-0.5 text-ink-3">Not decided</p>
                ) : null}
                {d && d.accept !== null && d.reason.trim() ? <SourceTag kind="you" /> : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Choice({
  on,
  danger = false,
  onClick,
  children,
}: {
  on: boolean;
  danger?: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-sm border px-1.5 py-0.5 disabled:opacity-60 ${
        on
          ? danger
            ? "border-hazard bg-hazard-tint text-hazard"
            : "border-accent bg-accent-tint text-ink"
          : "border-rule-strong text-ink-2 hover:border-accent"
      }`}
    >
      {children}
    </button>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-rule px-4 py-3">
      <h3 className="mb-1.5 text-xs font-semibold text-ink-2">{title}</h3>
      {children}
    </section>
  );
}
