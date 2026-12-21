import { describe, expect, it } from "vitest";
import type { GraphData, Hazard, LabelledStep } from "../src/api/types";
import { directIds, edgeLink, hazardCounts, visibleGraph } from "../src/components/map/graphModel";
import { lineageId } from "../src/ide/useFieldTrace";

const step = (from: string, to: string, kind = "CALLS"): LabelledStep =>
  ({ from, to, kind, fromLabel: from, toLabel: to }) as LabelledStep;

describe("dependency map model", () => {
  const map = new Set([
    "copybook:TAXSLAB",
    "program:TAXCALC",
    "program:PAYROLL",
    "dataset:PAYSLIPS",
  ]);
  const seeds = new Set(["copybook:TAXSLAB"]);

  it("calls an item direct only when no other map item lies on its path", () => {
    const why = new Map([
      [
        "program:TAXCALC",
        [
          step("copybook:TAXSLAB", "copybook:TAXSLAB", "SEED"),
          step("copybook:TAXSLAB", "program:TAXCALC", "INCLUDES"),
        ],
      ],
      [
        "program:PAYROLL",
        [
          step("copybook:TAXSLAB", "program:TAXCALC", "INCLUDES"),
          step("program:TAXCALC", "program:PAYROLL"),
        ],
      ],
      [
        "dataset:PAYSLIPS",
        [
          step("copybook:TAXSLAB", "file:PAYROLL:PAY-FILE"),
          step("file:PAYROLL:PAY-FILE", "dataset:PAYSLIPS"),
        ],
      ],
    ]);
    const d = directIds(map, seeds, why);
    // PAYSLIPS is reached through PAYROLL's file, so it is indirect.
    expect([...d].sort()).toEqual(["program:TAXCALC"]);
  });

  it("classifies edges against the selection", () => {
    const h = { seeds, affected: new Set(["program:TAXCALC", "program:PAYROLL"]) };
    expect(edgeLink("copybook:TAXSLAB", "program:TAXCALC", h)).toBe("direct");
    expect(edgeLink("program:PAYROLL", "program:TAXCALC", h)).toBe("indirect");
    expect(edgeLink("program:PAYROLL", "dataset:PAYSLIPS", h)).toBe("off");
    expect(edgeLink("a", "b", null)).toBe("off");
  });

  it("counts hazards per program by severity", () => {
    const hz = [
      { program: "FORM16", severity: "high" },
      { program: "FORM16", severity: "high" },
      { program: "PAYRPT", severity: "medium" },
      { program: "PAYRPT", severity: "low" },
    ] as Hazard[];
    const c = hazardCounts(hz);
    expect(c.get("program:FORM16")).toEqual({ high: 2, medium: 0, low: 0 });
    expect(c.get("program:PAYRPT")).toEqual({ high: 0, medium: 1, low: 1 });
  });

  it("filters node kinds and keeps only edges between shown nodes", () => {
    const g = {
      nodes: [
        { id: "program:A", kind: "program", label: "A" },
        { id: "copybook:C", kind: "copybook", label: "C" },
        { id: "dataset:D", kind: "dataset", label: "D" },
      ],
      edges: [
        { from: "program:A", to: "copybook:C", kind: "INCLUDES" },
        { from: "program:A", to: "dataset:D", kind: "WRITES_FILE" },
      ],
    } as GraphData;
    const v = visibleGraph(g, new Set(["program", "dataset"]), null);
    expect(v.nodes.map((n) => n.id)).toEqual(["program:A", "dataset:D"]);
    expect(v.edges).toHaveLength(1);
    const only = visibleGraph(
      g,
      new Set(["program", "copybook", "dataset"]),
      new Set(["program:A"]),
    );
    expect(only.nodes.map((n) => n.id)).toEqual(["program:A"]);
    expect(only.edges).toHaveLength(0);
  });

  it("turns a graph data id into a lineage id", () => {
    expect(lineageId("data:PAYROLL::PAY-REC.PAY-NET-MON")).toBe("PAYROLL::PAY-REC.PAY-NET-MON");
  });
});

describe("map owners", () => {
  it("assigns fields, paragraphs and files to their program", async () => {
    const { mapOwner, directIds: d } = await import("../src/components/map/graphModel");
    expect(mapOwner("data:TAXCALC::LK-TAX-RESULT.LK-TDS-MON")).toBe("program:TAXCALC");
    expect(mapOwner("para:FORM16:EMP-LOOP")).toBe("program:FORM16");
    expect(mapOwner("dataset:DEPTRPT")).toBe("dataset:DEPTRPT");
    // DEPTRPT is reached through fields of TAXCALC and PAYRPT: indirect.
    const why = new Map([
      [
        "dataset:DEPTRPT",
        [
          step("copybook:TAXSLAB", "data:TAXCALC::X", "DEFINES"),
          step("data:TAXCALC::X", "data:PAYRPT::Y", "DATAFLOW"),
          step("file:PAYRPT:RPT-FILE", "dataset:DEPTRPT", "BOUND_TO"),
        ],
      ],
      ["program:FORM16", [step("copybook:TAXSLAB", "program:FORM16", "INCLUDES")]],
    ]);
    const ids = new Set([
      "copybook:TAXSLAB",
      "program:TAXCALC",
      "program:PAYRPT",
      "program:FORM16",
      "dataset:DEPTRPT",
    ]);
    expect([...d(ids, new Set(["copybook:TAXSLAB"]), why)]).toEqual(["program:FORM16"]);
  });
});

describe("quick open", () => {
  it("ranks file names before paths and letters-in-order matches", async () => {
    const { rankFiles } = await import("../src/ide/shortcuts");
    const files = ["src/PAYROLL.cbl", "src/TAXCALC.cbl", "copybooks/TAXSLAB.cpy", "src/PAYRPT.cbl"];
    expect(rankFiles("tax", files)).toEqual(["src/TAXCALC.cbl", "copybooks/TAXSLAB.cpy"]);
    expect(rankFiles("prt", files)).toEqual(["src/PAYRPT.cbl"]);
    expect(rankFiles("copy", files)).toEqual(["copybooks/TAXSLAB.cpy"]);
    expect(rankFiles("", files)).toEqual(files);
    expect(rankFiles("zzz", files)).toEqual([]);
  });
});

describe("compiler diagnostics in the editor", () => {
  const run = {
    proposalId: "p1",
    summary: "s",
    startedAt: "t",
    status: "done",
    changes: { "src/TAXCALC.cbl": "NEW TEXT" },
    assessment: {
      result: {
        compile: {
          candidate: [
            {
              executable: "payroll",
              diagnostics: [
                {
                  severity: "error",
                  message: "'WS-X' is not defined",
                  file: "src/TAXCALC.cbl",
                  line: 45,
                },
                { severity: "warning", message: "w", file: "copybooks/TAXSLAB.cpy", line: 3 },
              ],
            },
            {
              executable: "form16",
              diagnostics: [
                { severity: "warning", message: "w", file: "copybooks/TAXSLAB.cpy", line: 3 },
              ],
            },
          ],
        },
      },
    },
  } as unknown as import("../src/ide/useValidation").ValidationRun;

  it("shows diagnostics only when the editor holds the compiled text", async () => {
    const { runDiagnostics } = await import("../src/ide/diagnostics");
    expect(runDiagnostics(run, "src/TAXCALC.cbl", "NEW TEXT", true)).toEqual([
      { severity: "error", message: "'WS-X' is not defined · cobc, payroll", line: 45 },
    ]);
    // Different text in the editor: line numbers might not match, so nothing is shown.
    expect(runDiagnostics(run, "src/TAXCALC.cbl", "OLD TEXT", false)).toEqual([]);
    // An unchanged file matches the server copy only without local edits; duplicates collapse.
    expect(runDiagnostics(run, "copybooks/TAXSLAB.cpy", "x", false)).toHaveLength(1);
    expect(runDiagnostics(run, "copybooks/TAXSLAB.cpy", "x", true)).toEqual([]);
    expect(runDiagnostics(null, "src/TAXCALC.cbl", "NEW TEXT", false)).toEqual([]);
  });
});

describe("evidence export", () => {
  it("builds Markdown only from returned fields and says when something is missing", async () => {
    const { evidenceMarkdown } = await import("../src/ide/evidence");
    const run = {
      proposalId: "p1",
      summary: "Add slab",
      startedAt: "2026-12-21T12:00:00Z",
      status: "done",
      diff: "--- a/x\n+++ b/x\n",
      assessment: {
        verdict: "pass",
        compiled: true,
        executed: true,
        verification: { compiler: "verified", regression: "verified" },
        assertions: [],
        coverage: ["Paragraph X not executed"],
        result: {
          runId: "r1",
          changedFiles: ["copybooks/TAXSLAB.cpy"],
          cobcVersion: "cobc (GnuCOBOL) 3.2.0",
          compile: {
            baseline: [
              { executable: "payroll", ok: true, exitCode: 0, durationMs: 90, diagnostics: [] },
            ],
            candidate: [
              { executable: "payroll", ok: true, exitCode: 0, durationMs: 95, diagnostics: [] },
            ],
          },
          runs: { baseline: [], candidate: [] },
          characterization: {
            counts: { total: 9, unchanged: 8, expected: 1, unexpected: 0, missingExpected: 0 },
          },
          safety: [],
          stages: [{ stage: "compile", status: "ok" }],
        },
      },
    } as unknown as import("../src/ide/useValidation").ValidationRun;
    const md = evidenceMarkdown(run);
    expect(md).toContain("- Verdict: **pass**");
    expect(md).toContain("business rules not provided");
    expect(md).toContain("| changed | payroll | ok | 0 | 95 ms | 0 |");
    expect(md).toContain(
      "9 outputs compared · 8 unchanged · 1 expected · 0 unexpected · 0 missing expected",
    );
    expect(md).toContain("- Paragraph X not executed");
    expect(md).toContain("## Execution\n\nNot run.");
    expect(md).toContain("```diff\n--- a/x\n+++ b/x\n```");
    expect(evidenceMarkdown({ ...run, assessment: undefined, error: "boom" })).toContain(
      "no assessment returned (boom)",
    );
  });
});
