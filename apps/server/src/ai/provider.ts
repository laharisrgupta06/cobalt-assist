/**
 * Provider-independent LLM interface. Every model call in the server goes through LlmService (llm.ts),
 * which wraps a provider with the rate-limit governor and the response cache.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  mode?: "strict" | "json_object";
  signal?: AbortSignal;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  reasoningEffort?: "low" | "medium" | "high";
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
}

/** Rate-limit headers reported by the provider (Groq: x-ratelimit-*). */
export interface RateInfo {
  remainingTokens?: number;
  limitTokens?: number;
  remainingRequests?: number;
  limitRequests?: number;
  resetTokensMs?: number;
}

export interface JsonSchemaSpec {
  name: string;
  schema: Record<string, unknown>;
}

export interface StreamChunk {
  delta?: string;
  usage?: Usage;
}

export interface LlmProvider {
  readonly id: string;
  streamText(
    model: string,
    req: ChatRequest,
  ): Promise<{ chunks: AsyncIterable<StreamChunk>; rate: RateInfo }>;
  completeJson(
    model: string,
    req: ChatRequest,
    schema: JsonSchemaSpec,
  ): Promise<{ text: string; usage?: Usage; rate: RateInfo }>;
}

export type ProviderErrorKind =
  | "rate_limit"
  | "unavailable"
  | "bad_request"
  | "auth"
  | "no_credit"
  | "network"
  | "invalid_output"
  /** The model answered, but the service could not read its answer and sent none. */
  | "unreadable";

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
    readonly diagnostic?: Record<string, unknown>,
  ) {
    super(message);
  }
}
