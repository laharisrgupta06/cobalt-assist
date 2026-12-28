import { auditSchema, measure, traces } from "./diagnostics.js";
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
import { modelSettings, PROVIDERS } from "./providers.js";

export type LlmEvent =
  | { type: "model"; model: string }
  | { type: "waiting"; model: string; waitMs: number }
  | { type: "fallback"; from: string; to?: string; reason: string }
  | { type: "cache-hit"; model: string; cachedAt: string };

export interface CallOptions {
  preferred?: string;
  maxAttempts?: number;
  purpose: string;
  promptVersion: string;
  bypassCache?: boolean;
  onEvent?: (e: LlmEvent) => void;
  /** Longest acceptable wait for rate-limit capacity before failing (ms). */
  maxWaitMs?: number;
  /** The same request with less context, for another try after the service could not read an answer. */
  simpler?: () => ChatRequest;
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

/** Why no answer came back. Each has its own message in failures.ts. */
export type FailureReason =
  | "not_configured"
  | "bad_key"
  | "no_credit"
  | "rate_limit"
  | "host_busy"
  | "too_large"
  | "refused"
  | "unreadable"
  | "unreachable"
  | "service_down"
  | "timeout"
  | "no_model"
  | "no_host"
  | "not_accepted";

export class LlmUnavailableError extends Error {
  constructor(
    message: string,
    readonly reason: FailureReason = "service_down",
    /** `refusal`: what the server's checks said. `retryAfterMs`: when the limit allows another request. */
    readonly info: { refusal?: string; retryAfterMs?: number; status?: number } = {},
  ) {
    super(message);
  }
}

/** What a failed attempt means for the person who asked. */
export function failureReason(e: ProviderError): FailureReason {
  const category = e.diagnostic?.category;
  switch (e.kind) {
    case "auth":
      return "bad_key";
    case "no_credit":
      return "no_credit";
    case "rate_limit":
      return category === "host_busy" ? "host_busy" : "rate_limit";
    case "invalid_output":
      return "refused";
    case "unreadable":
      return "unreadable";
    case "network":
      return category === "timeout" ? "timeout" : "unreachable";
    case "unavailable":
      if (category === "no_host") return "no_host";
      return e.status === 404 ? "no_model" : "service_down";
    case "bad_request":
      if (category === "provider_tokens") return "too_large";
      if (category === "no_host") return "no_host";
      return "not_accepted";
  }
}

/** A model that had a temporary problem rests this long. Other questions wait, or use another model. */
const PAUSE_MS = 10_000;

/** A well-formed answer that the server's own checks refused. */
class RefusedAnswer extends ProviderError {
  constructor(readonly reason: string) {
    super("invalid_output", "schema validation failed: " + reason);
  }
}

export function parseStructured(raw: string): unknown {
  const text = raw.trim();
  const fenced = /^\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}$/i.exec(text);
  return JSON.parse(fenced?.[1] ?? text);
}
/** The same request with the reason the previous model's answer was refused, so the next can avoid it. */
export function withCorrection(req: ChatRequest, reason: string): ChatRequest {
  const content = `A previous answer to this request was refused by the server's checks: ${reason}. Answer the request again without that fault.`;
  return { ...req, messages: [...req.messages, { role: "user", content }] };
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
    attempt: (
      model: string,
      req: ChatRequest,
    ) => Promise<{ value: T; text: string; usage?: Usage; refusal?: string }>,
    schemaName?: string,
  ): Promise<{ value: T; text: string; meta: LlmMeta; fromCache?: string }> {
    if (!this.provider)
      throw new LlmUnavailableError(
        "no AI provider configured (add its key to .env)",
        "not_configured",
      );
    const started = performance.now();
    const timing = traces.getStore();
    req.signal?.throwIfAborted();
    const key = cacheKey(
      this.provider.id,
      JSON.stringify([
        opts.promptVersion,
        req.mode,
        opts.preferred,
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
          durationMs: performance.now() - started,
          attempts: [{ model: hit.model, outcome: "cache-hit" }],
        },
      };
    }
    let base = req;
    let sent = req;
    let tokens = this.estimate(sent);
    const tried = new Set<string>();
    // A model that breaks strict JSON stays available for streams, explicit selection and JSON object mode.
    const excluded = strictExclusions(
      this.provider.id,
      this.governor.models,
      schemaName,
      req.mode,
      opts.preferred,
    );
    const primary =
      !!opts.preferred &&
      !!modelSettings(this.provider.id, opts.preferred).code &&
      ["edit", "refactor", "generate", "revise", "repair", "assertions", "policy"].includes(
        opts.purpose,
      );
    const maxWait = opts.maxWaitMs ?? 65_000;
    let waited = 0;
    // Only a server-checked draft with a compiler diagnostic may be shown on exhaustion.
    let lastDraft: { value: T; text: string; model: string } | undefined;
    let refusal: string | undefined;
    let unreadable = false;
    let last: ProviderError | undefined;
    // A bad answer says more than the limit or the outage that stopped the next try.
    const failed = (message: string, reason: FailureReason, retryAfterMs?: number) =>
      refusal || unreadable
        ? new LlmUnavailableError(
            refusal ? "Invalid model response: " + refusal : "Unreadable model response",
            refusal ? "refused" : "unreadable",
            {
              ...(refusal ? { refusal } : {}),
              ...((reason === "rate_limit" || reason === "host_busy") && retryAfterMs
                ? { retryAfterMs }
                : {}),
            },
          )
        : new LlmUnavailableError(message, reason, {
            ...(retryAfterMs ? { retryAfterMs } : {}),
            ...(last?.status ? { status: last.status } : {}),
          });
    const planNext = () =>
      this.governor.plan(
        tokens,
        new Set([...tried, ...excluded]),
        opts.preferred,
        primary ? Math.max(0, Math.min(60_000, maxWait) - waited) : 0,
      );
    const recover = (draft: NonNullable<typeof lastDraft>) => ({
      value: draft.value,
      text: draft.text,
      meta: {
        provider: this.providerId,
        model: draft.model,
        cached: false,
        durationMs: performance.now() - started,
        attempts,
      },
    });
    for (;;) {
      req.signal?.throwIfAborted();
      const plan = planNext();
      if (lastDraft && (!plan.model || waited + plan.waitMs > maxWait)) return recover(lastDraft);
      if (!plan.model)
        throw failed(
          `AI unavailable: ${"reason" in plan ? plan.reason : "no capacity"}; ${attempts.map((a) => `${a.model}: ${a.outcome}`).join(", ") || "no attempts"}`,
          last ? failureReason(last) : this.governor.fits(tokens) ? "no_model" : "too_large",
          last?.retryAfterMs,
        );
      if (plan.waitMs > 0) {
        if (waited + plan.waitMs > maxWait)
          throw failed(
            `rate limit: next capacity in ${Math.ceil(plan.waitMs / 1000)} s`,
            "rate_limit",
            plan.waitMs,
          );
        opts.onEvent?.({ type: "waiting", model: plan.model, waitMs: plan.waitMs });
        this.activity = {
          model: plan.model,
          cached: false,
          waitingUntil: Date.now() + plan.waitMs,
        };
        const start = performance.now();
        try {
          await sleep(plan.waitMs, undefined, { signal: req.signal });
        } finally {
          const elapsed = performance.now() - start;
          waited += elapsed;
          if (timing) {
            timing.governor += elapsed;
            if (attempts.some((a) => a.outcome === "rate_limit")) timing.rateLimit += elapsed;
          }
        }
        continue;
      }
      const model = plan.model;
      this.activity = { model, cached: false };
      tried.add(model);
      opts.onEvent?.({ type: "model", model });
      const settle = this.governor.reserve(model, tokens);
      const details: Record<string, unknown> = {
        model,
        purpose: opts.purpose,
        version: opts.promptVersion.split(".").slice(0, 2).join("."),
        schema: schemaName,
        mode: schemaName ? (req.mode ?? "strict") : "stream",
        inputEstimate: tokens - req.maxTokens,
        maxCompletion: req.maxTokens,
        attempt: attempts.length + 1,
      };
      timing?.attempts.push(details);
      const begin = performance.now(),
        priorLocal = (timing?.parse ?? 0) + (timing?.validation ?? 0);
      try {
        const r = await attempt(model, sent);
        if (r.usage?.inputTokens && r.usage.outputTokens)
          // Repeated prompt text that the service had cached does not count towards its limit.
          settle(
            r.usage.inputTokens - (r.usage.cachedTokens ?? 0) + r.usage.outputTokens,
            r.usage.outputTokens,
          );
        req.signal?.throwIfAborted();
        if (r.refusal) {
          lastDraft = { model, value: r.value, text: r.text };
          throw new RefusedAnswer(r.refusal);
        }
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
            durationMs: performance.now() - started,
            attempts,
          },
        };
      } catch (err) {
        req.signal?.throwIfAborted();
        const e =
          err instanceof ProviderError
            ? err
            : new ProviderError("network", err instanceof Error ? err.message : String(err));
        const category =
          e.kind === "invalid_output"
            ? /invalid JSON/.test(e.message)
              ? "invalid_json"
              : /schema validation/.test(e.message)
                ? "semantic_rejection"
                : "invalid_output"
            : (e.diagnostic?.category ?? e.kind);
        Object.assign(details, e.diagnostic, {
          category,
          retryEligible: ![
            "auth",
            "invalid_schema",
            "unsupported_parameter",
            "provider_tokens",
          ].includes(String(category)),
        });
        attempts.push({ model, outcome: e.kind });
        last = e;
        if (e.kind === "unreadable") unreadable = true;
        if (e.kind === "invalid_output")
          refusal = e instanceof RefusedAnswer ? e.reason : e.message;
        if (e instanceof RefusedAnswer) {
          const corrected = withCorrection(base, e.reason);
          // Near the per-minute budget the plain request is still better than none.
          if (this.governor.fits(this.estimate(corrected))) {
            sent = corrected;
            tokens = this.estimate(sent);
          }
        }
        if (
          category === "invalid_schema" ||
          category === "provider_tokens" ||
          category === "unsupported_parameter"
        )
          throw failed("Provider failure: " + category, failureReason(e));
        if (e.kind === "auth" || e.kind === "no_credit")
          throw new LlmUnavailableError(
            e.kind === "auth"
              ? "the AI provider rejected the API key"
              : "the AI provider reports no credit left",
            failureReason(e),
          );
        if (e.kind === "rate_limit") this.governor.coolDown(model, e.retryAfterMs ?? 10_000);
        // Only a model that does not exist stays off. An outage passes.
        const pausing = e.kind === "unavailable" && e.status !== 404;
        if (pausing) this.governor.coolDown(model, e.retryAfterMs ?? PAUSE_MS);
        // Permit one more primary request, still bounded by maxAttempts and the original signal.
        if (
          primary &&
          model === opts.preferred &&
          (e instanceof RefusedAnswer || e.kind === "rate_limit") &&
          attempts.filter((a) => a.model === model).length === 1
        )
          tried.delete(model);
        // The first outage of a request gets a second try, after the pause or on another model.
        if (pausing && attempts.filter((a) => a.outcome === "unavailable").length === 1)
          tried.delete(model);
        // Long prompts lead to unreadable answers more often. The same model gets one more try, with less.
        if (e.kind === "unreadable" && attempts.filter((a) => a.outcome === e.kind).length === 1) {
          tried.delete(model);
          if (opts.simpler && !(err as { partial?: boolean }).partial) {
            base = sent = opts.simpler();
            tokens = this.estimate(sent);
          }
        }
        if (failureReason(e) === "no_model") this.governor.disable(model, "not found");
        if ((err as { partial?: boolean }).partial) throw err; // text already streamed: never switch models mid-answer
        if (attempts.length >= (opts.maxAttempts ?? Infinity) || !planNext().model) {
          if (lastDraft) return recover(lastDraft);
          if (e.kind === "invalid_output" || opts.maxAttempts)
            throw failed("Provider failure: " + e.kind, failureReason(e), e.retryAfterMs);
        }
        const next = planNext().model;
        opts.onEvent?.({
          type: "fallback",
          from: model,
          ...(next ? { to: next } : {}),
          reason: e.kind,
        });
      } finally {
        if (timing)
          timing.provider += Math.max(
            0,
            performance.now() - begin - timing.parse - timing.validation + priorLocal,
          );
        if (timing && attempts.length > 1) timing.retries += performance.now() - begin;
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
    const r = await this.run<string>(req, opts, async (model, req) => {
      if (!provider) throw new LlmUnavailableError("no provider");
      const trace = traces.getStore(),
        start = performance.now();
      let first = 0;
      const { chunks, rate } = await provider.streamText(model, req);
      this.governor.observe(model, rate);
      let text = "";
      let usage: Usage | undefined;
      try {
        for await (const c of chunks) {
          req.signal?.throwIfAborted();
          if (c.delta) {
            if (!first) {
              first = performance.now();
              if (trace) trace.firstToken = first - start;
            }
            text += c.delta;
            onDelta(c.delta);
          }
          if (c.usage) usage = c.usage;
        }
      } catch (err) {
        if (text.length > 0) Object.assign(err as object, { partial: true });
        throw err;
      }
      if (trace && first) trace.generation += performance.now() - first;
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
    validate: (x: unknown) => T | Promise<T>,
    opts: CallOptions,
    /** Return a recoverable refusal to retry, or throw to reject the draft completely. */
    check?: (value: T) => Promise<string | undefined>,
  ): Promise<{ value: T; meta: LlmMeta }> {
    const provider = this.provider;
    if (provider && PROVIDERS[provider.id] && req.mode !== "json_object")
      measure("schema", () => auditSchema(schema.schema));
    const r = await this.run<T>(
      req,
      opts,
      async (model, req) => {
        if (!provider) throw new LlmUnavailableError("no provider");
        const out = await provider.completeJson(model, req, schema);
        this.governor.observe(model, out.rate);
        let parsed: unknown;
        try {
          parsed = measure("parse", () => parseStructured(out.text));
        } catch {
          throw new ProviderError("invalid_output", "The answer was not valid JSON");
        }
        const start = performance.now();
        try {
          const value = await validate(parsed);
          const refusal = await check?.(value);
          return {
            value,
            refusal,
            text: out.text,
            ...(out.usage ? { usage: out.usage } : {}),
          };
        } catch (err) {
          throw new RefusedAnswer(
            err instanceof Error && "status" in err
              ? err.message.slice(0, 160)
              : "invalid fields or unsupported expression",
          );
        } finally {
          const trace = traces.getStore();
          if (trace) trace.validation += performance.now() - start;
        }
      },
      schema.name,
    );
    if (r.fromCache === undefined) return { value: r.value, meta: r.meta };
    const value = await validate(parseStructured(r.fromCache));
    const refusal = await check?.(value);
    req.signal?.throwIfAborted();
    if (refusal) return this.json<T>(req, schema, validate, { ...opts, bypassCache: true }, check);
    return { value, meta: r.meta };
  }
}

export function strictExclusions(
  provider: string,
  models: string[],
  schema: string | undefined,
  mode: ChatRequest["mode"],
  preferred?: string,
) {
  const loose = models.filter((m) => modelSettings(provider, m).looseJson);
  return schema && mode !== "json_object" && loose.length < models.length
    ? loose.filter((m) => m !== preferred)
    : [];
}
