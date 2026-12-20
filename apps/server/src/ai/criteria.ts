import { z } from "zod";
import {
  ruleZ,
  checkRule,
  evaluateRules,
  type Fields,
  type IntentSpec,
  type AssertionResult,
} from "@cobalt/core";
import { intentZ, checkIntent, outputCatalogue } from "./tasks/change.js";
import type { Services } from "../services.js";
import type { ValidationResult } from "../characterize/harness.js";
import { requireValid } from "./sessions.js";

const description = z.string().trim().min(1);
export const intentV1 = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("preserve_behavior"), description }),
  z.strictObject({ kind: z.literal("structural_refactor"), description }),
  z.strictObject({ kind: z.literal("code_generation"), description }),
  intentZ.extend({ kind: z.literal("business_rule_change") }).strict(),
  intentZ
    .extend({ kind: z.literal("bug_fix"), erroneous: description, corrected: description })
    .strict(),
]);
export const criteriaZ = z.strictObject({
  intent: intentV1,
  rules: z.array(ruleZ).max(24),
  assumptions: z.array(z.string()),
  examples: z.array(z.string()),
});
export type Criteria = z.infer<typeof criteriaZ>;
export function fieldsFor(s: Services): Fields {
  return new Map(outputCatalogue(s).map((d) => [d.name, new Set(d.fields.map((f) => f.name))]));
}
export function checked(s: Services, value: unknown) {
  const c = criteriaZ.parse(value);
  if ("scope" in c.intent) {
    const issues = checkIntent(c.intent, s);
    requireValid(!issues.length, issues.join(", "));
    requireValid(
      c.intent.expectChange.length &&
        c.intent.expectChange.every((x) => x.fields.length) &&
        c.rules.length &&
        c.examples.length,
      "Review expected changes, rules and examples",
    );
    requireValid(
      c.rules.some(
        (r) =>
          (r.mode === "value" || r.mode === "difference") &&
          "expectChange" in c.intent &&
          c.intent.expectChange.some(
            (x) =>
              x.dataset === r.dataset && (x.fields.includes(r.field) || x.fields.includes("*")),
          ),
      ),
      "Provide an independent expectation",
    );
  }
  const fields = fieldsFor(s);
  requireValid(new Set(c.rules.map((r) => r.id)).size === c.rules.length, "Duplicate assertion ID");
  for (const rule of c.rules) checkRule(rule, fields);
  return c;
}
export function legacyIntent(c: Criteria): IntentSpec {
  const i = c.intent;
  return "scope" in i
    ? { description: i.description, scope: i.scope, expectChange: i.expectChange }
    : { description: i.description, scope: [], expectChange: [] };
}
export function assess(
  result: ValidationResult,
  criteria: Criteria,
  fields: Fields,
  uncovered: string[] = [],
) {
  const data = result.characterization;
  if (data && "scope" in criteria.intent) {
    for (const expected of criteria.intent.expectChange) {
      const ds = data.datasets.find((d) => d.dataset === expected.dataset);
      if (
        !ds ||
        (ds.kind === "records" && !ds.records.some((r) => r.inScope)) ||
        (ds.kind === "report" && !ds.report?.changed)
      )
        uncovered = [...uncovered, "Expected change not exercised for " + expected.dataset];
    }
  }
  const assertions: AssertionResult[] = evaluateRules(criteria.rules, data?.datasets ?? [], fields);
  const compiled = [result.compile.baseline, result.compile.candidate].every(
    (x) => x.length && x.every((y) => y.ok),
  );
  const executed = [result.runs.baseline, result.runs.candidate].every(
    (x) => x.length && x.every((y) => !y.skipped && y.exitCode === 0),
  );
  const regression =
    !data || !data.counts.total
      ? "inconclusive"
      : data.counts.unexpected || data.counts.missingExpected
        ? "failed"
        : "passed";
  const business = !assertions.length
    ? "not_requested"
    : assertions.some((a) => a.status === "failed")
      ? "failed"
      : assertions.every((a) => a.status === "passed")
        ? "passed"
        : "inconclusive";
  const coverage = [...uncovered];
  if (!result.coverage) coverage.push("No paragraph trace");
  if (result.coverage?.candidate.missed.length)
    coverage.push("Unvisited paragraphs: " + result.coverage.candidate.missed.join(", "));
  if (data && criteria.rules.length === 0) coverage.push("No independent business assertions");
  const verdict: ValidationResult["verdict"] =
    result.verdict !== "pass"
      ? result.verdict
      : compiled &&
          executed &&
          regression === "passed" &&
          !uncovered.length &&
          (business === "passed" || business === "not_requested")
        ? "pass"
        : "needs-review";
  return {
    result,
    assertions,
    compiled,
    executed,
    regression,
    business,
    coverage,
    verdict,
    verification: {
      compiler: compiled
        ? "verified"
        : result.verdict === "compile-failed"
          ? "failed"
          : "inconclusive",
      regression: regression === "passed" ? "verified" : regression,
      business: business === "passed" ? "verified" : business,
    },
  };
}
export type Assessment = ReturnType<typeof assess>;
