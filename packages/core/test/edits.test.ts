import { describe, expect, it } from "vitest";
import { applyEdits } from "../src/index.js";

const file = ["       01  A PIC 9.", "       01  B PIC 9.", "       01  C PIC 9.", ""].join("\n");

describe("applyEdits", () => {
  it("applies an exactly anchored edit and formats the replacement", () => {
    const r = applyEdits({ "x.cpy": file }, [
      {
        file: "x.cpy",
        startLine: 2,
        endLine: 2,
        originalText: "01  B PIC 9.",
        replacement: "01 b pic 99.",
      },
    ]);
    expect(r.results[0]).toMatchObject({ status: "applied", startLine: 2, endLine: 2 });
    expect(r.changes["x.cpy"]).toBe(
      "       01  A PIC 9.\n       01 B PIC 99.\n       01  C PIC 9.\n",
    );
  });

  it("relocates an edit whose line numbers are off but whose text is unique", () => {
    const r = applyEdits({ "x.cpy": file }, [
      {
        file: "x.cpy",
        startLine: 1,
        endLine: 1,
        originalText: "3|       01  C PIC 9.",
        replacement: "01 C PIC 999.",
      },
    ]);
    expect(r.results[0]).toMatchObject({ status: "relocated", startLine: 3 });
    expect(r.changes["x.cpy"]?.split("\n")[2]).toBe("       01 C PIC 999.");
  });

  it("rejects unknown files, mismatched anchors and overlapping edits", () => {
    const r = applyEdits({ "x.cpy": file }, [
      { file: "nope.cpy", startLine: 1, endLine: 1, originalText: "x", replacement: "y" },
      { file: "x.cpy", startLine: 1, endLine: 1, originalText: "01 Z PIC 9.", replacement: "y" },
      {
        file: "x.cpy",
        startLine: 1,
        endLine: 2,
        originalText: "01 A PIC 9.\n01 B PIC 9.",
        replacement: "01 AB PIC 9.",
      },
      {
        file: "x.cpy",
        startLine: 2,
        endLine: 2,
        originalText: "01 B PIC 9.",
        replacement: "01 BB PIC 9.",
      },
    ]);
    expect(r.results.map((x) => [x.status, x.reason])).toEqual([
      ["rejected", "unknown file nope.cpy"],
      ["rejected", "originalText does not match the file"],
      ["applied", undefined],
      ["rejected", "overlaps another edit"],
    ]);
  });

  it("supports pure insertions", () => {
    const r = applyEdits({ "x.cpy": file }, [
      { file: "x.cpy", startLine: 2, endLine: 1, originalText: "", replacement: "01 NEW PIC X." },
    ]);
    expect(r.changes["x.cpy"]?.split("\n").slice(0, 3)).toEqual([
      "       01  A PIC 9.",
      "       01 NEW PIC X.",
      "       01  B PIC 9.",
    ]);
  });
});

describe("applyEdits column alignment", () => {
  const cpy = ["           05  A PIC 9.", "           05  B PIC 9.", ""].join("\n");
  it("re-aligns replacements copied from columns 7-72 back to the file's columns", () => {
    // Model copied "     05  B PIC 9." (from the context view, 5 spaces) and indented its new lines the same way.
    const r = applyEdits({ "x.cpy": cpy }, [
      {
        file: "x.cpy",
        startLine: 2,
        endLine: 2,
        originalText: "     05  B PIC 9.",
        replacement: "     05  B PIC 9.\n     05  C PIC 9.",
      },
    ]);
    expect(r.changes["x.cpy"]?.split("\n").slice(1, 3)).toEqual([
      "           05  B PIC 9.",
      "           05  C PIC 9.",
    ]);
  });
  it("keeps relative indentation of nested lines", () => {
    const prog = [
      "       P.",
      "           IF A > 1",
      "               MOVE 1 TO B",
      "           END-IF.",
      "",
    ].join("\n");
    const r = applyEdits({ "p.cbl": prog }, [
      {
        file: "p.cbl",
        startLine: 3,
        endLine: 3,
        originalText: "         MOVE 1 TO B",
        replacement: "         MOVE 2 TO B\n         ADD 1 TO C",
      },
    ]);
    expect(r.changes["p.cbl"]?.split("\n").slice(2, 4)).toEqual([
      "               MOVE 2 TO B",
      "               ADD 1 TO C",
    ]);
  });
});
