import { literalOptions } from "./literal.js";
import { indexFor, policyQuery, review, hints, repairHints } from "./lineage.js";
import { newTrace, traces, measure, type Trace } from "./diagnostics.js";
import {
  fields,
  assignmentEvidence,
  inputFields,
  literals,
  policyZ,
  compilePolicy,
  targets,
  targetZ,
  resolveTargets,
  targetPrompt,
  policyPrompt,
} from "./constrained.js";
import { selection } from "./grounding.js";
import { z } from "zod";
import { splitLines } from "@cobalt/core";
import type { Services } from "../services.js";
import type { Conversation, Turn, MessageRequest, EventName, StreamPayloads } from "./contracts.js";
import { digest, route, requireValid, Fault } from "./sessions.js";
import { retrieve, citations } from "./grounding.js";
import { checked, criteriaZ, type Criteria } from "./criteria.js";
import { allowed, draft, editsZ, type ProposalV1 } from "./drafts.js";
import { changedLines, failureEvidence } from "./repair.js";
import { withoutMargins } from "./anchors.js";
import { hasUnknownLabel, resolveSnippets } from "./snippets.js";
import { impactSummary, outputCatalogue } from "./tasks/change.js";
import { fitToBudget, promptTokens } from "./fit.js";
import {
  system,
  version,
  rulesPrompt,
  syntaxPrompt,
  editPrompt,
  repairPrompt,
} from "./prompts/assistant.js";
import { cobol } from "./language.js";
import type { ChatMessage } from "./provider.js";
import { LlmUnavailableError } from "./llm.js";

export type Answer = Turn & {
  timings?: Trace;
  clarification?: string;
  scopeExpansionRequired?: boolean;
  reason?: string;
  suggestedTargets?: string[];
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
export async function respond(...args: Parameters<typeof generate>): Promise<Answer> {
  const timing = newTrace(),
    start = performance.now();
  return traces.run(timing, async () => {
    try {
      const answer = await generate(...args);
      return { ...answer, timings: timing };
    } catch (e) {
      if (e instanceof Error) Object.assign(e, { timings: timing });
      throw e;
    } finally {
      timing.total = performance.now() - start;
    }
  });
}
async function generate(
  s: Services,
  c: Conversation,
  m: MessageRequest,
  signal: AbortSignal,
  emit: Emit,
  parent?: ProposalV1,
  approved?: Criteria,
  maxAttempts?: number,
): Promise<Answer> {
  signal = AbortSignal.any([
    signal,
    AbortSignal.timeout(Number(process.env.AI_DEADLINE_MS) || 95000),
  ]);
  const outputs = outputCatalogue(s).length > 0;
  const action = route(m, outputs),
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
  if (action === "assertions" && !outputs)
    throw new Fault(
      409,
      "no_outputs",
      "A business policy is checked against the output files a project's jobs write. This project has none that the server can run, so ask a question or ask for a change instead.",
    );
  if (m.criteriaId) requireValid(edit, "Use criteriaId only with an edit");
  requireValid(!parent || !m.targets, "Cannot change approved targets");
  if (m.targets && !parent) {
    requireValid(edit, "Targets require edit");
    requireValid(!m.selection && !m.newFiles?.length, "Use targets separately");
    m = { ...m, scope: [...new Set(m.targets.map((t) => t.file))] };
  }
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
  const selected = limits ? selection(s.repo, { ...m, ...limits }) : undefined;
  const ranges =
    parent?.targets ?? (!parent ? m.targets : undefined) ?? (selected ? [selected] : []);
  const ts = targets(s.repo.analysis.files, ranges, revision);
  const fs = action === "assertions" ? fields(s) : [];
  const originals = action === "assertions" ? inputFields(s) : [];
  const compact = s.llm.providerId === "groq" || process.env.COBALT_COMPACT === "1";
  const constrained = (compact || !!parent?.targets || !!m.targets) && ts.length > 0;
  const literal =
    m.repairMode && repair && parent?.validation?.business === "failed"
      ? literalOptions(parent.edits)
      : undefined;
  requireValid(!m.repairMode || literal, "Literal repair needs failed business checks");
  /** The answer may only fill approved lines or one number, so the prompt needs little context. */
  const pinned = constrained || !!literal;
  const policy = compact && fs.some((x) => x.type !== "report");
  const idx = action === "assertions" || repair ? indexFor(s, revision) : undefined;
  const query =
    idx && action === "assertions" ? policyQuery(idx, m.instruction, m.scope) : undefined;
  if (query && !query.ids?.length) {
    const clarification =
      "Which field should drive this policy? Specify the exact COBOL field name and its declaring file scope.";
    return {
      role: "assistant",
      action,
      text: clarification,
      clarification,
      citations: [],
      warnings: [],
    };
  }
  const impact = idx && query ? idx.query(query) : undefined;
  const assignments = policy
    ? assignmentEvidence(s.repo.analysis.files, fs, m.scope ?? [])
    : undefined;
  const maxTokens =
    edit || action === "assertions"
      ? Math.min(
          s.cfg.LLM_MAX_OUTPUT_PROPOSE,
          policy
            ? 1900
            : literal || (constrained && ts.length === 1 && ts[0]!.startLine === ts[0]!.endLine)
              ? 950
              : repair && constrained
                ? 1600
                : 3000,
        )
      : s.cfg.LLM_MAX_OUTPUT_EXPLAIN;
  const timing = traces.getStore()!,
    promptStart = performance.now();
  emit("retrieving_context", { action });
  const memory = {
    summary: c.summary,
    recent: c.messages.slice(-6).map((t) => [t.role, t.text.slice(0, 420)]),
    lastValidation: c.lastValidation,
  };
  const plain = (file: string, text: string) =>
    withoutMargins(splitLines(s.repo.analysis.files[file] ?? ""), text);
  const built = fitToBudget(
    (budget) => {
      const context = measure("retrieval", () =>
        retrieve(s.repo, c, { ...m, ...limits }, action, budget),
      );
      const summary = impactSummary(context.impact);
      const data = {
        action,
        instruction: m.instruction,
        filePath: limits?.filePath ?? m.filePath,
        selection: limits?.selection ?? m.selection,
        memory,
        numericLiterals: literal?.catalogue,
        targets:
          constrained && !literal
            ? ts.map((t) => ({ ...t, originalText: plain(t.file, t.originalText) }))
            : undefined,
        primaryEvidence:
          !edit && m.filePath
            ? context.pack.items.flatMap((item, i) =>
                item.ref.startsWith(m.filePath + ":") ? ["S" + (i + 1)] : [],
              )
            : undefined,
        originalRequirement: parent?.criteria.intent.description,
        limits: pinned ? undefined : limits,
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
        assignmentEvidence: assignments,
        potentialOutputs: impact ? hints(impact, fs) : undefined,
        reverseLineage: repair && parent && idx ? repairHints(idx, parent) : undefined,
        literals: policy ? literals(s.repo.analysis.files, [...fs, ...originals]) : undefined,
        catalogue: policy
          ? { outputs: fs, inputs: originals }
          : action === "assertions"
            ? outputCatalogue(s).map((d) => ({
                dataset: d.name,
                report: d.report,
                fields: d.fields.map((f) => f.name),
              }))
            : undefined,
        baselineAnchors: !pinned
          ? parent?.edits.map(({ file, startLine, endLine, originalText }) => ({
              file,
              startLine,
              endLine,
              originalText: plain(file, originalText),
            }))
          : undefined,
        candidateReplacements: parent?.edits.map((e) => ({
          file: e.file,
          startLine: e.startLine,
          endLine: e.endLine,
          replacement: e.replacement,
          targetId: ts.find(
            (t) => t.file === e.file && t.startLine === e.startLine && t.endLine === e.endLine,
          )?.targetId,
        })),
        changedLines: repair && parent ? changedLines(parent.diff) : undefined,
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
            pinned
              ? literal
                ? "Choose a single numericLiterals ID responsible for the failing business check. Return its corrected plain unsigned decimal value only in value, without a terminating period. Preserve all other candidate values."
                : targetPrompt
              : policy
                ? policyPrompt
                : edit
                  ? editPrompt
                  : action === "assertions"
                    ? rulesPrompt
                    : "",
            edit && !literal ? syntaxPrompt : "",
            repair && !literal ? repairPrompt : "",
          ].join("\n"),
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
      return { ...context, summary, messages };
    },
    {
      contextBudget: Math.min(
        s.cfg.LLM_CONTEXT_TOKENS,
        policy
          ? 950
          : pinned
            ? 800
            : edit
              ? 2200
              : m.selection
                ? 1500
                : action === "question"
                  ? 1550
                  : 3000,
      ),
      tpm: s.cfg.LLM_TPM_BUDGET,
      maxOutput: maxTokens,
    },
  );
  timing.prompt = performance.now() - promptStart - timing.retrieval;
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
  const mode =
    process.env.AI_JSON_MODE === "json_object" ? ("json_object" as const) : ("strict" as const);
  const req = {
    messages: built.messages,
    maxTokens,
    signal,
    mode,
    // Tracing a failed run needs more thought than writing an edit; small answers have no room for it.
    ...(repair && !literal && maxTokens >= 1600 ? { reasoningEffort: "medium" as const } : {}),
  };
  const opts = {
    purpose: action,
    preferred:
      process.env["AI_MODEL_" + action.toUpperCase()] ??
      (edit || action === "assertions" ? "openai/gpt-oss-120b" : "openai/gpt-oss-20b"),
    onEvent: (e: import("./llm.js").LlmEvent) => {
      if (e.type === "waiting")
        emit("waiting_for_rate_limit", { model: e.model, waitMs: e.waitMs });
    },
    maxAttempts,
    bypassCache: m.bypassCache,
    promptVersion: version + "." + digest([c.workspaceId, revision, s.cfg.LLM_BASE_URL, action]),
  };
  if (policy) {
    const zod = policyZ(fs, originals);
    const { value, meta } = await s.llm.json(
      req,
      measure("schema", () => schema("policy", zod)),
      (x) => {
        const parsed = zod.parse(x);
        return parsed.clarification.trim()
          ? { clarification: parsed.clarification, criteria: undefined }
          : { criteria: compilePolicy(s, fs, x), clarification: undefined };
      },
      opts,
    );
    return {
      ...base,
      ...value,
      policyReview:
        impact && value.criteria ? review(s, impact, value.criteria, m.instruction) : undefined,
      meta,
      text: value.clarification ?? value.criteria!.intent.description,
    };
  }
  const preflight = async (proposal: ProposalV1) => {
    signal.throwIfAborted();
    if (!s.checkEdit) return;
    // A slow Docker command must not extend the conversation deadline. The sandbox still
    // owns cleanup and stops before starting another build step after cancellation.
    let abort!: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
    });
    const problem = await Promise.race([s.checkEdit(proposal.changes, signal), cancelled]).finally(
      () => signal.removeEventListener("abort", abort),
    );
    if (problem === "unchecked") {
      proposal.warnings.unshift("Docker compilation unverified. Validate before approval.");
    } else if (problem) {
      const reason = "Does not compile: " + problem;
      proposal.warnings.unshift(reason);
      return reason;
    }
  };
  if (literal) {
    const { value, meta } = await s.llm.json(
      req,
      measure("schema", () => schema("literal", literal.schema)),
      (x) => draft(s, c.id, m, criteria, literal.resolve(x), parent, repair),
      opts,
      preflight,
    );
    return { ...base, meta, text: value.summary, proposal: value, proposalId: value.id };
  }
  if (constrained) {
    const zod = targetZ(ts);
    const { value, meta } = await s.llm.json(
      req,
      measure("schema", () => schema("replacement", zod)),
      (x) => {
        const parsed = zod.parse(x);
        if (parsed.scopeExpansionRequired) {
          requireValid(!parsed.edits.length, "Scope expansion cannot include edits");
          return { reason: parsed.reason, proposal: undefined };
        }
        const body = resolveTargets(ts, parsed, s.repo.analysis.files, revision);
        if (repair && parent?.targets) {
          for (const old of parent.edits) {
            if (
              !body.edits.some(
                (e) =>
                  e.file === old.file && e.startLine === old.startLine && e.endLine === old.endLine,
              )
            )
              body.edits.push({ ...old, explanation: old.explanation ?? "Retained" });
          }
        }
        return {
          proposal: draft(s, c.id, m, criteria, body, parent, repair),
          reason: undefined,
        };
      },
      opts,
      async (value) => (value.proposal ? preflight(value.proposal) : undefined),
    );
    if (!value.proposal)
      return {
        ...base,
        meta,
        text: value.reason!,
        scopeExpansionRequired: true,
        reason: value.reason,
        suggestedTargets: built.info.refs,
      };
    return {
      ...base,
      meta,
      text: value.proposal.summary,
      proposal: value.proposal,
      proposalId: value.proposal.id,
    };
  }
  if (action === "assertions") {
    const { value, meta } = await s.llm.json(
      req,
      schema("criteria", criteriaZ, outputCatalogue(s)),
      (x) => checked(s, x),
      opts,
    );
    return {
      ...base,
      text: value.intent.description,
      criteria: value,
      meta,
      policyReview: review(s, impact!, value, m.instruction),
    };
  }
  if (edit) {
    const { value, meta } = await s.llm.json(
      req,
      schema("edits", editsZ, undefined, limits),
      (x) => draft(s, c.id, m, criteria, x, parent, repair),
      opts,
      preflight,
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
  const known = s.repo.knownNames();
  const text = resolveSnippets(raw, built.info.refs, known);
  const refs = citations(s.repo, built.pack, text, revision);
  if (/\[S\d+\]/.test(text) || hasUnknownLabel(text, known))
    refs.warnings.push("Unknown snippet identifier");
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
