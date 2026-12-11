import { describe, expect, it } from "vitest";
import {
  applyReplacements,
  mapResolver,
  parseCopyStatement,
  preprocess,
  tokenize,
} from "../src/index.js";
import { cobol } from "./helpers.js";

const words = (text: string): string[] =>
  tokenize(preprocess("P.cbl", text, mapResolver({})).lines).map((t) => t.upper);

describe("parseCopyStatement", () => {
  it("parses name, library and REPLACING operands", () => {
    const d = parseCopyStatement(
      "COPY CUSTREC OF LIB1 REPLACING ==:PFX:== BY ==WS== LEADING-X BY NEW-X",
    );
    expect(d.name).toBe("CUSTREC");
    expect(d.library).toBe("LIB1");
    expect(d.replacing).toEqual([
      { from: ":PFX:", to: "WS", mode: "pseudo" },
      { from: "LEADING-X", to: "NEW-X", mode: "word" },
    ]);
  });

  it("strips a quoted name's extension", () => {
    expect(parseCopyStatement('COPY "EMPREC.cpy"').name).toBe("EMPREC");
  });
});

describe("applyReplacements", () => {
  it("replaces whole words only in word mode", () => {
    expect(
      applyReplacements("05 AMT PIC 9. 05 AMT-X PIC 9.", [
        { from: "AMT", to: "TOTAL", mode: "word" },
      ]),
    ).toBe("05 TOTAL PIC 9. 05 AMT-X PIC 9.");
  });
  it("replaces tagged partial words in pseudo-text mode", () => {
    expect(
      applyReplacements("05 :P:-NAME PIC X.", [{ from: ":P:", to: "CUST", mode: "pseudo" }]),
    ).toBe("05 CUST-NAME PIC X.");
  });
  it("matches multi-word pseudo-text across whitespace", () => {
    expect(
      applyReplacements("PIC   9(5).", [{ from: "PIC 9(5)", to: "PIC 9(7)", mode: "pseudo" }]),
    ).toBe("PIC 9(7).");
  });
});

describe("preprocess", () => {
  const resolver = mapResolver({
    "cpy/REC.cpy": cobol("01  :T:-REC.", "    05  :T:-ID   PIC X(4).", "    COPY AMT."),
    "cpy/AMT.cpy": cobol("*   AMOUNT FIELD", "    05  :T:-AMT  PIC 9(5)V99."),
    "cpy/LOOP.cpy": cobol("    COPY LOOP."),
  });

  it("expands nested copybooks with REPLACING and keeps origins and copy chains", () => {
    const src = cobol(
      "WORKING-STORAGE SECTION.",
      "COPY REC REPLACING ==:T:== BY ==CUST==.",
      "01  X PIC X.",
    );
    const r = preprocess("P.cbl", src, resolver);
    expect(r.diagnostics).toEqual([]);
    const code = r.lines.filter((l) => l.kind === "code");
    expect(code.map((l) => l.text.trim())).toEqual([
      "WORKING-STORAGE SECTION.",
      "01  CUST-REC.",
      "05  CUST-ID   PIC X(4).",
      "05  CUST-AMT  PIC 9(5)V99.",
      "01  X PIC X.",
    ]);
    const amt = code[3];
    expect(amt?.origin).toEqual({ file: "cpy/AMT.cpy", line: 2 });
    expect(amt?.copyChain).toEqual(["REC", "AMT"]);
    expect(code[4]?.origin).toEqual({ file: "P.cbl", line: 3 });
    expect(r.copies.map((c) => [c.name, c.file])).toEqual([
      ["REC", "cpy/REC.cpy"],
      ["AMT", "cpy/AMT.cpy"],
    ]);
  });

  it("handles a COPY statement spanning lines, with text before and after", () => {
    const src = cobol("FD  F1. COPY REC", "    REPLACING ==:T:== BY ==IN==. 01 Z PIC X.");
    const w = tokenize(preprocess("P.cbl", src, resolver).lines).map((t) => t.upper);
    expect(w.slice(0, 3)).toEqual(["FD", "F1", "."]);
    expect(w).toContain("IN-REC");
    expect(w.slice(-5)).toEqual(["01", "Z", "PIC", "X", "."]);
  });

  it("reports unresolved and recursive copybooks", () => {
    const r = preprocess("P.cbl", cobol("COPY NOPE.", "COPY LOOP."), resolver);
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      "copybook not found: NOPE",
      "recursive COPY of LOOP",
    ]);
  });

  it("does not treat COPY inside literals or hyphenated names as a directive", () => {
    expect(words(cobol('MOVE "COPY X." TO COPY-COUNT.'))).toEqual([
      "MOVE",
      "COPY X.",
      "TO",
      "COPY-COUNT",
      ".",
    ]);
  });
});

describe("tokenize", () => {
  it("keeps PIC strings intact and separates the terminating period", () => {
    expect(words(cobol("05 A PIC Z,ZZZ,ZZ9.99.", "05 B PIC V9(4) VALUE .05."))).toEqual([
      "05",
      "A",
      "PIC",
      "Z,ZZZ,ZZ9.99",
      ".",
      "05",
      "B",
      "PIC",
      "V9(4)",
      "VALUE",
      ".05",
      ".",
    ]);
  });

  it("splits parentheses in procedure text when asked, but not PIC strings", () => {
    const lines = preprocess(
      "P.cbl",
      cobol("05 A PIC 9(3).", "MOVE SLAB-LOWER (SLAB-IX + 1) TO X."),
      mapResolver({}),
    ).lines;
    const t = tokenize(lines, { splitParens: true }).map((x) => x.text);
    expect(t).toContain("9(3)");
    expect(t).toEqual(expect.arrayContaining(["SLAB-LOWER", "(", "SLAB-IX", "+", "1", ")"]));
  });

  it("joins literal continuation lines", () => {
    const src = ["           MOVE 'ABC", "      -    'DEF' TO X.", ""].join("\n");
    const t = tokenize(preprocess("P.cbl", src, mapResolver({})).lines);
    expect(t[1]?.kind).toBe("string");
    expect(t[1]?.text.startsWith("ABC")).toBe(true);
    expect(t[1]?.text.endsWith("DEF")).toBe(true);
  });
});
