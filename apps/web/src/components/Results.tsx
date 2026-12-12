import type { ValidationResult, StageEvent } from "@cobalt/server";

export function Timeline({ events }: { events: StageEvent[] }) {
  const stages = new Map(events.map((e) => [e.stage, e]));
  return (
    <ol aria-live="polite" className="flex flex-wrap gap-1">
      {Array.from(stages.values(), (e) => (
        <li
          key={e.stage}
          className={
            "px-2 py-1 text-xs " +
            (e.status === "ok"
              ? "bg-ok-tint text-ok"
              : e.status === "fail"
                ? "bg-hazard-tint text-hazard"
                : "bg-pending-tint")
          }
        >
          {e.stage} · {e.status === "start" ? "running" : e.status} {e.message}
        </li>
      ))}
    </ol>
  );
}

export function Results({
  result: r,
  onDiagnostic,
}: {
  result: ValidationResult;
  onDiagnostic: (file: string, line: number) => void;
}) {
  const c = r.characterization?.counts;
  return (
    <div className="space-y-3">
      <h2 className="font-label text-xl">
        {r.verdict} · {r.cobcVersion}
      </h2>
      {r.safety.map((f, i) => (
        <p key={i} className="text-hazard">
          {f.origin.file}:{f.origin.line} {f.message}
        </p>
      ))}
      <details open={!c}>
        <summary>Compiler log · {r.compile.candidate.length} candidate builds</summary>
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
          <summary>
            Paragraph coverage ? {r.coverage.candidate.hit}/{r.coverage.candidate.total} visited
          </summary>
          {Object.entries(r.coverage).map(([side, cov]) => (
            <p key={side}>
              {side} ? {cov.hit}/{cov.total} ? Missed {cov.missed.join(", ") || "none"}
            </p>
          ))}
        </details>
      )}
      {c && (
        <>
          <div className="flex flex-wrap gap-2 font-mono text-sm">
            {Object.entries(c).map(([key, n]) => (
              <span
                key={key}
                className={
                  "border border-rule px-2 py-1 " +
                  (n && (key === "unexpected" || key === "missingExpected")
                    ? "bg-hazard-tint text-hazard"
                    : "bg-surface")
                }
              >
                {key === "missingExpected" ? "missing-expected" : key} {n}
              </span>
            ))}
          </div>
          {r.characterization?.datasets.map((d) => {
            const flagged = d.counts.missingExpected + d.counts.unexpected;
            return (
              <details
                key={d.dataset}
                open={!!flagged}
                className="border border-rule bg-surface p-3"
              >
                <summary className={flagged ? "text-hazard" : "text-ok"}>
                  {d.dataset} · {d.counts.expected} expected · {d.counts.unexpected} unexpected ·{" "}
                  {d.counts.missingExpected} missing-expected
                </summary>
                {d.report && (
                  <pre className="overflow-auto text-xs">
                    {d.report.ops
                      .filter((o) => o.kind !== "same")
                      .map((o) => (o.kind === "del" ? "− " : "+ ") + o.text)
                      .join("\n")}
                  </pre>
                )}
                {d.records.length > 0 && (
                  <table className="mt-2 w-full text-left text-sm">
                    <thead>
                      <tr>
                        <th>Record / fields</th>
                        <th>Classification</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...d.records]
                        .sort(
                          (a, b) =>
                            Number(a.classification === "unchanged") -
                            Number(b.classification === "unchanged"),
                        )
                        .map((x, i) => (
                          <tr key={i} className="border-t border-rule align-top">
                            <td className="py-1">
                              <details>
                                <summary className="font-mono">{x.key}</summary>
                                {x.diffs.length
                                  ? x.diffs.map((f) => (
                                      <div
                                        className={
                                          x.unexpectedFields.includes(f.field) ? "text-hazard" : ""
                                        }
                                        key={f.field}
                                      >
                                        {f.field} · {f.before} → {f.after}
                                      </div>
                                    ))
                                  : x.classification === "missing-expected"
                                    ? "Expected a change, observed none."
                                    : x.status}
                              </details>
                            </td>
                            <td
                              className={
                                x.classification === "unexpected" ||
                                x.classification === "missing-expected"
                                  ? "text-hazard"
                                  : x.classification === "expected"
                                    ? "text-ok"
                                    : "text-ink-2"
                              }
                            >
                              {x.classification}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
              </details>
            );
          })}
        </>
      )}
    </div>
  );
}
