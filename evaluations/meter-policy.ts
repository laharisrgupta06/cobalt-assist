import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServices, loadConfig } from "@cobalt/server";
import { evaluateRules, type DatasetResult } from "@cobalt/core";
import { snapshot, Sessions } from "../apps/server/src/ai/sessions.js";
import { respond } from "../apps/server/src/ai/assistant.js";
import { fieldsFor } from "../apps/server/src/ai/criteria.js";
import { FakeProvider } from "../apps/server/test/fake-provider.js";
import { examples, manifest, program } from "./fixtures/examples.js";
import { ensure } from "./types.js";
const home = mkdtempSync(join(tmpdir(), "meter-")),
  live = process.argv.includes("--live");
const row: Record<string, unknown> = { mode: live ? "live" : "scripted", ok: false };
try {
  const root = join(home, "fixture"),
    file = "src/METER.cbl";
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "copybooks"));
  const lines = program(examples[1]!)
    .replace(
      "       DATA DIVISION.",
      [
        "       ENVIRONMENT DIVISION.",
        "       INPUT-OUTPUT SECTION.",
        "       FILE-CONTROL.",
        '           SELECT BILL-FILE ASSIGN TO "OUTFILE"',
        "               ORGANIZATION LINE SEQUENTIAL.",
        "       DATA DIVISION.",
        "       FILE SECTION.",
        "       FD BILL-FILE.",
        "       01 BILL-REC.",
        "           05 BILL-ID PIC 9.",
        "           05 BILL-UNITS PIC 9(4).",
        "           05 BILL-COST PIC 999.",
      ].join("\n"),
    )
    .replace("       COPY LIMITS.", "       01 UNRELATED PIC 9.")
    .replace(
      "           DISPLAY CHARGE",
      [
        "           OPEN OUTPUT BILL-FILE",
        "           MOVE 1 TO BILL-ID",
        "           MOVE UNITS-USED TO BILL-UNITS",
        "           MOVE CHARGE TO BILL-COST",
        "           WRITE BILL-REC",
        "           CLOSE BILL-FILE",
      ].join("\n"),
    );
  writeFileSync(join(root, file), lines);
  const spec = manifest("METER");
  writeFileSync(
    join(root, "cobalt.json"),
    JSON.stringify({
      ...spec,
      datasets: {
        BILLS: { role: "output", key: "BILL-ID", layout: { program: file, record: "BILL-REC" } },
      },
      jobSteps: [{ ...spec.jobSteps[0], dd: { OUTFILE: "BILLS" } }],
    }),
  );
  const cfg = loadConfig({ ...process.env, DEMO_REPO: root, COBALT_HOME: home, LLM_CACHE: "off" });
  if (live)
    ensure(
      cfg.LLM_PROVIDER === "groq" && cfg.LLM_BASE_URL === "https://api.groq.com/openai/v1",
      "Groq only",
    );
  const fake = new FakeProvider([
    {
      text: JSON.stringify({
        description: "Flat increase above 100",
        clarification: "",
        conditions: [{ field: "F2", comparison: ">", value: "100" }],
        affected: ["F3"],
        checks: [
          {
            output: "F3",
            operation: "conditional_delta",
            value: "7",
            measure: "",
            newRate: "",
            oldRate: "",
          },
        ],
        examples: ["150 units adds 7"],
      }),
    },
  ]);
  if (!live) process.env.COBALT_COMPACT = "1";
  const s = createServices(cfg, { workspaceId: "METER", ...(live ? {} : { provider: fake }) }),
    revision = snapshot(s);
  const a = await respond(
    s,
    new Sessions(home, "METER", revision).create(),
    {
      action: "assertions",
      instruction:
        "For UNITS-USED strictly above 100 add a flat 7 to the existing bill cost. Verify the difference for affected records only. Preserve identifiers and recorded units.",
      revision,
      scope: [file],
      provider: s.llm.providerId,
      bypassCache: true,
    },
    AbortSignal.timeout(95000),
    () => {},
    undefined,
    undefined,
    1,
  );
  Object.assign(row, { timings: a.timings, criteria: a.criteria, review: a.policyReview });
  ensure(
    a.criteria && a.policyReview?.discovered.includes("BILLS.BILL-COST"),
    "Missing policy or lineage",
  );
  const data: DatasetResult = {
    dataset: "BILLS",
    kind: "records",
    counts: { expected: 1, total: 3, unexpected: 0, missingExpected: 0, unchanged: 2 },
    records: [99, 100, 150].map((n) => ({
      key: String(n),
      before: { "BILL-UNITS": String(n), "BILL-COST": n > 100 ? "300" : "0" },
      after: { "BILL-UNITS": String(n), "BILL-COST": n > 100 ? "307" : "0" },
      status: "unchanged",
      diffs: [],
      classification: "unchanged",
      inScope: n > 100,
      unexpectedFields: [],
    })),
  };
  const result = evaluateRules(a.criteria.rules, [data], fieldsFor(s));
  row.checks = result.map((r) => [r.key, r.field, r.status]);
  ensure(
    result.length === 1 &&
      result[0]?.key === "150" &&
      result[0].field === "BILL-COST" &&
      result[0].status === "passed" &&
      a.policyReview?.proposedFields.join(",") === "BILLS.BILL-COST",
    "Rule mismatch",
  );
  row.ok = true;
} catch (e) {
  if (e instanceof Error && "timings" in e) row.timings = e.timings;
  row.error = e instanceof Error ? e.message.slice(0, 140) : "Failed";
  process.exitCode = 1;
} finally {
  console.log(row.mode, row.ok, row.error, row.checks);
  writeFileSync(
    "evaluations/results/phase4-meter-" +
      row.mode +
      (process.argv.includes("--repeat") ? "-repeat" : "") +
      ".json",
    JSON.stringify(row, null, 2) + "\n",
  );
  rmSync(home, { recursive: true, force: true });
}
