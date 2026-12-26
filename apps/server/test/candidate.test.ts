/** Changes that the analyser can prove wrong before they run. Every text here is hand-written test input. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeRepo, parseManifest } from "@cobalt/core";
import { expect, it } from "vitest";
import { candidateProblem } from "../src/ai/candidate.js";
import { REPO_ROOT } from "../src/config.js";

const read = (f: string) => readFileSync(join(REPO_ROOT, "examples/banking-system", f), "utf8");
const manifest = parseManifest(read("cobalt.json"));
const names = [
  "src/INTEREST.cbl",
  "src/WITHDRAW.cbl",
  "copybooks/ACCOUNT.cpy",
  "copybooks/TXN.cpy",
];
const files = Object.fromEntries(names.map((f) => [f, read(f).replace(/\r\n/g, "\n")]));
const before = analyzeRepo(files, manifest);
const file = "src/INTEREST.cbl",
  book = "copybooks/BANKRATE.cpy";
const rate = "       01  BANK-FACTOR PIC 9V99 VALUE 1.02.\n";
const used = files[file]!.replace("* 1.02", "* BANK-FACTOR");
const inLinkage = used.replace(
  "       COPY ACCOUNT.",
  "       COPY ACCOUNT.\n       COPY BANKRATE.",
);
const inStorage = used.replace(
  "       LINKAGE SECTION.",
  "       WORKING-STORAGE SECTION.\n       COPY BANKRATE.\n       LINKAGE SECTION.",
);
const check = (changes: Record<string, string>, previous?: Record<string, string>) =>
  candidateProblem(before, manifest, changes, previous);

it("refuses a new constant in LINKAGE, where it has no storage", () => {
  expect(check({ [file]: inLinkage, [book]: rate })).toMatch(/BANK-FACTOR.*WORKING-STORAGE/);
  expect(check({ [file]: inStorage, [book]: rate })).toBeUndefined();
  // Level 88 names and fields without a value are normal in LINKAGE.
  const plain = "       01  BANK-FACTOR PIC 9V99.\n           88  NO-RATE VALUE ZERO.\n";
  expect(check({ [file]: inLinkage, [book]: plain })).toBeUndefined();
});

it("refuses a repair that leaves out a declaration it still uses", () => {
  const good = { [file]: inStorage, [book]: rate };
  expect(check({ [file]: used }, good)).toMatch(/still uses BANK-FACTOR.*BANKRATE/);
  // The copybook without its COPY line is as useless as no copybook.
  expect(check({ [file]: used, [book]: rate }, good)).toMatch(/still uses BANK-FACTOR/);
  expect(check(good, good)).toBeUndefined();
  // Going back to the literal needs neither, and a name in a comment is not a use.
  const literal = files[file]!.replace("* 1.02", "* 1.03") + "      * BANK-FACTOR was here\n";
  expect(check({ [file]: literal }, good)).toBeUndefined();
});

it("does not blame a change for what the program already had", () => {
  const old = analyzeRepo({ ...files, [file]: inLinkage, [book]: rate }, manifest);
  const other = inLinkage.replace('"REJECT"', '"REFUSE"');
  expect(candidateProblem(old, manifest, { [file]: other })).toBeUndefined();
});
