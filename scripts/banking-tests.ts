import { bankFixtures, fixtureText } from "./bank-fixtures.js";
/** Exercise a reviewed fixture and candidate, using the existing compiler and comparison pipeline. */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyFilePatch, parsePatch } from "@cobalt/core";
import { loadConfig, REPO_ROOT, validate, WorkspaceManager } from "@cobalt/server";
const sample = join(REPO_ROOT, "examples/banking-system");
const cfg = loadConfig();
const home = join(cfg.COBALT_HOME, "bank-check");
const manager = new WorkspaceManager(home);
const ws = manager.create(sample, "bank");
const read = (path: string) => readFileSync(join(sample, path), "utf8");
const scenario = "scenarios/minimum-balance/";
for (const [name, content] of Object.entries(bankFixtures())) {
  if (fixtureText(read("data/" + name + ".dat")) !== content)
    throw Error("Fixture mismatch for " + name);
}
const changes: Record<string, string> = {};
for (const patch of parsePatch(read(scenario + "reference.patch")))
  changes[patch.path] = applyFilePatch(read(patch.path), patch);
const result = await validate(
  {
    workspace: ws,
    changes,
    intent: JSON.parse(read(scenario + "intent.json")),
    source: "patch",
    label: "Minimum savings balance",
  },
  { cfg: { ...cfg, COBALT_HOME: home }, manager },
);
const dir = join(home, "runs", result.runId);
if (!result.characterization)
  throw Error(result.verdict + " — inspect " + join(dir, "result.json"));
const lines = (s: string) => fixtureText(s).replace(/\n$/, "").split("\n");
const fixture = lines(read("data/ACCOUNTS.dat")),
  txn = lines(read("data/TRANSACTIONS.dat"));
const expected = lines(read("expected/after.dat")),
  prior = lines(read("expected/before.dat"));
const actual = lines(readFileSync(join(dir, "io-candidate/STATEMENTS.dat"), "utf8"));
const before = lines(readFileSync(join(dir, "io-baseline/STATEMENTS.dat"), "utf8"));
if (
  !fixture.length ||
  [txn, expected, prior, actual, before].some((a) => a.length !== fixture.length)
)
  throw Error("Record count mismatch");
const cases = fixture.map((account, i) => {
  const key = account.slice(0, 4);
  const failure =
    before[i] !== prior[i]
      ? "Baseline mismatch"
      : actual[i] !== expected[i]
        ? "Rule mismatch"
        : null;
  return {
    id: key,
    name: "Statement for " + key,
    category: "business-rule",
    source: "src/PROCESS.cbl#200-TRANSACTION",
    input: { ACCOUNTS: account, TRANSACTIONS: txn[i] },
    expected: { baseline: prior[i], candidate: expected[i] },
    actual: { baseline: before[i], candidate: actual[i] },
    status: failure ? "fail" : "pass",
    failure,
  };
});
const dest = join(home, "tests");
mkdirSync(dest, { recursive: true });
writeFileSync(
  join(dest, "statements.json"),
  JSON.stringify({ runId: result.runId, verdict: result.verdict, cases }, null, 2),
);
console.log(result.characterization.counts, join(dest, "statements.json"));
if (result.verdict !== "pass" || cases.some((c) => c.failure)) process.exitCode = 1;
