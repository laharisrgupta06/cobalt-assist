/** The form that a model fills in for a business rule, on the banking sample. */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { auditSchema } from "../src/ai/diagnostics.js";
import { schema } from "../src/ai/assistant.js";
import {
  compilePolicy,
  fields,
  inputFields,
  literals,
  placeCodes,
  policyZ,
  type PolicyForm,
} from "../src/ai/constrained.js";
import { inputsOf } from "../src/ai/criteria.js";
import { REPO_ROOT } from "../src/config.js";
import { createServices } from "../src/index.js";
import { FakeProvider } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const s = createServices(
  { ...testEnv().cfg, DEMO_REPO: join(REPO_ROOT, "examples/banking-system") },
  { workspaceId: "banking", provider: new FakeProvider([]) },
);
const outputs = fields(s),
  inputs = inputFields(s);
const id = (field: string) => [...outputs, ...inputs].find((f) => f.field === field)!.id;
const check = (c: Partial<PolicyForm["checks"][number]>): PolicyForm["checks"][number] => ({
  output: id("OUT-STATUS"),
  operation: "equals",
  value: "",
  measure: "",
  oldRate: "",
  newRate: "",
  ...c,
});
const minimum: PolicyForm = {
  clarification: "",
  description: "Reject savings withdrawals that leave less than 1000.00",
  conditions: [
    { field: id("OUT-KIND"), comparison: "=", value: '"S"' },
    { field: id("TX-KIND"), comparison: "=", value: "W" },
    { field: id("OUT-STATUS"), comparison: "=", value: "ACCEPT" },
    { field: id("OUT-BAL"), comparison: "<", value: "1000.00" },
  ],
  affected: [id("OUT-STATUS")],
  checks: [
    check({ value: "REJECT" }),
    check({ output: id("OUT-BAL"), operation: "same_as", measure: id("ACCT-BAL") }),
  ],
  examples: ["A savings withdrawal that leaves 999.00 is rejected"],
};

describe("a rule with several conditions and checks", () => {
  it("holds text, numbers and input fields", () => {
    const c = compilePolicy(s, outputs, minimum);
    const when = [
      { dataset: "STATEMENTS", field: "OUT-KIND", op: "=", value: "S" },
      { dataset: "TRANSACTIONS", field: "TX-KIND", op: "=", value: "W" },
      { dataset: "STATEMENTS", field: "OUT-STATUS", op: "=", value: "ACCEPT" },
      { dataset: "STATEMENTS", field: "OUT-BAL", op: "<", value: "1000.00" },
    ];
    expect(c.intent).toMatchObject({
      kind: "business_rule_change",
      scope: when,
      // The balance has a check of its own, so it may change although the form left it out.
      expectChange: [{ dataset: "STATEMENTS", fields: ["OUT-STATUS", "OUT-BAL"] }],
    });
    expect(c.rules).toMatchObject([
      { id: "R1", field: "OUT-STATUS", mode: "text", expression: ["REJECT"], when },
      { id: "R2", field: "OUT-BAL", mode: "value", expression: ["before:ACCOUNTS:ACCT-BAL"], when },
    ]);
    expect(inputsOf(c).sort()).toEqual(["ACCOUNTS", "STATEMENTS", "TRANSACTIONS"]);
  });
  it("refuses two results for one output, as an AI draft with both cases had", () => {
    const accepted = check({ value: "ACCEPT" });
    expect(() =>
      compilePolicy(s, outputs, { ...minimum, checks: [accepted, ...minimum.checks] }),
    ).toThrow(/OUT-STATUS has two different results/);
    // The same check twice is only a repetition.
    const twice = { ...minimum, checks: [minimum.checks[0]!, ...minimum.checks] };
    expect(() => compilePolicy(s, outputs, twice)).not.toThrow();
  });
  it("does not need examples, which only help the reader", () => {
    const c = compilePolicy(s, outputs, { ...minimum, examples: [] });
    expect(c.examples).toEqual([minimum.description]);
  });
  it("means every record when it has no condition", () => {
    const c = compilePolicy(s, outputs, { ...minimum, conditions: [] });
    expect(c.intent).toMatchObject({
      scope: [{ dataset: "STATEMENTS", field: "OUT-ID", op: ">=", value: "" }],
    });
    expect(c.rules.map((r) => r.when)).toEqual([[], []]);
  });
  it.each<[string, Partial<PolicyForm>, RegExp]>([
    ["no check", { checks: [] }, /at least one check/],
    ["a fifth condition", { conditions: Array(5).fill(minimum.conditions[0]) }, /too_big|Too big/],
    [
      "words as a number",
      { conditions: [{ field: id("OUT-BAL"), comparison: "<", value: "Rs 1,000" }] },
      /decimal literal, not 'Rs 1,000'/,
    ],
    [
      "arithmetic on text",
      { checks: [check({ operation: "conditional_delta", value: "1" })] },
      /OUT-STATUS holds text/,
    ],
    [
      "a number that must equal a text",
      { checks: [check({ output: id("OUT-BAL"), operation: "same_as", measure: id("TX-KIND") })] },
      /not the same kind/,
    ],
    [
      "the new value of an input",
      {
        checks: [
          check({ output: id("OUT-BAL"), operation: "cross_equal", measure: id("ACCT-BAL") }),
        ],
      },
      /Compare with an output field/,
    ],
    ["a missing measure", { checks: [check({ operation: "same_as" })] }, /Choose a measure/],
  ])("refuses %s", (_, change, message) => {
    expect(() => compilePolicy(s, outputs, { ...minimum, ...change })).toThrow(message);
  });
});

it("offers a wire schema that strict providers accept", () =>
  auditSchema(schema("policy", policyZ(outputs, inputs)).schema));

it("finds the codes that the source uses for a text field", () => {
  const found = literals(s.repo.analysis.files, [...outputs, ...inputs]);
  expect(found["ACCT-KIND"]).toEqual(["S", "C"]);
  expect(found["TX-KIND"]).toEqual(["W", "D", "I", "N"]);
  // Reached through another field.
  expect(found["OUT-KIND"]).toEqual(["S", "C"]);
  expect(found["OUT-STATUS"]?.sort()).toEqual(["ACCEPT", "REJECT"]);
});
it("moves a code to the only field that holds it (seen live)", () => {
  const all = [...outputs, ...inputs];
  const codes = literals(s.repo.analysis.files, all);
  const place = (field: string, value: string, known = codes) =>
    placeCodes([{ field: id(field), comparison: "=", value }], all, known);
  expect(place("OUT-KIND", "W").conditions[0]!.field).toBe(id("TX-KIND"));
  expect(place("OUT-KIND", '"W"').notes[0]).toContain("Only TX-KIND holds it");
  expect(place("OUT-KIND", "S")).toMatchObject({
    conditions: [{ field: id("OUT-KIND") }],
    notes: [],
  });
  // The list comes from reading the source, so a text that is nowhere in it is left to the developer.
  expect(place("OUT-KIND", "X").conditions[0]!.field).toBe(id("OUT-KIND"));
  // With two possible fields the server does not guess.
  expect(() => place("OUT-KIND", "W", { ...codes, "TX-ID": ["W"] })).toThrow(/not of OUT-KIND/);
});
