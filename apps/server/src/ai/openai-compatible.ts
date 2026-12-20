/**
 * OpenAI-compatible chat provider (Groq, OpenRouter, Ollama, …) via the `openai` SDK with a configurable base URL.
 * Only parameters Groq documents are sent; never logprobs, n>1 or messages[].name.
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

/** Model-family parameters (reasoning control). */
export function modelParams(model: string, req: ChatRequest): Record<string, unknown> {
  if (model.startsWith("openai/gpt-oss"))
    return { include_reasoning: false, reasoning_effort: req.reasoningEffort ?? "low" };
  if (model.startsWith("qwen/")) return { reasoning_format: "hidden" };
  return {};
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

export function toProviderError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof APIError) {
    const status = err.status;
    const retry = parseDuration(err.headers?.get?.("retry-after") ?? null);
    const msg = err.message;
    if (status === 429) return new ProviderError("rate_limit", msg, status, retry);
    if (status === 401 || status === 403)
      return new ProviderError("auth", "provider rejected the API key", status);
    if (status === 404 || /decommission|not found|does not exist|model_not_found/i.test(msg))
      return new ProviderError("unavailable", msg, status);
    if (status === 400 || status === 422) return new ProviderError("bad_request", msg, status);
    if (status !== undefined && status >= 500)
      return new ProviderError("unavailable", msg, status, retry);
    return new ProviderError("network", msg, status);
  }
  return new ProviderError("network", err instanceof Error ? err.message : String(err));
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
        max_completion_tokens: req.maxTokens,
        temperature: req.temperature ?? 0.2,
        stream: true as const,
        ...modelParams(model, req),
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
      const body = {
        model,
        messages: req.messages,
        max_completion_tokens: req.maxTokens,
        temperature: req.temperature ?? 0.2,
        response_format: {
          type: "json_schema",
          json_schema: { name: schema.name, schema: schema.schema, strict: true },
        },
        ...modelParams(model, req),
      };
      const { data, response } = await this.client.chat.completions
        .create(body as never, { signal: req.signal })
        .withResponse();
      const completion = data as unknown as {
        choices: { message: { content: string | null }; finish_reason?: string }[];
        usage?: never;
      };
      const choice = completion.choices[0];
      if (choice?.finish_reason === "length")
        throw new ProviderError("invalid_output", "response truncated at the token limit");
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
