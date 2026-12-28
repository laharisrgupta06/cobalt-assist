import type { ValidationRun } from "../ide/useValidation";
import { useState } from "react";
import { CircleCheck, TriangleAlert, CircleX, Check, Clock3, Minus } from "lucide-react";
import type { ValidationResult, StageEvent } from "@cobalt/server";
import type { DatasetResult } from "@cobalt/core";
import { StatusCell } from "../ui/Chart";

const labels = {
  apply: "Apply edits",
  safety: "Safety check",
  "compile-baseline": "Compile baseline",
  "compile-candidate": "Compile candidate",
  inputs: "Prepare inputs",
  "run-baseline": "Run baseline",
  "run-candidate": "Run candidate",
  compare: "Compare outputs",
};
const verdicts = {
  pass: "Outputs match the declared intent",
  "needs-review": "Compiled successfully. Review the output differences.",
  blocked: "Safety check blocked this change",
  "compile-failed": "Compilation failed",
  "run-failed": "Job execution failed",
};

export function Timeline({ events }: { events: StageEvent[] }) {
  const stages = new Map(events.map((e) => [e.stage, e]));
  return (
    <ol
      aria-live="polite"
      className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2 py-2"
    >
      {Array.from(stages.values(), (e) => {
        const Icon = { ok: Check, fail: CircleX, start: Clock3, skip: Minus }[e.status];
        return (
          <li
            key={e.stage}
            className={
              "flex items-center gap-1 text-xs " +
              (e.status === "ok" ? "text-ok" : e.status === "fail" ? "text-hazard" : "text-ink-2")
            }
          >
            <Icon size={14} aria-hidden className="shrink-0" />
            {labels[e.stage]} <span className="sr-only">{e.status}</span>
            {e.status === "start" ? "…" : e.message}
          </li>
        );
      })}
    </ol>
  );
}

const exceptions = (d: DatasetResult) => d.counts.missingExpected + d.counts.unexpected;

export function Results({
  expectation,
  result: r,
  onDiagnostic,
}: {
  expectation?: ValidationRun["expectation"];
  result: ValidationResult;
  onDiagnostic: (file: string, line: number) => void;
}) {
  const c = r.characterization?.counts;
  const skipped = expectation === "none";
  const passed = r.verdict === "pass";
  const Icon = passed ? CircleCheck : c ? TriangleAlert : CircleX;
  const datasets = [...(r.characterization?.datasets ?? [])].sort(
    (a, b) => exceptions(b) - exceptions(a),
  );
  return (
    <div className="space-y-3">
      <section className="border border-rule bg-surface" aria-label="Validation outcome">
        <div
          className={
            "flex items-center gap-3 border-l-4 px-3 py-3 " +
            (passed
              ? "border-ok bg-ok-tint text-ok"
              : skipped && r.verdict === "needs-review"
                ? "border-warn text-warn"
                : "border-hazard bg-hazard-tint text-hazard")
          }
        >
          <Icon size={23} aria-hidden className="shrink-0" />
          <div>
            <h2 className="font-label text-xl font-semibold leading-tight">
              {verdicts[r.verdict]}
            </h2>
            <p className="mt-1 text-sm text-ink">
              {c ? c.total + " outputs compared" : r.cobcVersion} · {r.changedFiles.length}{" "}
              {r.changedFiles.length === 1 ? "file" : "files"} changed
            </p>
          </div>
        </div>
        {c && (
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]">
            {(["unchanged", "expected", "unexpected", "missingExpected"] as const).map((key) => (
              <div
                key={key}
                className={
                  "border-t border-rule px-3 py-2 " +
                  (c[key] && (key === "unexpected" || key === "missingExpected")
                    ? skipped && key === "unexpected"
                      ? "text-warn"
                      : "bg-hazard-tint text-hazard"
                    : "text-ink")
                }
              >
                <dt className="label-caps">
                  {key === "missingExpected"
                    ? "Missing"
                    : skipped && key === "unexpected"
                      ? "changed"
                      : key}
                </dt>
                <dd className="font-mono text-2xl tabular-nums">{c[key]}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      {r.safety.map((f, i) => (
        <p key={i} className="text-hazard">
          {f.origin.file}:{f.origin.line} {f.message}
        </p>
      ))}
      <details open={!c}>
        <summary className="cursor-pointer text-ink-2 hover:text-accent">
          Compiler log · {r.cobcVersion} · {r.compile.candidate.length} candidate builds
        </summary>
        {r.compile.candidate
          .flatMap((item) => item.diagnostics)
          .map((d, i) =>
            d.file && d.line ? (
              <button
                type="button"
                key={i}
                className="block text-left text-accent underline"
                onClick={() => onDiagnostic(d.file!, d.line!)}
              >
                {d.file}:{d.line} {d.message}
              </button>
            ) : null,
          )}
        {Object.entries(r.compile).map(([side, items]) => (
          <div key={side}>
            {items.map((item) => (
              <pre
                className="my-2 whitespace-pre-wrap break-all bg-sunken p-2 text-xs"
                key={item.executable}
              >
                {side} · exit {item.exitCode ?? "unavailable"} · {item.command.join(" ")}
                {"\n"}
                {item.stdout}
                {item.stderr}
              </pre>
            ))}
          </div>
        ))}
        {r.verdict === "run-failed" && (
          <pre className="whitespace-pre-wrap">{JSON.stringify(r.runs, null, 2)}</pre>
        )}
      </details>
      {r.coverage && (
        <details>
          <summary className="cursor-pointer text-ink-2 hover:text-accent">
            Paragraph coverage · {r.coverage.candidate.hit}/{r.coverage.candidate.total} visited
          </summary>
          {Object.entries(r.coverage).map(([side, cov]) => (
            <p key={side}>
              {side} · {cov.hit}/{cov.total} · Missed {cov.missed.join(", ") || "none"}
            </p>
          ))}
        </details>
      )}

      {datasets.length > 0 && (
        <section className="divide-y divide-rule border border-rule bg-surface">
          <h3 className="label-caps bg-ink px-3 py-2 text-paper">Output datasets</h3>
          {datasets.map((d) => (
            <Dataset key={r.runId + d.dataset} d={d} skipped={skipped} />
          ))}
        </section>
      )}
    </div>
  );
}

function Dataset({ d, skipped }: { d: DatasetResult; skipped: boolean }) {
  const tone = skipped ? "text-warn" : "text-hazard";
  const flagged = exceptions(d);
  const [all, setAll] = useState(false);
  const noteworthy = d.records.filter((x) => x.classification !== "unchanged");
  const filtered = flagged ? noteworthy.filter((x) => x.classification !== "expected") : noteworthy;
  const records = all || !filtered.length ? d.records : filtered;
  return (
    <details open={!!flagged}>
      <summary
        className={
          "cursor-pointer px-3 py-2 hover:bg-accent-tint " +
          (flagged ? (d.counts.missingExpected ? "text-hazard" : tone) : "text-ink")
        }
      >
        <span className="mr-3 font-mono font-semibold">{d.dataset}</span>
        <span className="text-sm">
          {d.counts.expected} expected
          {d.counts.unexpected > 0 &&
            " · " + d.counts.unexpected + (skipped ? " changed" : " unexpected")}
          {d.counts.missingExpected > 0 && " · " + d.counts.missingExpected + " missing"}
          {!flagged && " · No exceptions"}
        </span>
      </summary>
      <div className="px-3 pb-2">
        {d.report && (
          <pre className="overflow-auto text-xs">
            {d.report.changed
              ? d.report.ops
                  .filter((o) => o.kind !== "same")
                  .map((o) => (o.kind === "del" ? "− " : "+ ") + o.text)
                  .join("\n")
              : "Report unchanged"}
          </pre>
        )}
        {d.records.length > 0 && (
          <>
            {filtered.length > 0 && filtered.length < d.records.length && (
              <label className="mb-2 flex cursor-pointer items-center gap-2 text-xs text-ink-2">
                <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
                Show all {d.records.length} records
              </label>
            )}
            <table className="w-full text-left text-sm">
              <thead className="bg-sunken text-ink-2">
                <tr>
                  <th className="px-2 py-1">Record / fields</th>
                  <th className="px-2 py-1">Classification</th>
                </tr>
              </thead>
              <tbody>
                {records.map((x) => {
                  const missing = x.classification === "missing-expected";
                  return (
                    <tr key={x.key} className="border-t border-rule align-top">
                      <td className="px-2 py-1">
                        <details>
                          <summary className="cursor-pointer font-mono hover:text-accent">
                            {x.key}
                          </summary>
                          {x.diffs.length
                            ? x.diffs.map((f) => (
                                <div
                                  className={x.unexpectedFields.includes(f.field) ? tone : ""}
                                  key={f.field}
                                >
                                  {f.field} · {f.before} → {f.after}
                                </div>
                              ))
                            : missing
                              ? "A change was expected, but the output stayed the same."
                              : x.status}
                        </details>
                      </td>
                      <td className="px-2 py-1">
                        <StatusCell
                          kind={
                            skipped && x.classification === "unexpected"
                              ? "warn"
                              : missing || x.classification === "unexpected"
                                ? "miss"
                                : x.classification === "expected"
                                  ? "ok"
                                  : "edge"
                          }
                        >
                          {missing
                            ? "Missing change"
                            : skipped && x.classification === "unexpected"
                              ? "changed"
                              : x.classification}
                        </StatusCell>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </div>
    </details>
  );
}
