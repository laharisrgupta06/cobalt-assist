/**
 * Integration: formatter output (including a literal continuation) compiles and runs with GnuCOBOL.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatCobol } from "../packages/core/src/index.js";

const cobc = process.env.COBC_PATH ?? "cobc";
const hasCobc = (() => {
  try {
    execFileSync(cobc, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasCobc)("formatted code compiles", () => {
  it("bare, lower-case code with a long literal", () => {
    const literal = "A".repeat(50) + "B".repeat(50);
    const src = formatCobol([
      "identification division.",
      "program-id. fmt.",
      "data division.",
      "working-storage section.",
      "01  ws-total pic 9(5) value 0.",
      "procedure division.",
      "main-para.",
      "perform varying ws-total from 1 by 1 until ws-total > 3 continue end-perform",
      `display "${literal}"`,
      "stop run.",
    ]).text;
    const dir = mkdtempSync(join(tmpdir(), "cobalt-fmt-"));
    writeFileSync(join(dir, "FMT.cbl"), src);
    execFileSync(cobc, ["-x", "-Wall", "-o", join(dir, "fmt"), join(dir, "FMT.cbl")], {
      stdio: "pipe",
    });
    const out = execFileSync(join(dir, "fmt"), { encoding: "utf8" });
    expect(out.trim()).toBe(literal);
  });
});
