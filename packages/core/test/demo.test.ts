/**
 * Core analyzer against the real demo repository.
 */
import { describe, expect, it } from "vitest";
import {
  buildCopybookModel,
  buildProgramModel,
  decodeRecord,
  findItem,
  type ProgramModel,
} from "../src/index.js";
import { EMP_LAYOUT, F16_LAYOUT, PAY_LAYOUT, slice } from "../../../tests/tax-oracle.js";
import { demoCopybooks, demoFile, demoResolver } from "./helpers.js";

const programs = ["PAYROLL", "TAXCALC", "FORM16", "PAYRPT"] as const;
const build = (p: string, resolverOverrides: Record<string, string> = {}): ProgramModel =>
  buildProgramModel(`src/${p}.cbl`, demoFile(`src/${p}.cbl`), demoResolver(resolverOverrides));
const lines = (rel: string): string[] =>
  demoFile(rel)
    .split("\n")
    .filter((l) => l.length > 0);

describe("demo programs", () => {
  it.each(programs)("%s builds without diagnostics", (p) => {
    const m = build(p);
    expect(m.diagnostics).toEqual([]);
    expect(m.programId).toBe(p);
    expect(m.procedureStart).toBeGreaterThan(0);
  });

  it("resolves the copybooks each program includes", () => {
    const copies = Object.fromEntries(programs.map((p) => [p, build(p).copies.map((c) => c.file)]));
    expect(copies).toEqual({
      PAYROLL: ["copybooks/EMPREC.cpy", "copybooks/PAYREC.cpy"],
      TAXCALC: ["copybooks/TAXSLAB.cpy"],
      FORM16: ["copybooks/EMPREC.cpy", "copybooks/TAXSLAB.cpy"],
      PAYRPT: ["copybooks/PAYREC.cpy"],
    });
  });

  it("reads FILE-CONTROL, FD records and PROCEDURE DIVISION USING", () => {
    const payroll = build("PAYROLL");
    expect(payroll.selects.map((s) => [s.name, s.assign, s.organization, s.fileStatus])).toEqual([
      ["EMP-FILE", "EMPIN", "LINE SEQUENTIAL", "WS-EMP-STATUS"],
      ["PAY-FILE", "PAYOUT", "LINE SEQUENTIAL", "WS-PAY-STATUS"],
    ]);
    expect(payroll.data.fds.map((f) => [f.name, f.recordIds])).toEqual([
      ["EMP-FILE", ["PAYROLL::EMP-REC"]],
      ["PAY-FILE", ["PAYROLL::PAY-REC"]],
    ]);
    expect(build("TAXCALC").procedureUsing).toEqual(["LK-GROSS-ANN", "LK-TAX-RESULT"]);
    const eof = findItem(payroll.data, "WS-EOF-FLAG")[0];
    expect(eof?.conditions.map((c) => c.name)).toEqual(["WS-EOF"]);
  });

  it("points copybook fields at their copybook line, not the program line", () => {
    const lower = findItem(build("FORM16").data, "SLAB-LOWER")[0];
    expect(lower?.origin).toEqual({ file: "copybooks/TAXSLAB.cpy", line: 24 });
    expect(lower?.copyChain).toEqual(["TAXSLAB"]);
    expect(lower?.section).toBe("working-storage");
    const inline = findItem(build("FORM16").data, "F16-TOTAL-TAX")[0];
    expect(inline?.origin).toEqual({ file: "src/FORM16.cbl", line: 28 });
    expect(inline?.copyChain).toEqual([]);
  });

  it("computes record sizes", () => {
    const f16 = build("FORM16");
    const size = (name: string) => findItem(f16.data, name)[0]?.size;
    expect(size("EMP-REC")).toBe(67);
    expect(size("F16-REC")).toBe(80);
    expect(size("TAX-SLAB-VALUES")).toBe(7 * 15);
    expect(size("TAX-SLAB-TABLE")).toBe(7 * 15);
    expect(findItem(build("PAYROLL").data, "PAY-REC")[0]?.size).toBe(79);
  });
});

describe("TAXSLAB constant table", () => {
  it("decodes to the 7 baseline slabs in TAXCALC and FORM16", () => {
    for (const p of ["TAXCALC", "FORM16"]) {
      const [t] = build(p).constantTables;
      expect(t?.name).toBe("TAX-SLAB");
      expect(t?.rows).toEqual([
        { "SLAB-LOWER": "0.00", "SLAB-RATE": "0.0000" },
        { "SLAB-LOWER": "400000.00", "SLAB-RATE": "0.0500" },
        { "SLAB-LOWER": "800000.00", "SLAB-RATE": "0.1000" },
        { "SLAB-LOWER": "1200000.00", "SLAB-RATE": "0.1500" },
        { "SLAB-LOWER": "1600000.00", "SLAB-RATE": "0.2000" },
        { "SLAB-LOWER": "2000000.00", "SLAB-RATE": "0.2500" },
        { "SLAB-LOWER": "2400000.00", "SLAB-RATE": "0.3000" },
      ]);
      expect(t?.origin).toEqual({ file: "copybooks/TAXSLAB.cpy", line: 22 });
    }
  });

  it("decodes 8 slabs after the Budget 2027 copybook edit", () => {
    const naive = demoFile("copybooks/TAXSLAB.cpy")
      .replace(
        "           05  FILLER              PIC V9(4)   VALUE .30.\n",
        "           05  FILLER              PIC V9(4)   VALUE .30.\n" +
          "           05  FILLER              PIC 9(9)V99 VALUE 3000000.\n" +
          "           05  FILLER              PIC V9(4)   VALUE .35.\n",
      )
      .replace("OCCURS 7 TIMES", "OCCURS 8 TIMES");
    const m = buildCopybookModel("copybooks/TAXSLAB.cpy", naive, demoResolver());
    const rows = m.constantTables[0]?.rows ?? [];
    expect(rows).toHaveLength(8);
    expect(rows[7]).toEqual({ "SLAB-LOWER": "3000000.00", "SLAB-RATE": "0.3500" });
  });
});

describe("record decoding against golden outputs", () => {
  const cpy = demoCopybooks();
  const layoutOf = (file: string) => buildCopybookModel(file, cpy[file] as string, demoResolver());

  it("decodes every EMPLOYEES record like an independent fixed-width slicer", () => {
    const m = layoutOf("copybooks/EMPREC.cpy");
    for (const l of lines("data/EMPLOYEES.dat")) {
      const f = decodeRecord(m.data, m.data.recordIds[0] as string, l);
      const s = slice(l, EMP_LAYOUT);
      expect(f.find((x) => x.name === "EMP-ID")?.value).toBe(s.id?.trimEnd());
      expect(f.find((x) => x.name === "EMP-BASIC-MON")?.value).toBe(
        (Number(s.basic) / 100).toFixed(2),
      );
    }
  });

  it("decodes PAYSLIPS (copybook layout) and FORM16OUT (inline FD layout)", () => {
    const pay = layoutOf("copybooks/PAYREC.cpy");
    for (const l of lines("expected/PAYSLIPS.dat")) {
      const f = decodeRecord(pay.data, pay.data.recordIds[0] as string, l);
      expect(f).toHaveLength(9);
      expect(f.find((x) => x.name === "PAY-TDS-MON")?.value).toBe(
        (Number(slice(l, PAY_LAYOUT).tdsMon) / 100).toFixed(2),
      );
    }
    const f16 = build("FORM16");
    const recId = findItem(f16.data, "F16-REC")[0]?.id as string;
    for (const l of lines("expected/FORM16OUT.dat")) {
      const f = decodeRecord(f16.data, recId, l);
      expect(f.map((x) => x.name)).toEqual([
        "F16-EMP-ID",
        "F16-PAN",
        "F16-GROSS-ANN",
        "F16-TAXABLE-ANN",
        "F16-TAX-ON-INCOME",
        "F16-REBATE-87A",
        "F16-CESS",
        "F16-TOTAL-TAX",
      ]);
      expect(f.find((x) => x.name === "F16-TOTAL-TAX")?.value).toBe(
        (Number(slice(l, F16_LAYOUT).totalTax) / 100).toFixed(2),
      );
    }
  });
});
