/**
 * Integration tests of the validation pipeline against the demo repo (real cobc compile and run).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { IntentSpec } from "@cobalt/core";
import { createApp, createServices, renderEvidenceMarkdown, validate } from "../src/index.js";
import { hasCobc, testEnv } from "./helpers.js";

const { cfg, manager } = testEnv();
const ws = manager.create(cfg.DEMO_REPO, "test");
const read = (rel: string): string => readFileSync(join(ws.baseline, rel), "utf8");
const budgetIntent = JSON.parse(
  readFileSync(join(cfg.DEMO_REPO, "scenarios/budget-2027/intent.json"), "utf8"),
) as IntentSpec;
const noChange: IntentSpec = {
  description: "refactor: no behaviour change",
  scope: [],
  expectChange: [],
};

describe("health route", () => {
  it("reports ok", async () => {
    const res = await request(
      createApp(createServices(cfg, { provider: null, workspaceId: "health" })),
    ).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

describe.skipIf(!hasCobc())("validate()", () => {
  it("passes an unchanged repo with zero differences", async () => {
    const r = await validate(
      { workspace: ws, changes: {}, intent: noChange, source: "manual", label: "no-op" },
      { cfg, manager },
    );
    expect(r.verdict).toBe("pass");
    expect(r.characterization?.counts.unchanged).toBe(r.characterization?.counts.total);
    expect(r.coverage?.candidate).toEqual(r.coverage?.baseline);
    expect(r.coverage?.candidate).toMatchObject({ hit: 22, total: 22, missed: [] });
    expect(renderEvidenceMarkdown(r)).toContain("## Paragraph coverage");
    expect(r.inputs.boundary).toHaveLength(21);
  });

  it("reports a syntax error on the exact line, verbatim from cobc", async () => {
    const src = read("src/TAXCALC.cbl").replace(
      "ADD WS-SLAB-TAX TO LK-TAX-ANN",
      "ADD WS-SLAB-TAXX TO LK-TAX-ANN",
    );
    const line = src.split("\n").findIndex((l) => l.includes("WS-SLAB-TAXX")) + 1;
    const r = await validate(
      {
        workspace: ws,
        changes: { "src/TAXCALC.cbl": src },
        intent: noChange,
        source: "manual",
        label: "typo",
      },
      { cfg, manager },
    );
    expect(r.verdict).toBe("compile-failed");
    const payroll = r.compile.candidate.find((c) => c.executable === "payroll");
    expect(payroll?.ok).toBe(false);
    expect(payroll?.stderr).toContain("WS-SLAB-TAXX");
    expect(payroll?.diagnostics).toContainEqual(
      expect.objectContaining({ severity: "error", file: "src/TAXCALC.cbl", line }),
    );
    expect(r.characterization).toBeUndefined();
  });

  it("blocks dangerous candidate code before compiling or running it", async () => {
    const src = read("src/PAYRPT.cbl").replace(
      "           STOP RUN.",
      '           CALL "SYSTEM" USING WS-EOF\n           STOP RUN.',
    );
    const r = await validate(
      {
        workspace: ws,
        changes: { "src/PAYRPT.cbl": src },
        intent: noChange,
        source: "ai",
        label: "evil",
      },
      { cfg, manager },
    );
    expect(r.verdict).toBe("blocked");
    expect(r.safety[0]?.rule).toBe("DENIED_CALL");
    expect(r.compile.candidate).toEqual([]);
  });

  it("detects an unintended behaviour change outside the declared scope", async () => {
    const src = read("copybooks/TAXSLAB.cpy").replace("VALUE 75000.", "VALUE 50000.");
    const r = await validate(
      {
        workspace: ws,
        changes: { "copybooks/TAXSLAB.cpy": src },
        intent: budgetIntent,
        source: "manual",
        label: "deduction",
      },
      { cfg, manager },
    );
    expect(r.verdict).toBe("needs-review");
    const pay = r.characterization?.datasets.find((d) => d.dataset === "PAYSLIPS");
    const e10006 = pay?.records.find((x) => x.key === "E10006");
    expect(e10006?.classification).toBe("unexpected");
    expect(e10006?.unexpectedFields).toContain("PAY-TAXABLE-ANN");
    const md = renderEvidenceMarkdown(r);
    expect(md).toContain("| E10006 | unexpected |");
    expect(md).toContain("cobc (GnuCOBOL)");
  });

  it("never modifies the workspace baseline", () => {
    expect(read("copybooks/TAXSLAB.cpy")).toBe(
      readFileSync(join(cfg.DEMO_REPO, "copybooks/TAXSLAB.cpy"), "utf8"),
    );
  });
});

describe("workspace manager", () => {
  it("tracks working-copy changes and resets them", () => {
    const w = manager.create(cfg.DEMO_REPO, "wm");
    manager.writeWorkingFile(w, "src/PAYRPT.cbl", "changed\n");
    expect(Object.keys(manager.changedFiles(w))).toEqual(["src/PAYRPT.cbl"]);
    expect(() => manager.writeWorkingFile(w, "../escape.txt", "x")).toThrow();
    manager.reset("wm");
    expect(manager.changedFiles(w)).toEqual({});
  });
});
