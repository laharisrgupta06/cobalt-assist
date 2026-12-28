/**
 * The validation log of one run: verdict and its separate checks, safety findings, business rule
 * checks, coverage gaps and stages, all as the server returned them. Exports the evidence (Markdown built
 * from returned fields, the raw JSON) and the proposal's patch as downloads; nothing is uploaded.
 */
import { Download } from "lucide-react";
import type { ReactNode } from "react";
import type { StageEvent } from "../../api/v1";
import { download, evidenceMarkdown, exportName } from "../../ide/evidence";
import type { ValidationRun } from "../../ide/useValidation";
import { comparedWith, resultOf } from "../../ide/execution";
import { leftOut } from "../../ide/programTest";
import { CheckBadges, RanInBadge, VerdictBadge } from "./VerdictBadge";

type Open = (file: string, line?: number) => void;
const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

function RunExport({ run }: { run: ValidationRun }) {
  const name = exportName(run);
  const btn =
    "inline-flex min-h-7 items-center gap-1 rounded border border-rule px-2 text-xs text-ink-2 hover:bg-sunken hover:text-ink";
  return (
    <div role="group" aria-label="Export" className="ml-auto flex flex-wrap gap-1.5">
      <button
        type="button"
        className={btn}
        onClick={() => download(`${name}.md`, evidenceMarkdown(run), "text/markdown")}
      >
        <Download size={12} aria-hidden /> Evidence (Markdown)
      </button>
      <button
        type="button"
        className={btn}
        onClick={() =>
          download(
            `${name}.json`,
            JSON.stringify(
              {
                ...(run.source === "sample" ? { source: "reviewed sample (not AI)" } : {}),
                ...(run.source === "edits" ? { source: "own unsaved edits (not AI)" } : {}),
                proposalId: run.proposalId,
                summary: run.summary,
                startedAt: run.startedAt,
                ...(run.assessment ? { assessment: run.assessment } : { result: run.result }),
              },
              null,
              2,
            ),
            "application/json",
          )
        }
      >
        <Download size={12} aria-hidden /> Evidence (JSON)
      </button>
      {run.diff ? (
        <button
          type="button"
          className={btn}
          onClick={() => download(`${name}.patch`, run.diff ?? "", "text/x-diff")}
        >
          <Download size={12} aria-hidden /> Code change (patch)
        </button>
      ) : null}
    </div>
  );
}

export function ValidationLog({ run, onOpen }: { run: ValidationRun; onOpen: Open }) {
  const a = run.assessment;
  const r = resultOf(run);
  if (run.status === "running")
    return (
      <div className="space-y-2 p-3 text-sm text-ink-3">
        <p role="status">Validation is running on the server…</p>
        {run.progress?.length ? <Stages stages={run.progress} /> : null}
      </div>
    );
  if (!r)
    return (
      <div className="space-y-1 p-3 text-sm">
        <VerdictBadge run={run} />
        <p role="alert" className="text-ink">
          {run.error ?? "The server returned no result."}
        </p>
        <p className="text-xs text-ink-3">
          There is no compiler output, test result or business-rule evidence for this request.
        </p>
      </div>
    );
  return (
    <div className="space-y-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <VerdictBadge run={run} />
        {a ? <CheckBadges a={a} expectation={run?.expectation} /> : null}
        <RanInBadge run={run} />
        <span className="text-xs text-ink-3">
          {a ? `compiled: ${String(a.compiled)} · executed: ${String(a.executed)} · ` : ""}
          {r.changedFiles.length} file{r.changedFiles.length === 1 ? "" : "s"} changed
        </span>
        <RunExport run={run} />
      </div>
      {r.only ? <p className="text-xs text-warn">{leftOut(r.only)}</p> : null}
      {r.comparedWith ? <p className="text-xs text-ink-2">{comparedWith(r)}</p> : null}
      <p className="text-xs text-ink-3">
        A successful compile and regression run cover only the inputs above; they say nothing about
        untested inputs.
      </p>
      {r.safety.length ? (
        <List title="Safety check">
          {r.safety.map((f, i) => (
            <li key={i} className="text-hazard">
              {f.origin.file}:{f.origin.line} {f.message}
            </li>
          ))}
        </List>
      ) : null}
      {a?.assertions.length ? (
        <section>
          <h4 className="text-xs font-semibold text-ink-2">Business rule checks</h4>
          <table className="mt-1 w-full text-xs">
            <thead>
              <tr className="text-left text-ink-3">
                {[
                  "Rule",
                  "Record",
                  "Field",
                  "Baseline",
                  "Expected",
                  "Actual",
                  "Difference",
                  "Result",
                ].map((h) => (
                  <th key={h} className="pr-2 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {a.assertions.map((x, i) => (
                <tr key={i} className="border-t border-rule align-top" title={x.explanation}>
                  <td className="py-0.5 pr-2">{x.description || x.id}</td>
                  <td className="py-0.5 pr-2 font-mono">{x.key}</td>
                  <td className="py-0.5 pr-2 font-mono">
                    {x.source ? (
                      <button
                        type="button"
                        className="text-accent hover:underline"
                        onClick={() => onOpen(x.source!.file, x.source!.line)}
                      >
                        {x.dataset}.{x.field}
                      </button>
                    ) : (
                      `${x.dataset}.${x.field}`
                    )}
                  </td>
                  <td className="py-0.5 pr-2 font-mono">{x.baseline ?? "—"}</td>
                  <td className="py-0.5 pr-2 font-mono">{x.expected ?? "—"}</td>
                  <td className="py-0.5 pr-2 font-mono">{x.actual ?? "—"}</td>
                  <td className="py-0.5 pr-2 font-mono">{x.difference ?? "—"}</td>
                  <td
                    className={`py-0.5 ${x.status === "passed" ? "text-ok" : x.status === "failed" ? "text-hazard" : "text-warn"}`}
                  >
                    {x.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <p className="text-xs text-ink-3">
          No business rule checks were part of this run.
          {run.source === "sample"
            ? " The comparison checks which fields changed against the reviewed intent, not the amounts."
            : run.source === "edits"
              ? " The comparison checks which fields changed against what you expected, not the amounts."
              : ""}
        </p>
      )}
      {a?.coverage.length ? (
        <List title="Coverage gaps">
          {a.coverage.map((c, i) => (
            <li key={i} className="text-warn">
              {c}
            </li>
          ))}
        </List>
      ) : null}
      <Stages stages={r.stages} />
    </div>
  );
}

/** Drops each stage's "start" once its outcome is known. */
const finished = (stages: readonly StageEvent[]) =>
  stages.filter(
    (s, i) => s.status !== "start" || !stages.slice(i + 1).some((x) => x.stage === s.stage),
  );

function Stages({ stages }: { stages: readonly StageEvent[] }) {
  return (
    <List title="Stages">
      {finished(stages).map((s, i) => (
        <li
          key={i}
          className={
            s.status === "fail" ? "text-hazard" : s.status === "ok" ? "text-ink" : "text-ink-3"
          }
        >
          {s.stage} · {s.status}
          {s.durationMs !== undefined ? ` · ${ms(s.durationMs)}` : ""}
          {s.message ? ` · ${s.message}` : ""}
        </li>
      ))}
    </List>
  );
}

function List({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="text-xs font-semibold text-ink-2">{title}</h4>
      <ul className="mt-1 space-y-0.5 text-xs">{children}</ul>
    </section>
  );
}
