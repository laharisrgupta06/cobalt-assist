/**
 * Server configuration from environment variables (validated). Secrets are never logged.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(8787),
  COBC_PATH: z.string().default("cobc"),
  COBALT_HOME: z.string().default(join(REPO_ROOT, ".cobalt")),
  DEMO_REPO: z.string().default(join(REPO_ROOT, "demo-repo")),
  RUN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  COMPILE_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
});

export type Config = z.infer<typeof schema>;

/** Read KEY=VALUE pairs from a .env file without overriding real environment variables. */
export function readDotEnv(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m?.[1]) out[m[1]] = (m[2] ?? "").replace(/^["']|["']$/g, "");
  }
  return out;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const merged = { ...readDotEnv(join(REPO_ROOT, ".env")), ...env };
  const cleaned = Object.fromEntries(
    Object.entries(merged).filter(([, v]) => v !== undefined && v !== ""),
  );
  return schema.parse(cleaned);
}
