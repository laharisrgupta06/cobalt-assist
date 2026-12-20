import { setTimeout as sleep } from "node:timers/promises";
/**
 * LlmService: the only path to a model. Adds caching, rate-limit governance and model fallback, and reports
 * what happened (model used, attempts, cache hits, waits) so the UI can show it honestly.
 */
import { estimateTokens } from "@cobalt/core";
import { cacheKey, type ResponseCache } from "./cache.js";
import type { Governor } from "./governor.js";
import {
  ProviderError,
  type ChatRequest,
  type JsonSchemaSpec,
  type LlmProvider,
  type Usage,
} from "./provider.js";

export type LlmEvent =
  | { type: "model"; model: string }
  | { type: "waiting"; model: string; waitMs: number }
  | { type: "fallback"; from: string; to?: string; reason: string }
  | { type: "cache-hit"; model: string; cachedAt: string };

export interface CallOptions {
  maxAttempts?: number;
  purpose: string;
  promptVersion: string;
  bypassCache?: boolean;
  onEvent?: (e: LlmEvent) => void;
  /** Longest acceptable wait for rate-limit capacity before failing (ms). */
  maxWaitMs?: number;
}

export interface LlmMeta {
  provider: string;
  model: string;
  cached: boolean;
  cachedAt?: string;
  usage?: Usage;
  durationMs: number;
  attempts: { model: string; outcome: string; detail?: string }[];
}

export class LlmUnavailableError extends Error {}

export function parseStructured(raw: string): unknown {
  const text = raw.trim();
  const fenced = /^\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}$/i.exec(text);
  return JSON.parse(fenced?.[1] ?? text);
}
export class LlmService {
  activity?: { model: string; cached: boolean; waitingUntil?: number };
  constructor(
    private readonly provider: LlmProvider | undefined,
    readonly governor: Governor,
    private readonly cache: ResponseCache,
  ) {}

  get configured(): boolean {
    return this.provider !== undefined;
  }

  get providerId(): string {
    return this.provider?.id ?? "none";
  }

  private estimate(req: ChatRequest): number {
    return (
      estimateTokens(req.messages.map((m) => m.content).join("\n")) +
      20 * req.messages.length +
      req.maxTokens
    );
  }

  private async run<T>(
    req: ChatRequest,
    opts: CallOptions,
    attempt: (model: string) => Promise<{ value: T; text: string; usage?: Usage }>,
    schemaName?: string,
  ): Promise<{ value: T; text: string; meta: LlmMeta; fromCache?: string }> {
    if (!this.provider)
      throw new LlmUnavailableError("no AI provider configured (set GROQ_API_KEY in .env)");
    const started = Date.now();
    req.signal?.throwIfAborted();
    const key = cacheKey(
      this.provider.id,
      JSON.stringify([
        opts.promptVersion,
        this.governor.models,
        opts.purpose,
        req.temperature,
        req.reasoningEffort,
      ]),
      req,
      schemaName,
    );
    const hit = opts.bypassCache ? undefined : this.cache.get(key);
    const attempts: LlmMeta["attempts"] = [];
    if (hit) {
      this.activity = { model: hit.model, cached: true };
      opts.onEvent?.({ type: "cache-hit", model: hit.model, cachedAt: hit.createdAt });
      return {
        value: undefined as T,
        text: hit.text,
        fromCache: hit.text,
        meta: {
          provider: hit.provider,
          model: hit.model,
          cached: true,
          cachedAt: hit.createdAt,
          ...(hit.usage ? { usage: hit.usage } : {}),
          durationMs: Date.now() - started,
          attempts: [{ model: hit.model, outcome: "cache-hit" }],
        },
      };
    }
    const tokens = this.estimate(req);
    const tried = new Set<string>();
    for (;;) {
      const plan = this.governor.plan(tokens, tried);
      if (!plan.model)
        throw new LlmUnavailableError(
          `AI unavailable: ${"reason" in plan ? plan.reason : "no capacity"}; ${attempts.map((a) => `${a.model}: ${a.outcome}`).join(", ") || "no attempts"}`,
        );
      if (plan.waitMs > 0) {
        if (plan.waitMs > (opts.maxWaitMs ?? 65_000))
          throw new LlmUnavailableError(
            `rate limit: next capacity in ${Math.ceil(plan.waitMs / 1000)} s`,
          );
        opts.onEvent?.({ type: "waiting", model: plan.model, waitMs: plan.waitMs });
        this.activity = {
          model: plan.model,
          cached: false,
          waitingUntil: Date.now() + plan.waitMs,
        };
        await sleep(plan.waitMs, undefined, { signal: req.signal });
        if (Date.now() - started > (opts.maxWaitMs ?? 65000) + 1000)
          throw new LlmUnavailableError("Rate limit wait exceeded. Retry later.");
        continue;
      }
      const model = plan.model;
      this.activity = { model, cached: false };
      tried.add(model);
      opts.onEvent?.({ type: "model", model });
      this.governor.reserve(model, tokens);
      try {
        const r = await attempt(model);
        req.signal?.throwIfAborted();
        attempts.push({ model, outcome: "ok" });
        this.cache.set({
          key,
          createdAt: new Date().toISOString(),
          provider: this.provider.id,
          model,
          purpose: opts.purpose,
          promptVersion: opts.promptVersion,
          text: r.text,
          ...(r.usage ? { usage: r.usage } : {}),
        });
        return {
          value: r.value,
          text: r.text,
          meta: {
            provider: this.provider.id,
            model,
            cached: false,
            ...(r.usage ? { usage: r.usage } : {}),
            durationMs: Date.now() - started,
            attempts,
          },
        };
      } catch (err) {
        req.signal?.throwIfAborted();
        const e =
          err instanceof ProviderError
            ? err
            : new ProviderError("network", err instanceof Error ? err.message : String(err));
        attempts.push({ model, outcome: e.kind });
        if (e.kind === "auth")
          throw new LlmUnavailableError("the AI provider rejected the API key");
        if (e.kind === "rate_limit") this.governor.coolDown(model, e.retryAfterMs ?? 10_000);
        if (e.kind === "unavailable") this.governor.disable(model, e.kind);
        if ((err as { partial?: boolean }).partial) throw err; // text already streamed: never switch models mid-answer
        if (
          attempts.length >= (opts.maxAttempts ?? Infinity) ||
          !this.governor.plan(tokens, tried).model
        ) {
          if (e.kind === "invalid_output")
            throw new LlmUnavailableError("Invalid model response: " + e.message);
          if (opts.maxAttempts) throw new LlmUnavailableError("Provider failure: " + e.kind);
        }
        const next = this.governor.plan(tokens, tried).model;
        opts.onEvent?.({
          type: "fallback",
          from: model,
          ...(next ? { to: next } : {}),
          reason: e.kind,
        });
      }
    }
  }

  /** Stream a text answer. `onDelta` receives text as it arrives (replayed from the cache when cached). */
  async stream(
    req: ChatRequest,
    opts: CallOptions,
    onDelta: (text: string) => void,
  ): Promise<{ text: string; meta: LlmMeta }> {
    const provider = this.provider;
    const r = await this.run<string>(req, opts, async (model) => {
      if (!provider) throw new LlmUnavailableError("no provider");
      const { chunks, rate } = await provider.streamText(model, req);
      this.governor.observe(model, rate);
      let text = "";
      let usage: Usage | undefined;
      try {
        for await (const c of chunks) {
          req.signal?.throwIfAborted();
          if (c.delta) {
            text += c.delta;
            onDelta(c.delta);
          }
          if (c.usage) usage = c.usage;
        }
      } catch (err) {
        if (text.length > 0) Object.assign(err as object, { partial: true });
        throw err;
      }
      return { value: text, text, ...(usage ? { usage } : {}) };
    });
    if (r.fromCache !== undefined)
      for (const piece of r.fromCache.match(/[\s\S]{1,24}/g) ?? []) onDelta(piece);
    return { text: r.text, meta: r.meta };
  }

  /** Strict-JSON completion validated by `validate`; invalid output falls back to the next model. */
  async json<T>(
    req: ChatRequest,
    schema: JsonSchemaSpec,
    validate: (x: unknown) => T,
    opts: CallOptions,
  ): Promise<{ value: T; meta: LlmMeta }> {
    const provider = this.provider;
    const r = await this.run<T>(
      req,
      opts,
      async (model) => {
        if (!provider) throw new LlmUnavailableError("no provider");
        const out = await provider.completeJson(model, req, schema);
        this.governor.observe(model, out.rate);
        let parsed: unknown;
        try {
          parsed = parseStructured(out.text);
        } catch {
          throw new ProviderError("invalid_output", "model returned invalid JSON");
        }
        try {
          return {
            value: validate(parsed),
            text: out.text,
            ...(out.usage ? { usage: out.usage } : {}),
          };
        } catch (err) {
          throw new ProviderError(
            "invalid_output",
            `schema validation failed: ${err instanceof Error && "status" in err ? err.message.slice(0, 120) : "invalid fields or unsupported expression"}`,
          );
        }
      },
      schema.name,
    );
    const value = r.fromCache !== undefined ? validate(parseStructured(r.fromCache)) : r.value;
    return { value, meta: r.meta };
  }
}
