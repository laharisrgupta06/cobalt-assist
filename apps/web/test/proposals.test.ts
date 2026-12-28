/**
 * Inline AI editing logic: the line diff behind the preview, and the rules for applying and undoing
 * proposals on the local working copy.
 */
import { describe, expect, it } from "vitest";
import type { ProposalV1 } from "../src/api/v1";
import { diffLines, splitLines } from "../src/ide/lineDiff";
import { lineLengthIn, trimSelection } from "../src/ide/selection";
import { parseTabId, tabId, tabTitle } from "../src/ide/tabs";
import {
  applied,
  conflicts,
  createdFiles,
  hunksFor,
  lineStats,
  previewLines,
  proposalFiles,
  undoConflicts,
  unloaded,
} from "../src/ide/proposals";

const L = (s: string) => s.split("");

describe("line diff", () => {
  it("finds nothing for equal text", () => {
    expect(diffLines(L("abc"), L("abc"))).toEqual([]);
  });

  it("reports a replaced line in place", () => {
    expect(diffLines(L("abcd"), L("abXd"))).toEqual([{ aStart: 2, aEnd: 3, bStart: 2, bEnd: 3 }]);
  });

  it("reports pure insertions and deletions", () => {
    expect(diffLines(L("ad"), L("abcd"))).toEqual([{ aStart: 1, aEnd: 1, bStart: 1, bEnd: 3 }]);
    expect(diffLines(L("abcd"), L("ad"))).toEqual([{ aStart: 1, aEnd: 3, bStart: 1, bEnd: 1 }]);
  });

  it("keeps separate hunks apart", () => {
    expect(diffLines(L("abcdef"), L("aXcdeY"))).toEqual([
      { aStart: 1, aEnd: 2, bStart: 1, bEnd: 2 },
      { aStart: 5, aEnd: 6, bStart: 5, bEnd: 6 },
    ]);
  });

  it("rebuilds the new text from the hunks", () => {
    const a = L("the quick brown fox");
    const b = L("the slow brown cat!");
    const out: string[] = [];
    let i = 0;
    for (const h of diffLines(a, b)) {
      out.push(...a.slice(i, h.aStart), ...b.slice(h.bStart, h.bEnd));
      i = h.aEnd;
    }
    out.push(...a.slice(i));
    expect(out.join("")).toBe(b.join(""));
  });

  it("splits CRLF and LF alike", () => {
    expect(splitLines("a\r\nb\nc")).toEqual(["a", "b", "c"]);
  });
});

const proposal = (over: Partial<ProposalV1> = {}) =>
  ({
    id: "P1",
    summary: "Add the cess",
    instruction: "add cess",
    filePath: "src/A.cbl",
    originals: { "src/A.cbl": "one\ntwo\nthree", "src/B.cpy": "copy" },
    changes: { "src/A.cbl": "one\nTWO\nthree", "src/B.cpy": "copy\nmore" },
    ...over,
  }) as ProposalV1;

describe("proposals", () => {
  it("lists the focus file first", () => {
    expect(proposalFiles(proposal({ filePath: "src/B.cpy" }))).toEqual(["src/B.cpy", "src/A.cbl"]);
  });

  it("applies only where the working copy matches what the model read", () => {
    const p = proposal();
    const files: Record<string, string> = { "src/A.cbl": "one\ntwo\nthree", "src/B.cpy": "copy" };
    expect(conflicts(p, (f) => files[f])).toEqual([]);
    files["src/A.cbl"] = "one\ntwo (edited)\nthree";
    expect(conflicts(p, (f) => files[f])).toEqual(["src/A.cbl"]);
  });

  it("waits for files that are not loaded", () => {
    expect(unloaded(proposal(), (f) => (f === "src/A.cbl" ? "x" : undefined))).toEqual([
      "src/B.cpy",
    ]);
  });

  it("knows a file it creates, which the server sends with an empty original", () => {
    const p = proposal({
      originals: { "src/A.cbl": "one\ntwo\nthree", "copybooks/NEW.cpy": "" },
      changes: { "src/A.cbl": "one\nTWO\nthree", "copybooks/NEW.cpy": "new" },
      newFiles: ["copybooks/NEW.cpy"],
    });
    const files: Record<string, string> = { "src/A.cbl": "one\ntwo\nthree" };
    const read = (f: string) => files[f];
    expect(createdFiles(p)).toEqual(["copybooks/NEW.cpy"]);
    expect(unloaded(p, read)).toEqual([]);
    expect(conflicts(p, read)).toEqual([]);
    expect(previewLines(p, "copybooks/NEW.cpy").isNew).toBe(true);
    // Undo removes the file again, instead of leaving it empty.
    expect(applied(p, read).files["copybooks/NEW.cpy"]).toEqual({
      before: "",
      after: "new",
      created: true,
    });
    files["copybooks/NEW.cpy"] = "";
    expect(conflicts(p, read)).toEqual(["copybooks/NEW.cpy"]);
    expect(createdFiles(proposal())).toEqual([]);
  });

  it("records what it replaced, and blocks undo after later edits", () => {
    const files: Record<string, string> = { "src/A.cbl": "one\ntwo\nthree", "src/B.cpy": "copy" };
    const p = proposal();
    const rec = applied(p, (f) => files[f], new Date("2026-12-22T10:00:00Z"));
    expect(rec.files["src/A.cbl"]).toEqual({ before: "one\ntwo\nthree", after: "one\nTWO\nthree" });
    Object.assign(files, p.changes);
    expect(undoConflicts(rec, (f) => files[f])).toEqual([]);
    files["src/B.cpy"] = "changed again";
    expect(undoConflicts(rec, (f) => files[f])).toEqual(["src/B.cpy"]);
  });

  it("counts added and removed lines per file", () => {
    expect(lineStats(hunksFor(proposal(), "src/A.cbl"))).toEqual({ added: 1, removed: 1 });
    expect(lineStats(hunksFor(proposal(), "src/B.cpy"))).toEqual({ added: 1, removed: 0 });
    expect(hunksFor(proposal(), "src/C.cbl")).toEqual([]);
  });
});

describe("selection and review tabs", () => {
  const len = (n: number) => [10, 20, 30][n - 1] ?? 0;

  it("ends a whole-line selection on its last selected line", () => {
    expect(trimSelection({ startLine: 1, startColumn: 1, endLine: 3, endColumn: 1 }, len)).toEqual({
      startLine: 1,
      startColumn: 1,
      endLine: 2,
      endColumn: 21,
    });
  });

  it("ends at the last character of a line, whatever the file's line ends are", () => {
    const all = { startLine: 1, startColumn: 1, endLine: 3, endColumn: 1 };
    for (const text of ["MOVE A\nGOBACK.\n", "MOVE A\r\nGOBACK.\r\n"])
      expect(trimSelection(all, lineLengthIn(text))).toMatchObject({ endLine: 2, endColumn: 8 });
    expect(lineLengthIn("A")(9)).toBe(0);
  });

  it("leaves partial and single-line selections alone", () => {
    const partial = { startLine: 1, startColumn: 3, endLine: 2, endColumn: 5 };
    const caret = { startLine: 2, startColumn: 1, endLine: 2, endColumn: 1 };
    expect(trimSelection(partial, len)).toBe(partial);
    expect(trimSelection(caret, len)).toBe(caret);
  });

  it("round-trips a review tab and names it", () => {
    const t = { kind: "review" as const, path: "src/PAYROLL.cbl" };
    expect(parseTabId(tabId(t))).toEqual(t);
    expect(tabTitle(t)).toBe("PAYROLL.cbl ↔ AI proposal");
  });
});
