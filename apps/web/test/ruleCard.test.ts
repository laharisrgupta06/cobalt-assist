import { describe, expect, it } from "vitest";
import type { AiStatus, Criteria } from "../src/api/v1";
import {
  blankCard,
  cardOf,
  changing,
  criteriaOf,
  unchecked,
  type RuleCardState,
} from "../src/chat/ruleCard";
import { ruleText } from "../src/ide/ruleText";

type Dataset = AiStatus["catalogue"][number];
const dataset = (name: string, key: string, fields: Record<string, string>): Dataset => ({
  name,
  key,
  report: false,
  fields: Object.entries(fields).map(([f, pic]) => ({ name: f, pic })),
});
const sources = {
  catalogue: [
    dataset("STATEMENTS", "OUT-ID", {
      "OUT-ID": "PIC 9(4) numeric",
      "OUT-STATUS": "PIC X(6) alphanumeric",
      "OUT-BAL": "PIC 9(7)V99 numeric",
    }),
  ],
  inputs: [
    dataset("ACCOUNTS", "ACCT-ID", { "ACCT-BAL": "PIC 9(7)V99 numeric" }),
    dataset("TRANSACTIONS", "TX-ID", { "TX-KIND": "PIC X alphanumeric" }),
  ],
};
const when = [
  { dataset: "TRANSACTIONS", field: "TX-KIND", op: "=" as const, value: "W" },
  { dataset: "STATEMENTS", field: "OUT-BAL", op: "<" as const, value: "1000" },
];
const rule = (r: Partial<Criteria["rules"][number]>): Criteria["rules"][number] => ({
  id: "R1",
  description: "OUT-STATUS: Reject",
  dataset: "STATEMENTS",
  field: "OUT-STATUS",
  mode: "text",
  op: "=",
  expression: ["REJECT"],
  when,
  tolerance: "0",
  scale: 2,
  ...r,
});
const drafted: Criteria = {
  intent: {
    kind: "business_rule_change",
    description: "Reject",
    scope: when,
    expectChange: [{ dataset: "STATEMENTS", fields: ["OUT-STATUS", "OUT-BAL"] }],
  },
  rules: [
    rule({}),
    rule({
      id: "R2",
      description: "OUT-BAL: Reject",
      field: "OUT-BAL",
      mode: "value",
      expression: ["before:ACCOUNTS:ACCT-BAL"],
    }),
  ],
  examples: ["999.00 left is rejected"],
  assumptions: [],
};
const card = cardOf(drafted, sources);
const problem = (change: Partial<RuleCardState>) =>
  criteriaOf({ ...card, ...change }, sources, drafted).problem;

describe("the rule card", () => {
  it("shows a drafted rule, and confirms exactly that rule when nothing is corrected", () => {
    expect(card.conditions).toEqual([
      { field: "TRANSACTIONS.TX-KIND", op: "=", value: "W" },
      { field: "STATEMENTS.OUT-BAL", op: "<", value: "1000" },
    ]);
    expect(card.checks).toMatchObject([
      { field: "STATEMENTS.OUT-STATUS", kind: "value", value: "REJECT" },
      { field: "STATEMENTS.OUT-BAL", kind: "original", from: "ACCOUNTS.ACCT-BAL" },
    ]);
    expect(criteriaOf(card, sources, drafted).criteria).toEqual(drafted);
  });
  it("applies a corrected condition to the records and to every check", () => {
    const conditions = [card.conditions[0]!, { ...card.conditions[1]!, value: "1,500.00" }];
    const { criteria } = criteriaOf({ ...card, conditions }, sources, drafted);
    const expected = [when[0], { ...when[1], value: "1500.00" }];
    expect(criteria!.intent).toMatchObject({ scope: expected });
    expect(criteria!.rules.map((r) => r.when)).toEqual([expected, expected]);
  });
  it("means every record without conditions, and reads that back as none", () => {
    const { criteria } = criteriaOf({ ...card, conditions: [] }, sources, drafted);
    expect(criteria!.intent).toMatchObject({
      scope: [{ dataset: "STATEMENTS", field: "OUT-ID", op: ">=", value: "0" }],
    });
    expect(criteria!.rules.map((r) => r.when)).toEqual([[], []]);
    expect(cardOf(criteria!, sources).conditions).toEqual([]);
  });
  it("keeps a check that it cannot edit, with its own records", () => {
    const marginal = rule({
      id: "R1",
      field: "OUT-BAL",
      mode: "difference",
      expression: ["before:STATEMENTS:OUT-BAL", "100", "-", "0", "max", "0.05", "*"],
      when: [],
    });
    const c = cardOf({ ...drafted, rules: [marginal] }, sources);
    expect(c.checks).toMatchObject([{ kind: "other", ownRecords: true }]);
    const checks = [...c.checks, card.checks[0]!];
    const { criteria } = criteriaOf({ ...c, checks }, sources, drafted);
    expect(criteria!.rules).toEqual([marginal, { ...drafted.rules[0], id: "R2" }]);
  });
  it("lets a checked field change, and names the ones that no check covers", () => {
    const one = { ...card, mayChange: ["STATEMENTS.OUT-BAL"], checks: [card.checks[0]!] };
    expect(changing(one)).toEqual(["STATEMENTS.OUT-BAL", "STATEMENTS.OUT-STATUS"]);
    expect(unchecked(one)).toEqual(["STATEMENTS.OUT-BAL"]);
  });
  it("starts from the request when there is no draft, and says what is missing", () => {
    const blank = blankCard("/edit Reject low balances");
    expect(blank.description).toBe("Reject low balances");
    expect(criteriaOf(blank, sources).problem).toMatch(/field for each condition/);
  });
  it.each<[RegExp, Partial<RuleCardState>]>([
    [/Say what the rule is/, { description: " " }],
    [
      /OUT-BAL is a number/,
      { conditions: [{ field: "STATEMENTS.OUT-BAL", op: "<", value: "low" }] },
    ],
    [/Enter a value for TX-KIND/, { conditions: [{ ...card.conditions[0]!, value: '""' }] }],
    [/Add a check/, { checks: [] }],
    [/what OUT-STATUS must become/, { checks: [{ ...card.checks[0]!, value: "" }] }],
    [/Choose the original field/, { checks: [{ ...card.checks[1]!, from: "" }] }],
    [/same kind of value/, { checks: [{ ...card.checks[1]!, from: "TRANSACTIONS.TX-KIND" }] }],
  ])("refuses: %s", (message, change) => expect(problem(change)).toMatch(message));
});

describe("text rules in words", () => {
  it("quotes the text and names the input file", () => {
    expect(ruleText(drafted.rules[0]!)!.sentence).toBe(
      'OUT-STATUS must be "REJECT" where the original TRANSACTIONS.TX-KIND = W and OUT-BAL < 1000.',
    );
    expect(ruleText(rule({ op: "!=", when: [] }))!.sentence).toBe(
      'OUT-STATUS must be anything but "REJECT" for every record.',
    );
    expect(
      ruleText(rule({ expression: ["before:STATEMENTS:OUT-STATUS"], when: [] }))!.sentence,
    ).toBe("OUT-STATUS must be the original OUT-STATUS for every record.");
  });
});
