/**
 * The real server for the browser tests, with scripted AI replies and controls under /__test/ that only
 * this file has. Listens on localhost. Data goes to a temporary folder that is removed afterwards.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, ProviderError, type ChatRequest } from "../../apps/server/src/index.js";
import { inSandbox } from "../../apps/server/src/cobc/docker.js";
import { projectApp } from "../../apps/server/src/workspace/projects.js";
import { FakeProvider, type Step } from "../../apps/server/test/fake-provider.js";

/** What a test asks for, as JSON. `waitMs` delays a reply, so that a request can be stopped. */
export type Scripted =
  { text: string; waitMs?: number } | { fail: "rate_limit" | "network" | "auth"; retryMs?: number };
export interface Setup {
  /** ready: the configured image. missing: a well-formed ID that does not exist. off: not configured. */
  runner?: "ready" | "missing" | "off";
  docker?: "up" | "down";
  /** The compiler on this computer, which only reviewed samples may use. Off by default. */
  native?: boolean;
  /** AI requests allowed per minute. */
  perMinute?: number;
}

const base = loadConfig();
const homes: string[] = [];
let queue: (Step & { waitMs?: number })[] = [];
let calls = 0;
let release: () => void = () => {};

class Scripting extends FakeProvider {
  private async pause(req: ChatRequest) {
    calls += 1;
    const ms = queue[0]?.waitMs ?? 0;
    if (!ms) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      req.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        queue.shift(); // the stopped reply is used up
        reject(req.signal?.reason);
      });
    });
  }
  override async streamText(model: string, req: ChatRequest) {
    await this.pause(req);
    return super.streamText(model, req);
  }
  override async completeJson(...args: Parameters<FakeProvider["completeJson"]>) {
    await this.pause(args[1]);
    return super.completeJson(...args);
  }
}

function start(setup: Setup): RequestListener {
  const home = mkdtempSync(join(tmpdir(), "cobalt-e2e-"));
  homes.push(home);
  queue = [];
  calls = 0;
  if (setup.docker === "down") process.env.DOCKER_HOST = "unix:///cobalt-e2e/no-docker.sock";
  else delete process.env.DOCKER_HOST;
  return projectApp(
    {
      ...base,
      GROQ_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      LLM_API_KEY: undefined,
      LLM_MODELS: ["scripted-model"],
      LLM_TPM_BUDGET: 1_000_000,
      LLM_RPM_BUDGET: setup.perMinute ?? 1_000,
      LLM_CACHE: "off",
      COBALT_HOME: home,
      COBC_PATH: setup.native ? base.COBC_PATH : "absent-native-compiler",
      COBALT_RUNNER_IMAGE:
        setup.runner === "off"
          ? undefined
          : setup.runner === "missing"
            ? "sha256:" + "0".repeat(64)
            : base.COBALT_RUNNER_IMAGE,
    },
    new Scripting(queue),
  );
}
let app = start({});

async function body(q: IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of q) text += String(chunk);
  return text ? JSON.parse(text) : {};
}
const step = (s: Scripted): Step & { waitMs?: number } =>
  "fail" in s
    ? { error: new ProviderError(s.fail, "scripted " + s.fail, undefined, s.retryMs ?? 60_000) }
    : s;

async function control(name: string, q: IncomingMessage): Promise<unknown> {
  const data = await body(q);
  if (name === "reset") app = start(data as Setup);
  else if (name === "script") queue.push(...(data as Scripted[]).map(step));
  else if (name === "hold") {
    // Real containers: the runner is busy because four sandboxes are open.
    const held = new Promise<void>((resolve) => (release = resolve));
    const opened = Array.from(
      { length: 4 },
      () =>
        new Promise<void>((resolve, reject) => {
          inSandbox(base.COBALT_RUNNER_IMAGE!, () => (resolve(), held)).catch(reject);
        }),
    );
    await Promise.all(opened);
  } else if (name === "release") release();
  else if (name !== "state") throw new Error("Unknown control " + name);
  return { calls, left: queue.length };
}

createServer((q, s) => {
  if (!q.url?.startsWith("/__test/")) return app(q, s);
  control(q.url.slice(8), q)
    .then((r) => s.end(JSON.stringify(r)))
    .catch((e: unknown) => {
      s.statusCode = 500;
      s.end(String(e));
    });
}).listen(Number(process.env.E2E_PORT ?? 8797), "127.0.0.1");

process.on("exit", () => {
  for (const home of homes) rmSync(home, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
