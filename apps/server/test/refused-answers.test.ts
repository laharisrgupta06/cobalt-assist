import { describe, expect, it } from "vitest";
import { createServices } from "../src/index.js";
import { quotedEnd, withoutLineNumbers } from "../src/ai/anchors.js";
import { ResponseCache } from "../src/ai/cache.js";
import { draft, type ProposalV1 } from "../src/ai/drafts.js";
import { Governor } from "../src/ai/governor.js";
import { LlmService } from "../src/ai/llm.js";
import { changedLines, looseText } from "../src/ai/repair.js";
import { Fault, snapshot } from "../src/ai/sessions.js";
import { hasUnknownLabel, resolveSnippets } from "../src/ai/snippets.js";
import { preserve } from "../../../evaluations/fixtures/payroll.js";
import { FakeProvider } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const file = "src/TAXCALC.cbl";
const s = createServices(testEnv().cfg, { provider: null });
const lines = s.repo.analysis.files[file]!.split(/\r?\n/);
const at = lines.findIndex((l) => l.includes("IF LK-GROSS-ANN > TAX-STD-DEDUCTION")) + 1;
const block = lines.slice(at - 1, at + 5);
const swapped = [
  "           IF LK-GROSS-ANN <= TAX-STD-DEDUCTION",
  "               MOVE ZERO TO LK-TAXABLE-ANN",
  "           ELSE",
  "               COMPUTE LK-TAXABLE-ANN =",
  "                   LK-GROSS-ANN - TAX-STD-DEDUCTION",
  "           END-IF.",
];
const make = (
  e: { startLine: number; endLine: number; originalText: string; replacement: string },
  extra: { selection?: ProposalV1["selection"]; parent?: ProposalV1; repair?: boolean } = {},
) =>
  draft(
    s,
    "c",
    { revision: snapshot(s), filePath: file, instruction: "x", selection: extra.selection },
    preserve,
    { summary: "", warnings: [], assumptions: [], edits: [{ file, explanation: "", ...e }] },
    extra.parent,
    extra.repair,
  );
const good = {
  startLine: at,
  endLine: at + 5,
  originalText: block.join("\n"),
  replacement: swapped.join("\n"),
};

describe("quoted source lines", () => {
  it("corrects an end line that does not match an exact quote (seen live from gpt-oss-120b)", () => {
    const p = make({ ...good, endLine: at + 4 });
    expect(p.edits[0]).toMatchObject({ startLine: at, endLine: at + 5 });
    expect(p.changes).toEqual(make(good).changes);
  });

  it("removes line numbers copied from the prompt (seen live from gpt-oss-20b)", () => {
    const numbered = (l: string[]) => l.map((x, i) => `${at + i}|${x}`).join("\n");
    const p = make({
      ...good,
      originalText: numbered(block),
      replacement: numbered(swapped),
    });
    expect(p.changes).toEqual(make(good).changes);
  });

  it("still refuses other text, another start line and lines outside the selection", () => {
    const shorter = { ...good, endLine: at + 4 };
    expect(() =>
      make({ ...shorter, originalText: good.originalText.replace("ZERO", "ONE") }),
    ).toThrow("Anchor mismatch");
    expect(() => make({ ...good, startLine: at + 1 })).toThrow("Anchor mismatch");
    const selection = { startLine: at, startColumn: 1, endLine: at + 4, endColumn: 10 };
    expect(() => make(shorter, { selection })).toThrow("outside selected");
  });

  it("leaves partly numbered and empty text alone", () => {
    expect(withoutLineNumbers("30|A\nB")).toBe("30|A\nB");
    expect(withoutLineNumbers("")).toBe("");
    expect(quotedEnd(["A", "B"], 1, "")).toBeUndefined();
    expect(quotedEnd(["A", "B"], 2, "B\nC")).toBeUndefined();
  });
});

describe("repairs", () => {
  it("refuses the failed code again, also with other spacing or line breaks", () => {
    const parent = make(good);
    const same = swapped.join("\n").replace("<= TAX", "<=\n                   TAX");
    const again = { ...good, replacement: same };
    expect(() => make(again, { parent, repair: true })).toThrow("Repeated proposal");
    // A person may still ask for a layout change when revising.
    expect(make(again, { parent }).parentId).toBe(parent.id);
    const other = { ...good, replacement: swapped.join("\n").replace("<=", "NOT >") };
    expect(make(other, { parent, repair: true }).repairs).toBe(1);
  });

  it("keeps text in quotes when it compares code", () => {
    expect(looseText("move  'a  b'\n to X")).toBe(looseText("MOVE 'a  b' TO x"));
    expect(looseText("MOVE 'a b' TO X")).not.toBe(looseText("MOVE 'a  b' TO X"));
  });

  it("lists only the lines the candidate changed", () => {
    expect(changedLines(make(good).diff)).toContain("+" + swapped[0]);
    expect(changedLines("--- a/x\n+++ b/x\n@@ -1 +1 @@\n same\n-old\n+new")).toEqual([
      "-old",
      "+new",
    ]);
  });
});

describe("a refused structured answer", () => {
  const service = (steps: ConstructorParameters<typeof FakeProvider>[0], tpm = 8000) => {
    const provider = new FakeProvider(steps);
    const llm = new LlmService(
      provider,
      new Governor(["m1", "m2"], tpm, 30),
      new ResponseCache(testEnv().cfg.COBALT_HOME, false),
    );
    return { provider, llm };
  };
  const req = { messages: [{ role: "user" as const, content: "hello" }], maxTokens: 100 };
  const check = (x: unknown) => {
    if (!(x as { ok?: boolean }).ok) throw new Fault(400, "invalid", "Anchor mismatch at line 30");
    return x;
  };
  const run = (llm: LlmService) =>
    llm.json(req, { name: "s", schema: {} }, check, { purpose: "t", promptVersion: "1" });

  it("tells the next model why, without an extra call", async () => {
    const { provider, llm } = service([{ text: "{}" }, { text: '{"ok":true}' }]);
    expect((await run(llm)).meta.model).toBe("m2");
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[0]?.req.messages).toEqual(req.messages);
    expect(provider.calls[1]?.req.messages.at(-1)?.content).toContain("Anchor mismatch at line 30");
  });

  it("sends the plain request again when the reason would not fit the budget", async () => {
    const { provider, llm } = service([{ text: "{}" }, { text: '{"ok":true}' }], 125);
    await run(llm);
    expect(provider.calls[1]?.req.messages).toEqual(req.messages);
  });
});

describe("source labels", () => {
  const refs = ["src/A.cbl:1-20", "src/A.cbl:41-60", "copybooks/T.cpy:1-9"];
  const [a, b, t] = refs.map((r) => `[[${r}]]`);
  it("reads the ways models write them", () => {
    expect(resolveSnippets("Starts here (S1).", refs)).toBe(`Starts here ${a}.`);
    expect(resolveSnippets("Both (S1, S3)", refs)).toBe(`Both ${a} ${t}`);
    expect(resolveSnippets("Data [[S1‑S3]]", refs)).toBe(`Data ${a} ${b} ${t}`);
    expect(resolveSnippets("(2000-CALC, S2)", refs)).toBe(`(2000-CALC, ${b})`);
    expect(resolveSnippets("Evidence: S2 lines 41-50", refs)).toBe("Evidence: [[src/A.cbl:41-50]]");
  });
  it("leaves labels that were not supplied, code and COBOL names alone", () => {
    for (const text of ["(S9)", "S3-S1", "`S1` and `MOVE S1 TO X`", "WS-S1", "S1-TOTAL"])
      expect(resolveSnippets(text, refs), text).toBe(text);
    const partly = resolveSnippets("(S1, S9)", refs);
    expect(partly).toBe(`(${a}, S9)`);
    expect(hasUnknownLabel(partly)).toBe(true);
    expect(hasUnknownLabel(resolveSnippets("(S1, S3) and `S9`", refs))).toBe(false);
    expect(resolveSnippets("S1 is moved, see [S2]", refs, new Set(["S1"]))).toBe(
      `S1 is moved, see ${b}`,
    );
  });
});

it("resolves compact nonbreaking hyphens only inside the numbered snippet", () => {
  const refs = ["src/A.cbl:1-20", "src/A.cbl:41-60"];
  expect(resolveSnippets("S2‑47‑48", refs)).toBe("[[src/A.cbl:47-48]]");
  for (const bad of ["S9‑47‑48", "S2‑48‑47", "S2‑10‑11", "S2‑47‑61"]) {
    expect(resolveSnippets(bad, refs)).toBe(bad);
    expect(hasUnknownLabel(bad)).toBe(true);
  }
  expect(resolveSnippets("WS-S2-47-48 and `S2‑47‑48`", refs)).toBe("WS-S2-47-48 and `S2‑47‑48`");
});
