/** What the safety check says about imported code before it runs, and about what an AI edit adds to it. */
import { describe, expect, it } from "vitest";
import { checkAdded, checkRun } from "../src/cobc/denylist.js";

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

describe("what must change before an import may run", () => {
  const run = (body: string[], more: Record<string, string> = {}) =>
    checkRun({ "M.cbl": cobol("M", body), ...more }).map((f) => [f.rule, f.origin.line]);
  it("allows the project's own programs and routines that only compute", () => {
    expect(run(['CALL "SUB".', 'CALL "C$SLEEP" USING 1.'], { "S.cbl": cobol("SUB") })).toEqual([]);
  });
  it.each([
    ["a system routine", ['CALL "SYSTEM" USING "id".'], "DENIED_CALL"],
    [
      "the same in lower case, which reaches the C library",
      ['CALL "system" USING "id".'],
      "DENIED_CALL",
    ],
    ["a C library function", ['CALL "unlink" USING "x".'], "UNKNOWN_CALL"],
    ["a program that is not there", ['CALL "ABSENT".'], "UNKNOWN_CALL"],
    ["a target chosen while running", ["CALL WS-NAME."], "DYNAMIC_CALL"],
    ["a name in two parts", ['CALL "SYS" & "TEM".'], "DYNAMIC_CALL"],
    ["a name after a calling convention", ['CALL STATIC "SYSTEM".'], "DYNAMIC_CALL"],
    ["a changed setting", ['SET ENVIRONMENT "DD_A" TO "/etc/x".'], "DYNAMIC_ASSIGN"],
    ["the older way to change one", ['DISPLAY "/x" UPON ENVIRONMENT-VALUE.'], "DYNAMIC_ASSIGN"],
    ["text replaced later", ["REPLACE ==X== BY ==CALL==."], "UNREADABLE"],
    ["free format, which this check cannot read", [">>SOURCE FORMAT IS FREE"], "UNREADABLE"],
  ])("refuses %s", (_, body, rule) => {
    expect(run(body)).toEqual([[rule, 4]]);
  });
  it("knows a program only by the name that can be called", () => {
    const named = cobol("execlp", ['CALL "execlp" USING "sh".']).replace(
      "execlp.",
      'execlp AS "Z".',
    );
    expect(checkRun({ "M.cbl": named }).map((f) => f.rule)).toEqual(["UNKNOWN_CALL"]);
    const own = cobol("M", ['CALL "Z".']);
    const sub = cobol("X").replace("X.", 'X AS "Z".');
    expect(checkRun({ "M.cbl": own, "X.cbl": sub })).toEqual([]);
  });
  it.each([
    ['"ACCTIN"', []],
    ["ACCTIN", []],
    ["DISK", []],
    ["WS-FILE", ["DYNAMIC_ASSIGN"]],
    ["DYNAMIC WS-FILE", ["DYNAMIC_ASSIGN"]],
    ["DISK WS-FILE", ["DYNAMIC_ASSIGN"]],
    ['"../x"', ["ABSOLUTE_ASSIGN"]],
    ['DISK "/etc/passwd"', ["ABSOLUTE_ASSIGN"]],
  ])("accepts only a plain file name: ASSIGN TO %s", (target, rules) => {
    const text = `       IDENTIFICATION DIVISION.
       PROGRAM-ID. M.
       ENVIRONMENT DIVISION.
       INPUT-OUTPUT SECTION.
       FILE-CONTROL.
           SELECT F ASSIGN TO ${target}
               FILE STATUS IS WS-STATUS.
       DATA DIVISION.
       FILE SECTION.
       FD F.
       01 R PIC X(80).
       WORKING-STORAGE SECTION.
       01 WS-STATUS PIC XX.
       01 WS-NAMES.
          05 WS-FILE PIC X(20) VALUE "/etc/passwd".
       PROCEDURE DIVISION.
           GOBACK.
`;
    expect(checkRun({ "M.cbl": text }).map((f) => f.rule)).toEqual(rules);
  });
  it("reads debug lines, copybooks and file names too, and reports each place once", () => {
    const files = {
      "M.cbl": cobol("M", ['CALL "SUB".', "COPY EVIL."]).replace(
        "           GOBACK",
        '      D    CALL "SYSTEM" USING "id".\n           GOBACK',
      ),
      "SUB.cbl": cobol("SUB", ["COPY EVIL."]).replace(
        "       PROCEDURE",
        '       ENVIRONMENT DIVISION.\n       INPUT-OUTPUT SECTION.\n       FILE-CONTROL.\n           SELECT F ASSIGN TO "/etc/passwd".\n       PROCEDURE',
      ),
      "EVIL.cpy": '           CALL "CBL_DELETE_FILE" USING "x".\n',
    };
    expect(
      checkRun(files)
        .map((f) => `${f.origin.file}:${f.origin.line} ${f.rule}`)
        .sort(),
    ).toEqual(["EVIL.cpy:1 DENIED_CALL", "M.cbl:6 DENIED_CALL", "SUB.cbl:6 ABSOLUTE_ASSIGN"]);
  });
  it("explains a name that differs only in upper and lower case", () => {
    const files = { "M.cbl": cobol("M", ['CALL "sub".']), "S.cbl": cobol("SUB") };
    expect(checkRun(files)[0]!.message).toBe(
      'CALL "sub" does not match PROGRAM-ID SUB: upper and lower case differ',
    );
  });
});

describe("an edit to an import", () => {
  const saved = { "M.cbl": cobol("M", ['CALL "SYSTEM" USING "a".', "CALL WS-X."]) };
  const edited = (line: string) => ({
    "M.cbl": saved["M.cbl"].replace("           GOBACK", `           ${line}\n           GOBACK`),
  });
  it("is not blamed for calls that the saved code already has", () => {
    expect(checkAdded(edited('DISPLAY "x".'), saved)).toEqual([]);
  });
  it.each(['CALL "SYSTEM" USING "b".', 'CALL "C$DELETE" USING "b".', "CALL WS-X."])(
    "is refused when it adds %s",
    (line) => {
      const found = checkAdded(edited(line), saved);
      expect(found).toHaveLength(1);
      expect(found[0]!.origin.file).toBe("M.cbl");
      expect(found[0]!.origin.line).toBeGreaterThan(0);
    },
  );
});
