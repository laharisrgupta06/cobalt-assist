/**
 * Headless end-to-end check of the core claim, with no AI involved:
 * for each scenario patch, compile and run baseline vs candidate, classify output differences against the
 * scenario's intent, and compare with the expectations in scenarios/<name>/verify.json.
 * Usage: pnpm demo:verify            (exit code 0 only when every expectation holds)
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { applyFilePatch, parsePatch, type IntentSpec } from "@cobalt/core";
import {
  WorkspaceManager,
  loadConfig,
  validate,
  writeEvidence,
  type ValidationResult,
} from "@cobalt/server";

interface Expect {
  verdict?: string;
  unexpected?: number;
  missingExpected?: number;
  missingExpectedMin?: number;
  missingExpectedIn?: string;
  expectedMin?: number;
}
interface VerifySpec {
  request?: string;
  intent: string;
  cases: { patch: string; label: string; expect: Expect }[];
}

function check(r: ValidationResult, e: Expect): string[] {
  const fails: string[] = [];
  const c = r.characterization?.counts;
  if (e.verdict && r.verdict !== e.verdict) fails.push(`verdict ${r.verdict} ≠ ${e.verdict}`);
  if (!c) return [...fails, "no characterization result"];
  if (e.unexpected !== undefined && c.unexpected !== e.unexpected)
    fails.push(`unexpected ${c.unexpected} ≠ ${e.unexpected}`);
  if (e.missingExpected !== undefined && c.missingExpected !== e.missingExpected)
    fails.push(`missing-expected ${c.missingExpected} ≠ ${e.missingExpected}`);
  if (e.missingExpectedMin !== undefined && c.missingExpected < e.missingExpectedMin)
    fails.push(`missing-expected ${c.missingExpected} < ${e.missingExpectedMin}`);
  if (e.expectedMin !== undefined && c.expected < e.expectedMin)
    fails.push(`expected ${c.expected} < ${e.expectedMin}`);
  if (e.missingExpectedIn) {
    const ds = r.characterization?.datasets.find((d) => d.dataset === e.missingExpectedIn);
    if (!ds || ds.counts.missingExpected < 1)
      fails.push(`no missing-expected records in ${e.missingExpectedIn}`);
  }
  return fails;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const manager = new WorkspaceManager(cfg.COBALT_HOME);
  const ws = manager.create(cfg.DEMO_REPO, "verify");
  const scenariosDir = join(cfg.DEMO_REPO, "scenarios");
  let failures = 0;
  for (const name of readdirSync(scenariosDir)) {
    const dir = join(scenariosDir, name);
    const specPath = join(dir, "verify.json");
    if (!existsSync(specPath)) continue;
    const spec = JSON.parse(readFileSync(specPath, "utf8")) as VerifySpec;
    const intent = JSON.parse(readFileSync(join(dir, spec.intent), "utf8")) as IntentSpec;
    const request = spec.request ? readFileSync(join(dir, spec.request), "utf8") : undefined;
    console.log(`\nScenario: ${name}`);
    for (const kase of spec.cases) {
      const changes: Record<string, string> = {};
      for (const fp of parsePatch(readFileSync(join(dir, kase.patch), "utf8"))) {
        changes[fp.path] = applyFilePatch(manager.readFile(ws, "baseline", fp.path), fp);
      }
      const r = await validate(
        {
          workspace: ws,
          changes,
          intent,
          source: "patch",
          label: `${name}: ${kase.label}`,
          ...(request ? { request } : {}),
        },
        { cfg, manager },
      );
      const ev = writeEvidence(cfg.COBALT_HOME, r);
      const c = r.characterization?.counts;
      const compileOk = r.compile.candidate.every((x) => x.ok);
      console.log(`  ${kase.patch.padEnd(16)} files=${r.changedFiles.join(",")}`);
      console.log(`    compile: ${compileOk ? "ok" : "FAILED"} · verdict: ${r.verdict}`);
      if (c) {
        console.log(
          `    compared ${c.total} · unchanged ${c.unchanged} · expected ${c.expected} · unexpected ${c.unexpected} · missing-expected ${c.missingExpected}`,
        );
        for (const d of r.characterization?.datasets ?? []) {
          const k = d.counts;
          console.log(
            `      ${d.dataset.padEnd(10)} expected ${k.expected} · unexpected ${k.unexpected} · missing ${k.missingExpected}`,
          );
        }
      }
      const fails = check(r, kase.expect);
      console.log(`    ${fails.length === 0 ? "✔ as expected" : `✘ ${fails.join("; ")}`}`);
      console.log(`    evidence: ${ev.markdown}`);
      failures += fails.length;
    }
  }
  console.log(
    failures === 0
      ? "\ndemo:verify PASSED"
      : `\ndemo:verify FAILED (${failures} expectation(s) not met)`,
  );
  process.exitCode = failures === 0 ? 0 : 1;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exitCode = 1;
});
