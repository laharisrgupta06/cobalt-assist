/** Says why the AI gave no usable answer and what to do next. Never includes keys, prompts or raw errors. */
import type { Config } from "../config.js";
import type { Trace } from "./diagnostics.js";
import { failureReason, LlmUnavailableError, type FailureReason } from "./llm.js";
import type { ProviderError } from "./provider.js";
import { PROVIDERS } from "./providers.js";
import { Fault } from "./sessions.js";

/** "40 seconds", "5 minutes" or "7 hours", rounded up so that waiting that long is enough. */
export function duration(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  const [n, unit] =
    seconds < 90
      ? [seconds, "second"]
      : seconds < 5400
        ? [Math.ceil(seconds / 60), "minute"]
        : [Math.ceil(seconds / 3600), "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

const sentence = (text: string) =>
  text
    .trim()
    .replace(/^[a-z]/, (c) => c.toUpperCase())
    .replace(/[.\s]*$/, ".");

/**
 * One line for the server's log about a request that reached a model and failed: each try with its model and
 * the service's own codes. Never keys, prompts, code, answers or the text of an error.
 */
export function failureLine(e: unknown, code: string): string | undefined {
  const tries = (e as { timings?: Trace } | undefined)?.timings?.attempts;
  if (!tries?.length) return;
  const said = tries.map((t) =>
    [t.model, t.category ?? "ok", t.status, t.code, t.requestId && "request " + String(t.requestId)]
      .filter(Boolean)
      .join(" "),
  );
  return `${new Date().toISOString()} AI ${String(tries[0]!.purpose)} failed (${code}): ${said.join(", then ")}`;
}

export function aiFailure(e: LlmUnavailableError | ProviderError, cfg: Config): Fault {
  const known = PROVIDERS[cfg.LLM_PROVIDER];
  const name = known?.label ?? cfg.LLM_PROVIDER;
  const key = cfg.LLM_API_KEY ? "LLM_API_KEY" : (known?.key ?? "LLM_API_KEY");
  const newKey = known ? ` You can create one at ${known.keysPage}.` : "";
  const ours = e instanceof LlmUnavailableError;
  const reason: FailureReason = ours ? e.reason : failureReason(e);
  const status = ours ? e.info.status : e.status;
  const wait = ours ? e.info.retryAfterMs : e.retryAfterMs;
  const again = wait ? `Try again in ${duration(wait)}.` : "Try again in a minute.";

  switch (reason) {
    case "not_configured":
      return new Fault(
        503,
        reason,
        `Add ${key} to .env and restart the server.${newKey} /impact works without it.`,
      );
    case "bad_key":
      return new Fault(
        503,
        reason,
        `${name} did not accept ${key} from .env. Check it, then restart the server.${newKey}`,
      );
    case "no_credit":
      return new Fault(
        503,
        reason,
        `The ${name} account or its key has reached its spending limit. Add credit or raise the limit there, or switch LLM_PROVIDER in .env.`,
      );
    case "rate_limit":
      return new Fault(503, reason, again);
    case "host_busy":
      return new Fault(
        503,
        reason,
        `Too many people are using this model on ${name}. Your own limit is not used up. ${again} If it stays busy, switch LLM_PROVIDER in .env.`,
      );
    case "too_large":
      return new Fault(413, reason, "Select a smaller part of the code, or name fewer files.");
    case "unreadable":
      return new Fault(
        502,
        reason,
        `The AI answered, but ${name} could not read the answer. Your code was not changed. ` +
          (wait
            ? `The limit left no room for another try. ${again}`
            : "Retry, or ask about less code."),
      );
    case "refused": {
      const refusal = (ours ? e.info.refusal : undefined) ?? "the answer was not complete";
      return new Fault(
        422,
        "invalid_output",
        sentence(refusal) +
          (wait ? ` The limit left no room for another try. ${again}` : "") +
          " Your code was not changed.",
      );
    }
    case "unreachable":
      return new Fault(503, reason, `Couldn't reach ${name}. Check the connection and retry.`);
    case "timeout":
      return new Fault(
        504,
        reason,
        `${name} took too long to answer. Retry, or ask about less code.`,
      );
    case "no_model":
      return new Fault(
        503,
        reason,
        `${name} does not offer ${cfg.LLM_MODELS.join(" or ")} to this account. Check LLM_MODELS in .env, then restart the server.`,
      );
    case "no_host":
      return new Fault(
        503,
        reason,
        `No service for this model meets the privacy settings of the ${name} account. Check them there, then retry.`,
      );
    case "not_accepted":
      return new Fault(
        503,
        reason,
        `${name} did not accept the request${status ? ` (${status})` : ""}. This is a fault in CobaltAssist, not in your code.`,
      );
    case "service_down":
      return new Fault(
        503,
        reason,
        `${name} has a problem right now${status ? ` (${status})` : ""}. ${again}`,
      );
  }
}
