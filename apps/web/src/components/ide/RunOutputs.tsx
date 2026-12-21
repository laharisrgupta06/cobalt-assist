/**
 * Bottom-panel views of one validation run, straight from the server's ValidationResult and Assessment:
 * real cobc output, job steps, the inputs the harness used, the record-by-record comparison and the
 * validation log. Logs are shown verbatim; absent data says "not provided".
 */
import type { ReactNode } from "react";
import type { Assessment } from "../../api/v1";
import type { ValidationRun } from "../../ide/useValidation";
import { CheckBadge, VERDICT } from "./ProposalValidation";

type Result = Assessment["result"];
type Open = (file: string, line?: number) => void;

const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

function Log({ text }: { text: string }) {
  return text.trim() ? (
    <pre className="max-h-64 overflow-auto bg-sunken px-2 py-1 font-mono text-xs whitespace-pre-wrap text-ink">
      {text}
    </pre>
  ) : (
    <p className="px-2 text-xs text-ink-3">(empty)</p>
  );
}

function Header({ run }: { run: ValidationRun }) {
  return (
    <p className="border-b border-rule px-3 py-1.5 text-xs text-ink-3">
      Run for “{run.summary || run.proposalId}” · started{" "}
      {new Date(run.startedAt).toLocaleTimeString()}
      {run.assessment ? ` · run ${run.assessment.result.runId}` : ""}
    </p>
  );
}

export function CompilerOutput({ r, onOpen }: { r: Result; onOpen: Open }) {
  const sides = [
    ["Original", r.compile.baseline],
    ["Changed", r.compile.candidate],
  ] as const;
  return (
    <div className="space-y-3 p-3 text-sm">
      <p className="text-xs text-ink-3">{r.cobcVersion}</p>
      {sides.map(([label, builds]) => (
        <section key={label}>
          <h4 className="text-xs font-semibold text-ink-2">
            {label} build ·{" "}
            {builds.length
              ? `${builds.filter((b) => b.ok).length}/${builds.length} compiled`
              : "not run"}
          </h4>
          {builds.map((b) => (
            <details key={b.executable} open={!b.ok} className="mt-1">
              <summary className={`cursor-pointer text-xs ${b.ok ? "text-ok" : "text-hazard"}`}>
                {b.executable} · {b.ok ? "ok" : `failed (exit ${b.exitCode ?? "none"})`} ·{" "}
                {ms(b.durationMs)}
                {b.timedOut ? " · timed out" : ""}
              </summary>
              <p className="mt-1 font-mono text-[11px] break-all text-ink-3">
                {b.command.join(" ")}
              </p>
              {b.diagnostics.map((d, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={!d.file || !d.line}
                  onClick={() => d.file && onOpen(d.file, d.line)}
                  className="block w-full px-1 text-left font-mono text-xs hover:bg-accent-tint"
                >
                  <span className={d.severity === "error" ? "text-hazard" : "text-warn"}>
                    {d.severity}
                  </span>{" "}
                  {d.file}:{d.line} {d.message}
                </button>
              ))}
              <Log text={[b.stdout, b.stderr].filter(Boolean).join("\n")} />
            </details>
          ))}
        </section>
      ))}
    </div>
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
  unexpected: "text-hazard",
  "missing-expected": "text-hazard",
};

export function ComparisonOutput({ r }: { r: Result }) {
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
        <span className={c.counts.unexpected ? "text-hazard" : ""}>
          {c.counts.unexpected} unexpected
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
              {d.report ? ` · ${d.report.classification}` : ""}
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
                      <td className={`py-0.5 pr-2 ${CLS[x.classification] ?? ""}`}>
                        {x.classification} ({x.status})
                      </td>
                      <td className="py-0.5 font-mono">
                        {x.diffs.map((f) => (
                          <div key={f.field}>
                            <span
                              className={x.unexpectedFields.includes(f.field) ? "text-hazard" : ""}
                            >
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

export function ValidationLog({ run, onOpen }: { run: ValidationRun; onOpen: Open }) {
  const a = run.assessment;
  if (run.status === "running")
    return <p className="p-3 text-sm text-ink-3">Validation is running on the server…</p>;
  if (!a)
    return (
      <p role="alert" className="p-3 text-sm text-hazard">
        Validation request failed: {run.error ?? "no result returned"}
      </p>
    );
  const r = a.result;
  return (
    <div className="space-y-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`font-semibold ${a.verdict === "pass" ? "text-ok" : "text-hazard"}`}>
          {VERDICT[a.verdict]}
        </span>
        <CheckBadge label="compiler" value={a.verification?.compiler} />
        <CheckBadge label="regression" value={a.verification?.regression} />
        <CheckBadge label="business rules" value={a.verification?.business} />
        <span className="text-xs text-ink-3">
          compiled: {String(a.compiled)} · executed: {String(a.executed)} · {r.changedFiles.length}{" "}
          file
          {r.changedFiles.length === 1 ? "" : "s"} changed
        </span>
      </div>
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
      {a.assertions.length ? (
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
        <p className="text-xs text-ink-3">No business rule checks were part of this run.</p>
      )}
      {a.coverage.length ? (
        <List title="Coverage gaps">
          {a.coverage.map((c, i) => (
            <li key={i} className="text-warn">
              {c}
            </li>
          ))}
        </List>
      ) : null}
      <List title="Stages">
        {r.stages.map((s, i) => (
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
    </div>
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

/** The panel body for an output tab, or null when no run has produced it. */
export function runOutput(tab: string, run: ValidationRun | null, onOpen: Open): ReactNode {
  if (!run) return null;
  const r = run.assessment?.result;
  const body =
    tab === "validation" ? (
      <ValidationLog run={run} onOpen={onOpen} />
    ) : !r ? (
      <p className="p-3 text-sm text-ink-3">
        {run.status === "running"
          ? "Validation is running on the server…"
          : "The last validation returned no result."}
      </p>
    ) : tab === "compiler" ? (
      <CompilerOutput r={r} onOpen={onOpen} />
    ) : tab === "run" ? (
      <ExecutionOutput r={r} />
    ) : tab === "tests" ? (
      <InputsOutput r={r} />
    ) : tab === "compare" ? (
      <ComparisonOutput r={r} />
    ) : null;
  return body ? (
    <>
      <Header run={run} />
      {body}
    </>
  ) : null;
}
