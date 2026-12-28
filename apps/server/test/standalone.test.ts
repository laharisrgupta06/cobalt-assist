/** What an imported project can build and run, worked out from its sources alone. Nothing is compiled here. */
import { describe, expect, it } from "vitest";
import { planBuild } from "../src/cobc/standalone.js";

const cobol = (id: string, body: string[] = [], data: string[] = [], using = "") =>
  [
    "       IDENTIFICATION DIVISION.",
    `       PROGRAM-ID. ${id}.`,
    ...(data.length ? ["       DATA DIVISION.", "       WORKING-STORAGE SECTION.", ...data] : []),
    `       PROCEDURE DIVISION${using}.`,
    ...body.map((l) => "           " + l),
    "           GOBACK.",
    "",
  ].join("\n");
const book = "       01 CASH PIC 9(5)V99.\n";

describe("what an import can build", () => {
  it("finds main programs, everything they call and their copybooks", () => {
    const plan = planBuild({
      "main prog.cbl": cobol("MAINP", ['CALL "first".'], ["       COPY money."]),
      "lib/a/first.cob": cobol("FIRST", ['CALL "SECOND".']),
      "lib/b/second.COBOL": cobol("SECOND", [], ["       COPY RATES."]),
      "books/Money.CoPy": book,
      "books/rates.cpy": book.replace("CASH", "RATE"),
      "books/unused name.cpy": book,
      "lib/spare.cbl": cobol("SPARE", [], [], " USING X"),
      "cobalt.json": '{"cobcFlags":["-unsafe"]}',
    });
    expect(plan.mains).toEqual([
      {
        file: "main prog.cbl",
        sources: ["main prog.cbl", "lib/a/first.cob", "lib/b/second.COBOL"],
        books: ["books/Money.CoPy", "books/rates.cpy"],
        problems: [],
      },
    ]);
    // Nothing calls it, but it needs parameters, so it can only be checked.
    expect(plan.others.map((u) => u.file)).toEqual(["lib/spare.cbl"]);
  });
  it("survives programs that call each other or themselves", () => {
    const { mains, others } = planBuild({
      "A.cbl": cobol("A", ['CALL "B".']),
      "B.cbl": cobol("B", ['CALL "A".']),
      "SELF.cbl": cobol("SELF", ['CALL "SELF".']),
    });
    expect(mains.map((u) => u.sources)).toEqual([["SELF.cbl"]]);
    expect(others.map((u) => u.file)).toEqual(["A.cbl", "B.cbl"]);
  });
  it.each([
    ['COPY "books/MONEY.cpy".', { "books/MONEY.cpy": book }, /names a folder or library/],
    ["COPY MONEY OF LIB.", { "MONEY.cpy": book }, /names a folder or library/],
    ["COPY MONEY.", { "a/MONEY.cpy": book, "b/money.copy": book }, /More than one copybook/],
    ['COPY "MY BOOK".', { "MY BOOK.cpy": book }, /use only letters/],
  ])("says what stops the build, with its line: %s", (copy, books, message) => {
    const files: Record<string, string> = { "M.cbl": cobol("M", [], ["       " + copy]), ...books };
    const [unit] = planBuild(files).mains;
    expect(unit!.problems).toEqual([
      { file: "M.cbl", line: 5, message: expect.stringMatching(message) },
    ]);
  });
  it("does not guess between two programs with the same name", () => {
    const plan = planBuild({
      "M.cbl": cobol("M", ['CALL "SUB".']),
      "old/SUB.cbl": cobol("SUB"),
      "new/SUB.cbl": cobol("SUB"),
    });
    expect(plan.mains[0]!.problems).toEqual([
      {
        file: "M.cbl",
        line: 4,
        message: "More than one program is called SUB: new/SUB.cbl, old/SUB.cbl",
      },
    ]);
  });
});
