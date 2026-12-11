import { describe, expect, it } from "vitest";
import { decodePic, describePic, expandPic, storageSize } from "../src/index.js";

describe("decodePic", () => {
  it.each([
    ["9(9)V99", "numeric", 9, 2, false, 11],
    ["S9(5)V99", "numeric", 5, 2, true, 7],
    ["V9(4)", "numeric", 0, 4, false, 4],
    ["9(2)", "numeric", 2, 0, false, 2],
    ["X(20)", "alphanumeric", 0, 0, false, 20],
    ["A(3)", "alphabetic", 0, 0, false, 3],
    ["Z,ZZZ,ZZ9.99", "numeric-edited", 7, 2, false, 12],
    ["ZZZZ9", "numeric-edited", 5, 0, false, 5],
    ["-(5)9.99", "numeric-edited", 5, 2, false, 9],
    ["9(5).99CR", "numeric-edited", 5, 2, false, 10],
    ["XX/XX", "alphanumeric-edited", 0, 0, false, 5],
  ] as const)(
    "%s → %s int=%i dec=%i signed=%s len=%i",
    (pic, category, intDigits, decDigits, signed, len) => {
      const p = decodePic(pic);
      expect(p.category).toBe(category);
      expect(p.intDigits).toBe(intDigits);
      expect(p.decDigits).toBe(decDigits);
      expect(p.signed).toBe(signed);
      expect(p.displayLength).toBe(len);
    },
  );

  it("expands repetitions", () => {
    expect(expandPic("x(3)9(2)v9")).toBe("XXX99V9");
  });

  it("rejects an empty PICTURE", () => {
    expect(() => decodePic(" ")).toThrow();
  });
});

describe("storageSize", () => {
  it("computes sizes per usage", () => {
    const p = decodePic("S9(7)V99");
    expect(storageSize(p, "DISPLAY")).toBe(9);
    expect(storageSize(p, "COMP-3")).toBe(5);
    expect(storageSize(p, "COMP")).toBe(4);
    expect(storageSize(decodePic("9(4)"), "BINARY")).toBe(2);
    expect(storageSize(decodePic("9(12)"), "COMP")).toBe(8);
  });

  it("describes a PIC in plain words", () => {
    expect(describePic(decodePic("9(9)V99"))).toBe(
      "numeric, 9 integer + 2 decimal digits, 11 bytes",
    );
  });
});
