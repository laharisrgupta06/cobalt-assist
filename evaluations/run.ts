import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createServices,
  loadConfig,
  REPO_ROOT,
  type MessageRequest,
  type Conversation,
} from "@cobalt/server";
import { respond } from "../apps/server/src/ai/assistant.js";
import { Sessions, snapshot, guard } from "../apps/server/src/ai/sessions.js";
import { draft, type ProposalV1 } from "../apps/server/src/ai/drafts.js";
import { checked } from "../apps/server/src/ai/criteria.js";
import { FakeProvider } from "../apps/server/test/fake-provider.js";
import { scenario, execute, probes, form, tax, table, preserve } from "./fixtures/payroll.js";
import { ensure, type Row } from "./types.js";

const mode = process.argv[2];
ensure(["live", "offline", "demo"].includes(mode ?? ""), "Choose offline, live or demo");
const live = mode === "live" || (mode === "demo" && process.argv.includes("--live"));
const limit = Number(process.env.EVAL_BUDGET ?? 12);
ensure(Number.isInteger(limit) && limit >= 1 && limit <= 12, "EVAL_BUDGET must be 1..12");
const home = mkdtempSync(join(tmpdir(), "cobalt-eval-"));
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
if (!live) cfg.LLM_TPM_BUDGET = 100000;
const fake = new FakeProvider([]);
const s = createServices(cfg, live ? {} : { provider: fake });
const revision = snapshot(s),
  sessions = new Sessions(home, "demo", revision);
const source = s.repo.analysis.files;
const retryRules = live && process.argv.includes("--retry-rules");
const rows: Row[] = retryRules
  ? JSON.parse(readFileSync("evaluations/results/live.json", "utf8"))
  : [];
if (retryRules)
  ensure(
    mode === "live" && rows.length < limit && rows.filter((r) => r.id === "marginal").length === 2,
    "No remaining retry budget",
  );
const sample = scenario(s);
const label =
  process.env.EVAL_PHASE === "4" && !live
    ? "phase4-" + mode
    : process.env.EVAL_PHASE === "3"
      ? "phase3-" +
        mode +
        (live
          ? process.env.EVAL_ROUND === "3"
            ? "-focused"
            : process.env.EVAL_ROUND === "2"
              ? "-round2"
              : "-fresh"
          : "")
      : mode === "demo"
        ? "demo-" + (live ? "live" : "offline")
        : mode;
const save = () =>
  writeFileSync("evaluations/results/" + label + ".json", JSON.stringify(rows, null, 2) + "\n");
let remaining = limit - rows.length;
const line = (file: string, n: number) => source[file]!.split(/\r?\n/)[n - 1]!;
const addLine = source[tax]!.split("\n").findIndex((x) => x.includes("ADD WS-SLAB-TAX")) + 1;
const selection = (n: number) => ({ startLine: n, startColumn: 1, endLine: n, endColumn: 12 });
const edit = (file: string, n: number, replacement: string) => ({
  summary: "Scripted test edit",
  warnings: [],
  assumptions: [],
  edits: [
    {
      file,
      startLine: n,
      endLine: n,
      originalText: line(file, n),
      replacement,
      explanation: "Evaluation fixture",
    },
  ],
});
const loop =
  "               VARYING SLAB-IX FROM 1 BY 1\n               UNTIL SLAB-IX > TAX-SLAB-COUNT";
const arithmetic = "               COMPUTE LK-TAX-ANN = LK-TAX-ANN + WS-SLAB-TAX";
const faulty = draft(
  s,
  "fixture",
  {
    revision,
    instruction: "Refactor without changing behaviour",
    filePath: form,
    selection: selection(55),
  },
  preserve,
  edit(form, 55, line(form, 55).replace("> 7", "> 6")),
);
const chat = sessions.create();
async function task(
  id: string,
  category: string,
  operation: NonNullable<MessageRequest["action"]>,
  instruction: string,
  opts: Partial<MessageRequest>,
  script: string,
  expected: string,
  checks: string,
  c: Conversation = sessions.create(),
  parent?: ProposalV1,
) {
  if (live && process.env.EVAL_ROUND === "3" && !["marginal", "bound"].includes(id)) return;
  if (retryRules && id !== "marginal") return;
  for (
    let attempt = retryRules ? 3 : 1;
    attempt <= (retryRules ? 3 : live && process.env.EVAL_ROUND !== "3" ? 2 : 1);
    attempt++
  ) {
    if (live && remaining <= 0) return;
    const start = performance.now();
    const row: Row = {
      id,
      category,
      operation,
      instruction,
      source: "payroll",
      expectedFiles: [expected],
      checks,
      attempt,
      mode: live ? "live" : "scripted",
      ok: false,
      ms: 0,
    };
    rows.push(row);
    try {
      const m = {
        ...opts,
        revision,
        instruction,
        action: operation,
        provider: s.llm.providerId,
        bypassCache: true,
      };

      if (!live) {
        const f = new FakeProvider([{ text: script }]);
        fake.streamText = f.streamText.bind(f);
        fake.completeJson = f.completeJson.bind(f);
      }
      if (live) remaining--;
      const before = performance.now();
      const a = await respond(s, c, m, AbortSignal.timeout(130000), () => {}, parent, undefined, 1);
      Object.assign(row, { timings: a.timings });
      row.providerMs = a.timings?.provider ?? performance.now() - before;
      row.model = live ? a.meta?.model : "fake";
      row.cached = a.meta?.cached;
      row.usage = live ? a.meta?.usage : undefined;
      ensure(a.action === operation, "Wrong operation");
      if (operation === "explain" || operation === "question") {
        row.citations = a.citations.length;
        row.valid = a.citations.filter((x) => x.valid).length;
        ensure(
          row.valid && row.valid === row.citations && a.citations.some((x) => x.file === expected),
          "Missing or invalid source citation",
        );
        ensure(a.text.trim().length > 35, "No explanation");
        if (mode === "demo") console.log(row.mode, a.text.slice(0, 400));
        sessions.commit(c, m, a);
      } else if (operation === "assertions") {
        row.structured = !!a.criteria;
        ensure(a.criteria, "Missing criteria");
        writeFileSync(
          "evaluations/results/" + label + "-criteria-" + attempt + ".json",
          JSON.stringify(a.criteria, null, 2) + "\n",
        );
        // Explicit evaluation-only confirmation. Never calls the production approval route.
        const confirmedForTestOnly = checked(s, a.criteria);
        row.probes = probes(s, confirmedForTestOnly);
        const bad = await execute(s, sample.wrong, confirmedForTestOnly),
          good = await execute(s, sample.correct, confirmedForTestOnly);
        if (mode === "demo") {
          const summarize = (proof: typeof good) => ({
            runId: proof.result.runId,
            compiled: proof.compiled,
            regression: proof.regression,
            business: proof.business,
            verdict: proof.verdict,
            failures: proof.assertions
              .filter((x) => x.status === "failed")
              .map(({ key, expected, actual, difference }) => ({
                key,
                expected,
                actual,
                difference,
              })),
          });
          writeFileSync(
            "evaluations/results/" + label + "-evidence.json",
            JSON.stringify(
              {
                criteriaSource: row.mode,
                candidateSource: "test fixtures",
                wrongRate: summarize(bad),
                corrected: summarize(good),
              },
              null,
              2,
            ) + "\n",
          );
        }
        row.compiled = good.compiled && bad.compiled;
        console.log("Test-only numerical evidence", {
          correct: good.business,
          wrongRate: bad.business,
          example: bad.assertions
            .filter((x) => x.status === "failed")
            .slice(0, 1)
            .map((x) => ({ key: x.key, expected: x.expected, actual: x.actual })),
        });
        Object.assign(row, { regression: good.regression, coverage: good.coverage.slice(0, 5) });
        row.correct = good.business === "passed";
        row.mutationRejected = bad.business === "failed";
        row.behaviour = good.verdict === "pass" && bad.business === "failed";
        ensure(
          row.behaviour && Object.values(row.probes).every(Boolean),
          "Rule, scope or boundary mismatch",
        );
      } else {
        row.structured = !!a.proposal;
        const p = a.proposal;
        ensure(p, "Missing proposal");
        row.applicable = true;
        // Only run the narrow reviewed transformations in this local rehearsal.
        const canonical = (x: string) => x.replace(/\s+/g, " ").trim();
        const replacement = expected === form ? loop : arithmetic;
        const n = expected === form ? 55 : addLine;
        ensure(
          Object.keys(p.changes).length === 1 &&
            canonical(p.changes[expected] ?? "") ===
              canonical(source[expected]!.replace(line(expected, n), replacement)),
          "Outside evaluation transformation",
        );
        const proof = await execute(s, p.changes, parent?.criteria ?? p.criteria);
        if (id === "repair")
          console.log(
            "Regression before and after",
            parent?.validation?.regression,
            proof.regression,
          );
        row.compiled = proof.compiled;
        row.behaviour = proof.verdict === "pass";
        ensure(row.behaviour, "Compiler or regression failure");
      }
      row.ok = true;
    } catch (e) {
      if (e instanceof Error && "timings" in e) Object.assign(row, { timings: e.timings });
      row.cached = false;
      row.providerMs ??=
        (row as Row & { timings?: { provider: number } }).timings?.provider ??
        performance.now() - start;
      row.model ??= live ? s.llm.activity?.model : "fake";
      row.error = e instanceof Error ? e.message.slice(0, 180) : "Unavailable";
      if (row.error.includes("Invalid model response")) row.structured = false;
    } finally {
      row.ms = performance.now() - start;
      console.log(id, attempt, row.ok ? "PASS" : row.error, row.ms);
      save();
    }
    const failure = (
      row as Row & { timings?: import("../apps/server/src/ai/diagnostics.js").Trace }
    ).timings?.attempts.at(-1);
    if (row.ok || failure?.retryEligible === false || row.error?.includes("auth")) break;
  }
}
try {
  await task(
    "marginal",
    "business",
    "assertions",
    "Introduce a 35% marginal tax slab above Rs 30,00,000, preserving all existing lower slabs. Derive one independent annual payslip tax difference before cess from baseline taxable income for all records. Include all affected output fields, year-end statement and summary report in intent.",
    { scope: [table, tax, form] },
    JSON.stringify(sample.criteria),
    table,
    "Correct and mutant compiled jobs and five independent probes",
  );
  await task(
    "bound",
    "refactor",
    "refactor",
    "Replace the literal bound with TAX-SLAB-COUNT. Split before UNTIL. Preserve behaviour.",
    { filePath: form, selection: selection(55) },
    JSON.stringify(edit(form, 55, loop)),
    form,
    "Exact loop operation and equivalent outputs",
  );
  if (!retryRules) {
    const failure = await execute(s, faulty.changes, preserve);
    ensure(failure.compiled && failure.regression === "failed", "Expected real regression");
    faulty.validation = failure;
    console.log(
      "Dependencies",
      s.repo.seedsForRequest("monthly TDS"),
      "failed regression",
      failure.regression,
    );
    const repair = sessions.create();
    faulty.conversationId = repair.id;
    await task(
      "repair",
      "repair",
      "repair",
      "Repair this failed loop refactor. Use the existing shared count instead of a literal, splitting before UNTIL. Restore all outputs.",
      { proposalId: faulty.id },
      JSON.stringify(edit(form, 55, loop)),
      form,
      "Real regression evidence, unchanged criteria, passing execution",
      repair,
      faulty,
    );
  }
  await task(
    "monthly",
    "understanding",
    "explain",
    "Explain how monthly TDS is computed. Cite the source.",
    { filePath: tax, selection: selection(64) },
    "Monthly deductions use the annual totals [[src/TAXCALC.cbl:63-65]].",
    tax,
    "Valid citation in calculation source",
    chat,
  );
  await task(
    "follow",
    "conversation",
    "question",
    "Which two annual fields feed that same calculation? Cite their use.",
    {},
    "LK-TAX-ANN and LK-CESS-ANN [[src/TAXCALC.cbl:63-65]].",
    tax,
    "Follow-up cites prior file",
    chat,
  );
  await task(
    "compute",
    "modification",
    "edit",
    "Rewrite the selected ADD using COMPUTE with the accumulator as the first operand. Keep behaviour.",
    { filePath: tax, selection: selection(addLine) },
    JSON.stringify(edit(tax, addLine, arithmetic)),
    tax,
    "Equivalent arithmetic and outputs",
  );
  if (mode === "offline") rows.push(...(await (await import("./offline.js")).offline(s, home)));
  s.manager.reset("demo");
  guard(s, revision, revision);
  for (const r of rows) r.restored = true;
  save();
  console.log(label, rows.filter((r) => r.ok).length, "passed of", rows.length, "attempts");
  if (
    new Set(rows.map((r) => r.id)).size < (live && process.env.EVAL_ROUND === "3" ? 2 : 6) ||
    rows.some((r) => !rows.some((x) => x.id === r.id && x.ok))
  )
    process.exitCode = 1;
} finally {
  rmSync(home, { recursive: true, force: true });
}
