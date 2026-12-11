import { describe, expect, it } from "vitest";
import { analyzeImpact, seedsForLines, type GraphEdge } from "../src/index.js";
import { demoAnalysis, demoFile } from "./helpers.js";

const a = demoAnalysis();
const g = a.graph;
const has = (from: string, to: string, kind: GraphEdge["kind"]) =>
  g.outgoing(from, [kind]).some((e) => e.to === to);

describe("code graph (demo)", () => {
  it("links programs, copybooks, calls and datasets", () => {
    expect(has("program:TAXCALC", "copybook:TAXSLAB", "INCLUDES")).toBe(true);
    expect(has("program:FORM16", "copybook:TAXSLAB", "INCLUDES")).toBe(true);
    expect(has("program:PAYROLL", "program:TAXCALC", "CALLS")).toBe(true);
    expect(has("file:PAYROLL:PAY-FILE", "dataset:PAYSLIPS", "BOUND_TO")).toBe(true);
    expect(has("file:PAYRPT:PAY-FILE", "dataset:PAYSLIPS", "BOUND_TO")).toBe(true);
    expect(has("program:PAYROLL", "file:PAYROLL:PAY-FILE", "WRITES_FILE")).toBe(true);
    expect(has("program:PAYRPT", "file:PAYRPT:PAY-FILE", "READS_FILE")).toBe(true);
  });

  it("maps CALL USING arguments to callee parameters field by field", () => {
    const caller = "data:PAYROLL::WS-TAX-RESULT.WS-TDS-MON";
    const callee = "data:TAXCALC::LK-TAX-RESULT.LK-TDS-MON";
    expect(has(callee, caller, "DATAFLOW")).toBe(true);
    expect(has(caller, callee, "DATAFLOW")).toBe(true);
    expect(has("data:PAYROLL::WS-GROSS-ANN", "data:TAXCALC::LK-GROSS-ANN", "DATAFLOW")).toBe(true);
  });

  it("connects record fields through datasets by byte position", () => {
    const e = g
      .outgoing("data:PAYROLL::PAY-REC.PAY-TDS-MON", ["DATAFLOW"])
      .find((x) => x.to === "data:PAYRPT::PAY-REC.PAY-TDS-MON");
    expect(e?.meta).toMatchObject({ via: "DATASET", dataset: "PAYSLIPS" });
  });

  it("marks condition and subscript reads as control dependencies", () => {
    const e = g
      .outgoing("para:TAXCALC:2000-COMPUTE-SLAB-TAX", ["READS_FIELD"])
      .find((x) => x.to === "data:TAXCALC::TAX-SLAB-COUNT");
    expect(e?.meta?.control).toBe(true);
  });
});

describe("impact analysis (Gate 4 acceptance)", () => {
  const r = analyzeImpact(g, ["copybook:TAXSLAB"], a.hazards);
  const labels = (k: keyof typeof r.affected) => r.affected[k].map((e) => e.label).sort();

  it("reaches TAXCALC, FORM16, PAYROLL (via CALL) and PAYRPT (via dataset) from TAXSLAB", () => {
    expect(labels("program")).toEqual(["FORM16", "PAYROLL", "PAYRPT", "TAXCALC"]);
    expect(labels("dataset")).toEqual(["DEPTRPT", "FORM16OUT", "PAYSLIPS"]);
    const why = (id: string) =>
      r.affected.program.find((e) => e.id === id)?.why.map((s) => s.kind) ?? [];
    expect(why("program:PAYROLL")).toContain("DATAFLOW");
    expect(why("program:PAYRPT")).toContain("DATAFLOW");
    const payrpt = r.affected.program.find((e) => e.id === "program:PAYRPT")!;
    expect(
      payrpt.why.some((s) =>
        g.outgoing(s.from, ["DATAFLOW"]).some((e) => e.to === s.to && e.meta?.via === "DATASET"),
      ),
    ).toBe(true);
  });

  it("reports the hard-coded table bound at the exact FORM16 lines, with a fix", () => {
    const bounds = r.hazards.filter((h) => h.kind === "HARDCODED_TABLE_BOUND");
    const lines = demoFile("src/FORM16.cbl").split("\n");
    const expected = lines.flatMap((l, i) => (/SLAB-IX [<>] 7/.test(l) ? [i + 1] : []));
    expect(bounds.map((h) => [h.origin.file, h.origin.line])).toEqual(
      expected.map((n) => ["src/FORM16.cbl", n]),
    );
    expect(bounds[0]?.severity).toBe("high");
    expect(bounds[0]?.message).toContain("Use TAX-SLAB-COUNT instead");
    expect(r.hazards[0]?.kind).toBe("HARDCODED_TABLE_BOUND");
  });

  it("does not report TAXCALC's correctly bounded loop or PAYRPT's counted loop", () => {
    const bounds = a.hazards.filter((h) => h.kind === "HARDCODED_TABLE_BOUND");
    expect(bounds.every((h) => h.program === "FORM16")).toBe(true);
  });

  it("finds the latent report truncation risk", () => {
    const t = a.hazards.filter((h) => h.kind === "TRUNCATION_RISK" && h.severity === "medium");
    expect(t.map((h) => h.program)).toEqual(Array(t.length).fill("PAYRPT"));
    expect(
      t.some((h) => h.message.includes("WS-TOT-GROSS") && h.message.includes("DTL-GROSS")),
    ).toBe(true);
  });

  it("seeds from changed copybook lines (the naive patch) reach FORM16 output", () => {
    const seeds = seedsForLines(g, "copybooks/TAXSLAB.cpy", [22, 26]);
    expect(seeds).toEqual(
      expect.arrayContaining(["data:TAXCALC::TAX-SLAB-COUNT", "data:FORM16::TAX-SLAB-COUNT"]),
    );
    const rr = analyzeImpact(g, seeds, a.hazards);
    expect(rr.affected.dataset.map((d) => d.label)).toContain("FORM16OUT");
  });

  it("a change in PAYRPT alone does not reach upstream programs", () => {
    const rr = analyzeImpact(g, ["para:PAYRPT:3100-WRITE-DEPT-LINE"]);
    expect(rr.affected.program.map((p) => p.label)).toEqual(["PAYRPT"]);
    expect(rr.affected.dataset.map((d) => d.label)).toEqual(["DEPTRPT"]);
  });
});
