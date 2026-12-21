import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compareDecimal,
  applyFilePatch,
  parsePatch,
  evaluateRules,
  type Rule,
  type DatasetResult,
} from "@cobalt/core";
import { validate, type Services } from "@cobalt/server";
import { assess, fieldsFor, checked, type Criteria } from "../../apps/server/src/ai/criteria.js";
export const form = "src/FORM16.cbl",
  tax = "src/TAXCALC.cbl",
  table = "copybooks/TAXSLAB.cpy";
export const preserve: Criteria = {
  intent: { kind: "preserve_behavior", description: "Retain all outputs" },
  examples: [],
  rules: [],
  assumptions: [],
};
export const oracle: Rule = {
  id: "annual",
  description: "Extra annual tax before cess",
  dataset: "PAYSLIPS",
  field: "PAY-TAX-ANN",
  expression: ["before:PAYSLIPS:PAY-TAXABLE-ANN", "3000000", "-", "0", "max", "0.05", "*"],
  op: "=",
  scale: 2,
  tolerance: "0",
  mode: "difference",
  when: [],
};
export function scenario(s: Services) {
  const read = (f: string) =>
    readFileSync(join(s.cfg.DEMO_REPO, "scenarios/budget-2027", f), "utf8");
  const criteria = checked(s, {
    intent: { ...JSON.parse(read("intent.json")), kind: "business_rule_change" },
    rules: [oracle],
    examples: ["3100000 adds 5000"],
    assumptions: [],
  });
  const correct = Object.fromEntries(
    parsePatch(read("reference.patch")).map((p) => [
      p.path,
      applyFilePatch(s.repo.analysis.files[p.path]!, p),
    ]),
  );
  return {
    criteria,
    correct,
    wrong: { ...correct, [table]: correct[table]!.replace("VALUE .35.", "VALUE .36.") },
  };
}
export async function execute(s: Services, changes: Record<string, string>, c: Criteria) {
  const { legacyIntent } = await import("../../apps/server/src/ai/criteria.js");
  const result = await validate(
    {
      workspace: s.repo.workspace,
      changes,
      source: "manual",
      label: "Disposable evaluation",
      intent: legacyIntent(c),
    },
    s,
  );
  return assess(result, c, fieldsFor(s));
}
export function probes(s: Services, c: Criteria) {
  const cases = [
    ["unrelated", "700000", "0"],
    ["below", "2500000", "0"],
    ["at", "3000000", "0"],
    ["above", "3100000", "5000"],
    ["high", "4000000", "50000"],
  ];
  const data: DatasetResult = {
    dataset: oracle.dataset,
    kind: "records",
    counts: { expected: 0, total: 5, unexpected: 0, missingExpected: 0, unchanged: 0 },
    records: cases.map(([key, income, extra]) => ({
      key: key!,
      before: { "PAY-TAXABLE-ANN": income!, "PAY-TAX-ANN": "0" },
      after: { "PAY-TAX-ANN": extra! },
      status: "unchanged",
      diffs: [],
      classification: "unchanged",
      inScope: false,
      unexpectedFields: [],
    })),
  };
  const candidates = c.rules.filter(
    (r) =>
      r.dataset === oracle.dataset &&
      r.field === oracle.field &&
      ["difference", "value"].includes(r.mode),
  );
  const results = evaluateRules(candidates, [data], fieldsFor(s));
  return Object.fromEntries(
    cases.map(([key, , extra]) => [
      key!,
      results.some(
        (r) =>
          r.key === key &&
          r.status === "passed" &&
          r.expected !== null &&
          compareDecimal(r.expected, extra!) === 0,
      ),
    ]),
  );
}
