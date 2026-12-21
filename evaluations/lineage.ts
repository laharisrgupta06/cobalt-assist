import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServices, loadConfig, REPO_ROOT } from "@cobalt/server";
import { analyzeRepo, buildLineage } from "@cobalt/core";
import { checked, type Criteria } from "../apps/server/src/ai/criteria.js";
import { respond } from "../apps/server/src/ai/assistant.js";
import { snapshot, Sessions } from "../apps/server/src/ai/sessions.js";
import { indexFor, review, reviewed, policyQuery } from "../apps/server/src/ai/lineage.js";
import { scenario, execute, probes, table, tax, form } from "./fixtures/payroll.js";
import { examples, program } from "./fixtures/examples.js";
import { ensure } from "./types.js";
const live = process.argv.includes("--live"),
  home = mkdtempSync(join(tmpdir(), "lineage-"));
const rows: Record<string, unknown>[] = [];
const save = () =>
  writeFileSync(
    "evaluations/results/phase4-" + (live ? "live" : "replay") + ".json",
    JSON.stringify(rows, null, 2) + "\n",
  );
try {
  const cfg = loadConfig({
    ...process.env,
    COBALT_HOME: home,
    DEMO_REPO: join(REPO_ROOT, "demo-repo"),
    LLM_CACHE: "off",
  });
  if (live)
    ensure(
      cfg.LLM_PROVIDER === "groq" && cfg.LLM_BASE_URL === "https://api.groq.com/openai/v1",
      "Groq only",
    );
  const s = createServices(cfg, live ? {} : { provider: null }),
    revision = snapshot(s),
    sample = scenario(s);
  const start = performance.now(),
    idx = indexFor(s, revision),
    built = performance.now();
  const instruction =
    "Introduce a 35% marginal tax slab above Rs 30,00,000, preserving all existing lower slabs. Derive one independent annual payslip tax difference before cess from baseline taxable income for all records. Include all affected output fields, year-end statement and summary report in intent.";
  const scope = [table, tax, form],
    query = policyQuery(idx, instruction, scope),
    impact = idx.query(query);
  const queryMs = performance.now() - built;
  const flatten = (c: Criteria) =>
    "expectChange" in c.intent
      ? c.intent.expectChange.flatMap((d) => d.fields.map((f) => d.dataset + "." + f))
      : [];
  const expected = flatten(sample.criteria);
  if (!live) {
    const fixtures = examples.map((e) => {
      const a = analyzeRepo({
        "src/example.cbl": program(e).replace(
          "       COPY LIMITS.",
          "       01 UNRELATED PIC 999 VALUE 123.",
        ),
      });
      const t = performance.now(),
        g = buildLineage(a),
        mid = performance.now(),
        q = g.query({ ids: [e.id + "::" + e.field] }),
        end = performance.now();
      const actual = q.nodes.map((n) => n.name).filter((n) => n !== e.field);
      return {
        id: e.id,
        actual,
        expected: [e.result],
        extra: actual.filter((n) => n !== e.result),
        missing: actual.includes(e.result) ? [] : [e.result],
        buildMs: mid - t,
        queryMs: end - mid,
      };
    });
    const relevant = review(s, impact, sample.criteria);
    rows.push({
      mode: "deterministic",
      buildMs: built - start,
      queryMs,
      fixtures,
      expected,
      extra: relevant.discovered.filter((f) => !expected.includes(f)),
      missing: expected.filter((f) => !relevant.discovered.includes(f)),
      evidence: relevant.dependencyEvidence,
      issues: impact.unresolvedDependencies,
    });
    ensure(
      fixtures.every((f) => !f.extra.length && !f.missing.length),
      "Synthetic dependency mismatch",
    );
  }
  const files = live
    ? ["fresh-live"]
    : ["fresh-criteria-2", "round2-criteria-1", "round2-criteria-2", "focused-criteria-1"];
  for (const file of files) {
    const row: Record<string, unknown> = {
      file,
      mode: live ? "live" : "historical replay",
      ok: false,
    };
    rows.push(row);
    try {
      let c: Criteria;
      if (live) {
        const answer = await respond(
          s,
          new Sessions(home, "demo", revision).create(),
          {
            action: "assertions",
            revision,
            instruction,
            scope,
            provider: s.llm.providerId,
            bypassCache: true,
          },
          AbortSignal.timeout(95000),
          () => {},
          undefined,
          undefined,
          1,
        );
        Object.assign(row, { timings: answer.timings, meta: answer.meta });
        ensure(answer.criteria && !answer.meta?.cached, "No fresh policy");
        c = checked(s, answer.criteria);
      } else
        c = checked(
          s,
          JSON.parse(readFileSync("evaluations/results/phase3-live-" + file + ".json", "utf8")),
        );
      const reviewData = review(s, impact, c, instruction);
      const { proposedFields, potentiallyMissingFields } = reviewData;
      Object.assign(row, {
        original: c,
        proposedFields,
        potentiallyMissingFields,
        missingEvidence: expected.filter((f) => !reviewData.discovered.includes(f)),
        ...(live ? { evidence: reviewData.dependencyEvidence } : {}),
      });
      // Independent test reviewer. Can only accept fields the graph actually suggests.
      const decisions = [
        ...potentiallyMissingFields,
        ...proposedFields.filter((k) => !expected.includes(k)),
      ].map((key) => ({
        key,
        accept: expected.includes(key),
        reason: expected.includes(key)
          ? "Expected downstream output in reviewed scenario"
          : "Outside intended business change",
      }));
      const fieldOnly = reviewed(s, impact, c, decisions);
      let completed = fieldOnly;
      // Separate, explicit test-only review against the requirement, before execution.
      if ("scope" in fieldOnly.intent && "scope" in sample.criteria.intent) {
        const original = fieldOnly.intent.scope[0],
          desired = sample.criteria.intent.scope[0]!;
        if (
          original &&
          original.op === ">=" &&
          desired.op === ">" &&
          original.dataset === desired.dataset &&
          original.field === desired.field &&
          Number(original.value) === Number(desired.value)
        ) {
          row.boundaryReview = {
            from: original.op,
            to: desired.op,
            reason: "Above excludes equality. Keep the exact threshold record protected.",
          };
          completed = checked(s, {
            ...fieldOnly,
            intent: {
              ...fieldOnly.intent,
              scope: fieldOnly.intent.scope.map((p, i) => (i ? p : { ...p, op: desired.op })),
            },
          });
          const fieldProof = await execute(s, sample.correct, fieldOnly);
          row.fieldOnly = { regression: fieldProof.regression, verdict: fieldProof.verdict };
        }
      }
      Object.assign(row, {
        confirmation: "test-only",
        decisions,
        completed,
        probes: probes(s, completed),
      });
      ensure(
        JSON.stringify(c.rules) === JSON.stringify(completed.rules) &&
          flatten(completed).sort().join("|") === expected.slice().sort().join("|"),
        "Criteria mismatch",
      );
      const good = await execute(s, sample.correct, completed),
        bad = await execute(s, sample.wrong, completed);
      const payroll = "src/PAYROLL.cbl";
      const unrelated = await execute(
        s,
        {
          ...sample.correct,
          [payroll]: s.repo.analysis.files[payroll]!.replace("MOVE EMP-DEPT", 'MOVE "ZZZ"'),
        },
        completed,
      );
      const summarize = (p: typeof good) => ({
        compiled: p.compiled,
        regression: p.regression,
        business: p.business,
        verdict: p.verdict,
      });
      Object.assign(row, {
        correct: summarize(good),
        mutant: summarize(bad),
        unrelated: summarize(unrelated),
      });
      row.ok =
        good.verdict === "pass" &&
        bad.compiled &&
        bad.business === "failed" &&
        unrelated.compiled &&
        unrelated.regression === "failed" &&
        Object.values(probes(s, completed)).every(Boolean);
    } catch (e) {
      if (e instanceof Error && "timings" in e) row.timings = e.timings;
      row.error = e instanceof Error ? e.message.slice(0, 140) : "Failed";
    }
    console.log(file, row.ok, row.error, row.potentiallyMissingFields);
    if (!row.ok) process.exitCode = 1;
    save();
  }
} finally {
  rmSync(home, { recursive: true, force: true });
}
