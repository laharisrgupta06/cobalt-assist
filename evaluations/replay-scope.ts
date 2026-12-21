import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServices, loadConfig, REPO_ROOT } from "@cobalt/server";
import { checked } from "../apps/server/src/ai/criteria.js";
import { scenario, execute, probes } from "./fixtures/payroll.js";

// Diagnostic replay only. Never extend model scope or mark a failed workflow successful.
const home = mkdtempSync(join(tmpdir(), "cobalt-scope-"));
try {
  const s = createServices(
    loadConfig({ ...process.env, COBALT_HOME: home, DEMO_REPO: join(REPO_ROOT, "demo-repo") }),
    { provider: null },
  );
  const reference = scenario(s);
  const rows = [];
  for (const file of [
    "fresh-criteria-2",
    "round2-criteria-1",
    "round2-criteria-2",
    "focused-criteria-1",
  ]) {
    const criteria = checked(
      s,
      JSON.parse(readFileSync("evaluations/results/phase3-live-" + file + ".json", "utf8")),
    );
    const proof = await execute(s, reference.correct, criteria);
    function outputs(intent: typeof criteria.intent) {
      return "expectChange" in intent
        ? intent.expectChange.flatMap((x) => x.fields.map((field) => x.dataset + "." + field))
        : [];
    }
    const expected = outputs(reference.criteria.intent),
      actual = outputs(criteria.intent);
    const unexpected = proof.result.characterization?.datasets.flatMap((d) =>
      d.records.flatMap((r) => r.unexpectedFields.map((f) => d.dataset + "." + f)),
    );
    rows.push({
      file,
      mode: "offline replay",
      probes: probes(s, criteria),
      compiled: proof.compiled,
      business: proof.business,
      regression: proof.regression,
      verdict: proof.verdict,
      missing: expected.filter((f) => !actual.includes(f)),
      extra: actual.filter((f) => !expected.includes(f)),
      unexpected: [...new Set(unexpected)],
    });
  }
  writeFileSync(
    "evaluations/results/phase3-scope-replay.json",
    JSON.stringify(rows, null, 2) + "\n",
  );
} finally {
  rmSync(home, { recursive: true, force: true });
}
