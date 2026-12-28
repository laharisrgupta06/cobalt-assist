/**
 * Verifies the local development environment for CobaltAssist.
 * Usage: pnpm check:env
 * Exit code 0 when all required checks pass. Optional checks only warn.
 * Never prints secret values.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { PROVIDERS } from "../apps/server/src/ai/providers.js";

const run = promisify(execFile);

type Status = "ok" | "warn" | "fail";
interface Check {
  name: string;
  status: Status;
  detail: string;
}

const HELLO = [
  "       IDENTIFICATION DIVISION.",
  "       PROGRAM-ID. HELLO.",
  "       PROCEDURE DIVISION.",
  '           DISPLAY "COBALT-OK"',
  "           STOP RUN.",
  "",
].join("\n");

function readDotEnv(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && m[1]) out[m[1]] = (m[2] ?? "").replace(/^["']|["']$/g, "");
  }
  return out;
}

async function checkNode(): Promise<Check> {
  const major = Number(process.versions.node.split(".")[0]);
  return {
    name: "Node.js >= 22",
    status: major >= 22 ? "ok" : "fail",
    detail: process.version,
  };
}

async function checkCobc(cobc: string): Promise<Check[]> {
  const checks: Check[] = [];
  try {
    const { stdout } = await run(cobc, ["--version"]);
    const version = stdout.split("\n")[0] ?? "";
    checks.push({ name: "GnuCOBOL (cobc) on PATH", status: "ok", detail: version });
  } catch {
    checks.push({
      name: "GnuCOBOL (cobc) on PATH",
      status: "fail",
      detail: `'${cobc}' not found. Install: brew install gnucobol (macOS) or apt-get install gnucobol`,
    });
    return checks;
  }
  const dir = mkdtempSync(join(tmpdir(), "cobalt-env-"));
  try {
    writeFileSync(join(dir, "HELLO.cbl"), HELLO);
    await run(cobc, ["-x", "-o", join(dir, "hello"), join(dir, "HELLO.cbl")], { timeout: 30_000 });
    const { stdout } = await run(join(dir, "hello"), [], { timeout: 10_000 });
    const ok = stdout.trim() === "COBALT-OK";
    checks.push({
      name: "cobc compiles and runs a program",
      status: ok ? "ok" : "fail",
      detail: ok ? "compiled + executed" : `unexpected output: ${stdout.trim()}`,
    });
  } catch (err) {
    checks.push({
      name: "cobc compiles and runs a program",
      status: "fail",
      detail: err instanceof Error ? (err.message.split("\n")[0] ?? "") : String(err),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return checks;
}

/** Docker is optional, but without a working runner image no AI edit can be validated. */
async function checkRunner(configured: string): Promise<Check[]> {
  const docker = async (...args: string[]): Promise<string | null> => {
    try {
      return (await run("docker", args, { timeout: 15_000 })).stdout.trim();
    } catch {
      return null;
    }
  };
  if (!(await docker("version", "--format", "{{.Server.Version}}")))
    return [
      {
        name: "Docker answers",
        status: "warn",
        detail: "not running — start Docker Desktop; AI edits cannot be validated without it",
      },
    ];
  const checks: Check[] = [{ name: "Docker answers", status: "ok", detail: "running" }];
  const name = "Runner image matches .env";
  const built = await docker("image", "inspect", "--format", "{{.Id}}", "cobalt-runner:local");
  const usable =
    /^sha256:[0-9a-f]{64}$/.test(configured) &&
    (await docker("image", "inspect", "--format", "{{.Id}}", configured)) !== null;
  if (usable && (!built || built === configured))
    checks.push({ name, status: "ok", detail: "ready" });
  else if (usable)
    checks.push({
      name,
      status: "warn",
      detail: `.env uses an older image. For the newest build set COBALT_RUNNER_IMAGE=${built}`,
    });
  else
    checks.push({
      name,
      status: "warn",
      detail: built
        ? `set COBALT_RUNNER_IMAGE=${built} in .env, then restart the server`
        : "not built — run: docker build -t cobalt-runner:local runner",
    });
  return checks;
}

function checkEnvFile(env: Record<string, string>): Check[] {
  const hasFile = existsSync(".env");
  const get = (name: string) => process.env[name] || env[name] || "";
  const provider = get("LLM_PROVIDER") || "groq";
  const name = get("LLM_API_KEY") ? "LLM_API_KEY" : (PROVIDERS[provider]?.key ?? "LLM_API_KEY");
  const key = get(name);
  return [
    {
      name: ".env file present",
      status: hasFile ? "ok" : "warn",
      detail: hasFile ? "found" : "missing — copy .env.example to .env",
    },
    {
      name: name + " set",
      status: key.length > 0 ? "ok" : "warn",
      detail:
        key.length > 0
          ? `set (value hidden), for LLM_PROVIDER=${provider}`
          : `not set — LLM_PROVIDER=${provider} needs it for the AI features`,
    },
  ];
}

async function main(): Promise<void> {
  const env = readDotEnv(".env");
  const cobc = env.COBC_PATH || process.env.COBC_PATH || "cobc";
  const image = process.env.COBALT_RUNNER_IMAGE || env.COBALT_RUNNER_IMAGE || "";
  const checks: Check[] = [
    await checkNode(),
    ...(await checkCobc(cobc)),
    ...checkEnvFile(env),
    ...(await checkRunner(image)),
  ];
  const icon: Record<Status, string> = { ok: "✔", warn: "!", fail: "✘" };
  for (const c of checks) console.log(`${icon[c.status]} ${c.name.padEnd(36)} ${c.detail}`);
  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.filter((c) => c.status === "warn").length;
  console.log(
    `\n${failed === 0 ? "Environment OK" : "Environment NOT ready"} (${failed} failed, ${warned} warnings)`,
  );
  process.exitCode = failed === 0 ? 0 : 1;
}

void main();
