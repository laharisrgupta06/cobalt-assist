/**
 * What a repair request tells the model about the failed run, and the check that a repair is not the same
 * code again. Everything here is taken from the server's own run; nothing is inferred by a model.
 */
import type { Assessment } from "./criteria.js";

const MAX_CHANGED_LINES = 40;

/** The candidate's removed and added lines, without the diff's headers and unchanged context. */
export function changedLines(diff: string): string[] {
  return diff
    .split("\n")
    .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l))
    .slice(0, MAX_CHANGED_LINES);
}

/** Source text without differences in spacing, line breaks or case. Text in quotes is kept as it is. */
export function looseText(source: string): string {
  return source
    .split(/("[^"\n]*"|'[^'\n]*')/)
    .map((part, i) => (i % 2 ? part : part.replace(/\s+/g, " ").toUpperCase()))
    .join("");
}

export function failureEvidence(v: Assessment) {
  const r = v.result;
  const inputs = new Map(r.inputs.boundary.map((b) => [b.key, b.label]));
  return {
    verdict: v.verdict,
    counts: r.characterization?.counts,
    diagnostics: r.compile.candidate.filter((x) => !x.ok).map((x) => x.stderr.slice(0, 800)),
    runs: r.runs.candidate.filter((x) => x.exitCode !== 0).map((x) => x.stderr.slice(0, 400)),
    failures: v.assertions
      .filter((x) => x.status !== "passed")
      .slice(0, 3)
      .map(({ id, key, field, expected, actual, difference, status }) => ({
        id,
        key,
        field,
        expected,
        actual,
        difference,
        status,
      })),
    regression: r.characterization?.datasets.flatMap((d) =>
      d.records
        .filter((x) => ["missing-expected", "unexpected"].includes(x.classification))
        .slice(0, 3)
        .map((x) => ({
          dataset: d.dataset,
          key: x.key,
          ...(inputs.has(x.key) ? { input: inputs.get(x.key) } : {}),
          classification: x.classification,
          fields: x.unexpectedFields,
          // An unexpected change is wrong because the original value had to stay.
          values: x.diffs
            .slice(0, 2)
            .map((f) =>
              x.classification === "unexpected"
                ? { field: f.field, required: f.before, actual: f.after }
                : f,
            ),
        })),
    ),
    safety: r.safety.slice(0, 5),
    coverage: v.coverage.slice(0, 6),
  };
}
