import { describe, expect, it } from "vitest";
import {
  analyzeRepo,
  mapResolver,
  buildProgramModel,
  parseProcedure,
  type Stmt,
} from "../src/index.js";
import { cobol, demoAnalysis } from "./helpers.js";

const a = demoAnalysis();
const proc = (p: string) => a.programs.find((x) => x.model.programId === p)!.proc;
const stmt = (p: string, line: number, verb?: string): Stmt =>
  proc(p)
    .paragraphs.flatMap((x) => x.stmts)
    .find((s) => s.origin.line === line && (!verb || s.verb === verb))!;
const names = (refs: { name: string }[]) => refs.map((r) => r.name);

describe("procedure parsing (demo)", () => {
  it("finds every paragraph with its line range and no diagnostics", () => {
    expect(a.diagnostics).toEqual([]);
    expect(proc("TAXCALC").paragraphs.map((p) => [p.name, p.origin.line, p.endLine])).toEqual([
      ["0000-MAIN", 22, 28],
      ["1000-COMPUTE-TAXABLE", 29, 35],
      ["2000-COMPUTE-SLAB-TAX", 36, 39],
      ["2100-TAX-ONE-SLAB", 40, 55],
      ["3000-APPLY-REBATE", 56, 61],
      ["4000-COMPUTE-CESS-TDS", 62, 65],
    ]);
  });

  it("extracts reads, writes and data flow for arithmetic", () => {
    const tds = stmt("TAXCALC", 64, "COMPUTE");
    expect(names(tds.writes)).toEqual(["LK-TDS-MON"]);
    expect(names(tds.reads)).toEqual(["LK-TAX-ANN", "LK-CESS-ANN"]);
    expect(tds.flows).toHaveLength(2);
    const add = proc("TAXCALC")
      .paragraphs.flatMap((p) => p.stmts)
      .find((s) => s.verb === "ADD")!;
    expect(names(add.writes)).toEqual(["LK-TAX-ANN"]);
    expect(names(add.reads)).toEqual(["WS-SLAB-TAX", "LK-TAX-ANN"]);
  });

  it("treats subscripts as reads but not as data sources", () => {
    const mv = proc("FORM16")
      .paragraphs.find((p) => p.name === "SLAB-CALC")!
      .stmts.find((s) => s.verb === "MOVE")!;
    expect(names(mv.writes)).toEqual(["WS-UPPER"]);
    expect(names(mv.reads)).toEqual(["SLAB-LOWER", "SLAB-IX"]);
    expect(mv.flows.map(([f]) => f)).toEqual(["FORM16::TAX-SLAB-TABLE.TAX-SLAB.SLAB-LOWER"]);
  });

  it("recognises PERFORM targets, VARYING and UNTIL conditions", () => {
    const p = proc("FORM16")
      .paragraphs.find((x) => x.name === "EMP-LOOP")!
      .stmts.find((s) => s.verb === "PERFORM")!;
    expect(p.perform).toMatchObject({ target: "SLAB-CALC", varying: "SLAB-IX", inline: false });
    expect(p.condition?.map((t) => t.text)).toEqual(["SLAB-IX", ">", "7"]);
    const inline = proc("PAYRPT").paragraphs.find((x) => x.name === "2000-ACCUMULATE")!.stmts[1]!;
    expect(inline.perform).toMatchObject({ inline: true, varying: "DEPT-IX" });
  });

  it("captures CALL USING, file OPEN modes and READ into FD records", () => {
    const call = proc("PAYROLL")
      .paragraphs.flatMap((p) => p.stmts)
      .find((s) => s.verb === "CALL")!;
    expect(call.call).toMatchObject({ target: "TAXCALC", dynamic: false });
    expect(names(call.call!.using)).toEqual(["WS-GROSS-ANN", "WS-TAX-RESULT"]);
    const open = proc("FORM16").paragraphs[0]!.stmts[0]!;
    expect(open.files).toEqual([
      { name: "EMP-FILE", mode: "input" },
      { name: "F16-FILE", mode: "output" },
    ]);
    const read = proc("PAYROLL")
      .paragraphs.flatMap((p) => p.stmts)
      .find((s) => s.verb === "READ")!;
    expect(names(read.writes)).toEqual(["EMP-REC"]);
  });

  it("splits nested statements in IF/ELSE and AT END phrases", () => {
    const src = cobol(
      "IDENTIFICATION DIVISION.",
      "PROGRAM-ID. T.",
      "DATA DIVISION.",
      "WORKING-STORAGE SECTION.",
      "01 A PIC 9. 01 B PIC 9. 01 C PIC 9.",
      "PROCEDURE DIVISION.",
      "MAIN-PARA.",
      "    IF A > 1 MOVE 1 TO B ELSE ADD A TO C END-IF",
      "    STOP RUN.",
    );
    const p = parseProcedure(buildProgramModel("T.cbl", src, mapResolver({})));
    expect(p.paragraphs[0]!.stmts.map((s) => s.verb)).toEqual(["IF", "MOVE", "ADD", "STOP"]);
    expect(analyzeRepo({ "T.cbl": src }).diagnostics).toEqual([]);
  });
});
