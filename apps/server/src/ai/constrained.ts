import { z } from "zod";
import { splitLines } from "@cobalt/core";
import { digest, requireValid } from "./sessions.js";
import { outputCatalogue } from "./tasks/change.js";
import { checked } from "./criteria.js";
import type { Services } from "../services.js";
export type Range = { file: string; start: number; end: number };
export function targets(files: Record<string, string>, ranges: Range[], revision: string) {
  return ranges.map(({ file, start, end }, i) => {
    requireValid(Object.hasOwn(files, file), "Unknown target");
    const lines = splitLines(files[file]!);
    requireValid(
      start >= 1 && start <= end && end <= lines.length && end - start < 200,
      "Invalid target range",
    );
    requireValid(
      !ranges.slice(0, i).some((r) => r.file === file && r.start <= end && start <= r.end),
      "Overlapping targets",
    );
    const originalText = lines.slice(start - 1, end).join("\n");
    return {
      targetId: "T" + (i + 1),
      file,
      startLine: start,
      endLine: end,
      originalText,
      sourceHash: digest([revision, file, start, end, originalText]),
    };
  });
}
export type Target = ReturnType<typeof targets>[number];
export const targetZ = (ts: Target[]) =>
  z.strictObject({
    scopeExpansionRequired: z.boolean(),
    reason: z.string(),
    edits: z.array(
      z.strictObject({ targetId: z.enum(ts.map((t) => t.targetId)), replacement: z.string() }),
    ),
  });
export function resolveTargets(
  ts: Target[],
  value: unknown,
  files: Record<string, string>,
  revision: string,
) {
  const out = targetZ(ts).parse(value);
  requireValid(
    !out.scopeExpansionRequired &&
      out.edits.length &&
      new Set(out.edits.map((e) => e.targetId)).size === out.edits.length,
    "Empty, duplicate or expanded targets",
  );
  const edits = out.edits.map((e) => {
    const t = ts.find((x) => x.targetId === e.targetId)!;
    const { file, startLine, endLine, originalText } = t;
    const current = targets(files, [{ file, start: startLine, end: endLine }], revision)[0]!;
    requireValid(
      t.sourceHash === current.sourceHash && originalText === current.originalText,
      "Stale target",
    );
    return {
      file,
      startLine,
      endLine,
      originalText,
      replacement: e.replacement,
      explanation: out.reason,
    };
  });
  return { edits, summary: out.reason, assumptions: [], warnings: [] };
}
export function fields(s: Services) {
  return outputCatalogue(s)
    .flatMap((d) =>
      d.report
        ? [{ dataset: d.name, field: "*", type: "report" }]
        : d.fields.map((f) => ({ dataset: d.name, field: f.name, type: f.pic })),
    )
    .map((f, i) => ({ ...f, id: "F" + (i + 1) }));
}
type Fields = ReturnType<typeof fields>;
// Evidence only. Never change an approved field list based on lexical matches.
export function assignmentEvidence(files: Record<string, string>, fs: Fields, scope: string[]) {
  const byName = new Map(
    fs.filter((f) => f.field !== "*").map((f) => [f.field.toUpperCase(), f.id]),
  );
  const result: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (!/\.(cob|cbl)$/i.test(file)) continue;
    const lines = splitLines(text);
    for (const [i, raw] of lines.entries()) {
      if (/^.{6}[*\/]/.test(raw)) continue;
      let line = raw.trim().toUpperCase().replace(/\s+/g, " ");
      if (!/^(MOVE|COMPUTE) /.test(line)) continue;
      if (line.endsWith("=")) line += " " + (lines[i + 1] ?? "").trim().toUpperCase();
      const target = /^(?:MOVE [\w-]+ TO |COMPUTE )([\w-]+)/.exec(line)?.[1];
      if (!target) continue;
      const id = byName.get(target);
      if (!id && !(scope.includes(file) && line.startsWith("COMPUTE "))) continue;
      if (!/^[A-Z0-9 .()+*/=-]+$/.test(line)) continue;
      result.push((id ?? "internal") + " " + line.slice(0, 135));
      if (result.length >= 28) return result;
    }
  }
  return result;
}
export function policyZ(fs: Fields) {
  const field = z.enum(fs.filter((f) => f.type !== "report").map((f) => f.id));
  return z.strictObject({
    clarification: z.string(),
    description: z.string(),
    baselineMeasure: field,
    threshold: z.string(),
    comparison: z.enum([">", ">=", "<", "<=", "=", "!="]),
    affected: z.array(z.enum(fs.map((f) => f.id))),
    output: field,
    operation: z.enum([
      "marginal",
      "percentage",
      "equals",
      "greater",
      "less",
      "unchanged",
      "cross_equal",
      "conditional_delta",
    ]),
    oldRate: z.string(),
    newRate: z.string(),
    amount: z.string(),
    examples: z.array(z.string()),
  });
}
export function compilePolicy(s: Services, fs: Fields, raw: unknown) {
  const p = policyZ(fs).parse(raw);
  const get = (id: string) => fs.find((f) => f.id === id)!;
  const measure = get(p.baselineMeasure),
    output = get(p.output);
  const decimal = (v: string) => {
    requireValid(/^-?\d+(\.\d+)?$/.test(v), "Expected decimal literal");
    return v;
  };
  const scope = [
    {
      dataset: measure.dataset,
      field: measure.field,
      op: p.comparison,
      value: decimal(p.threshold),
    },
  ];
  const grouped = new Map<string, Set<string>>();
  for (const id of p.affected) {
    const f = get(id);
    if (!grouped.has(f.dataset)) grouped.set(f.dataset, new Set());
    grouped.get(f.dataset)!.add(f.field);
  }
  const expectChange = [...grouped].map(([dataset, set]) => ({ dataset, fields: [...set] }));
  const before = "before:" + measure.dataset + ":" + measure.field;
  const op = p.operation;
  if (op === "marginal")
    requireValid(p.comparison === ">" || p.comparison === ">=", "Unsupported marginal direction");
  const expression =
    op === "marginal"
      ? [before, p.threshold, "-", "0", "max", decimal(p.newRate), decimal(p.oldRate), "-", "*"]
      : op === "percentage"
        ? [before, decimal(p.newRate), "*"]
        : op === "unchanged"
          ? []
          : op === "cross_equal"
            ? ["after:" + measure.dataset + ":" + measure.field]
            : [decimal(p.amount)];
  const rule = {
    id: "R1",
    description: p.description,
    dataset: output.dataset,
    field: output.field,
    expression,
    mode:
      op === "cross_equal"
        ? "relationship"
        : op === "unchanged"
          ? "unchanged"
          : ["marginal", "percentage", "conditional_delta"].includes(op)
            ? "difference"
            : "value",
    op: op === "greater" ? ">" : op === "less" ? "<" : "=",
    when: op === "marginal" ? [] : scope,
    scale: 2,
    tolerance: "0",
  };
  return checked(s, {
    intent: ["unchanged", "cross_equal"].includes(op)
      ? { kind: "preserve_behavior", description: p.description }
      : { kind: "business_rule_change", description: p.description, scope, expectChange },
    rules: [rule],
    examples: p.examples,
    assumptions: ["Shared keys and two decimal places. Review baseline measure and rate units."],
  });
}
export const policyPrompt =
  "Return one testable policy. If ambiguous put a specific question in clarification, otherwise empty string. Use field IDs only. baselineMeasure selects records by comparison against threshold. For a fixed or flat addition after a threshold choose conditional_delta with amount equal to the signed increment, never marginal. Do not put example totals in rate fields. Only for per-unit excess rates choose operation marginal, oldRate from the highest applicable existing source band and newRate from the instruction, both decimal fractions. Use plain decimal strings without separators. output is the single field to verify numerically. affected includes ALL changed output field IDs including derived fields in other datasets and report IDs. Distinguish the baseline measure from changed amounts. Never include unchanged measures. Examine each potentialOutputs ID and its source path. Follow indirect CALL results through MOVE and COMPUTE to periodic outputs. Include changed derived fields even if not checked numerically. Exclude unaffected conditional branches. Read assignmentEvidence. Follow every computed result through CALL output groups and MOVEs. Include indirect changes even if periodicity differs. Trace deductions to net payments and aggregates, including monthly, annual and report outputs where relevant. For above use strict greater than. Give examples of incremental change only. Use empty string for unused amounts.";
export const targetPrompt =
  "Return only replacement code per target ID, complete fixed-format lines without line numbers. Preserve existing indentation and case. Keep all unchanged tokens of the selected lines including initial keywords. Do not add terminators, enclosing statements or comments. Use only approved targets. For repair replace only faulty targets against original coordinates. Each replacement must contain the COMPLETE previous replacement including inserted lines, changing only the faulty tokens. For numerical failures compare expected and actual deltas with the candidate constants. Omitted prior targets will be kept as-is. Do not change tests or criteria. If more scope is essential set scopeExpansionRequired true with reason and empty edits. Otherwise false. Use a concise reason.";
