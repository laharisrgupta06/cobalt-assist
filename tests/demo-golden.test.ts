/**
 * Verifies the committed golden outputs (produced by a real GnuCOBOL run via `pnpm demo:golden`)
 * against an independent TypeScript implementation of the tax rules.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EMP_LAYOUT, F16_LAYOUT, PAY_LAYOUT, computeTax, paise, slice } from "./tax-oracle.js";

const repo = join(import.meta.dirname, "..", "demo-repo");
const lines = (file: string): string[] =>
  readFileSync(join(repo, file), "utf8")
    .split("\n")
    .filter((l) => l.length > 0);

const employees = lines("data/EMPLOYEES.dat").map((l) => slice(l, EMP_LAYOUT));
const payslips = lines("expected/PAYSLIPS.dat").map((l) => slice(l, PAY_LAYOUT));
const form16 = lines("expected/FORM16OUT.dat").map((l) => slice(l, F16_LAYOUT));

const grossMon = (e: Record<string, string>): bigint =>
  paise(e.basic ?? "") + paise(e.hra ?? "") + paise(e.spl ?? "");

describe("demo-repo golden outputs", () => {
  it("has one payslip and one Form 16 record per employee, in input order", () => {
    expect(employees).toHaveLength(20);
    expect(payslips.map((p) => p.id)).toEqual(employees.map((e) => e.id));
    expect(form16.map((f) => f.id)).toEqual(employees.map((e) => e.id));
  });

  it.each(employees.map((e, i) => [e.id, i] as const))(
    "PAYSLIPS matches oracle for %s",
    (_id, i) => {
      const e = employees[i]!;
      const p = payslips[i]!;
      const t = computeTax(grossMon(e));
      expect(p.dept).toBe(e.dept);
      expect(paise(p.grossMon!)).toBe(grossMon(e));
      expect(paise(p.grossAnn!)).toBe(t.grossAnn);
      expect(paise(p.taxable!)).toBe(t.taxable);
      expect(paise(p.tax!)).toBe(t.tax);
      expect(paise(p.cess!)).toBe(t.cess);
      expect(paise(p.tdsMon!)).toBe(t.tdsMon);
      expect(paise(p.netMon!)).toBe(grossMon(e) - t.tdsMon);
    },
  );

  it.each(employees.map((e, i) => [e.id, i] as const))(
    "FORM16OUT matches oracle for %s",
    (_id, i) => {
      const e = employees[i]!;
      const f = form16[i]!;
      const t = computeTax(grossMon(e));
      expect(f.pan).toBe(e.pan);
      expect(paise(f.grossAnn!)).toBe(t.grossAnn);
      expect(paise(f.taxable!)).toBe(t.taxable);
      expect(paise(f.taxOnIncome!)).toBe(t.taxOnIncome);
      expect(paise(f.rebate!)).toBe(t.rebate);
      expect(paise(f.cess!)).toBe(t.cess);
      expect(paise(f.totalTax!)).toBe(t.tax + t.cess);
    },
  );

  it("DEPTRPT totals equal the sum of payslips", () => {
    const report = lines("expected/DEPTRPT.dat");
    const all = report.find((l) => l.startsWith("ALL"));
    expect(all).toBeDefined();
    const nums = (all ?? "").match(/[\d,]+\.\d{2}/g)?.map((n) => BigInt(n.replace(/[,.]/g, "")));
    const sum = (k: string): bigint => payslips.reduce((s, p) => s + paise(p[k]!), 0n);
    expect(nums).toEqual([sum("grossMon"), sum("tdsMon"), sum("netMon")]);
  });

  it("PAYROLL monthly TDS reconciles with Form 16 annual tax (within rounding)", () => {
    payslips.forEach((p, i) => {
      const annual = paise(form16[i]!.totalTax!);
      const diff = paise(p.tdsMon!) * 12n - annual;
      expect(diff >= -6n && diff <= 6n).toBe(true);
    });
  });
});
