/**
 * AI proposal path with a scripted provider: anchored edits → formatter → real cobc compile → characterization,
 * plus the compile-repair loop. The scripted edits are test doubles for model output.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { IntentSpec } from "@cobalt/core";
import { createServices, propose, validateProposal } from "../src/index.js";
import { FakeProvider } from "./fake-provider.js";
import { hasCobc, testEnv } from "./helpers.js";

const edits = (untilCount = "TAX-SLAB-COUNT") =>
  JSON.stringify({
    rationale:
      "Add the 35% slab in TAXSLAB [[copybooks/TAXSLAB.cpy:1-29]] and stop FORM16 hard-coding 7 [[src/FORM16.cbl:71-86]].",
    risks: ["FORM16 loop bound"],
    edits: [
      {
        file: "copybooks/TAXSLAB.cpy",
        startLine: 20,
        endLine: 20,
        originalText: "           05  FILLER              PIC V9(4)   VALUE .30.",
        replacement:
          "05 FILLER PIC V9(4) VALUE .30.\n05 FILLER PIC 9(9)V99 VALUE 3000000.\n05 FILLER PIC V9(4) VALUE .35.",
      },
      {
        file: "copybooks/TAXSLAB.cpy",
        startLine: 22,
        endLine: 22,
        originalText: "05  TAX-SLAB            OCCURS 7 TIMES",
        replacement: "05 TAX-SLAB OCCURS 8 TIMES",
      },
      {
        file: "copybooks/TAXSLAB.cpy",
        startLine: 26,
        endLine: 26,
        originalText: "01  TAX-SLAB-COUNT          PIC 9(2)    VALUE 7.",
        replacement: "01 TAX-SLAB-COUNT PIC 9(2) VALUE 8.",
      },
      {
        file: "src/FORM16.cbl",
        startLine: 55,
        endLine: 55,
        originalText: "VARYING SLAB-IX FROM 1 BY 1 UNTIL SLAB-IX > 7",
        replacement: `    VARYING SLAB-IX FROM 1 BY 1\n    UNTIL SLAB-IX > ${untilCount}`,
      },
      {
        file: "src/FORM16.cbl",
        startLine: 72,
        endLine: 72,
        originalText: "IF SLAB-IX < 7",
        replacement: "    IF SLAB-IX < TAX-SLAB-COUNT",
      },
    ],
  });

describe.skipIf(!hasCobc())("AI proposal → validation (scripted provider)", () => {
  const { cfg } = testEnv();
  const intent = JSON.parse(
    readFileSync(join(cfg.DEMO_REPO, "scenarios/budget-2027/intent.json"), "utf8"),
  ) as IntentSpec;
  const request = "Budget 2027: add a 35% slab for taxable income above Rs 30 lakh.";

  it("applies anchored edits (relocating a misnumbered one) and passes characterization", async () => {
    const s = createServices(testEnv().cfg, {
      provider: new FakeProvider([{ text: edits() }]),
      workspaceId: "prop",
    });
    const p = await propose(s, { request, intent, seeds: ["copybook:TAXSLAB"] });
    expect(p.results.map((r) => r.status)).toEqual([
      "applied",
      "applied",
      "applied",
      "applied",
      "relocated",
    ]);
    expect(Object.keys(p.changes).sort()).toEqual(["copybooks/TAXSLAB.cpy", "src/FORM16.cbl"]);
    expect(p.diff).toMatch(/^\+ {19}UNTIL SLAB-IX > TAX-SLAB-COUNT$/m); // model indented 4 deeper than the line it replaced
    expect(p.citations.every((c) => c.valid)).toBe(true);
    expect(p.impact.hazards[0]).toContain("src/FORM16.cbl:55");
    expect(p.context.refs).toContain("copybooks/TAXSLAB.cpy:1-29");
    const out = await validateProposal(s, p, intent);
    expect(out.result.verdict).toBe("pass");
    expect(out.result.characterization?.counts).toMatchObject({
      unexpected: 0,
      missingExpected: 0,
    });
    expect(out.attempts).toEqual([{ proposalId: p.id, verdict: "pass" }]);
  });

  it("repairs a proposal that does not compile, using the real cobc diagnostics", async () => {
    const provider = new FakeProvider([{ text: edits("TAX-SLAB-CONT") }, { text: edits() }]);
    const s = createServices(testEnv().cfg, { provider, workspaceId: "repair" });
    const p = await propose(s, { request, intent, seeds: ["copybook:TAXSLAB"] });
    const events: string[] = [];
    const out = await validateProposal(s, p, intent, (e) => events.push(e.type));
    expect(out.attempts.map((a) => a.verdict)).toEqual(["compile-failed", "pass"]);
    expect(out.proposal.attempt).toBe(2);
    expect(events).toContain("repair");
    const repairPrompt = provider.calls[1]?.req.messages.at(-1)?.content ?? "";
    expect(repairPrompt).toContain("TAX-SLAB-CONT");
    expect(repairPrompt).toMatch(/src\/FORM16\.cbl:\d+: error/);
  });
});
