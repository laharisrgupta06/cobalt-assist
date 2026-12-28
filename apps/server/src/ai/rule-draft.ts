/**
 * Before an edit is written, the AI says what should change, as a rule that the developer can correct and
 * confirm. A run is then checked against that rule, and never against what the AI's code happens to do.
 */
import { z } from "zod";
import type { Emit } from "./assistant.js";
import {
  compilePolicy,
  fields,
  inputFields,
  literals,
  policyPrompt,
  placeCodes,
  policyZ,
} from "./constrained.js";
import type { Conversation, MessageRequest, Turn } from "./contracts.js";
import type { Criteria } from "./criteria.js";
import { measure } from "./diagnostics.js";
import { fitToBudget, promptTokens } from "./fit.js";
import { retrieve } from "./grounding.js";
import { LlmUnavailableError, type CallOptions } from "./llm.js";
import { cobol } from "./language.js";
import { system } from "./prompts/assistant.js";
import type { ChatMessage } from "./provider.js";
import { Fault, requireValid } from "./sessions.js";
import type { Services } from "../services.js";
import { schema } from "./wire-schema.js";

/** Why a run's changed results count as expected or not: a confirmed rule, "nothing may change", or no rule. */
export type Expectation = "rule" | "nothing" | "none";

export interface RuleDraft {
  /** "unclear": the AI asked a question, or drafted nothing usable. `note` says which. */
  expects: "rule" | "nothing" | "unclear";
  criteria?: Criteria;
  note?: string;
  /** The edit to send once the rule is settled. */
  request: Pick<
    MessageRequest,
    "instruction" | "filePath" | "selection" | "scope" | "newFiles" | "targets"
  >;
}

const MAX_OUTPUT = 1900;
const rulePrompt =
  'First decide what the instruction does to the results. expects is "nothing" when every output must stay exactly as it is, for example a rename, a comment, or the same logic written another way: then leave conditions, affected, checks and examples empty and describe the edit in description. Otherwise expects is "change". The rule states what the INSTRUCTION asks for. Do not write or propose code.';

/** An amount in the request that the rule ignores means the rule covers too much. */
function requireAmount(instruction: string, criteria: Criteria) {
  const amount = /(?<![\d.,])\d[\d,]*\.\d{2}(?![\d.]*\d)/.exec(instruction)?.[0];
  const values = [
    ...("scope" in criteria.intent ? criteria.intent.scope.map((p) => p.value) : []),
    ...criteria.rules.flatMap((r) => r.expression),
  ];
  requireValid(
    !amount || values.some((v) => /^-?\d+(\.\d+)?$/.test(v)),
    `The instruction names ${amount}, but no condition or check uses an amount`,
  );
}

/** Rules are checked against decoded output fields, so a project without any keeps the plain edit. */
export const asksForRule = (s: Services, m: MessageRequest) =>
  m.expectation === "ask" && !m.criteriaId && fields(s).some((f) => f.type !== "report");

export async function draftRule(
  s: Services,
  c: Conversation,
  m: MessageRequest,
  signal: AbortSignal,
  emit: Emit,
  opts: CallOptions,
): Promise<Turn> {
  const { instruction, filePath, selection, scope, newFiles, targets } = m;
  const request = { instruction, filePath, selection, scope, newFiles, targets };
  const outputs = fields(s),
    inputs = inputFields(s),
    codes = literals(s.repo.analysis.files, [...outputs, ...inputs]);
  emit("retrieving_context", { action: "edit" });
  const built = fitToBudget(
    (budget) => {
      const context = measure("retrieval", () => retrieve(s.repo, c, m, "assertions", budget));
      const data = {
        instruction: instruction.replace(/^\/edit\b\s*/i, ""),
        filePath,
        selection,
        // Only what the developer asked. Earlier proposals must not decide what is expected.
        earlierRequests: c.messages
          .filter((t) => t.role === "user")
          .slice(-3)
          .map((t) => t.text.slice(0, 300)),
        literals: codes,
        catalogue: {
          resultsAfterTheOperation: outputs,
          valuesBeforeTheOperation: inputs,
        },
      };
      const messages: ChatMessage[] = [
        {
          role: "system",
          content: [system, cobol.prompt, rulePrompt, policyPrompt].join("\n"),
        },
        {
          role: "user",
          content:
            JSON.stringify(data) +
            "\nSOURCE\n" +
            context.pack.items
              .map((x, i) => "S" + (i + 1) + " [" + x.ref + "]\n" + x.text)
              .join("\n"),
        },
      ];
      return { ...context, messages };
    },
    { contextBudget: 950, tpm: s.cfg.LLM_TPM_BUDGET, maxOutput: MAX_OUTPUT },
  );
  emit("context_ready", built.info);
  if (!s.llm.configured)
    throw new LlmUnavailableError("Configure an AI provider or use /impact", "not_configured");
  if (m.provider !== s.llm.providerId)
    throw new Fault(403, "consent", "Confirm the configured provider before sharing context");
  if (promptTokens(built.messages) + MAX_OUTPUT > s.cfg.LLM_TPM_BUDGET)
    throw new LlmUnavailableError("The prompt exceeds the per-minute budget", "too_large");
  emit("generating", { action: "edit" });
  const form = policyZ(outputs, inputs).extend({ expects: z.enum(["change", "nothing"]) });
  const read = (raw: unknown): Pick<RuleDraft, "expects" | "criteria" | "note"> => {
    const { expects, ...rule } = form.parse(raw);
    const question = rule.clarification.trim();
    if (question) return { expects: "unclear", note: question };
    if (expects === "nothing") {
      requireValid(
        !rule.checks.length && !rule.conditions.length,
        "A rule that changes nothing has no conditions and no checks",
      );
      return { expects };
    }
    const { conditions, notes } = placeCodes(rule.conditions, [...outputs, ...inputs], codes);
    const criteria = compilePolicy(s, outputs, { ...rule, conditions });
    criteria.assumptions.push(...notes);
    requireValid("scope" in criteria.intent, "Say what each changed output must become");
    requireAmount(instruction, criteria);
    return { expects: "rule", criteria };
  };
  const turn = {
    role: "assistant" as const,
    action: "edit" as const,
    context: built.info,
    citations: [],
    warnings: [],
  };
  try {
    const { value, meta } = await s.llm.json(
      {
        messages: built.messages,
        maxTokens: MAX_OUTPUT,
        // The run is judged by this rule, so it is worth more thought than the code.
        reasoningEffort: "medium",
        signal,
        mode: process.env.AI_JSON_MODE === "json_object" ? "json_object" : "strict",
      },
      measure("schema", () => schema("rule", form)),
      read,
      opts,
    );
    const text =
      value.criteria?.intent.description ?? value.note ?? "No result should change with this edit.";
    return { ...turn, meta, text, ruleDraft: { ...value, request } };
  } catch (e) {
    // An unusable draft still leaves a card to fill in. Limits and connection errors are reported as such.
    if (!(e instanceof LlmUnavailableError) || e.reason !== "refused") throw e;
    const why = e.info.refusal
      ? ` The last draft was refused: ${e.info.refusal.slice(0, 300)}.`
      : "";
    const note = `The AI could not draft a rule that can be checked.${why} Fill it in, or choose below.`;
    return { ...turn, text: note, ruleDraft: { expects: "unclear", note, request } };
  }
}
