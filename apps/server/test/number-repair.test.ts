import { expect, it } from "vitest";
import { createServices } from "../src/index.js";
import { respond } from "../src/ai/assistant.js";
import { draft } from "../src/ai/drafts.js";
import { canRepairNumber, literalOptions } from "../src/ai/literal.js";
import { Sessions, snapshot } from "../src/ai/sessions.js";
import { execute, form, scenario, table } from "../../../evaluations/fixtures/payroll.js";
import { FakeProvider } from "./fake-provider.js";
import { hasCobc, testEnv } from "./helpers.js";

const choice = { id: "T1L2", value: ".35", reason: "The policy rate is 35 percent" };

it.skipIf(!hasCobc())(
  "repairs one number in lines the candidate inserted, without approved ranges",
  async () => {
    const { cfg } = testEnv();
    const fake = new FakeProvider([{ text: JSON.stringify(choice) }]);
    const s = createServices(cfg, { provider: fake });
    const revision = snapshot(s);
    const c = new Sessions(cfg.COBALT_HOME, "demo", revision).create();
    const { criteria } = scenario(s);
    const line = (file: string, needle: string) => {
      const lines = s.repo.analysis.files[file]!.split(/\r?\n/);
      const n = lines.findIndex((l) => l.includes(needle)) + 1;
      return { file, startLine: n, endLine: n, originalText: lines[n - 1]!, explanation: needle };
    };
    const last = line(table, "VALUE .30.");
    const replace = (file: string, needle: string, from: string, to: string) => {
      const e = line(file, needle);
      return { ...e, replacement: e.originalText.replace(from, to) };
    };
    const edits = [
      {
        ...last,
        startLine: last.startLine + 1,
        originalText: "",
        replacement:
          "           05 FILLER PIC 9(9)V99 VALUE 3000000.\n           05 FILLER PIC V9(4) VALUE .36.",
      },
      replace(table, "OCCURS 7", "7", "8"),
      replace(table, "TAX-SLAB-COUNT", "VALUE 7", "VALUE 8"),
      replace(form, "UNTIL SLAB-IX > 7", "> 7", "> 8"),
      replace(form, "IF SLAB-IX < 7", "< 7", "< 8"),
    ];
    const p = draft(
      s,
      c.id,
      { revision, scope: [form, table], instruction: "/edit Add a 35% slab above 3000000" },
      criteria,
      { summary: "Candidate", warnings: [], assumptions: [], edits },
    );
    expect(p.targets).toBeUndefined();
    expect(p.numberRepair).toBe(true);
    p.validation = await execute(s, p.changes, criteria);
    expect(p.validation.business).toBe("failed");
    const answer = await respond(
      s,
      c,
      {
        revision,
        provider: "fake",
        action: "repair",
        repairMode: "numeric_literal",
        instruction: "/fix Correct only the reported failures",
        proposalId: p.id,
      },
      new AbortController().signal,
      () => {},
      p,
    );
    const prompt = fake.calls[0]!.req.messages[1]!.content;
    expect(prompt).toContain('"id":"T1L2"');
    // The baseline's own numbers and other text are not offered.
    expect(prompt).not.toContain('"id":"T2L');
    const q = answer.proposal!;
    expect(q.changes[table]).toBe(p.changes[table]!.replace(".36.", ".35."));
    expect(q.changes[form]).toBe(p.changes[form]);
    expect(q.repairs).toBe(1);
    expect((await execute(s, q.changes, criteria)).business).toBe("passed");
  },
  60000,
);

it("refuses a choice that keeps the same number, and says which one", () => {
  const o = literalOptions([
    {
      file: table,
      startLine: 21,
      endLine: 20,
      originalText: "",
      replacement:
        "           05 FILLER PIC 9(9)V99 VALUE 3000000.\n           05 FILLER PIC V9(4) VALUE .36.",
    },
  ]);
  for (const value of ["3000000", "03000000"])
    expect(() => o.resolve({ id: "T1L1", value, reason: "limit" })).toThrow(
      "T1L1 already has the value 3000000",
    );
  for (const value of [".35", "0.35"])
    expect(o.resolve({ id: "T1L2", value, reason: "rate" }).edits[0]!.replacement).toContain(
      "VALUE .35.",
    );
});

it("has nothing to choose from when no VALUE number changed", () => {
  const edit = {
    file: form,
    startLine: 1,
    endLine: 1,
    originalText: "           05 A PIC 9 VALUE 7.",
  };
  expect(canRepairNumber([{ ...edit, replacement: "           05 B PIC 9 VALUE ZERO." }])).toBe(
    false,
  );
  expect(canRepairNumber([{ ...edit, replacement: "           05 A  PIC 9 VALUE 7." }])).toBe(
    false,
  );
  expect(canRepairNumber([{ ...edit, replacement: "           05 A PIC 9 VALUE 8." }])).toBe(true);
});
