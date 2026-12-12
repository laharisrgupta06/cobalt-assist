/**
 * Fit a prompt into the provider's per-minute token budget by shrinking the context pack.
 * (Groq admits a request against input tokens + max_completion_tokens.)
 */
import { estimateTokens, type ContextPack } from "@cobalt/core";
import type { ChatMessage } from "./provider.js";

export function promptTokens(messages: ChatMessage[]): number {
  return estimateTokens(messages.map((m) => m.content).join("\n")) + 20 * messages.length;
}

export function fitToBudget<T extends { messages: ChatMessage[]; pack: ContextPack }>(
  build: (contextBudget: number) => T,
  opts: { contextBudget: number; maxOutput: number; tpm: number; margin?: number },
): T {
  const limit = opts.tpm - (opts.margin ?? 300);
  let budget = opts.contextBudget;
  let built = build(budget);
  for (let i = 0; i < 5; i++) {
    const total = promptTokens(built.messages) + opts.maxOutput;
    if (total <= limit || budget <= 600) return built;
    budget = Math.max(600, budget - (total - limit) - 100);
    built = build(budget);
  }
  return built;
}

/** Replace typographic hyphens/dashes inside words with ASCII '-' so COBOL names stay exact. */
export function asciiHyphens(text: string): string {
  return text
    .replace(/[\u2010\u2011]/g, "-")
    .replace(/(?<=[A-Za-z0-9])[\u2012\u2013\u2212](?=[A-Za-z0-9])/g, "-");
}
