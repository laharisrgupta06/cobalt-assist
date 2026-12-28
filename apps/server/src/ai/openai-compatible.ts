import { sanitized, auditSchema } from "./diagnostics.js";
/**
 * OpenAI-compatible chat provider (Groq, OpenRouter, Ollama, …) via the `openai` SDK with a configurable base URL.
 * What each service and model accepts is in providers.ts; never logprobs, n>1 or messages[].name.
 */
import OpenAI, { APIError } from "openai";
import {
  ProviderError,
  type ChatRequest,
  type JsonSchemaSpec,
  type LlmProvider,
  type RateInfo,
  type StreamChunk,
  type Usage,
} from "./provider.js";
import { modelSettings, PROVIDERS } from "./providers.js";

function parseDuration(v: string | null): number | undefined {
  if (!v) return undefined;
  let ms = 0;
  for (const m of v.matchAll(/([\d.]+)(ms|s|m|h)/g)) {
    const n = Number(m[1]);
    ms += m[2] === "ms" ? n : m[2] === "s" ? n * 1000 : m[2] === "m" ? n * 60_000 : n * 3_600_000;
  }
  return ms || (Number.isFinite(Number(v)) ? Number(v) * 1000 : undefined);
}

export function rateFromHeaders(h: Headers): RateInfo {
  const num = (k: string): number | undefined => {
    const v = h.get(k);
    return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
  };
  const out: RateInfo = {};
  const set = <K extends keyof RateInfo>(k: K, v: RateInfo[K] | undefined): void => {
    if (v !== undefined) out[k] = v;
  };
  set("remainingTokens", num("x-ratelimit-remaining-tokens"));
  set("limitTokens", num("x-ratelimit-limit-tokens"));
  set("remainingRequests", num("x-ratelimit-remaining-requests"));
  set("limitRequests", num("x-ratelimit-limit-requests"));
  set("resetTokensMs", parseDuration(h.get("x-ratelimit-reset-tokens")));
  return out;
}

/** The output limit and the extra parameters that this service and model need. */
export function modelParams(
  provider: string,
  model: string,
  req: ChatRequest,
): Record<string, unknown> {
  const service = PROVIDERS[provider];
  const settings = modelSettings(provider, model);
  return {
    [service?.outputLimit ?? "max_completion_tokens"]:
      req.maxTokens + (settings.reasoningRoom ?? 0),
    ...service?.body,
    ...settings.params?.(req),
  };
}

function toUsage(
  u:
    | {
        prompt_tokens?: number;
        completion_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number } | null;
      }
    | null
    | undefined,
): Usage | undefined {
  if (!u) return undefined;
  return {
    inputTokens: u.prompt_tokens ?? 0,
    outputTokens: u.completion_tokens ?? 0,
    ...(u.prompt_tokens_details?.cached_tokens
      ? { cachedTokens: u.prompt_tokens_details.cached_tokens }
      : {}),
  };
}

/** How long to wait: Retry-After, or OpenRouter's reset time in milliseconds since 1970. */
function retryAfter(h: { get?: (k: string) => string | null } | undefined): number | undefined {
  const wait = parseDuration(h?.get?.("retry-after") ?? null);
  if (wait !== undefined) return wait;
  const reset = Number(h?.get?.("x-ratelimit-reset") || NaN);
  return reset > 1e12 ? Math.max(1000, reset - Date.now()) : undefined;
}

/** What the service said about itself, such as which spending limit was reached. */
function metadata(err: APIError): Record<string, unknown> {
  const m = (err.error as { metadata?: unknown } | undefined)?.metadata;
  return m && typeof m === "object" ? (m as Record<string, unknown>) : {};
}

export function toProviderError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof APIError) {
    // A failure after the answer has begun arrives with HTTP 200, and its status in the body.
    const code: unknown = err.code;
    const status = err.status ?? (typeof code === "number" ? code : undefined);
    const retry = retryAfter(err.headers);
    const d = sanitized({ ...err, message: err.message, status });
    const about = metadata(err);
    // The host's capacity for everyone's free requests is full. The account's own limit is not reached.
    if (status === 429 && String(about.limit_source).startsWith("upstream_provider"))
      d.category = "host_busy";
    const declined = /^(content_policy_violation|refusal)$/.test(String(about.error_type));
    // An error in the middle of a stream has a code but no status. The service was reached all the same.
    const midStream = !status && !!err.error;
    const kind =
      d.category === "generation_failed"
        ? "unreadable"
        : status === 429 || code === "rate_limit_exceeded"
          ? "rate_limit"
          : status === 402 || (status === 403 && about.limit_source)
            ? "no_credit"
            : status === 401 || (status === 403 && !declined)
              ? "auth"
              : status === 404 || (status && status >= 500) || midStream
                ? "unavailable"
                : status
                  ? "bad_request"
                  : "network";
    return new ProviderError(kind, d.message, status, retry, d);
  }
  const d = sanitized({ message: err instanceof Error ? err.message : "" });
  return new ProviderError("network", d.message, undefined, undefined, d);
}

export class OpenAICompatibleProvider implements LlmProvider {
  private readonly client: OpenAI;

  constructor(
    readonly id: string,
    baseURL: string,
    apiKey: string,
    timeoutMs = 60_000,
  ) {
    this.client = new OpenAI({ baseURL, apiKey, timeout: timeoutMs, maxRetries: 0 });
  }

  async streamText(
    model: string,
    req: ChatRequest,
  ): Promise<{ chunks: AsyncIterable<StreamChunk>; rate: RateInfo }> {
    try {
      const body = {
        model,
        messages: req.messages,
        temperature: req.temperature ?? 0.2,
        stream: true as const,
        ...modelParams(this.id, model, req),
      };
      const { data, response } = await this.client.chat.completions
        .create(body as never, { signal: req.signal })
        .withResponse();
      const stream = data as unknown as AsyncIterable<{
        choices?: { delta?: { content?: string | null } }[];
        usage?: never;
        x_groq?: { usage?: never };
      }>;
      async function* chunks(): AsyncIterable<StreamChunk> {
        try {
          for await (const c of stream) {
            const delta = c.choices?.[0]?.delta?.content;
            const usage = toUsage(c.usage ?? c.x_groq?.usage);
            if (delta) yield { delta };
            if (usage) yield { usage };
          }
        } catch (err) {
          throw toProviderError(err);
        }
      }
      return { chunks: chunks(), rate: rateFromHeaders(response.headers) };
    } catch (err) {
      throw toProviderError(err);
    }
  }

  async completeJson(
    model: string,
    req: ChatRequest,
    schema: JsonSchemaSpec,
  ): Promise<{ text: string; usage?: Usage; rate: RateInfo }> {
    try {
      if (req.mode !== "json_object") auditSchema(schema.schema);
      const body = {
        model,
        messages:
          req.mode === "json_object"
            ? [
                ...req.messages,
                { role: "user", content: "Return JSON matching " + JSON.stringify(schema.schema) },
              ]
            : req.messages,
        temperature: 0,
        response_format:
          req.mode === "json_object"
            ? { type: "json_object" }
            : {
                type: "json_schema",
                json_schema: { name: schema.name, schema: schema.schema, strict: true },
              },
        ...modelParams(this.id, model, req),
      };
      const { data, response } = await this.client.chat.completions
        .create(body as never, { signal: req.signal })
        .withResponse();
      const completion = data as unknown as {
        choices?: {
          message: { content: string | null };
          finish_reason?: string;
          error?: object;
        }[];
        usage?: never;
        error?: object;
      };
      const choice = completion.choices?.[0];
      const failed = completion.error ?? choice?.error;
      if (failed) throw new APIError(undefined, failed, undefined, response.headers);
      if (choice?.finish_reason === "length")
        throw new ProviderError("invalid_output", "The answer was cut off before it was complete");
      const usage = toUsage(completion.usage);
      return {
        text: choice?.message.content ?? "",
        ...(usage ? { usage } : {}),
        rate: rateFromHeaders(response.headers),
      };
    } catch (err) {
      throw toProviderError(err);
    }
  }

  async listModels(): Promise<string[]> {
    try {
      const list = await this.client.models.list();
      return list.data.map((m) => m.id).sort();
    } catch (err) {
      throw toProviderError(err);
    }
  }
}
