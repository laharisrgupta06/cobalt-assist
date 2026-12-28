import { z } from "zod";
import { splitLines } from "@cobalt/core";
import { digest, requireValid } from "./sessions.js";
import { inputCatalogue, outputCatalogue } from "./tasks/change.js";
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
/** Texts that the source compares with, or moves to, each text field: the codes that a rule can use. A field
 * that is filled from another one can hold the codes of that one too. */
export function literals(files: Record<string, string>, fs: Fields): Record<string, string[]> {
  const known = new Set(fs.filter((f) => !isNumber(f.type)).map((f) => f.field.toUpperCase()));
  const found = new Map<string, Set<string>>();
  const moves: [from: string, to: string][] = [];
  const add = (field: string | undefined, value: string | undefined) => {
    if (!field || !value) return;
    found.set(field, (found.get(field) ?? new Set()).add(value));
  };
  for (const [file, source] of Object.entries(files)) {
    if (!/\.(cob|cbl)$/i.test(file)) continue;
    let subject: string | undefined;
    for (const raw of splitLines(source)) {
      if (/^.{6}[*\/]/.test(raw)) continue;
      const line = raw.slice(6, 72);
      subject = /\bEVALUATE +([\w-]+)/i.exec(line)?.[1]?.toUpperCase() ?? subject;
      add(subject, /\bWHEN +"([^"]+)"/i.exec(line)?.[1]);
      if (/\bEND-EVALUATE\b/i.test(line)) subject = undefined;
      for (const m of line.matchAll(/([\w-]+) *= *"([^"]+)"/g)) add(m[1]!.toUpperCase(), m[2]);
      for (const m of line.matchAll(/\bMOVE +"([^"]+)" +TO +([\w-]+)/gi))
        add(m[2]!.toUpperCase(), m[1]);
      for (const m of line.matchAll(/\bMOVE +([A-Z][\w-]*) +TO +([\w-]+)/gi))
        moves.push([m[1]!.toUpperCase(), m[2]!.toUpperCase()]);
    }
  }
  // Codes only ever get added, so this ends, also when fields are moved in a circle.
  for (let before = -1, now = 0; now !== before;) {
    before = now;
    for (const [from, to] of moves) for (const v of found.get(from) ?? []) add(to, v);
    now = [...found.values()].reduce((n, v) => n + v.size, 0);
  }
  return Object.fromEntries(
    [...found].filter(([k]) => known.has(k)).map(([k, v]) => [k, [...v].slice(0, 8)]),
  );
}
/**
 * A condition on a code that its field never holds selects no record. When the source uses that code for exactly
 * one other field, that field was meant, and `notes` says so for the review. Otherwise the draft is refused.
 */
export function placeCodes(
  conditions: PolicyForm["conditions"],
  fs: Fields,
  codes: Record<string, string[]>,
) {
  const notes: string[] = [];
  const placed = conditions.map((c) => {
    const field = fs.find((f) => f.id === c.field)?.field ?? "";
    const own = codes[field.toUpperCase()];
    const value = unquoted(c.value);
    if (c.comparison !== "=" || !own || own.length >= 8 || own.includes(value)) return c;
    const owners = fs.filter((f) => codes[f.field.toUpperCase()]?.includes(value));
    if (!owners.length) return c;
    const names = owners.map((f) => f.field).join(" and ");
    requireValid(
      owners.length === 1,
      `"${value}" is a code of ${names}, not of ${field}, which holds ${own.join(", ")}`,
    );
    notes.push(
      `The AI looked for "${value}" in ${field}. Only ${names} holds it, so the rule uses that.`,
    );
    return { ...c, field: owners[0]!.id };
  });
  return { conditions: placed, notes };
}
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
const OPERATIONS = [
  "equals",
  "same_as",
  "greater",
  "less",
  "conditional_delta",
  "marginal",
  "percentage",
  "unchanged",
  "cross_equal",
] as const;
/** Input fields that a rule may read, with their own IDs. */
export function inputFields(s: Services): Fields {
  return inputCatalogue(s)
    .flatMap((d) => d.fields.map((f) => ({ dataset: d.name, field: f.name, type: f.pic })))
    .map((f, i) => ({ ...f, id: "I" + (i + 1) }));
}
/** The form a model fills in for a business rule. Fields are IDs, so it cannot invent one. */
export function policyZ(fs: Fields, inputs: Fields = []) {
  const outputs = fs.filter((f) => f.type !== "report").map((f) => f.id);
  const originals = [...outputs, ...inputs.map((f) => f.id)];
  return z.strictObject({
    clarification: z.string(),
    description: z.string(),
    conditions: z
      .array(
        z.strictObject({
          field: z.enum(originals),
          comparison: z.enum([">", ">=", "<", "<=", "=", "!="]),
          value: z.string(),
        }),
      )
      .max(4),
    affected: z.array(z.enum(fs.map((f) => f.id))),
    checks: z
      .array(
        z.strictObject({
          output: z.enum(outputs),
          operation: z.enum(OPERATIONS),
          value: z.string(),
          measure: z.enum(["", ...originals]),
          oldRate: z.string(),
          newRate: z.string(),
        }),
      )
      .max(8),
    examples: z.array(z.string()),
  });
}
export type PolicyForm = z.infer<ReturnType<typeof policyZ>>;
const unquoted = (v: string) => v.trim().replace(/^(["'])(.*)\1$/, "$2");
/** Display formats such as Z,ZZ9.99 hold text, not a number that can be calculated with. */
const isNumber = (type: string) => /\bnumeric\b(?!-)/.test(type);
/** A condition that every record meets, for a rule without conditions. */
function everyRecord(s: Services) {
  const d = outputCatalogue(s).find(
    (x) => !x.report && x.key && x.fields.some((f) => f.name === x.key),
  );
  requireValid(d?.key, "Add at least one condition");
  const numeric = isNumber(d.fields.find((f) => f.name === d.key)!.pic);
  return { dataset: d.name, field: d.key, op: ">=" as const, value: numeric ? "0" : "" };
}
export function compilePolicy(s: Services, fs: Fields, raw: unknown) {
  const inputs = inputFields(s);
  const p = policyZ(fs, inputs).parse(raw);
  const all = [...fs, ...inputs];
  const get = (id: string) => {
    const f = all.find((x) => x.id === id);
    requireValid(f, "Choose a measure for this check");
    return f;
  };
  const decimal = (v: string) => {
    requireValid(/^-?\d+(\.\d+)?$/.test(v.trim()), "Expected decimal literal, not '" + v + "'");
    return v.trim();
  };
  const text = (v: string) => {
    const plain = unquoted(v);
    requireValid(plain, "Expected a text value");
    return plain;
  };
  const conditions = p.conditions.map((c) => {
    const { dataset, field, type } = get(c.field);
    const value = isNumber(type) ? decimal(c.value) : text(c.value);
    return { dataset, field, op: c.comparison, value };
  });
  requireValid(p.checks.length, "Add at least one check");
  // Checks hold for every selected record, so an output with two exact results can never pass.
  const exact = new Map<string, string>();
  for (const { output, ...c } of p.checks) {
    if (["greater", "less", "cross_equal"].includes(c.operation)) continue;
    const wanted = JSON.stringify(c);
    requireValid(
      (exact.get(output) ?? wanted) === wanted,
      get(output).field +
        " has two different results. Every check applies to every record that meets the conditions, so describe only the records that must change and leave out those that stay as they are",
    );
    exact.set(output, wanted);
  }
  const rules = p.checks.map((c, i) => {
    const output = get(c.output),
      op = c.operation,
      numeric = isNumber(output.type);
    const ref = (side: "before" | "after") => {
      const m = get(c.measure);
      requireValid(
        op === "same_as" ? isNumber(m.type) === numeric : isNumber(m.type),
        m.field + " and " + output.field + " are not the same kind of value",
      );
      requireValid(side === "before" || fs.includes(m), "Compare with an output field");
      return side + ":" + m.dataset + ":" + m.field;
    };
    requireValid(
      numeric || ["equals", "same_as", "unchanged"].includes(op),
      output.field + " holds text: use equals, same_as or unchanged",
    );
    const expression = () => {
      switch (op) {
        case "unchanged":
          return [];
        case "same_as":
          return [ref("before")];
        case "cross_equal":
          return [ref("after")];
        case "percentage":
          return [ref("before"), decimal(c.newRate), "*"];
        case "marginal": {
          const part = [ref("before"), decimal(c.value), "-", "0", "max"];
          return [...part, decimal(c.newRate), decimal(c.oldRate), "-", "*"];
        }
        default:
          return [numeric ? decimal(c.value) : text(c.value)];
      }
    };
    const mode =
      op === "cross_equal"
        ? "relationship"
        : op === "unchanged"
          ? "unchanged"
          : ["marginal", "percentage", "conditional_delta"].includes(op)
            ? "difference"
            : numeric
              ? "value"
              : "text";
    return {
      id: "R" + (i + 1),
      description: p.checks.length > 1 ? output.field + ": " + p.description : p.description,
      dataset: output.dataset,
      field: output.field,
      expression: expression(),
      mode,
      op: op === "greater" ? ">" : op === "less" ? "<" : "=",
      // A marginal amount is already zero at and below its threshold, so it holds for every record.
      when: op === "marginal" ? [] : conditions,
      scale: 2,
      tolerance: "0",
    };
  });
  const changes = p.checks.filter((c) => !["unchanged", "cross_equal"].includes(c.operation));
  // A check that sets a new value makes no sense for an output that may not change.
  const grouped = new Map<string, Set<string>>();
  for (const id of [...p.affected, ...changes.map((c) => c.output)]) {
    const f = get(id);
    grouped.set(f.dataset, (grouped.get(f.dataset) ?? new Set()).add(f.field));
  }
  return checked(s, {
    intent: changes.length
      ? {
          kind: "business_rule_change",
          description: p.description,
          scope: conditions.length ? conditions : [everyRecord(s)],
          expectChange: [...grouped].map(([dataset, set]) => ({ dataset, fields: [...set] })),
        }
      : { kind: "preserve_behavior", description: p.description },
    rules,
    // Examples only help the reader, so a draft without them is still a rule. The card does the same.
    examples: p.examples.length ? p.examples : [p.description],
    assumptions: ["Shared keys and two decimal places. Review the conditions and rate units."],
  });
}
export const policyPrompt = [
  "Return one testable business rule. Use field IDs only. If the rule is ambiguous put one specific question in clarification, otherwise an empty string.",
  "clarification is only for what the developer must decide about the business. Never ask how to fill in this form. A calculation such as the opening balance minus the amount needs no expression: its result is already an F ID.",
  "conditions (0 to 4) select the records that must change; ALL of them must hold. They read ORIGINAL values. An I ID is what was read BEFORE the operation, such as the opening balance. An F ID is the RESULT the current programs write for it, such as the balance left after the operation. Include every restriction in the instruction, such as the kind of account or transaction and the status that the record has today. A limit on what an operation leaves behind, such as a remaining balance, is a condition on the F ID that holds that result, compared with the limit itself. Never test the I ID for it. Records that are refused today keep their results, so also require the F ID status of an accepted one. A condition value is one literal, never a calculation. Use strict < or > when the boundary value itself is allowed. Leave conditions empty only when every record must change.",
  "Every check applies to EVERY record that meets the conditions, so describe one case only: the records whose result changes. Give each output one check. Records that stay as they are, such as those the instruction still allows, need no check: the conditions leave them out. When an operation is newly refused, use the text and the balance that the program already gives a refused one, and do not ask about it.",
  "checks (1 to 8) state what each changed output must become. value is a literal number or text, never a field ID or a formula. equals: output is value, a number or an exact text. same_as: output equals the original value of measure, for example the opening balance when an operation is refused. greater, less: compared with value. conditional_delta: output changes by value, a signed fixed amount; use it for a fixed or flat addition after a threshold, never marginal. percentage: output changes by newRate times measure. marginal: only for per-unit excess rates; value is the threshold, measure the amount it applies to, oldRate the highest applicable existing source band and newRate the instructed rate, both decimal fractions. unchanged: output stays. cross_equal: output equals the new value of measure. Add a check for every changed output whose correct value follows from the instruction.",
  'Worked example, for a warehouse with inputs I1 STOCK-ON-HAND, I2 QTY and results F1 LINE-STATE, F2 STOCK-LEFT: "Refuse an issue that would leave fewer than 20 items" gives conditions F1 = "DONE" and F2 < 20, and checks F1 equals "HELD" and F2 same_as I1. The limit is on F2, the stock left, not on I1, the stock before.',
  "Use plain decimal strings without separators and an empty string for unused values. Do not put example totals in rate fields.",
  "affected includes ALL changed output field IDs including derived fields in other datasets and report IDs. Distinguish measures from changed amounts. Never include unchanged measures. Examine each potentialOutputs ID and its source path. Follow indirect CALL results through MOVE and COMPUTE to periodic outputs. Include changed derived fields even if not checked. Exclude unaffected conditional branches. Read assignmentEvidence. Follow every computed result through CALL output groups and MOVEs. Trace deductions to net payments and aggregates, including monthly, annual and report outputs where relevant.",
  "literals lists the texts that the source compares with or moves to a field; use them exactly. For a text field that is not listed, take its codes from SOURCE, also when they reach it through another field. Give examples of incremental change only.",
].join(" ");
export const targetPrompt =
  "Return only replacement code per target ID, complete fixed-format lines without line numbers. Preserve existing indentation and case. Keep all unchanged tokens of the selected lines including initial keywords. Do not add terminators, enclosing statements or comments. Use only approved targets. For repair replace only faulty targets against original coordinates. Each replacement must contain the COMPLETE previous replacement including inserted lines, changing only the faulty tokens. For numerical failures compare expected and actual deltas with the candidate constants. Omitted prior targets will be kept as-is. Do not change tests or criteria. If more scope is essential set scopeExpansionRequired true with reason and empty edits. Otherwise false. Use a concise reason.";
