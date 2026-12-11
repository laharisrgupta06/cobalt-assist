/** Rough token estimate (no tokenizer dependency): ~3.5 characters per token, rounded up. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}
