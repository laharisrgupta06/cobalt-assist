import { z } from "zod";
import type { DatasetResult } from "./classify.js";
import type { InputRecords } from "./compare.js";
import { evaluatePredicate } from "./predicate.js";
const name = z.string().min(1).max(120);
const op = z.enum(["=", "!=", ">", ">=", "<", "<="]);
export const predicateZ = z.strictObject({ dataset: name, field: name, op, value: name });
export const ruleZ = z.strictObject({
  id: name,
  description: z.string().min(1).max(500),
  dataset: name,
  field: name,
  /** "text" compares one text, or one original field, exactly. The other modes compare numbers. */
  mode: z.enum(["value", "text", "difference", "relationship", "unchanged"]),
  op,
  expression: z.array(name).max(64),
  when: z.array(predicateZ).max(8),
  tolerance: z.string().regex(/^\d{1,30}(\.\d{1,16})?$/),
  scale: z.number().int().min(0).max(16),
});
export type Rule = z.infer<typeof ruleZ>;
export type Fields = Map<string, Set<string>>;
/** Input files that a rule may read. They hold original values, so only `before:` can refer to them. */
export interface RuleInputs {
  fields: Fields;
  records: InputRecords;
}
type Status =
  | "passed"
  | "failed"
  | "unsupported"
  | "missing_input"
  | "missing_output"
  | "inconclusive"
  | "invalid_assertion";
export interface AssertionResult {
  source?: { file: string; line: number; revision: string };
  id: string;
  description: string;
  key: string;
  dataset: string;
  field: string;
  input: Record<string, string | null>;
  baseline: string | null;
  actual: string | null;
  expected: string | null;
  difference: string | null;
  status: Status;
  explanation: string;
}
type Ratio = [bigint, bigint];
class Problem extends Error {
  constructor(
    readonly status: Status,
    message: string,
  ) {
    super(message);
  }
}
function numberOf(v: string): Ratio {
  if (!/^-?\d{1,60}(\.\d{1,32})?$/.test(v))
    throw new Problem("unsupported", "Expected a decimal string");
  return [BigInt(v.replace(".", "")), 10n ** BigInt(v.split(".")[1]?.length ?? 0)];
}
function combine([a, b]: Ratio, [c, d]: Ratio, s: string): Ratio {
  switch (s) {
    case "+":
      return [a * d + b * c, b * d];
    case "-":
      return [a * d - b * c, b * d];
    case "*":
      return [a * c, b * d];
    case "/":
      if (!c) throw new Problem("inconclusive", "Division by zero");
      return c < 0n ? [-a * d, -b * c] : [a * d, b * c];
    case "min":
      return a * d < c * b ? [a, b] : [c, d];
    case "max":
      return a * d > c * b ? [a, b] : [c, d];
    default:
      throw new Problem("unsupported", "Unknown operation");
  }
}
// Round once, half away from zero. Intermediate arithmetic is exact.
function decimal([n, d]: Ratio, scale: number) {
  const a = n < 0n ? -n : n;
  const units = (2n * a * 10n ** BigInt(scale) + d) / (2n * d);
  const s = units.toString().padStart(scale + 1, "0");
  return (n < 0n && units ? "-" : "") + (scale ? s.slice(0, -scale) + "." + s.slice(-scale) : s);
}
const ref = /^(before|after):([^:]+):([^:]+)$/;
const ops = ["+", "-", "*", "/", "min", "max"];
export function checkRule(rule: Rule, fields: Fields, inputs: Fields = new Map()) {
  ruleZ.parse(rule);
  function field(ds: string, f: string, original = false) {
    if (!fields.get(ds)?.has(f) && !(original && inputs.get(ds)?.has(f)))
      throw new Problem("invalid_assertion", "Unknown field " + ds + "." + f);
  }
  field(rule.dataset, rule.field);
  for (const p of rule.when) field(p.dataset, p.field, true);
  if (rule.mode === "unchanged") {
    if (rule.expression.length || rule.op !== "=" || numberOf(rule.tolerance)[0] !== 0n)
      throw new Problem(
        "invalid_assertion",
        "Unchanged requires exact equality and an empty expression",
      );
    return;
  }
  if (rule.mode === "text") {
    const m = ref.exec(rule.expression[0] ?? "");
    if (
      rule.expression.length !== 1 ||
      !["=", "!="].includes(rule.op) ||
      numberOf(rule.tolerance)[0] !== 0n ||
      m?.[1] === "after"
    )
      throw new Problem(
        "invalid_assertion",
        "A text check compares with one text or one original field, using = or !=",
      );
    if (m) field(m[2]!, m[3]!, true);
    return;
  }
  let depth = 0;
  for (const t of rule.expression) {
    const m = ref.exec(t);
    if (m) {
      field(m[2]!, m[3]!, m[1] === "before");
      if (
        m[1] === "after" &&
        (rule.mode !== "relationship" || (m[2] === rule.dataset && m[3] === rule.field))
      )
        throw new Problem("invalid_assertion", "Candidate cannot set its own expectation");
      depth++;
    } else if (ops.includes(t)) {
      if (depth < 2) throw new Problem("invalid_assertion", "Missing operand");
      depth--;
    } else {
      numberOf(t);
      depth++;
    }
  }
  if (depth !== 1) throw new Problem("invalid_assertion", "Expected one result");
}
export function evaluateRules(
  rules: Rule[],
  datasets: DatasetResult[],
  fields: Fields,
  inputs: RuleInputs = { fields: new Map(), records: {} },
): AssertionResult[] {
  const index = new Map(
    datasets.map((ds) => [ds.dataset, new Map(ds.records.map((r) => [r.key, r]))]),
  );
  const results: AssertionResult[] = [];
  for (const rule of rules) {
    const rows = index.get(rule.dataset);
    const empty: AssertionResult = {
      id: rule.id,
      description: rule.description,
      dataset: rule.dataset,
      field: rule.field,
      key: "",
      input: {},
      baseline: null,
      actual: null,
      expected: null,
      difference: null,
      status: "inconclusive",
      explanation: "No matching records",
    };
    const recordError = (base: AssertionResult, e: unknown) =>
      results.push({
        ...base,
        status: e instanceof Problem ? e.status : "invalid_assertion",
        explanation: e instanceof Problem ? e.message : "Invalid rule",
      });
    try {
      checkRule(rule, fields, inputs.fields);
    } catch (e) {
      recordError(empty, e);
      continue;
    }
    const previous = results.length;
    for (const [key, row] of rows ?? []) {
      const baseline = row.before?.[rule.field] ?? null;
      const actual = row.after?.[rule.field] ?? null;
      const base = { ...empty, key, baseline, actual, input: { ...row.before } };
      function get(side: string, ds: string, f: string) {
        const r = index.get(ds)?.get(key);
        const v = index.has(ds)
          ? (side === "before" ? r?.before : r?.after)?.[f]
          : inputs.records[ds]?.[key]?.[f];
        if (v == null)
          throw new Problem(
            side === "before" ? "missing_input" : "missing_output",
            side + " " + ds + "." + f + " unavailable",
          );
        base.input[side + ":" + ds + ":" + f] = v;
        return v;
      }
      try {
        if (!rule.when.every((p) => evaluatePredicate(p, get("before", p.dataset, p.field))))
          continue;
        if (actual === null) throw new Problem("missing_output", "Candidate output missing");
        let pass = false;
        if (rule.mode === "unchanged") {
          base.expected = get("before", rule.dataset, rule.field);
          pass = base.expected === actual;
        } else if (rule.mode === "text") {
          const m = ref.exec(rule.expression[0]!);
          base.expected = m ? get("before", m[2]!, m[3]!) : rule.expression[0]!;
          // COBOL pads text with spaces, so spaces at the end mean nothing.
          pass = (base.expected.trimEnd() === actual.trimEnd()) === (rule.op === "=");
        } else {
          const stack: Ratio[] = [];
          for (const token of rule.expression) {
            const m = ref.exec(token);
            if (m) stack.push(numberOf(get(m[1]!, m[2]!, m[3]!)));
            else if (ops.includes(token)) {
              const right = stack.pop()!;
              stack.push(combine(stack.pop()!, right, token));
            } else stack.push(numberOf(token));
          }
          let expected = stack[0]!;
          if (rule.mode === "difference")
            expected = combine(numberOf(get("before", rule.dataset, rule.field)), expected, "+");
          base.expected = decimal(expected, rule.scale);
          const delta = combine(numberOf(actual), numberOf(base.expected), "-");
          base.difference = decimal(delta, Math.max(rule.scale, actual.split(".")[1]?.length ?? 0));
          const [n, d] = delta,
            [t, u] = numberOf(rule.tolerance);
          const cmp = n * u > t * d ? 1 : n * u < -t * d ? -1 : 0;
          pass = evaluatePredicate(
            { dataset: rule.dataset, field: rule.field, op: rule.op, value: "0" },
            String(cmp),
          );
        }
        results.push({
          ...base,
          status: pass ? "passed" : "failed",
          explanation:
            actual +
            " " +
            rule.op +
            " " +
            base.expected +
            (rule.mode === "text" ? "" : " (tolerance " + rule.tolerance + ")"),
        });
      } catch (e) {
        recordError(base, e);
      }
    }
    if (results.length === previous) results.push(empty);
  }
  return results;
}
