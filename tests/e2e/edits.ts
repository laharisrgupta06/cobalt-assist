/**
 * Easy, medium and hard edits with results worked out by hand from the input files, never from the edited
 * programs. The browser tests script them as AI replies; scripts/live-edits.ts sends the same prompts to
 * the real provider and checks the same results.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ClassifiedRecord, DatasetResult } from "@cobalt/core";
import { BASELINE_SLABS, BUDGET_2027_SLABS, computeTax, type Slab } from "../tax-oracle.js";

const root = join(import.meta.dirname, "..", "..");
const folder = { payroll: "demo-repo", banking: "examples/banking-system" };

interface Hunk {
  file: string;
  start: number;
  /** start - 1 inserts before `start`. */
  end: number;
  lines: string[];
}
export interface Edit {
  id: string;
  level: "easy" | "medium" | "hard" | "wrong";
  project: "payroll" | "banking";
  title: string;
  prompt: string;
  file: string;
  /** Files the change may touch; the open file when left out. */
  scope?: string[];
  newFiles?: string[];
  hunks: Hunk[];
  /** The agreed policy for a rule change. Without one, a run expects that no result changes. */
  policy?: { criteria: object };
  /** Problems with the results of a run; empty when they are what the request means. */
  check: (datasets: DatasetResult[]) => string[];
}

/** Banking results that differ from today's: account, status and balance. All others must not change. */
function statements(want: Record<string, [status: string, balance: string]>) {
  return (datasets: DatasetResult[]): string[] => {
    const records = datasets.find((d) => d.dataset === "STATEMENTS")?.records ?? [];
    const bad = records.length === 10 ? [] : [`${records.length} records instead of 10`];
    for (const r of records) {
      const w = want[r.key];
      const got = `${r.after?.["OUT-STATUS"]?.trim()} ${r.after?.["OUT-BAL"]}`;
      if (!w && r.status !== "unchanged") bad.push(`${r.key} changed to ${got}`);
      if (w && got !== w.join(" ")) bad.push(`${r.key} is ${got}, not ${w.join(" ")}`);
    }
    return bad;
  };
}

const paise = (v: string | null | undefined) => {
  const [i = "", f = ""] = (v ?? "").split(".");
  return BigInt(i + f.padEnd(2, "0"));
};
/** Payslips and Form 16 against the independent tax calculation in tests/tax-oracle.ts. */
function payroll(slabs: Slab[], rebateLimit: bigint) {
  return (datasets: DatasetResult[]): string[] => {
    const records = (name: string): ClassifiedRecord[] =>
      datasets.find((d) => d.dataset === name)?.records ?? [];
    const pay = records("PAYSLIPS");
    const form = new Map(records("FORM16OUT").map((r) => [r.key, r]));
    const bad = pay.length > 20 ? [] : [`only ${pay.length} payslips`];
    for (const p of pay) {
      const gross = paise(p.after?.["PAY-GROSS-MON"]);
      const t = computeTax(gross, slabs, rebateLimit);
      const f = form.get(p.key)?.after;
      const pairs: [string, string | null | undefined, bigint][] = [
        ["PAY-TAX-ANN", p.after?.["PAY-TAX-ANN"], t.tax],
        ["PAY-CESS-ANN", p.after?.["PAY-CESS-ANN"], t.cess],
        ["PAY-TDS-MON", p.after?.["PAY-TDS-MON"], t.tdsMon],
        ["PAY-NET-MON", p.after?.["PAY-NET-MON"], gross - t.tdsMon],
        ["F16-TAX-ON-INCOME", f?.["F16-TAX-ON-INCOME"], t.taxOnIncome],
        ["F16-REBATE-87A", f?.["F16-REBATE-87A"], t.rebate],
        ["F16-CESS", f?.["F16-CESS"], t.cess],
        ["F16-TOTAL-TAX", f?.["F16-TOTAL-TAX"], t.tax + t.cess],
      ];
      for (const [name, got, want] of pairs)
        if (paise(got) !== want) bad.push(`${p.key} ${name} is ${got}, not ${want} paise`);
    }
    return bad;
  };
}
const LAKH = 10_000_000n;

type Scope = { dataset: string; field: string; op: string; value: string }[];
/** A banking policy: which accounts, and the balance each must end with. */
function policy(description: string, scope: Scope, mode: "value" | "difference", amount: string) {
  return {
    criteria: {
      intent: {
        kind: "business_rule_change",
        description,
        scope,
        expectChange: [
          {
            dataset: "STATEMENTS",
            fields: mode === "value" ? ["OUT-STATUS", "OUT-BAL"] : ["OUT-BAL"],
          },
        ],
      },
      examples: [description],
      assumptions: [],
      rules: [
        {
          id: "balance",
          description,
          dataset: "STATEMENTS",
          field: "OUT-BAL",
          op: "=",
          scale: 2,
          mode,
          expression: [amount],
          tolerance: "0",
          when: scope,
        },
      ],
    },
  };
}
const where = (field: string, op: string, value: string) => ({
  dataset: "STATEMENTS",
  field,
  op,
  value,
});
const SAVINGS = where("OUT-KIND", "=", "S");
const ACCEPTED = where("OUT-STATUS", "=", "ACCEPT");

const W = "src/WITHDRAW.cbl";
const reject = (condition: string): Hunk => ({
  file: W,
  start: 11,
  end: 11,
  lines: [
    "           IF TX-AMT > ZERO AND TX-AMT <= ACCT-BAL",
    "               IF " + condition,
    "                   GOBACK",
    "               END-IF",
  ],
});
const minimum = {
  "0003": ["REJECT", "2000.00"],
  "0009": ["REJECT", "2000.00"],
} satisfies Record<string, [string, string]>;
const minimumPolicy = policy(
  "Reject savings withdrawals leaving less than 1000.00",
  [SAVINGS, ACCEPTED, where("OUT-BAL", "<", "1000")],
  "value",
  "2000.00",
);

const SLAB = "copybooks/TAXSLAB.cpy";
const F16 = "src/FORM16.cbl";
const slabPrompt =
  "Add a new 35% income tax slab above Rs 30,00,000 (3000000). Keep every other slab, the rebate and the cess as they are.";
const budgetPolicy = {
  criteria: {
    intent: {
      kind: "business_rule_change",
      description: "New 35% slab on taxable income above Rs 30,00,000",
      scope: [{ dataset: "PAYSLIPS", field: "PAY-TAXABLE-ANN", op: ">", value: "3000000" }],
      expectChange: [
        {
          dataset: "PAYSLIPS",
          fields: ["PAY-TAX-ANN", "PAY-CESS-ANN", "PAY-TDS-MON", "PAY-NET-MON"],
        },
        { dataset: "FORM16OUT", fields: ["F16-TAX-ON-INCOME", "F16-CESS", "F16-TOTAL-TAX"] },
        { dataset: "DEPTRPT", fields: ["*"] },
      ],
    },
    examples: ["Taxable 31,00,000 pays 5,000 more tax before cess"],
    assumptions: [],
    rules: [
      {
        id: "marginal",
        description: "Five percent more on the part above 30 lakh",
        dataset: "PAYSLIPS",
        field: "PAY-TAX-ANN",
        op: "=",
        scale: 2,
        mode: "difference",
        expression: ["before:PAYSLIPS:PAY-TAXABLE-ANN", "3000000", "-", "0.05", "*"],
        tolerance: "0",
        when: [{ dataset: "PAYSLIPS", field: "PAY-TAXABLE-ANN", op: ">", value: "3000000" }],
      },
    ],
  },
};
const slabTable: Hunk[] = [
  {
    file: SLAB,
    start: 21,
    end: 20,
    lines: [
      "           05  FILLER              PIC 9(9)V99 VALUE 3000000.",
      "           05  FILLER              PIC V9(4)   VALUE .35.",
    ],
  },
  {
    file: SLAB,
    start: 22,
    end: 22,
    lines: ["           05  TAX-SLAB            OCCURS 8 TIMES"],
  },
  {
    file: SLAB,
    start: 26,
    end: 26,
    lines: ["       01  TAX-SLAB-COUNT          PIC 9(2)    VALUE 8."],
  },
];

/** The teammate's prompt, word for word. */
export const TEAM_PROMPT =
  "Reject savings account withdrawals if the remaining balance would be less than 1000.00. Allow exactly 1000.00. Preserve all existing current account rules and transaction checks.";

export const EDITS: Edit[] = [
  {
    id: "E1",
    level: "easy",
    project: "payroll",
    title: "rewrite NOT > as <= in the rebate check",
    prompt:
      "In 3000-APPLY-REBATE replace NOT > with the equivalent <= operator. Behaviour must stay the same.",
    file: "src/TAXCALC.cbl",
    hunks: [
      {
        file: "src/TAXCALC.cbl",
        start: 59,
        end: 59,
        lines: ["           IF LK-TAXABLE-ANN <= TAX-REBATE-LIMIT"],
      },
    ],
    check: payroll(BASELINE_SLABS, 12n * LAKH),
  },
  {
    id: "E2",
    level: "easy",
    project: "banking",
    title: "add a comment above 100-WITHDRAW",
    prompt:
      "Add one comment line directly above the 100-WITHDRAW paragraph saying that it checks funds before a withdrawal. Change nothing else.",
    file: W,
    hunks: [
      {
        file: W,
        start: 9,
        end: 8,
        lines: ["      *    CHECKS FUNDS BEFORE A WITHDRAWAL."],
      },
    ],
    check: statements({}),
  },
  {
    id: "E3",
    level: "easy",
    project: "banking",
    title: "savings interest from 2% to 3%",
    prompt: "Change the savings interest rate from 2% to 3%.",
    file: "src/INTEREST.cbl",
    hunks: [
      {
        file: "src/INTEREST.cbl",
        start: 10,
        end: 10,
        lines: ["               COMPUTE ACCT-BAL ROUNDED = ACCT-BAL * 1.03"],
      },
    ],
    policy: policy(
      "Savings interest is 3 percent",
      [SAVINGS, ACCEPTED, where("OUT-BAL", "=", "2040")],
      "difference",
      "20.00",
    ),
    check: statements({ "0008": ["ACCEPT", "2060.00"] }),
  },
  {
    id: "M1",
    level: "medium",
    project: "banking",
    title: "savings minimum balance of 1,000.00 (the teammate's prompt)",
    prompt: TEAM_PROMPT,
    file: W,
    hunks: [reject('ACCT-KIND = "S" AND ACCT-BAL - TX-AMT < 1000.00')],
    policy: minimumPolicy,
    check: statements(minimum),
  },
  {
    id: "M2",
    level: "medium",
    project: "banking",
    title: "reject deposits over 100.00",
    prompt: "Reject any deposit over 100.00. A deposit of exactly 100.00 is still accepted.",
    file: "src/PROCESS.cbl",
    hunks: [
      {
        file: "src/PROCESS.cbl",
        start: 53,
        end: 53,
        lines: ["                       IF TX-AMT > ZERO AND TX-AMT <= 100.00"],
      },
    ],
    policy: policy(
      "Reject deposits over 100.00",
      [ACCEPTED, where("OUT-BAL", ">", "2100")],
      "value",
      "2000.00",
    ),
    check: statements({ "0007": ["REJECT", "2000.00"] }),
  },
  {
    id: "M3",
    level: "medium",
    project: "payroll",
    title: "rebate limit from 12 to 13 lakh",
    prompt: "Raise the section 87A rebate limit from Rs 12,00,000 to Rs 13,00,000 (1300000).",
    file: SLAB,
    hunks: [
      {
        file: SLAB,
        start: 28,
        end: 28,
        lines: ["       01  TAX-REBATE-LIMIT        PIC 9(9)V99 VALUE 1300000."],
      },
    ],
    check: payroll(BASELINE_SLABS, 13n * LAKH),
  },
  {
    id: "H1",
    level: "hard",
    project: "payroll",
    title: "35% slab above 30 lakh, in two files",
    prompt: slabPrompt + ` FORM16 has its own copy of the slab loop. @${SLAB} @${F16}`,
    file: SLAB,
    scope: [SLAB, F16],
    hunks: [
      ...slabTable,
      {
        file: F16,
        start: 55,
        end: 55,
        lines: [
          "               VARYING SLAB-IX FROM 1 BY 1",
          "               UNTIL SLAB-IX > TAX-SLAB-COUNT",
        ],
      },
      { file: F16, start: 73, end: 73, lines: ["               IF SLAB-IX < TAX-SLAB-COUNT"] },
    ],
    policy: budgetPolicy,
    check: payroll(BUDGET_2027_SLABS, 12n * LAKH),
  },
  {
    id: "H2",
    level: "hard",
    project: "banking",
    title: "5.00 fee on accepted savings withdrawals",
    prompt:
      "Charge a fee of 5.00 on every accepted withdrawal from a savings account, taken from the balance together with the amount. Reject the withdrawal, without a fee, if the amount plus the fee is more than the balance. Current accounts pay no fee.",
    file: W,
    hunks: [
      {
        file: W,
        start: 11,
        end: 14,
        lines: [
          "           IF TX-AMT > ZERO AND TX-AMT <= ACCT-BAL",
          '               IF ACCT-KIND = "S"',
          "                   IF TX-AMT + 5.00 > ACCT-BAL",
          "                       GOBACK",
          "                   END-IF",
          "                   SUBTRACT 5.00 FROM ACCT-BAL",
          "               END-IF",
          "               SUBTRACT TX-AMT FROM ACCT-BAL",
          '               MOVE "ACCEPT" TO LS-STATUS',
          "           END-IF",
        ],
      },
    ],
    policy: policy(
      "A 5.00 fee on accepted savings withdrawals",
      [SAVINGS, ACCEPTED, where("OUT-BAL", "<", "2000")],
      "difference",
      "-5.00",
    ),
    check: statements({
      "0001": ["ACCEPT", "996.00"],
      "0002": ["ACCEPT", "995.00"],
      "0003": ["ACCEPT", "994.00"],
      "0009": ["ACCEPT", "994.99"],
      "0010": ["ACCEPT", "995.01"],
    }),
  },
  {
    id: "H3",
    level: "hard",
    project: "banking",
    title: "minimum balance in a new copybook",
    prompt:
      "Put the savings minimum balance of 1000.00 in the new copybook @copybooks/LIMITS.cpy and use it here: reject savings withdrawals that would leave less than that minimum. Allow exactly the minimum. Current accounts do not change.",
    file: W,
    newFiles: ["copybooks/LIMITS.cpy"],
    hunks: [
      {
        file: "copybooks/LIMITS.cpy",
        start: 1,
        end: 0,
        lines: ["       01  SAVINGS-MINIMUM PIC 9(7)V99 VALUE 1000.00."],
      },
      {
        file: W,
        start: 4,
        end: 3,
        lines: ["       WORKING-STORAGE SECTION.", "       COPY LIMITS."],
      },
      reject('ACCT-KIND = "S" AND ACCT-BAL - TX-AMT < SAVINGS-MINIMUM'),
    ],
    policy: minimumPolicy,
    check: statements(minimum),
  },
];

/** Plausible mistakes. Each one compiles, and none may pass the agreed policy. */
export const WRONG: Edit[] = [
  {
    ...EDITS.find((e) => e.id === "M1")!,
    id: "W1",
    level: "wrong",
    title: "minimum balance that also rejects exactly 1,000.00",
    hunks: [reject('ACCT-KIND = "S" AND ACCT-BAL - TX-AMT <= 1000.00')],
  },
  {
    ...EDITS.find((e) => e.id === "M1")!,
    id: "W2",
    level: "wrong",
    title: "minimum balance that also applies to current accounts",
    hunks: [reject("ACCT-BAL - TX-AMT < 1000.00")],
  },
  {
    ...EDITS.find((e) => e.id === "H1")!,
    id: "W3",
    level: "wrong",
    title: "35% slab that forgets Form 16",
    hunks: slabTable,
  },
];

/** The AI's reply when it is asked for the rule of an edit, and expects no result to change. */
export const CHANGES_NOTHING = JSON.stringify({
  expects: "nothing",
  clarification: "",
  description: "No result changes",
  conditions: [],
  affected: [],
  checks: [],
  examples: [],
});
/**
 * The AI's reply for the savings minimum balance. Fields are the IDs that the server gives the model:
 * F for STATEMENTS (id, kind, status, balance), I for ACCOUNTS (id, kind, balance), then TRANSACTIONS.
 */
export const savingsRule = (limit = "1000.00") => {
  const check = { value: "", measure: "", oldRate: "", newRate: "" };
  return JSON.stringify({
    expects: "change",
    clarification: "",
    description: `Reject savings withdrawals that leave less than ${limit}`,
    conditions: [
      { field: "F2", comparison: "=", value: "S" },
      { field: "I5", comparison: "=", value: "W" },
      { field: "F3", comparison: "=", value: "ACCEPT" },
      { field: "F4", comparison: "<", value: limit },
    ],
    affected: ["F3", "F4"],
    checks: [
      { ...check, output: "F3", operation: "equals", value: "REJECT" },
      { ...check, output: "F4", operation: "same_as", measure: "I3" },
    ],
    examples: ["A savings withdrawal that leaves 999.00 is rejected"],
  });
};

/** Code that breaks the savings rule in ways that only a confirmed rule can catch. */
export const BREAKS_SAVINGS_RULE: Edit[] = [
  {
    ...EDITS.find((e) => e.id === "M1")!,
    id: "R1",
    level: "wrong",
    title: "a minimum of 1,500.00 instead of 1,000.00",
    hunks: [reject('ACCT-KIND = "S" AND ACCT-BAL - TX-AMT < 1500.00')],
  },
  { ...WRONG.find((e) => e.id === "W2")!, id: "R2" },
  {
    ...EDITS.find((e) => e.id === "M1")!,
    id: "R3",
    level: "wrong",
    title: "a rejection that still takes the money",
    hunks: [
      {
        file: W,
        start: 13,
        end: 13,
        lines: [
          '               MOVE "ACCEPT" TO LS-STATUS',
          '               IF ACCT-KIND = "S" AND ACCT-BAL < 1000.00',
          '                   MOVE "REJECT" TO LS-STATUS',
          "               END-IF",
        ],
      },
    ],
  },
];

/** Asked for as a rename, but the code also changes who may withdraw. */
export const BAD_RENAME: Edit = {
  id: "R4",
  level: "wrong",
  project: "banking",
  title: "a rename that also lowers the limit",
  prompt: "Rename the paragraph 100-WITHDRAW to 100-TAKE-MONEY. Change nothing else.",
  file: W,
  hunks: [
    { file: W, start: 9, end: 9, lines: ["       100-TAKE-MONEY."] },
    { file: W, start: 11, end: 11, lines: ["           IF TX-AMT > ZERO AND TX-AMT < 1000.00"] },
  ],
  check: statements({}),
};

export const edit = (id: string): Edit => {
  const e = [...EDITS, ...WRONG].find((x) => x.id === id);
  if (!e) throw new Error("No edit " + id);
  return e;
};

type Listed = { name: string; report: boolean; fields: { name: string }[] }[];
/**
 * An agreed policy as the model's reply to /policy. The model names each field by its place in the lists that
 * the server sends: F for outputs, I for inputs.
 */
export function policyReply(e: Edit, { catalogue }: { catalogue: Listed }): string {
  const { intent, rules, examples } = e.policy!.criteria as {
    intent: {
      description: string;
      scope: Scope;
      expectChange: { dataset: string; fields: string[] }[];
    };
    rules: { dataset: string; field: string; mode: string; expression: string[] }[];
    examples: string[];
  };
  const all = catalogue.flatMap((d) =>
    d.report ? [d.name + ".*"] : d.fields.map((f) => `${d.name}.${f.name}`),
  );
  const id = (dataset: string, field: string) => {
    const at = all.indexOf(`${dataset}.${field}`);
    if (at < 0) throw new Error(`No output ${dataset}.${field}`);
    return "F" + (at + 1);
  };
  const blank = { value: "", measure: "", oldRate: "", newRate: "" };
  return JSON.stringify({
    expects: "change",
    clarification: "",
    description: intent.description,
    conditions: intent.scope.map((p) => ({
      field: id(p.dataset, p.field),
      comparison: p.op,
      value: p.value,
    })),
    affected: intent.expectChange.flatMap((x) => x.fields.map((f) => id(x.dataset, f))),
    checks: rules.map(({ dataset, field, mode, expression: [first = "", limit = ""] }) => {
      const output = id(dataset, field);
      if (mode === "value") return { ...blank, output, operation: "equals", value: first };
      const [, from = "", name = ""] = first.split(":");
      // The one policy that adds a share of an amount is the new 35% slab above the 30% one.
      return first.startsWith("before:")
        ? {
            output,
            operation: "marginal",
            value: limit,
            measure: id(from, name),
            oldRate: "0.30",
            newRate: "0.35",
          }
        : { ...blank, output, operation: "conditional_delta", value: first };
    }),
    examples,
  });
}

/** The edit as the reply the model would give: anchored to the original lines. */
export function reply(e: Edit): string {
  return JSON.stringify({
    summary: "Scripted: " + e.title,
    warnings: [],
    assumptions: [],
    edits: e.hunks.map((h) => ({
      file: h.file,
      startLine: h.start,
      endLine: h.end,
      originalText:
        h.end < h.start
          ? ""
          : readFileSync(join(root, folder[e.project], h.file), "utf8")
              .split(/\r?\n/)
              .slice(h.start - 1, h.end)
              .join("\n"),
      replacement: h.lines.join("\n"),
      explanation: e.title,
    })),
  });
}
