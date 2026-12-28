/**
 * Sends the easy, medium and hard edits of tests/e2e/edits.ts to the configured AI provider, runs each
 * proposal in Docker and compares the results with the values worked out by hand. This sends sample COBOL
 * to the provider and uses real requests, so it asks for --send and stops at 40 requests (--max to lower).
 * Wrong answers are reported as they are, never asked again.
 * Usage: node --import tsx scripts/live-edits.ts --send [--max 40] [--only M1,E2]
 *        --scripted instead of --send checks this script with prepared replies: no AI and no requests.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { DatasetResult } from "@cobalt/core";
import {
  apiKey,
  loadConfig,
  OpenAICompatibleProvider,
  ProviderError,
  type LlmProvider,
} from "../apps/server/src/index.js";
import { projectApp } from "../apps/server/src/workspace/projects.js";
import { FakeProvider, type Step } from "../apps/server/test/fake-provider.js";
import { EDITS, reply, type Edit } from "../tests/e2e/edits.js";

const LIMIT = 40;
const { values: args } = parseArgs({
  options: {
    send: { type: "boolean", default: false },
    scripted: { type: "boolean", default: false },
    max: { type: "string", default: String(LIMIT) },
    only: { type: "string" },
  },
});
const max = Math.min(LIMIT, Number(args.max) || LIMIT);

interface Row {
  id: string;
  level: string;
  title: string;
  requests: number;
  model?: string;
  outcome: "correct" | "wrong result" | "did not run" | "no proposal" | "not asked";
  verdict?: string;
  problems: string[];
  diff?: string;
}
interface Proposal {
  id: string;
  diff: string;
  summary: string;
}
interface Status {
  revision: string;
  workspaceId: string;
  provider: string;
}

async function main(): Promise<void> {
  const cfg = loadConfig();
  const key = apiKey(cfg);
  if (!key && !args.scripted) throw new Error("No AI provider key is configured");
  if (!args.send && !args.scripted)
    throw new Error(
      "This sends the sample COBOL to " + cfg.LLM_BASE_URL + ". Add --send to agree.",
    );

  let requests = 0;
  const steps: Step[] = [];
  const real: LlmProvider = args.scripted
    ? new FakeProvider(steps)
    : new OpenAICompatibleProvider(cfg.LLM_PROVIDER, cfg.LLM_BASE_URL, key!, cfg.LLM_TIMEOUT_MS);
  const count = () => {
    if (requests >= max) throw new ProviderError("auth", `stopped at ${max} requests`);
    requests++;
  };
  const counted: LlmProvider = {
    id: real.id,
    streamText: async (...a) => (count(), real.streamText(...a)),
    completeJson: async (...a) => (count(), real.completeJson(...a)),
  };

  const home = mkdtempSync(join(tmpdir(), "cobalt-live-"));
  const server = createServer(
    projectApp(
      {
        ...cfg,
        ...(args.scripted ? { LLM_TPM_BUDGET: 1_000_000 } : {}),
        COBALT_HOME: home,
        LLM_CACHE: "off",
      },
      counted,
    ),
  );
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/projects/`;
  const json = async <T>(path: string, body?: object): Promise<T> => {
    const r = await fetch(base + path, {
      ...(body
        ? {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`${r.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  };

  async function run(e: Edit): Promise<Row> {
    const before = requests;
    const row: Row = {
      id: e.id,
      level: e.level,
      title: e.title,
      requests: 0,
      outcome: "not asked",
      problems: [],
    };
    if (requests >= max) return row;
    if (args.scripted) steps.splice(0, steps.length, { text: reply(e) });
    try {
      const { revision, workspaceId, provider } = await json<Status>(e.project + "/ai/v1/status");
      const v1 = `${e.project}/ai/v1/workspaces/${workspaceId}`;
      const chat = await json<{ id: string }>(v1 + "/conversations", { title: e.id, revision });
      const answer = await json<{
        proposal?: Proposal;
        text?: string;
        clarification?: string;
        meta?: { model?: string };
      }>(`${v1}/conversations/${chat.id}/messages`, {
        revision,
        instruction: "/edit " + e.prompt,
        provider,
        filePath: e.file,
        ...(e.scope ? { scope: e.scope } : {}),
        ...(e.newFiles ? { newFiles: e.newFiles } : {}),
      });
      row.model = answer.meta?.model;
      if (!answer.proposal) {
        row.outcome = "no proposal";
        row.problems = [answer.clarification ?? answer.text ?? "empty answer"];
        return row;
      }
      row.diff = answer.proposal.diff;
      const a = await json<{
        verdict: string;
        result: { characterization?: { datasets: DatasetResult[] }; executionMode?: string };
      }>(`${v1}/proposals/${answer.proposal.id}/validate`, { revision });
      row.verdict = a.verdict;
      const datasets = a.result.characterization?.datasets;
      row.problems = datasets ? e.check(datasets) : ["no results to compare"];
      row.outcome = !datasets ? "did not run" : row.problems.length ? "wrong result" : "correct";
    } catch (error) {
      row.problems.push(String(error));
      if (row.outcome === "not asked") row.outcome = "no proposal";
    } finally {
      row.requests = requests - before;
    }
    return row;
  }

  // The teammate's request goes out three times, because a model can answer it differently each time.
  const again = EDITS.filter((e) => e.id === "M1");
  const only = args.only?.split(",");
  const wanted = only ? EDITS.filter((e) => only.includes(e.id)) : [...EDITS, ...again, ...again];
  const rows: Row[] = [];
  try {
    for (const e of wanted) {
      const row = await run(e);
      rows.push(row);
      console.log(
        `${row.id.padEnd(3)} ${row.outcome.padEnd(13)} ${(row.verdict ?? "").padEnd(13)} ${row.requests} requests  ${row.model ?? ""}  ${row.title}`,
      );
      for (const p of row.problems.slice(0, 4)) console.log("      " + p);
    }
  } finally {
    server.close();
    rmSync(home, { recursive: true, force: true });
    const folder = join(import.meta.dirname, "..", ".cobalt", "e2e");
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, `${args.scripted ? "scripted" : "live"}-${Date.now()}.json`),
      JSON.stringify({ at: new Date().toISOString(), requests, rows }, null, 2),
    );
  }
  console.log(`${requests} of ${max} ${args.scripted ? "scripted replies" : "requests"} used`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
