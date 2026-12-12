/**
 * Grounded explanation: deterministic context pack → streamed answer → citation and identifier verification.
 */
import { buildContextPack, renderContextPack, seedsForLines, type ContextPack } from "@cobalt/core";
import { asciiHyphens, fitToBudget } from "../fit.js";
import type { LlmEvent, LlmMeta } from "../llm.js";
import { EXPLAIN_VERSION, explainMessages } from "../prompts/explain.js";
import { verifyAnswer, type Verification } from "../verify.js";
import type { AiDeps } from "./context.js";

export interface ExplainInput {
  question?: string;
  selection?: { file: string; startLine: number; endLine: number };
  symbol?: string;
  bypassCache?: boolean;
}

export interface ExplainResult {
  answer: string;
  question: string;
  pack: Pick<ContextPack, "budget" | "totalTokens"> & {
    items: { ref: string; label: string; tokens: number }[];
    dropped: ContextPack["dropped"];
  };
  verification: Verification;
  meta: LlmMeta;
}

export function explainContext(
  deps: AiDeps,
  input: ExplainInput,
): { question: string; pack: ContextPack } {
  const { analysis, search } = deps.repo;
  const seeds: string[] = [];
  if (input.symbol) seeds.push(input.symbol);
  if (input.selection) {
    const lines: number[] = [];
    for (let l = input.selection.startLine; l <= input.selection.endLine; l++) lines.push(l);
    seeds.push(...seedsForLines(analysis.graph, input.selection.file, lines));
  }
  const question =
    input.question?.trim() ||
    (input.selection
      ? `Explain what ${input.selection.file} lines ${input.selection.startLine}-${input.selection.endLine} do and why.`
      : `Explain ${input.symbol ?? "this code"}.`);
  const { pack } = fitToBudget(
    (budget) => {
      const p = buildContextPack(analysis, search, {
        task: "explain",
        budget,
        seeds,
        ...(seeds.length === 0 ? { query: question } : {}),
      });
      return { pack: p, messages: explainMessages(question, renderContextPack(p)) };
    },
    {
      contextBudget: deps.cfg.LLM_CONTEXT_TOKENS,
      maxOutput: deps.cfg.LLM_MAX_OUTPUT_EXPLAIN,
      tpm: deps.cfg.LLM_TPM_BUDGET,
    },
  );
  return { question, pack };
}

export async function explain(
  deps: AiDeps,
  input: ExplainInput,
  onDelta: (text: string) => void,
  onEvent?: (e: LlmEvent) => void,
): Promise<ExplainResult> {
  const { question, pack } = explainContext(deps, input);
  const { text, meta } = await deps.llm.stream(
    {
      messages: explainMessages(question, renderContextPack(pack)),
      maxTokens: deps.cfg.LLM_MAX_OUTPUT_EXPLAIN,
      reasoningEffort: "low",
    },
    {
      purpose: "explain",
      promptVersion: EXPLAIN_VERSION,
      ...(input.bypassCache ? { bypassCache: true } : {}),
      ...(onEvent ? { onEvent } : {}),
    },
    (d) => onDelta(asciiHyphens(d)),
  );
  const answer = asciiHyphens(text);
  return {
    answer,
    question,
    pack: {
      budget: pack.budget,
      totalTokens: pack.totalTokens,
      items: pack.items.map((i) => ({ ref: i.ref, label: i.label, tokens: i.tokens })),
      dropped: pack.dropped,
    },
    verification: verifyAnswer(answer, pack, deps.repo.knownNames()),
    meta,
  };
}
