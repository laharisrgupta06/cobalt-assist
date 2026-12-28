/**
 * What the server knows about each AI service and its models. Data only: scripts read it too.
 * Nothing else may depend on the name of a service or a model.
 */
import type { ChatRequest } from "./provider.js";

export interface ModelSettings {
  /** Writes code and rules. Worth a wait, and a second try after a refused answer. */
  code?: boolean;
  /** Answers questions. */
  quick?: boolean;
  /** Often breaks strict JSON, so structured answers go to the other models. */
  looseJson?: boolean;
  /** Tokens on top of the answer's own limit, for a model whose reasoning counts against it. */
  reasoningRoom?: number;
  /** Extra request parameters, such as how much to reason. */
  params?: (req: ChatRequest) => Record<string, unknown>;
}

export interface ProviderSettings {
  /** The name people know. */
  label: string;
  baseURL: string;
  /** The line in .env that holds its key. */
  key: "GROQ_API_KEY" | "OPENROUTER_API_KEY";
  keysPage: string;
  /** Defaults for LLM_MODELS, LLM_TPM_BUDGET, LLM_RPM_BUDGET and LLM_TIMEOUT_MS. */
  models: string[];
  tokensPerMinute: number;
  requestsPerMinute: number;
  timeoutMs: number;
  outputLimit: "max_completion_tokens" | "max_tokens";
  /** Sent with every request. */
  body?: Record<string, unknown>;
  /** Ask for selected lines and rules in the small, fixed forms. */
  compact: boolean;
  settings: Record<string, ModelSettings>;
}

const effort = (req: ChatRequest) => req.reasoningEffort ?? "low";
const groqReasoning = (req: ChatRequest) => ({
  include_reasoning: false,
  reasoning_effort: effort(req),
});
const openRouterReasoning = (req: ChatRequest) => ({
  reasoning: { effort: effort(req), exclude: true },
});

export const PROVIDERS: Record<string, ProviderSettings> = {
  groq: {
    label: "Groq",
    baseURL: "https://api.groq.com/openai/v1",
    key: "GROQ_API_KEY",
    keysPage: "https://console.groq.com/keys",
    models: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
    tokensPerMinute: 8000,
    requestsPerMinute: 30,
    timeoutMs: 60_000,
    outputLimit: "max_completion_tokens",
    compact: true,
    settings: {
      "openai/gpt-oss-120b": { code: true, params: groqReasoning },
      "openai/gpt-oss-20b": { quick: true, params: groqReasoning },
      // Repeatedly returned HTTP 400 json_validate_failed in strict mode.
      "qwen/qwen3.8-27b": { looseJson: true, params: () => ({ reasoning_format: "hidden" }) },
    },
  },
  openrouter: {
    label: "OpenRouter",
    baseURL: "https://openrouter.ai/api/v1",
    key: "OPENROUTER_API_KEY",
    keysPage: "https://openrouter.ai/keys",
    models: ["z-ai/glm-5.3:free"],
    // Free models are limited by requests, not by tokens.
    tokensPerMinute: 200_000,
    requestsPerMinute: 20,
    timeoutMs: 90_000,
    outputLimit: "max_tokens",
    // Only hosts that honour every setting, and that do not store or train on what they receive.
    body: { provider: { require_parameters: true, data_collection: "deny" } },
    compact: true,
    settings: {
      // Always reasons. It accepts low, high and max only, and uses max unless told otherwise.
      "z-ai/glm-5.3:free": {
        code: true,
        quick: true,
        reasoningRoom: 8000,
        params: (req) => ({
          reasoning: { effort: effort(req) === "high" ? "high" : "low", exclude: true },
        }),
      },
      "openai/gpt-oss-120b": { code: true, reasoningRoom: 2000, params: openRouterReasoning },
      "openai/gpt-oss-20b": { quick: true, reasoningRoom: 2000, params: openRouterReasoning },
    },
  },
};

/** A service that is not listed above, such as a local one, is assumed to treat a model as Groq does. */
export function modelSettings(provider: string, model: string): ModelSettings {
  return (PROVIDERS[provider] ?? PROVIDERS.groq!).settings[model] ?? {};
}

/** The configured model for code and rules, or for questions. */
export function preferredModel(provider: string, models: string[], use: "code" | "quick") {
  return models.find((m) => modelSettings(provider, m)[use]) ?? models[0];
}

/** The service that an address belongs to. */
export function providerAt(baseURL: string | undefined): string | undefined {
  const host = (url: string) => (URL.canParse(url) ? new URL(url).host : undefined);
  if (!baseURL) return undefined;
  return Object.keys(PROVIDERS).find((id) => host(PROVIDERS[id]!.baseURL) === host(baseURL));
}
