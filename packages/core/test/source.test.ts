import { describe, expect, it } from "vitest";
import { readFixedFormat, stripInlineComment } from "../src/index.js";

describe("readFixedFormat", () => {
  it("classifies indicator-column lines and keeps columns 8–72", () => {
    const src = [
      "000100 IDENTIFICATION DIVISION.",
      "      * a comment",
      "      / page eject",
      "           MOVE A TO B.".padEnd(72, " ") + "SEQ00001",
      "      -    'CONTINUED'",
      "      D    DISPLAY X.",
      "",
    ].join("\n");
    const lines = readFixedFormat("X.cbl", src);
    expect(lines.map((l) => l.kind)).toEqual([
      "code",
      "comment",
      "comment",
      "code",
      "continuation",
      "debug",
    ]);
    expect(lines[0]?.text).toBe("IDENTIFICATION DIVISION.");
    expect(lines[0]?.areaA).toBe(true);
    expect(lines[3]?.text).toBe("    MOVE A TO B.");
    expect(lines[3]?.areaA).toBe(false);
    expect(lines[3]?.line).toBe(4);
  });

  it("expands tabs and handles CRLF", () => {
    const lines = readFixedFormat("X.cbl", "\tMOVE 1 TO X.\r\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.text).toBe(" MOVE 1 TO X.");
  });

  it("strips *> comments outside literals only", () => {
    expect(stripInlineComment('MOVE "A*>B" TO X *> note')).toBe('MOVE "A*>B" TO X ');
  });
});
