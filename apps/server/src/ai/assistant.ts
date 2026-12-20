import { z } from "zod";
import { renderContextPack } from "@cobalt/core";
import type { Services } from "../services.js";
import type { Conversation, Turn, MessageRequest, EventName, StreamPayloads } from "./contracts.js";
import { digest, route, requireValid, Fault } from "./sessions.js";
import { retrieve, citations } from "./grounding.js";
import { checked, criteriaZ, type Criteria } from "./criteria.js";
import { allowed, draft, editsZ, failureEvidence, type ProposalV1 } from "./drafts.js";
import { impactSummary, outputCatalogue } from "./tasks/change.js";
import { fitToBudget, promptTokens } from "./fit.js";
import { system, version, rulesPrompt, editPrompt } from "./prompts/assistant.js";
import { cobol } from "./language.js";
import type { ChatMessage } from "./provider.js";
import { LlmUnavailableError } from "./llm.js";

export type Answer = Turn & {
  criteria?: Criteria;
  proposal?: ProposalV1;
  impact?: ReturnType<typeof impactSummary>;
};
export type Emit = <K extends EventName>(event: K, data: StreamPayloads[K]) => void;
export function schema(
  name: string,
  zod: z.ZodType,
  catalogue?: ReturnType<typeof outputCatalogue>,
  limits?: ReturnType<typeof allowed>,
) {
  const schema = z.toJSONSchema(zod, {
    target: "draft-7",
    override: ({ jsonSchema }) => {
      // Keep wire schemas portable. Zod still enforces all bounds and patterns locally.
      for (const key of [
        "minimum",
        "maximum",
        "exclusiveMinimum",
        "exclusiveMaximum",
        "minItems",
        "maxItems",
        "minLength",
        "maxLength",
        "pattern",
      ])
        delete jsonSchema[key];
      if (jsonSchema.const !== undefined) {
        jsonSchema.enum = [jsonSchema.const];
        delete jsonSchema.const;
      }
      if (jsonSchema.oneOf) {
        jsonSchema.anyOf = jsonSchema.oneOf;
        delete jsonSchema.oneOf;
      }
    },
  });
  delete schema.$schema;
  if (catalogue?.length) {
    const datasets = catalogue.map((d) => d.name);
    const fields = [...new Set(catalogue.flatMap((d) => d.fields.map((f) => f.name)))];
    function constrain(node: unknown) {
      if (!node || typeof node !== "object") return;
      const obj = node as { properties?: Record<string, { enum?: string[] }> };
      if (obj.properties?.dataset) obj.properties.dataset.enum = datasets;
      if (obj.properties?.field && fields.length) obj.properties.field.enum = fields;
      for (const child of Object.values(node)) constrain(child);
    }
    constrain(schema);
  }
  if (limits) {
    const edit = (
      schema.properties?.edits as {
        items?: { properties?: Record<string, { enum?: Array<string | number> }> };
      }
    )?.items?.properties;
    if (edit?.file) edit.file.enum = [...new Set([...limits.scope, ...limits.newFiles])];
    const r = limits.selection;
    if (
      edit?.startLine &&
      edit.endLine &&
      r &&
      limits.scope.length === 1 &&
      limits.scope[0] === limits.filePath &&
      !limits.newFiles.length &&
      r.startLine === r.endLine
    ) {
      edit.startLine.enum = [r.startLine, r.startLine + 1];
      edit.endLine.enum = [r.startLine - 1, r.startLine];
    }
  }
  return { name, schema };
}
export async function respond(
  s: Services,
  c: Conversation,
  m: MessageRequest,
  signal: AbortSignal,
  emit: Emit,
  parent?: ProposalV1,
  approved?: Criteria,
  maxAttempts?: number,
): Promise<Answer> {
  const action = route(m),
    repair = action === "repair",
    revision = m.revision;
  const edit = ["edit", "generate", "refactor", "revise", "repair"].includes(action);
  if (action === "revise" || repair) {
    requireValid(parent && parent.status === "pending", "Choose an active proposal");
    if (repair) {
      requireValid(
        parent.validation && parent.validation.verdict !== "pass",
        "Validate first and select a failed proposal",
      );
      requireValid(parent.repairs < s.cfg.AI_MAX_REPAIRS, "Repair limit reached");
    }
  } else requireValid(!parent, "Use revise or repair for existing proposals");
  if (m.criteriaId) requireValid(edit, "Use criteriaId only with an edit");
  const limits = edit ? allowed(s, m, parent) : undefined;
  const criteria =
    parent?.criteria ??
    approved ??
    ({
      intent: {
        kind:
          action === "generate"
            ? "code_generation"
            : action === "refactor"
              ? "structural_refactor"
              : "preserve_behavior",
        description: m.instruction,
      },
      rules: [],
      examples: [],
      assumptions: [],
    } satisfies Criteria);
  if (action === "refactor")
    requireValid(!("scope" in criteria.intent), "Refactoring must preserve behaviour");
  const maxTokens =
    edit || action === "assertions" ? s.cfg.LLM_MAX_OUTPUT_PROPOSE : s.cfg.LLM_MAX_OUTPUT_EXPLAIN;
  emit("retrieving_context", { action });
  const memory = {
    summary: c.summary,
    recent: c.messages.slice(-6).map((t) => [t.role, t.text.slice(0, 420)]),
    lastValidation: c.lastValidation,
  };
  const built = fitToBudget(
    (budget) => {
      const context = retrieve(s.repo, c, { ...m, ...limits }, action, budget);
      const summary = impactSummary(context.impact);
      const data = {
        action,
        instruction: m.instruction,
        filePath: limits?.filePath ?? m.filePath,
        selection: limits?.selection ?? m.selection,
        memory,
        limits,
        criteria: edit ? criteria : undefined,
        tables:
          action === "assertions"
            ? s.repo.analysis.copybooks
                .filter((cb) => context.info.refs.some((r) => r.startsWith(cb.file + ":")))
                .flatMap((cb) =>
                  cb.constantTables.map((t) => ({ name: t.name, rows: t.rows.slice(0, 16) })),
                )
                .slice(0, 3)
            : undefined,
        catalogue:
          action === "assertions"
            ? outputCatalogue(s).map((d) => ({
                dataset: d.name,
                report: d.report,
                fields: d.fields.map((f) => f.name),
              }))
            : undefined,
        previous: parent?.edits,
        failure: parent?.validation ? failureEvidence(parent.validation) : undefined,
        dependencies: context.paths.slice(0, action === "assertions" ? 2 : 6),
        hazards: summary.hazards.slice(0, 5),
      };
      const messages: ChatMessage[] = [
        {
          role: "system",
          content: [
            system,
            cobol.prompt,
            edit ? editPrompt : action === "assertions" ? rulesPrompt : "",
          ].join("\n"),
        },
        {
          role: "user",
          content: JSON.stringify(data) + "\nSOURCE\n" + renderContextPack(context.pack),
        },
      ];
      return { ...context, summary, messages };
    },
    {
      contextBudget: Math.min(
        s.cfg.LLM_CONTEXT_TOKENS,
        action === "assertions" ? 1200 : m.selection || limits?.selection ? 1500 : 3000,
      ),
      tpm: s.cfg.LLM_TPM_BUDGET,
      maxOutput: maxTokens,
    },
  );
  emit("context_ready", built.info);
  const base: Answer = {
    role: "assistant",
    verification: { source: "unverified", interpretation: action !== "impact" },
    action,
    text: "",
    context: built.info,
    citations: [],
    warnings: [],
    impact: built.summary,
  };
  if (action === "impact")
    return {
      ...base,
      text: built.summary.programs.length
        ? "Affected programs: " + built.summary.programs.join(", ")
        : "No affected programs resolved.",
    };
  if (!s.llm.configured) throw new LlmUnavailableError("Configure an AI provider or use /impact");
  if (m.provider !== s.llm.providerId)
    throw new Fault(403, "consent", "Confirm the configured provider before sharing context");
  requireValid(
    promptTokens(built.messages) + maxTokens <= s.cfg.LLM_TPM_BUDGET,
    "Reduce scope or history to fit the model budget",
  );
  emit("generating", { action });
  const req = { messages: built.messages, maxTokens, signal };
  const opts = {
    purpose: action,
    maxAttempts,
    bypassCache: m.bypassCache,
    promptVersion: version + "." + digest([c.workspaceId, revision, s.cfg.LLM_BASE_URL, action]),
  };
  if (action === "assertions") {
    const { value, meta } = await s.llm.json(
      req,
      schema("criteria", criteriaZ, outputCatalogue(s)),
      (x) => checked(s, x),
      opts,
    );
    return { ...base, text: value.intent.description, criteria: value, meta };
  }
  if (edit) {
    const { value, meta } = await s.llm.json(
      req,
      schema("edits", editsZ, undefined, limits),
      (x) => draft(s, c.id, m, criteria, x, parent, repair),
      opts,
    );
    const evidence = citations(s.repo, built.pack, value.summary, revision);
    return {
      ...base,
      verification: {
        source: evidence.citations.length && !evidence.warnings.length ? "verified" : "unverified",
        interpretation: true,
      },
      text: value.summary,
      proposal: value,
      proposalId: value.id,
      meta,
      ...evidence,
    };
  }
  if (!built.info.refs.length && ["lookup", "explain", "question", "debug"].includes(action))
    return {
      ...base,
      text: "No matching source was retrieved. Select a file or supply an identifier.",
      warnings: ["Insufficient context"],
    };
  const { text: raw, meta } = await s.llm.stream(req, opts, (text) => emit("token", { text }));
  const text = normalizeCitations(raw);
  const refs = citations(s.repo, built.pack, text, revision);
  return {
    ...base,
    text,
    meta,
    ...refs,
    verification: {
      source: refs.citations.length && !refs.warnings.length ? "verified" : "unverified",
      interpretation: true,
    },
  };
}

export function normalizeCitations(raw: string) {
  return raw
    .replace(/【([^【】\n]+)】/g, "[[$1]]")
    .replace(
      /(?<!\[)\[?\[([A-Za-z0-9_./-]+\.(?:cbl|cpy|cob)):\s*L?(\d+)(?:\s*[-–]\s*L?(\d+))?\]\]?(?!\])/gi,
      (_, file, start, end) => "[[" + file + ":" + start + "-" + (end ?? start) + "]]",
    );
}
