/**
 * Change Evidence Report: everything needed to review a change, rendered from a real ValidationResult.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ValidationResult } from "../characterize/harness.js";

const fence = (lang: string, body: string): string => `\`\`\`${lang}\n${body.trimEnd()}\n\`\`\``;

export function renderEvidenceMarkdown(r: ValidationResult): string {
  const out: string[] = [];
  const c = r.characterization?.counts;
  out.push(`# Change Evidence Report — ${r.label}`, "");
  out.push(`**Verdict:** \`${r.verdict}\``, "");
  out.push("| Item | Value |", "|---|---|");
  out.push(
    `| Run | \`${r.runId}\` |`,
    `| Change source | ${r.source} |`,
    `| Compiler | ${r.cobcVersion} |`,
  );
  out.push(`| Started | ${r.startedAt} |`, `| Finished | ${r.finishedAt} |`, "");
  if (r.approval)
    out.push(
      "Approved " + r.approval.at + (r.approval.acknowledged ? " (exceptions acknowledged)" : ""),
      "",
    );
  if (r.model)
    out.push(
      "Model: " +
        r.model.provider +
        " / " +
        r.model.model +
        (r.model.cached ? " (cached)" : " (live)"),
      "",
    );
  if (r.impact)
    out.push(
      "## Impact",
      "",
      ...Object.entries(r.impact).map(([key, items]) => "- " + key + ": " + items.join(", ")),
      "",
    );
  if (r.request) out.push("## Change request", "", r.request.trim(), "");
  out.push("## Declared intent", "", r.intent.description, "");
  out.push(
    `- Scope: ${r.intent.scope.map((p) => `\`${p.dataset}.${p.field} ${p.op} ${p.value}\``).join(" AND ") || "(none)"}`,
  );
  for (const e of r.intent.expectChange)
    out.push(`- May change: \`${e.dataset}\` → ${e.fields.map((f) => `\`${f}\``).join(", ")}`);
  out.push("", "## Changed files", "");
  out.push(
    r.changedFiles.length ? r.changedFiles.map((f) => `- \`${f}\``).join("\n") : "_none_",
    "",
  );
  if (r.diff) out.push(fence("diff", r.diff), "");
  out.push(
    "## Safety check",
    "",
    r.safety.length
      ? r.safety
          .map((f) => `- **${f.rule}** ${f.message} (${f.origin.file}:${f.origin.line})`)
          .join("\n")
      : "No blocked constructs.",
    "",
  );
  out.push("## Compilation (GnuCOBOL output verbatim)", "");
  for (const [side, results] of [
    ["baseline", r.compile.baseline],
    ["candidate", r.compile.candidate],
  ] as const) {
    for (const cr of results) {
      out.push(
        `- ${side} \`${cr.executable}\`: exit ${cr.exitCode}${cr.timedOut ? " (timed out)" : ""} — \`${cr.command.join(" ")}\``,
      );
      const text = `${cr.stdout}${cr.stderr}`.trim();
      if (text) out.push("", fence("text", text), "");
    }
  }
  out.push("", "## Test inputs", "");
  out.push(
    `- Sample records: ${r.inputs.sampleRecords}${r.inputs.dataset ? ` (${r.inputs.dataset})` : ""}`,
  );
  out.push(
    `- Boundary records: ${r.inputs.boundary.length} generated from ${r.inputs.thresholds.length} thresholds found in the code`,
  );
  for (const t of r.inputs.thresholds) out.push(`  - ${t.value} ← ${t.sources.join(", ")}`);
  out.push("", "## Job runs", "", "| Step | Baseline exit | Candidate exit |", "|---|---|---|");
  r.runs.baseline.forEach((b, i) =>
    out.push(`| ${b.step} | ${b.exitCode ?? "-"} | ${r.runs.candidate[i]?.exitCode ?? "-"} |`),
  );
  if (r.coverage) {
    out.push("", "## Paragraph coverage", "");
    for (const [side, cov] of Object.entries(r.coverage))
      out.push(
        "- " +
          side +
          ": " +
          cov.hit +
          "/" +
          cov.total +
          " visited. Missed: " +
          (cov.missed.join(", ") || "none"),
      );
  }
  if (c && r.characterization) {
    out.push("", "## Characterization", "");
    out.push(
      `**${c.total}** compared · ${c.unchanged} unchanged · ${c.expected} expected · **${c.unexpected} unexpected** · **${c.missingExpected} missing-expected**`,
      "",
    );
    out.push(
      "| Dataset | Compared | Unchanged | Expected | Unexpected | Missing-expected |",
      "|---|---|---|---|---|---|",
    );
    for (const d of r.characterization.datasets) {
      const k = d.counts;
      out.push(
        `| ${d.dataset} | ${k.total} | ${k.unchanged} | ${k.expected} | ${k.unexpected} | ${k.missingExpected} |`,
      );
    }
    for (const d of r.characterization.datasets) {
      const notable = d.records.filter((x) => x.classification !== "unchanged");
      if (d.report && d.report.changed) {
        out.push("", `### ${d.dataset} (report, ${d.report.classification})`, "");
        out.push(
          fence(
            "diff",
            d.report.ops
              .filter((o) => o.kind !== "same")
              .map((o) => `${o.kind === "del" ? "-" : "+"}${o.text}`)
              .join("\n"),
          ),
        );
      }
      if (notable.length === 0) continue;
      out.push(
        "",
        `### ${d.dataset}`,
        "",
        "| Key | Classification | Field changes |",
        "|---|---|---|",
      );
      for (const x of notable) {
        const changes =
          x.diffs.map((f) => `${f.field}: ${f.before} → ${f.after}`).join("<br>") ||
          (x.classification === "missing-expected"
            ? "no change (a change was expected)"
            : x.status);
        out.push(`| ${x.key} | ${x.classification} | ${changes} |`);
      }
    }
  }
  out.push(
    "",
    "---",
    "_Generated by CobaltAssist from a real compile and run. Nothing in this report is hand-written._",
    "",
  );
  return out.join("\n");
}

export function writeEvidence(
  home: string,
  r: ValidationResult,
): { markdown: string; json: string } {
  const dir = join(home, "evidence");
  mkdirSync(dir, { recursive: true });
  const markdown = join(dir, `${r.runId}.md`);
  const json = join(dir, `${r.runId}.json`);
  writeFileSync(markdown, renderEvidenceMarkdown(r));
  writeFileSync(json, JSON.stringify(r, null, 2));
  return { markdown, json };
}
