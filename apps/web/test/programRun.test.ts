import { describe, expect, it } from "vitest";
import type { ProgramRun } from "../src/api/v1";
import { outcomeOf, placesIn, type ProgramRunState } from "../src/ide/programRun";

const result: ProgramRun = {
  program: "A.cbl",
  ok: true,
  exitCode: 0,
  stdout: "x\n",
  stderr: "",
  timedOut: false,
  truncated: false,
  durationMs: 5,
};
const run = (more: Partial<ProgramRun>): ProgramRunState => ({
  program: "A.cbl",
  startedAt: "2026-12-28T00:00:00Z",
  revision: "R",
  status: "done",
  result: { ...result, ...more },
});

describe("a run of an imported program", () => {
  it("says how it ended, and calls only a clean end a success", () => {
    expect(outcomeOf(run({}))).toEqual({ text: "Finished with exit code 0.", ok: true });
    const ends: [Partial<ProgramRun>, RegExp][] = [
      [{ ok: false, exitCode: 3 }, /exit code 3/],
      [{ ok: false, exitCode: 139 }, /Crashed with exit code 139/],
      [{ ok: false, exitCode: null, timedOut: true }, /time limit/],
      [{ ok: false, exitCode: null, truncated: true }, /printed too much/],
      [{ ok: false, refused: [{ file: "A.cbl", line: 1, message: "m" }] }, /Not run.*changed/],
    ];
    for (const [end, text] of ends) {
      expect(outcomeOf(run(end)).ok).toBe(false);
      expect(outcomeOf(run(end)).text).toMatch(text);
    }
    const { result: _, ...none } = run({});
    expect(outcomeOf({ ...none, status: "error", error: "No Docker" }).text).toBe("No Docker");
  });
  it("finds the place where a program stopped, also in a path with spaces", () => {
    const text = `libcob: my programs/sub a.cbl:12: error: module 'X' not found

 Last statement of "A" was CALL at line 12 of my programs/sub a.cbl
libcob: error: no place
10:30: printed by the program
CRASH.cbl:8: attempt to reference invalid memory address (signal)`;
    expect(placesIn(text)).toEqual([
      {
        file: "my programs/sub a.cbl",
        line: 12,
        severity: "error",
        message: "module 'X' not found",
      },
      {
        file: "CRASH.cbl",
        line: 8,
        severity: "error",
        message: "attempt to reference invalid memory address (signal)",
      },
    ]);
  });
});
