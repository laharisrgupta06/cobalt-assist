/**
 * Bottom-panel views of one validation run, straight from the server's ValidationResult and Assessment:
 * real cobc output, job steps, the inputs the harness used, the record-by-record comparison and the
 * validation log. Logs are shown verbatim; absent data says "not provided".
 */
import type { ReactNode } from "react";
import type { ValidationResult } from "../../api/v1";
import { resultOf } from "../../ide/execution";
import type { ValidationRun } from "../../ide/useValidation";
import { CompilerOutput, Log } from "./CompilerOutput";
import { ValidationLog } from "./ValidationLog";

type Result = ValidationResult;
type Open = (file: string, line?: number) => void;

const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

function Header({ run }: { run: ValidationRun }) {
  const only = resultOf(run)?.only;
  return (
    <p className="border-b border-rule px-3 py-1.5 text-xs text-ink-3">
      {run.source === "sample"
        ? "Reviewed sample (not AI): "
        : run.source === "edits"
          ? "Your unsaved edits (not AI): "
          : ""}
      “{run.summary || run.proposalId}” · {run.stored ? "saved evidence from" : "started"}{" "}
      {new Date(run.startedAt).toLocaleString()}
      {resultOf(run) ? ` · run ${resultOf(run)!.runId}` : ""}
      {only ? <span className="text-warn"> · {only.name || only.file} only</span> : null}
    </p>
  );
}

export function ExecutionOutput({ r }: { r: Result }) {
  const sides = [
    ["Original", r.runs.baseline],
    ["Changed", r.runs.candidate],
  ] as const;
  return (
    <div className="space-y-3 p-3 text-sm">
      {sides.map(([label, steps]) => (
        <section key={label}>
          <h4 className="text-xs font-semibold text-ink-2">
            {label} job ·{" "}
            {steps.length ? `${steps.length} step${steps.length === 1 ? "" : "s"}` : "not run"}
          </h4>
          {steps.map((s, i) => (
            <details key={i} className="mt-1">
              <summary
                className={`cursor-pointer text-xs ${s.skipped ? "text-ink-3" : s.exitCode === 0 ? "text-ok" : "text-hazard"}`}
              >
                {s.step} ({s.executable}) · {s.skipped ? "skipped" : `exit ${s.exitCode ?? "none"}`}{" "}
                · {ms(s.durationMs)}
                {s.timedOut ? " · timed out" : ""}
              </summary>
              <Log text={[s.stdout, s.stderr].filter(Boolean).join("\n")} />
            </details>
          ))}
        </section>
      ))}
      {r.coverage ? (
        <p className="text-xs text-ink-2">
          Paragraph coverage (changed program): {r.coverage.candidate.hit}/
          {r.coverage.candidate.total}
          {r.coverage.candidate.missed.length
            ? ` · not visited: ${r.coverage.candidate.missed.join(", ")}`
            : ""}
        </p>
      ) : (
        <p className="text-xs text-ink-3">Paragraph coverage: not provided.</p>
      )}
    </div>
  );
}

export function InputsOutput({ r }: { r: Result }) {
  const i = r.inputs;
  return (
    <div className="space-y-2 p-3 text-sm">
      <p className="text-xs text-ink-3">
        Test inputs the server ran on both the original and the changed program. Sample records come
        from the project manifest; boundary records are generated from thresholds found in the code.
      </p>
      <p className="text-ink">
        Dataset <span className="font-mono">{i.dataset ?? "not provided"}</span> · {i.sampleRecords}{" "}
        sample record{i.sampleRecords === 1 ? "" : "s"} · {i.boundary.length} boundary record
        {i.boundary.length === 1 ? "" : "s"}
      </p>
      {i.boundary.length ? (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-ink-3">
              <th className="font-normal">Key</th>
              <th className="font-normal">Boundary case</th>
            </tr>
          </thead>
          <tbody>
            {i.boundary.map((b) => (
              <tr key={b.key} className="border-t border-rule">
                <td className="py-0.5 pr-2 font-mono">{b.key}</td>
                <td className="py-0.5 text-ink-2">{b.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {i.thresholds.length ? (
        <p className="text-xs text-ink-2">
          Thresholds: {i.thresholds.map((t) => `${t.value} (${t.sources.join(", ")})`).join("; ")}
        </p>
      ) : null}
    </div>
  );
}

const CLS: Record<string, string> = {
  unchanged: "text-ink-3",
  expected: "text-ok",
  "missing-expected": "text-hazard",
};

export function ComparisonOutput({
  r,
  expectation,
}: {
  r: Result;
  expectation?: ValidationRun["expectation"];
}) {
  const skipped = expectation === "none";
  const label = (value: string) => (skipped && value === "unexpected" ? "changed" : value);
  const tone = skipped ? "text-warn" : "text-hazard";
  const c = r.characterization;
  if (!c)
    return (
      <p className="p-3 text-sm text-ink-3">No output comparison was produced for this run.</p>
    );
  return (
    <div className="space-y-3 p-3 text-sm">
      <p className="text-xs text-ink-2">
        {c.counts.total} outputs compared · {c.counts.unchanged} unchanged · {c.counts.expected}{" "}
        expected ·{" "}
        <span className={c.counts.unexpected ? tone : ""}>
          {c.counts.unexpected} {label("unexpected")}
        </span>{" "}
        ·{" "}
        <span className={c.counts.missingExpected ? "text-hazard" : ""}>
          {c.counts.missingExpected} missing expected
        </span>
      </p>
      {c.datasets.map((d) => {
        const changed = d.records.filter((x) => x.classification !== "unchanged");
        return (
          <section key={d.dataset}>
            <h4 className="text-xs font-semibold text-ink-2">
              {d.dataset} · {d.kind} · {d.counts.total} compared
              {d.report ? ` · ${label(d.report.classification)}` : ""}
            </h4>
            {changed.length ? (
              <table className="mt-1 w-full text-xs">
                <thead>
                  <tr className="text-left text-ink-3">
                    <th className="font-normal">Key</th>
                    <th className="font-normal">Result</th>
                    <th className="font-normal">Field · before → after</th>
                  </tr>
                </thead>
                <tbody>
                  {changed.slice(0, 200).map((x) => (
                    <tr key={x.key} className="border-t border-rule align-top">
                      <td className="py-0.5 pr-2 font-mono">{x.key}</td>
                      <td
                        className={`py-0.5 pr-2 ${x.classification === "unexpected" ? tone : (CLS[x.classification] ?? "")}`}
                      >
                        {label(x.classification)}
                        {label(x.classification) !== x.status ? ` (${x.status})` : ""}
                      </td>
                      <td className="py-0.5 font-mono">
                        {x.classification === "missing-expected" && !x.diffs.length ? (
                          <span className="font-sans text-ink">
                            No field changed, but the change was expected to affect this record.
                          </span>
                        ) : null}
                        {x.diffs.map((f) => (
                          <div key={f.field}>
                            <span className={x.unexpectedFields.includes(f.field) ? tone : ""}>
                              {f.field}
                            </span>{" "}
                            {f.before ?? "null"} → {f.after ?? "null"}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-ink-3">No differences in this dataset.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The panel body for an output tab, or null when no run has produced it. */
export function runOutput(tab: string, run: ValidationRun | null, onOpen: Open): ReactNode {
  if (!run) return null;
  const r = resultOf(run);
  const body =
    tab === "validation" ? (
      <ValidationLog run={run} onOpen={onOpen} />
    ) : !r ? (
      <p className="p-3 text-sm text-ink-3">
        {run.status === "running"
          ? "Validation is running on the server…"
          : run.status === "refused"
            ? `Nothing to show. ${run.error ?? "The server refused the request."}`
            : "The last validation returned no result."}
      </p>
    ) : tab === "compiler" ? (
      <CompilerOutput r={r} onOpen={onOpen} />
    ) : tab === "run" ? (
      <ExecutionOutput r={r} />
    ) : tab === "tests" ? (
      <InputsOutput r={r} />
    ) : tab === "compare" ? (
      <ComparisonOutput r={r} expectation={run.expectation} />
    ) : null;
  return body ? (
    <>
      <Header run={run} />
      {body}
    </>
  ) : null;
}
