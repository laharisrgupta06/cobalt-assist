/**
 * Evidence export for a validation run: the server's assessment as JSON (verbatim), a Markdown report built
 * only from returned fields (absent data says "not provided"), and the proposal's unified diff as a patch.
 */
import { comparedWith, RAN_IN, ranIn, resultOf, savedCodeBroken, verdictOf } from "./execution";
import { leftOut } from "./programTest";
import type { ValidationRun } from "./useValidation";

const NP = "not provided";
const v = (x: unknown) => (x === undefined || x === null || x === "" ? NP : String(x));
const cell = (x: unknown) => v(x).replace(/\|/g, "\\|").replace(/\n/g, " ");
const ms = (n?: number) => (n === undefined ? NP : `${n} ms`);

export function evidenceMarkdown(run: ValidationRun): string {
  const a = run.assessment;
  const out: string[] = [
    `# Validation evidence: ${run.summary || run.proposalId}`,
    "",
    run.source === "sample"
      ? "- Change: reviewed sample, written by hand (not AI output)"
      : run.source === "edits"
        ? "- Change: the person's own unsaved edits (not AI output); a preview that approves nothing"
        : `- Proposal: \`${run.proposalId}\``,
    `- Started: ${run.startedAt}`,
  ];
  const r = resultOf(run);
  if (!r) {
    out.push(
      run.status === "refused"
        ? `- Result: not validated (${v(run.error)})`
        : `- Result: no assessment returned (${v(run.error)})`,
    );
    return out.join("\n") + "\n";
  }
  const where = ranIn(r);
  const reference = comparedWith(r);
  if (run.stored)
    out.push("- Source: evidence saved with the proposal, not a run from this session");
  out.push(
    `- Run: \`${v(r.runId)}\``,
    `- Verdict: **${v(verdictOf(run))}**`,
    ...(r.only ? [`- Partial test: ${leftOut(r.only)}`] : []),
    ...(reference ? [`- Compared with: ${reference}`] : []),
    ...(savedCodeBroken(resultOf(run))
      ? ["- The saved code did not compile, so the change itself was not compiled or run."]
      : []),
    `- Verification: compiler ${v(a?.verification?.compiler)}, regression ${v(a?.verification?.regression)}, business rules ${v(a?.verification?.business)}`,
    `- Compiled: ${v(a?.compiled)} · Executed: ${v(a?.executed)}`,
    `- Files changed: ${r.changedFiles.length ? r.changedFiles.map((f) => `\`${f}\``).join(", ") : "none"}`,
    `- Compiler: ${v(r.cobcVersion)}`,
    `- Ran in: ${where ? RAN_IN[where] : NP}`,
    "",
    "A successful compile and regression run cover only the inputs listed here; they say nothing about untested inputs.",
    "",
    "## Compilation",
    "",
    "| Side | Executable | Result | Exit | Duration | Diagnostics |",
    "|---|---|---|---|---|---|",
  );
  for (const [side, builds] of [
    ["original", r.compile.baseline],
    ["changed", r.compile.candidate],
  ] as const)
    for (const b of builds)
      out.push(
        `| ${side} | ${cell(b.executable)} | ${b.ok ? "ok" : "failed"}${b.timedOut ? " (timed out)" : ""} | ${v(b.exitCode)} | ${ms(b.durationMs)} | ${b.diagnostics.length} |`,
      );
  const diags = r.compile.candidate.flatMap((b) =>
    b.diagnostics.map(
      (d) => `- ${d.file ? `${d.file}:${v(d.line)} ` : ""}${d.severity}: ${d.message}`,
    ),
  );
  if (diags.length) out.push("", "Diagnostics on the changed build:", "", ...diags);
  const steps = [
    ...r.runs.baseline.map((s) => ["original", s] as const),
    ...r.runs.candidate.map((s) => ["changed", s] as const),
  ];
  out.push("", "## Execution", "");
  if (!steps.length) out.push("Not run.");
  else {
    out.push("| Side | Step | Executable | Exit | Duration |", "|---|---|---|---|---|");
    for (const [side, s] of steps)
      out.push(
        `| ${side} | ${cell(s.step)} | ${cell(s.executable)} | ${s.skipped ? "skipped" : v(s.exitCode)}${s.timedOut ? " (timed out)" : ""} | ${ms(s.durationMs)} |`,
      );
  }
  const c = r.characterization?.counts;
  out.push(
    "",
    "## Behaviour comparison",
    "",
    c
      ? `${c.total} outputs compared · ${c.unchanged} unchanged · ${c.expected} expected · ${c.unexpected} unexpected · ${c.missingExpected} missing expected`
      : NP,
    "",
    "## Business rule checks",
    "",
  );
  if (a?.assertions.length) {
    out.push(
      "| Rule | Record | Field | Baseline | Expected | Actual | Difference | Result |",
      "|---|---|---|---|---|---|---|---|",
    );
    for (const x of a.assertions)
      out.push(
        `| ${cell(x.description || x.id)} | ${cell(x.key)} | ${cell(`${x.dataset}.${x.field}`)} | ${cell(x.baseline)} | ${cell(x.expected)} | ${cell(x.actual)} | ${cell(x.difference)} | ${cell(x.status)} |`,
      );
  } else out.push("No business rule checks were part of this run.");
  if (a?.coverage.length) out.push("", "## Coverage gaps", "", ...a.coverage.map((g) => `- ${g}`));
  if (r.safety.length)
    out.push(
      "",
      "## Safety check",
      "",
      ...r.safety.map((f) => `- ${f.origin.file}:${f.origin.line} ${f.message}`),
    );
  out.push(
    "",
    "## Stages",
    "",
    ...r.stages.map((s) => `- ${s.stage}: ${s.status}${s.message ? ` (${s.message})` : ""}`),
  );
  if (run.diff) out.push("", "## Proposed change", "", "```diff", run.diff.trimEnd(), "```");
  return out.join("\n") + "\n";
}

/** A file name stem for this run's exports. */
export const exportName = (run: ValidationRun) =>
  `cobalt-evidence-${(resultOf(run)?.runId ?? run.startedAt).replace(/[^\w.-]+/g, "-")}`;

/** Starts a browser download of text content (nothing is sent anywhere). */
export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
