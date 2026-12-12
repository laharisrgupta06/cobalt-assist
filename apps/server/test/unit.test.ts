import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkCandidate, confine, parseDiagnostics, PathError } from "../src/index.js";

describe("parseDiagnostics", () => {
  it("parses located errors with paragraph context and general errors", () => {
    const out = [
      "src/TAXCALC.cbl: in paragraph '2100-TAX-ONE-SLAB':",
      "src/TAXCALC.cbl:45: error: 'WS-X' is not defined",
      "   44 |        COMPUTE WS-PORTION = WS-UPPER - SLAB-LOWER (SLAB-IX)",
      "copybooks/TAXSLAB.cpy:7: warning: some warning",
      "cobc: error: file 'NOPE.cbl' does not exist",
    ].join("\n");
    expect(parseDiagnostics(out)).toEqual([
      {
        severity: "error",
        message: "'WS-X' is not defined",
        file: "src/TAXCALC.cbl",
        line: 45,
        context: "paragraph 2100-TAX-ONE-SLAB",
      },
      {
        severity: "warning",
        message: "some warning",
        file: "copybooks/TAXSLAB.cpy",
        line: 7,
        context: "paragraph 2100-TAX-ONE-SLAB",
      },
      { severity: "error", message: "file 'NOPE.cbl' does not exist" },
    ]);
  });
});

describe("confine", () => {
  it("allows paths inside the root and rejects escapes", () => {
    expect(confine("/w/repo", "src/A.cbl")).toBe(resolve("/w/repo/src/A.cbl"));
    for (const bad of ["../x", "src/../../x", "/etc/passwd", "a\0b"])
      expect(() => confine("/w/repo", bad)).toThrow(PathError);
  });
});

const prog = (body: string[]): string =>
  [
    "IDENTIFICATION DIVISION.",
    "PROGRAM-ID. P.",
    "ENVIRONMENT DIVISION.",
    "INPUT-OUTPUT SECTION.",
    "FILE-CONTROL.",
    '    SELECT F ASSIGN TO "OUTDD".',
    "DATA DIVISION.",
    "WORKING-STORAGE SECTION.",
    "01 PGM PIC X(8).",
    "PROCEDURE DIVISION.",
    ...body,
    "    STOP RUN.",
  ]
    .map((l) => `       ${l}`)
    .join("\n");

describe("denylist", () => {
  const base = { "src/P.cbl": prog(['    CALL "SUB"']) };
  it("passes plain programs", () => {
    expect(checkCandidate(base, base)).toEqual([]);
  });
  it("blocks OS calls", () => {
    const f = checkCandidate({ "src/P.cbl": prog(['    CALL "SYSTEM" USING PGM']) }, base);
    expect(f.map((x) => x.rule)).toEqual(["DENIED_CALL"]);
    expect(f[0]?.origin.line).toBe(11);
  });
  it("blocks absolute ASSIGN paths", () => {
    const src = prog([]).replace('ASSIGN TO "OUTDD"', 'ASSIGN TO "/tmp/x"');
    expect(checkCandidate({ "src/P.cbl": src }, base).map((x) => x.rule)).toEqual([
      "ABSOLUTE_ASSIGN",
    ]);
  });
  it("blocks new dynamic CALLs but allows ones already in the baseline", () => {
    const dyn = { "src/P.cbl": prog(["    CALL PGM"]) };
    expect(checkCandidate(dyn, base).map((x) => x.rule)).toEqual(["DYNAMIC_CALL"]);
    expect(checkCandidate(dyn, dyn)).toEqual([]);
  });
});
