import { describe, expect, it } from "vitest";
import { applyFilePatch, diffLines, parsePatch, PatchError, unifiedDiff } from "../src/index.js";
import { demoFile } from "./helpers.js";

describe("unified diff round trip", () => {
  const cases: [string, string][] = [
    ["a\nb\nc\n", "a\nB\nc\n"],
    ["a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n", "a\nb\nX\nd\ne\nf\ng\nh\nY\nj\nZ\n"],
    ["", "new\n"],
    ["x\ny\n", "y\n"],
  ];
  it.each(cases)("diff then apply reproduces the target (%#)", (before, after) => {
    const patch = parsePatch(unifiedDiff("f.txt", before, after));
    expect(patch).toHaveLength(1);
    expect(applyFilePatch(before, patch[0]!)).toBe(after);
  });

  it("returns an empty diff for identical text", () => {
    expect(unifiedDiff("f", "a\n", "a\n")).toBe("");
    expect(diffLines(["a"], ["a"])).toEqual([{ kind: "same", text: "a", a: 1, b: 1 }]);
  });
});

describe("scenario patches", () => {
  it("applies naive.patch to TAXSLAB.cpy", () => {
    const [p] = parsePatch(demoFile("scenarios/budget-2027/naive.patch"));
    expect(p?.path).toBe("copybooks/TAXSLAB.cpy");
    const out = applyFilePatch(demoFile("copybooks/TAXSLAB.cpy"), p!);
    expect(out).toContain("OCCURS 8 TIMES");
    expect(out).toContain("VALUE 3000000.");
  });

  it("applies reference.patch to both files", () => {
    const files = parsePatch(demoFile("scenarios/budget-2027/reference.patch"));
    expect(files.map((f) => f.path)).toEqual(["copybooks/TAXSLAB.cpy", "src/FORM16.cbl"]);
    const form16 = applyFilePatch(demoFile("src/FORM16.cbl"), files[1]!);
    expect(form16).toContain("UNTIL SLAB-IX > TAX-SLAB-COUNT");
    expect(form16).not.toMatch(/SLAB-IX [<>] 7/);
  });

  it("refuses a hunk whose context is absent", () => {
    const [p] = parsePatch(demoFile("scenarios/budget-2027/naive.patch"));
    expect(() => applyFilePatch("unrelated\ntext\n", p!)).toThrow(PatchError);
  });
});
