/**
 * Integration: our COPY expansion must yield the same token stream as GnuCOBOL's own preprocessor (`cobc -E`).
 * Skipped when cobc is not installed.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  mapResolver,
  preprocess,
  tokenize,
  type ExpandedLine,
} from "../packages/core/src/index.js";

const repo = join(import.meta.dirname, "..", "demo-repo");
const cobc = process.env.COBC_PATH ?? "cobc";

function hasCobc(): boolean {
  try {
    execFileSync(cobc, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const copybooks = Object.fromEntries(
  readdirSync(join(repo, "copybooks")).map((f) => [
    `copybooks/${f}`,
    readFileSync(join(repo, "copybooks", f), "utf8"),
  ]),
);

const words = (lines: ExpandedLine[]): string[] =>
  tokenize(lines).map((t) => (t.kind === "string" ? `"${t.text}"` : t.upper));

describe.skipIf(!hasCobc())("preprocessor matches cobc -E", () => {
  it.each(["PAYROLL", "TAXCALC", "FORM16", "PAYRPT"])("%s", (p) => {
    const file = `src/${p}.cbl`;
    const ours = preprocess(
      file,
      readFileSync(join(repo, file), "utf8"),
      mapResolver(copybooks),
    ).lines;
    const out = execFileSync(cobc, ["-E", "-I", "copybooks", file], {
      cwd: repo,
      encoding: "utf8",
    });
    const theirs: ExpandedLine[] = out
      .split("\n")
      .filter((l) => !l.startsWith("#"))
      .map((text) => ({
        text,
        kind: text.trim() ? "code" : "blank",
        origin: { file, line: 0 },
        copyChain: [],
        areaA: false,
      }));
    expect(words(ours)).toEqual(words(theirs));
  });
});
