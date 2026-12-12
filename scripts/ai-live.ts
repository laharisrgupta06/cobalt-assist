/**
 * Live end-to-end AI check against the configured provider (uses real tokens):
 * explain → draft intent → propose → validate (with compile repair). Prints exactly what happened.
 * Usage: pnpm ai:live [--fresh]     (--fresh bypasses the response cache)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { IntentSpec } from "@cobalt/core";
import {
  createServices,
  draftIntent,
  explain,
  loadConfig,
  propose,
  validateProposal,
  writeEvidence,
  type LlmEvent,
  type LlmMeta,
} from "@cobalt/server";

const fresh = process.argv.includes("--fresh");
const show = (e: LlmEvent): void => {
  if (e.type === "waiting")
    console.log(`  … waiting ${Math.ceil(e.waitMs / 1000)} s for ${e.model} rate-limit capacity`);
  if (e.type === "fallback")
    console.log(`  ↪ ${e.from} failed (${e.reason}); trying ${e.to ?? "nothing left"}`);
  if (e.type === "cache-hit") console.log(`  ↺ cached response from ${e.model} at ${e.cachedAt}`);
};
const meta = (m: LlmMeta): string =>
  `${m.provider}/${m.model}${m.cached ? ` (CACHED ${m.cachedAt})` : ""} · ${m.usage ? `${m.usage.inputTokens} in + ${m.usage.outputTokens} out tokens` : "usage n/a"} · ${(m.durationMs / 1000).toFixed(1)} s · attempts ${m.attempts.map((a) => `${a.model}:${a.outcome}`).join(", ")}`;

async function main(): Promise<void> {
  const cfg = loadConfig();
  const s = createServices(cfg, { workspaceId: "live" });
  if (!s.llm.configured) throw new Error("no AI provider configured");

  console.log("\n=== 1. Explain: How is monthly TDS computed? ===");
  const ex = await explain(
    s,
    { question: "How is monthly TDS computed?", ...(fresh ? { bypassCache: true } : {}) },
    (d) => process.stdout.write(d),
    show,
  );
  console.log(`\n--- ${meta(ex.meta)}`);
  console.log(
    `--- context: ${ex.pack.items.length} excerpts, ${ex.pack.totalTokens} tokens (budget ${ex.pack.budget})`,
  );
  console.log(
    `--- citations: ${ex.verification.citations.length} (${ex.verification.citations.filter((c) => c.valid).length} valid) · unknown identifiers: ${ex.verification.unknownIdentifiers.join(", ") || "none"} · verified: ${ex.verification.verified}`,
  );
  for (const c of ex.verification.citations.filter((x) => !x.valid))
    console.log(`    ⚠ ${c.text}: ${c.reason}`);

  const request = readFileSync(join(cfg.DEMO_REPO, "scenarios/budget-2027/request.md"), "utf8");
  console.log("\n=== 2. Draft intent from the change request ===");
  const di = await draftIntent(s, request, show);
  console.log(JSON.stringify(di.intent, null, 2));
  console.log(`--- ${meta(di.meta)}`);
  console.log(`--- issues: ${di.issues.join("; ") || "none"}`);
  let intent: IntentSpec = di.intent;
  if (di.issues.length > 0) {
    intent = JSON.parse(
      readFileSync(join(cfg.DEMO_REPO, "scenarios/budget-2027/intent.json"), "utf8"),
    ) as IntentSpec;
    console.log("--- using the scenario's human-written intent instead (the AI draft had issues)");
  }

  console.log("\n=== 3. Propose a change ===");
  const p = await propose(s, { request, intent, ...(fresh ? { bypassCache: true } : {}) }, show);
  console.log(`--- ${meta(p.meta)}`);
  console.log(`--- seeds: ${p.impact.seeds.join(", ")}`);
  console.log(
    `--- context: ${p.context.refs.length} excerpts, ${p.context.totalTokens} tokens, ${p.context.dropped} dropped`,
  );
  console.log(`--- rationale: ${p.rationale}`);
  console.log(`--- risks: ${p.risks.join(" | ") || "none"}`);
  for (const r of p.results)
    console.log(
      `    edit ${r.index + 1}: ${r.file}:${r.startLine}-${r.endLine} ${r.status}${r.reason ? ` (${r.reason})` : ""}`,
    );
  console.log(p.diff || "(no applicable edits)");

  console.log("=== 4. Validate (compile + characterization, up to 2 repairs) ===");
  const out = await validateProposal(s, p, intent, (e) => {
    if (e.type === "stage" && e.stage.status !== "start")
      console.log(
        `  [attempt ${e.attempt}] ${e.stage.stage}: ${e.stage.status}${e.stage.message ? ` — ${e.stage.message}` : ""}`,
      );
    if (e.type === "repair")
      console.log(`  ↻ repair attempt ${e.attempt} → proposal ${e.proposalId}`);
    if (e.type === "llm") show(e.event);
  });
  const c = out.result.characterization?.counts;
  console.log(`--- attempts: ${out.attempts.map((a) => a.verdict).join(" → ")}`);
  console.log(
    `--- verdict: ${out.result.verdict}${c ? ` · compared ${c.total} · expected ${c.expected} · unexpected ${c.unexpected} · missing-expected ${c.missingExpected}` : ""}`,
  );
  for (const cr of out.result.compile.candidate.filter((x) => !x.ok))
    console.log(`--- cobc ${cr.executable} exit ${cr.exitCode}:\n${cr.stderr.trim()}`);
  console.log(`--- evidence: ${writeEvidence(cfg.COBALT_HOME, out.result).markdown}`);
  console.log(
    `--- AI status: ${JSON.stringify(s.llm.governor.status().map((m) => ({ model: m.model, used: m.usedTokens, remaining: m.providerRemainingTokens, remainingToday: m.providerRemainingRequestsToday })))}`,
  );
}

main().catch((err: unknown) => {
  console.error(`\n✘ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
