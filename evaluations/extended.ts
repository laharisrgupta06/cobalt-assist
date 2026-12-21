import { rateOnly } from "./rate-safety.js";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAll, runJobChain, createServices, loadConfig, REPO_ROOT } from "@cobalt/server";
import { respond } from "../apps/server/src/ai/assistant.js";
import { Sessions, snapshot } from "../apps/server/src/ai/sessions.js";
import { draft } from "../apps/server/src/ai/drafts.js";
import { scenario, execute, form, table } from "./fixtures/payroll.js";
import { examples, manifest, program } from "./fixtures/examples.js";
import { ensure } from "./types.js";
import { FakeProvider } from "../apps/server/test/fake-provider.js";

const literal = process.argv.includes("--literal");
const retry = process.argv.includes("--numerical-only");
const live = process.argv.includes("--live");
const home = mkdtempSync(join(tmpdir(), "cobalt-proof-"));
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
let shared: ReturnType<typeof createServices>["llm"] | undefined;
const rows: Record<string, unknown>[] = [];
const canonical = (v: string) => v.trim().replace(/\s+/g, " ");
const scripted = (replacement: string) =>
  new FakeProvider([
    {
      text: JSON.stringify({
        reason: "Test-only fixture",
        scopeExpansionRequired: false,
        edits: [{ targetId: "T1", replacement }],
      }),
    },
  ]);
async function run(id: string, fn: (row: Record<string, unknown>) => Promise<void>) {
  const row: Record<string, unknown> = { id, mode: live ? "live" : "scripted", ok: false };
  const start = performance.now();
  try {
    await fn(row);
    row.ok = true;
  } catch (e) {
    if (e instanceof Error && "timings" in e) row.timings = e.timings;
    row.error = e instanceof Error ? e.message.slice(0, 130) : "Failed";
    process.exitCode = 1;
  } finally {
    row.ms = performance.now() - start;
    rows.push(row);
    console.log(id, row.ok, row.error, row.ms);
    writeFileSync(
      "evaluations/results/phase4-extended-" +
        row.mode +
        (literal ? "-literal" : retry ? "-retry" : "") +
        ".json",
      JSON.stringify(rows, null, 2) + "\n",
    );
  }
}
try {
  await run("numerical-repair", async (row) => {
    const suffix =
      "\n           05 FILLER PIC 9(9)V99 VALUE 3000000.\n           05 FILLER PIC V9(4) VALUE .36.";
    const fake = scripted("");
    const s = createServices(cfg, live ? {} : { provider: fake });
    shared = s.llm;
    const revision = snapshot(s),
      c = new Sessions(home, "demo", revision).create();
    const criteria = scenario(s).criteria;
    function change(file: string, needle: string, replacement: string) {
      const lines = s.repo.analysis.files[file]!.split(/\r?\n/);
      const startLine = lines.findIndex((l) => l.includes(needle)) + 1;
      const originalText = lines[startLine - 1]!;
      return {
        file,
        startLine,
        endLine: startLine,
        originalText,
        replacement: originalText.replace(needle, replacement),
        explanation: "Candidate",
      };
    }
    const edits = [
      change(table, "VALUE .30.", "VALUE .30." + suffix),
      change(table, "OCCURS 7", "OCCURS 8"),
      change(table, "VALUE 7.", "VALUE 8."),
      change(form, " UNTIL SLAB-IX > 7", "\n               UNTIL SLAB-IX > TAX-SLAB-COUNT"),
      change(form, "IF SLAB-IX < 7", "IF SLAB-IX < TAX-SLAB-COUNT"),
    ];
    const p = draft(
      s,
      c.id,
      {
        instruction: criteria.intent.description,
        revision,
        scope: [form, table],
        targets: edits.map((e) => ({ file: e.file, start: e.startLine, end: e.endLine })),
      },
      criteria,
      { summary: "Candidate", edits, warnings: [], assumptions: [] },
    );
    p.validation = await execute(s, p.changes, criteria);
    ensure(
      p.validation.compiled && p.validation.business === "failed",
      "Missing numerical failure",
    );
    row.before = p.validation.business;
    if (!live) {
      const f = literal
        ? new FakeProvider([
            {
              text: JSON.stringify({
                id: "T1L3",
                value: ".3500",
                reason: "Synthetic decimal equivalence",
              }),
            },
          ])
        : scripted(edits[0]!.replacement.replace(".36.", ".35."));
      fake.completeJson = f.completeJson.bind(f);
    }
    const a = await respond(
      s,
      c,
      {
        action: "repair",
        repairMode: literal ? "numeric_literal" : undefined,
        instruction:
          "Correct the failing numerical rule with the smallest change. Retain all other candidate edits.",
        provider: s.llm.providerId,
        bypassCache: true,
        revision,
        proposalId: p.id,
      },
      AbortSignal.timeout(95000),
      () => {},
      p,
      undefined,
      1,
    );
    Object.assign(row, { timings: a.timings, cached: a.meta?.cached, model: a.meta?.model });
    const q = a.proposal;
    ensure(
      q && JSON.stringify(q.criteria) === JSON.stringify(criteria),
      "Missing proposal or criteria mismatch",
    );
    row.changedTargets = q.edits
      .filter(
        (e) =>
          !p.edits.some(
            (old) =>
              old.file === e.file &&
              old.startLine === e.startLine &&
              canonical(old.replacement) === canonical(e.replacement),
          ),
      )
      .map((e) => [e.file, e.startLine]);
    row.scopeCheck = rateOnly(p.changes[table]!, q.changes[table] ?? "");
    ensure(
      Object.keys(q.changes).length === 2 &&
        q.changes[form] === p.changes[form] &&
        row.scopeCheck === "allowed",
      "Outside numerical transformation",
    );
    const proof = await execute(s, q.changes, criteria);
    Object.assign(row, {
      compiled: proof.compiled,
      business: proof.business,
      regression: proof.regression,
    });
    ensure(proof.verdict === "pass", "Numerical repair failed");
  });
  if (!retry)
    await run("stock", async (row) => {
      const e = examples[0]!,
        root = join(home, "fixture"),
        file = "src/STOCK.cbl";
      mkdirSync(join(root, "src"), { recursive: true });
      mkdirSync(join(root, "copybooks"));
      writeFileSync(join(root, file), program(e));
      writeFileSync(
        join(root, "copybooks/LIMITS.cpy"),
        "       01 LIMIT-VALUE PIC 999 VALUE 20.\n",
      );
      writeFileSync(join(root, "cobalt.json"), JSON.stringify(manifest(e.id)));
      const d = createServices(
        { ...cfg, DEMO_REPO: root },
        {
          workspaceId: e.id,
          ...(live ? {} : { provider: scripted("           IF ON-HAND > LIMIT-VALUE") }),
        },
      );
      if (live && shared) d.llm = shared;
      const revision = snapshot(d),
        c = new Sessions(home, e.id, revision).create();
      const a = await respond(
        d,
        c,
        {
          action: "refactor",
          instruction:
            "Replace only the literal threshold with LIMIT-VALUE. Keep the IF and its behaviour.",
          provider: d.llm.providerId,
          bypassCache: true,
          revision,
          targets: [{ file, start: 14, end: 14 }],
        },
        AbortSignal.timeout(95000),
        () => {},
        undefined,
        undefined,
        1,
      );
      Object.assign(row, { timings: a.timings, cached: a.meta?.cached, model: a.meta?.model });
      const text = a.proposal?.changes[file];
      ensure(
        text && canonical(text) === canonical(program(e).replace("> 20", "> LIMIT-VALUE")),
        "Outside stock transformation",
      );
      writeFileSync(join(root, file), text);
      const spec = d.repo.workspace.manifest,
        bin = join(root, "bin");
      const builds = await buildAll({ cobc: d.cfg.COBC_PATH, timeoutMs: 30000 }, root, spec, bin);
      row.compiled = builds.length === 1 && builds[0]!.ok;
      ensure(row.compiled, "Compilation failed");
      const job = await runJobChain(spec, bin, join(root, "io"), {}, 10000);
      row.behaviour = job.ok && job.steps[0]?.stdout.trim() === e.expected;
      ensure(row.behaviour, "Unexpected stock output");
    });
} finally {
  rmSync(home, { recursive: true, force: true });
}
