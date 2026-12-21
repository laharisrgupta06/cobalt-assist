import { readFileSync, writeFileSync, existsSync } from "node:fs";
import type { Row } from "./types.js";
const report = [
  "# AI evaluation report",
  "",
  "The unit of evaluation is a task. Each row in the JSON is an attempt. An eventual pass means at least one successful attempt. Timings include governor waits, local preparation and applicable compiler checks. No statistical inference is justified from these small samples.",
  "",
  "The live tasks use the bundled payroll workspace and fresh sequential Groq calls. Cache reads are disabled. Each task gets up to two attempts. One additional focused rule retry was allowed within the same twelve-request ceiling after reducing the prompt. Scripted runs exercise the same service using declared fixtures. Deterministic tasks inspect graph retrieval, routing, rejection, or the actual output of compiled synthetic changes. A valid citation verifies a range, not the truth of prose. A passing program has only been checked on exercised inputs.",
  "",
  "For numerical evaluation the fixture provider and the live model never receive the reference patch. The test-only oracle is stored in fixtures/payroll.ts. A separate confirmation check gates evaluation of proposed criteria. Correct and wrong-rate fixtures run through GnuCOBOL. The five controlled amounts test the delta with zero baseline tax. Repair starts with a compiling loop regression, receives actual failure evidence and must preserve the original intent. The executable allowlist can reject otherwise valid alternatives.",
  "",
  "## Measurements",
  "",
  "Rates are counts over eligible observations. First and eventual use unique task IDs. Structured validity includes only attempts with a returned or rejected structured response. Compiler and behaviour fractions cover attempted checks. Citation validity counts individual parsed references. Citation coverage includes text attempts with no parsed reference. Numerical probes count matched expectations. A dash means no observations.",
  "",
];
function ratio(n: number, d: number) {
  return d ? n + "/" + d : "—";
}
for (const mode of ["offline", "live"]) {
  const path = "evaluations/results/" + mode + ".json";
  if (!existsSync(path)) continue;
  const rows = JSON.parse(readFileSync(path, "utf8")) as Row[];
  for (const type of new Set(rows.map((r) => r.mode))) {
    const group = rows.filter((r) => r.mode === type);
    const ids = [...new Set(group.map((r) => r.id))];
    const fraction = (key: keyof Row) =>
      ratio(
        group.filter((r) => r[key] === true).length,
        group.filter((r) => typeof r[key] === "boolean").length,
      );
    const counted = (fn: (r: Row) => number) => group.reduce((a, r) => a + fn(r), 0);
    const text = group.filter((r) => r.citations !== undefined);
    const probes = group.flatMap((r) => Object.values(r.probes ?? {}));
    const repairs = group.filter((r) => r.category === "repair");
    report.push(
      "### " + type + " (" + ids.length + " tasks, " + group.length + " attempts)",
      "",
      "First attempt " +
        ratio(group.filter((r) => r.attempt === 1 && r.ok).length, ids.length) +
        ". Eventual " +
        ratio(ids.filter((id) => group.some((r) => r.id === id && r.ok)).length, ids.length) +
        ". Mean " +
        Math.round(counted((r) => r.ms) / group.length) +
        " ms per attempt.",
      "Structured success per request " +
        ratio(
          group.filter((r) => r.structured).length,
          group.filter(
            (r) =>
              ["edit", "refactor", "repair", "assertions"].includes(r.operation) &&
              r.mode !== "deterministic",
          ).length,
        ) +
        ". Local validation on responses with a recorded verdict " +
        fraction("structured") +
        ". Compiled " +
        fraction("compiled") +
        ". Behaviour " +
        fraction("behaviour") +
        ". Repair " +
        ratio(repairs.filter((r) => r.ok).length, repairs.length) +
        ".",
      "Citation validity " +
        ratio(
          counted((r) => r.valid ?? 0),
          counted((r) => r.citations ?? 0),
        ) +
        ". Citation coverage " +
        ratio(text.filter((r) => r.valid).length, text.length) +
        ". Numerical probes " +
        ratio(probes.filter(Boolean).length, probes.length) +
        ". Correct rate accepted " +
        fraction("correct") +
        ". Wrong rate rejected " +
        fraction("mutationRejected") +
        ".",
      "",
      "| Task | Attempt | Model | ms | Result |",
      "|---|---:|---|---:|---|",
    );
    for (const r of group)
      report.push(
        "| " +
          [
            r.id,
            r.attempt,
            r.model ?? "—",
            r.ms,
            r.ok ? "Pass" : r.error?.replaceAll("|", "/").replaceAll("\n", " "),
          ].join(" | ") +
          " |",
      );
    report.push("");
  }
}
report.push(
  "## Boundaries",
  "",
  "No cached runs are included. Synthetic layouts and inputs are deliberately small. No untrusted repository execution, banking integration, UI operation, or general semantic equivalence was tested. See [reliability status](AI_RELIABILITY_STATUS.md) for diagnosis and unverified changes. Detailed task instructions, attempt timings and available usage counts are in evaluations/results.",
);
writeFileSync("docs/AI_EVALUATION_REPORT.md", report.join("\n") + "\n");
