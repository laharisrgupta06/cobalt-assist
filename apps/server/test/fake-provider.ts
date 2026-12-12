/**
 * Scripted provider for tests (no network). Each call consumes the next scripted step.
 */
import {
  ProviderError,
  type ChatRequest,
  type JsonSchemaSpec,
  type LlmProvider,
  type RateInfo,
  type StreamChunk,
} from "../src/index.js";

export type Step = { text: string } | { error: ProviderError } | { partialThenError: string };

export class FakeProvider implements LlmProvider {
  readonly id = "fake";
  readonly calls: { model: string; req: ChatRequest; schema?: string }[] = [];
  constructor(private readonly steps: Step[]) {}

  private next(): Step {
    const s = this.steps.shift();
    if (!s) throw new Error("FakeProvider: no scripted step left");
    return s;
  }

  async streamText(
    model: string,
    req: ChatRequest,
  ): Promise<{ chunks: AsyncIterable<StreamChunk>; rate: RateInfo }> {
    this.calls.push({ model, req });
    const step = this.next();
    if ("error" in step) throw step.error;
    const partial = "partialThenError" in step ? step.partialThenError : undefined;
    const text = "text" in step ? step.text : "";
    async function* gen(): AsyncIterable<StreamChunk> {
      if (partial !== undefined) {
        yield { delta: partial };
        throw new ProviderError("network", "connection reset");
      }
      for (const piece of text.match(/[\s\S]{1,10}/g) ?? []) yield { delta: piece };
      yield { usage: { inputTokens: 100, outputTokens: 50 } };
    }
    return { chunks: gen(), rate: { remainingTokens: 7000 } };
  }

  async completeJson(
    model: string,
    req: ChatRequest,
    schema: JsonSchemaSpec,
  ): Promise<{ text: string; rate: RateInfo }> {
    this.calls.push({ model, req, schema: schema.name });
    const step = this.next();
    if ("error" in step) throw step.error;
    if ("partialThenError" in step) throw new ProviderError("network", "reset");
    return { text: step.text, rate: {} };
  }
}
