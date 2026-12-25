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
  COBALT_RUNNER_IMAGE: z
    .string()
    .regex(/^sha256:[0-9a-f]{64}$/)
    .optional(),
  COBC_PATH: z.string().default("cobc"),
  COBALT_HOME: z.string().default(join(REPO_ROOT, ".cobalt")),
  DEMO_REPO: z.string().default(join(REPO_ROOT, "demo-repo")),
  RUN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  COMPILE_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  // AI provider (OpenAI-compatible). The key is never logged or sent to the browser.
  AI_MAX_REPAIRS: z.coerce.number().int().min(0).max(5).default(2),
  LLM_PROVIDER: z.string().default("groq"),
  LLM_BASE_URL: z.string().url().default("https://api.groq.com/openai/v1"),
  GROQ_API_KEY: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODELS: z
    .string()
    .default("openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b")
    .transform((v) =>
      v
        .split(",")
        .map((m) => m.trim())
        .filter((m) => m.length > 0),
    ),
  LLM_TPM_BUDGET: z.coerce.number().int().positive().default(8000),
  LLM_RPM_BUDGET: z.coerce.number().int().positive().default(30),
  LLM_CONTEXT_TOKENS: z.coerce.number().int().positive().default(3000),
  LLM_MAX_OUTPUT_EXPLAIN: z.coerce.number().int().positive().default(1200),
  LLM_MAX_OUTPUT_PROPOSE: z.coerce.number().int().positive().default(3000),
  LLM_CACHE: z.enum(["on", "off"]).default("on"),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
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

/** The provider API key, if configured (LLM_API_KEY takes precedence over GROQ_API_KEY). */
export function apiKey(cfg: Config): string | undefined {
  return cfg.LLM_API_KEY || cfg.GROQ_API_KEY || undefined;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const merged = { ...readDotEnv(join(REPO_ROOT, ".env")), ...env };
  const cleaned = Object.fromEntries(
    Object.entries(merged).filter(([, v]) => v !== undefined && v !== ""),
  );
  return schema.parse(cleaned);
}
