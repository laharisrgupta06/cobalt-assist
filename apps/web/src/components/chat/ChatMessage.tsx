/**
 * One chat item. User messages show the context they carried; assistant messages show progress while
 * streaming, then the server's final text with checked citations, structured parts, warnings and model
 * provenance (cached answers say so, with the time).
 */
import {
  CircleAlert,
  FileCode2,
  FilePlus2,
  ListChecks,
  RotateCw,
  Square,
  TextSelect,
} from "lucide-react";
import type { AiStatus, ProposalV1, RuleDraft } from "../../api/v1";
import type { Citation } from "../Markdown";
import { Markdown } from "../Markdown";
import {
  citationState,
  isBusy,
  PHASE_LABEL,
  type AssistantItem,
  type UserItem,
} from "../../chat/reducer";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";
import type { MessageContext } from "../../chat/useChat";
import { writableFiles } from "../../chat/ruleCard";
import { originOf } from "../../chat/origin";
import { CriteriaCard, ImpactCard, ProposalCard } from "./AnswerParts";
import { NewFileCard } from "./NewFileCard";
import { RuleCard, type RuleChoice } from "./RuleCard";
import {
  Clarification,
  RateLimitWait,
  ScopeExpansion,
  TestIdeas,
  timingsText,
  VerificationBadge,
} from "./AnswerExtras";

const ERRORS: Record<string, string> = {
  stale: "The workspace changed since this conversation started.",
  consent: "The AI provider needs your consent before code is shared.",
  busy: "Another answer is still being generated in this conversation.",
  not_configured: "No AI key is set up.",
  bad_key: "The AI key was rejected.",
  no_credit: "The AI account has no credit left.",
  rate_limit: "The AI limit is used up.",
  host_busy: "The AI model is busy.",
  too_large: "This is too much code for one request.",
  unreachable: "The AI service can't be reached.",
  service_down: "The AI service has a problem.",
  timeout: "The AI took too long.",
  no_model: "The AI model isn't available.",
  no_host: "The AI model isn't available with your privacy settings.",
  not_accepted: "The AI service refused the request.",
  needs_input: "One more thing is needed.",
  cancelled: "Stopped.",
  network: "The connection to the server was lost.",
  unreadable: "The AI's answer could not be read.",
  invalid_output: "The AI answered, but the change was refused:",
  invalid: "This request can't be used as it is.",
  inactive: "That proposal is no longer pending.",
  no_outputs: "Business policies are not available for this project.",
};

/** What the developer settled for this edit, once it is no longer being asked. */
function settled(item: UserItem): string | null {
  if (item.criteriaId) return "with the confirmed rule";
  if (item.expectation === "nothing") return "nothing should change";
  return item.expectation === "none" ? "no rule" : null;
}

export function UserMessage({ item }: { item: UserItem }) {
  const rule = settled(item);
  return (
    <div className="ml-6 rounded-sm bg-accent-tint px-3 py-2 text-sm text-ink">
      <p className="break-words whitespace-pre-wrap">{item.text}</p>
      {item.filePath || item.scope?.length || item.newFiles?.length || rule ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {item.filePath ? (
            <ContextTag icon={item.selection ? TextSelect : FileCode2}>
              {item.filePath.split("/").pop()}
              {item.selection ? `:${item.selection.startLine}-${item.selection.endLine}` : ""}
            </ContextTag>
          ) : null}
          {item.scope
            ?.filter((s) => s !== item.filePath)
            .map((s) => (
              <ContextTag key={s} icon={FileCode2}>
                {s.split("/").pop()}
              </ContextTag>
            ))}
          {item.newFiles?.map((s) => (
            <ContextTag key={s} icon={FilePlus2}>
              new: {s.split("/").pop()}
            </ContextTag>
          ))}
          {rule ? <ContextTag icon={ListChecks}>{rule}</ContextTag> : null}
        </div>
      ) : null}
    </div>
  );
}

export function ContextTag({
  icon: Icon,
  children,
}: {
  icon: typeof FileCode2;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex h-5 items-center gap-1 rounded-sm border border-rule bg-surface px-1.5 font-mono text-[11px] text-ink-2">
      <Icon size={11} strokeWidth={1.75} aria-hidden />
      {children}
    </span>
  );
}

interface Props {
  item: AssistantItem;
  last: boolean;
  /** The user message this answers, for follow-ups such as a wider scope. */
  asked?: UserItem | undefined;
  /** Every proposal in this conversation. */
  proposals: readonly ProposalV1[];
  busy: boolean;
  onCite: (c: Citation) => void;
  onStop: () => void;
  onRetry: () => void;
  onSend: (text: string, ctx: MessageContext) => void;
  status: AiStatus | null;
  onRule: (draft: RuleDraft, choice: RuleChoice) => Promise<string | undefined>;
  /** The project's sources and folders, to check the name of a new file. */
  files: readonly string[];
  folders?: { program: string[]; copybook: string[] } | undefined;
  /** Opens the view that compiles and runs. */
  onTests: () => void;
}

export function AssistantMessage({
  item,
  last,
  asked,
  proposals,
  busy: chatBusy,
  onCite,
  onStop,
  onRetry,
  onSend,
  status,
  onRule,
  files,
  folders,
  onTests,
}: Props) {
  const a = item.answer;
  const busy = isBusy(item);
  if (item.error)
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-sm border border-hazard/40 bg-hazard-tint px-3 py-2 text-sm"
      >
        <CircleAlert
          size={16}
          strokeWidth={1.75}
          aria-hidden
          className="mt-0.5 shrink-0 text-hazard"
        />
        <div className="min-w-0 flex-1">
          <p className="text-ink">{ERRORS[item.error.code] ?? "The request failed."}</p>
          <p className="mt-0.5 text-xs break-words text-ink-2">
            {/* The browser's own text for a stopped request ("signal is aborted…") helps nobody. */}
            {item.error.code === "cancelled" ? "Your code was not changed." : item.error.error}
          </p>
        </div>
        {last && item.error.code !== "no_outputs" ? (
          <Button size="sm" icon={RotateCw} onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
    );
  return (
    <div className="space-y-3">
      {busy ? (
        <div className="flex items-center gap-2 text-xs text-ink-3" role="status">
          <Spinner />
          <span>{PHASE_LABEL[item.phase]}…</span>
          {item.phase === "waiting" && item.wait ? <RateLimitWait wait={item.wait} /> : null}
          {item.context && item.phase !== "waiting" ? (
            <span>
              · {item.context.refs.length} references, {item.context.tokens} tokens
            </span>
          ) : null}
          <button
            type="button"
            onClick={onStop}
            className="ml-auto inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-ink-2 hover:bg-accent-tint"
          >
            <Square size={11} strokeWidth={2} aria-hidden /> Stop
          </button>
        </div>
      ) : null}
      {a?.ruleDraft && status ? (
        <RuleCard
          draft={a.ruleDraft}
          status={status}
          open={last}
          busy={chatBusy}
          onChoose={(choice) => onRule(a.ruleDraft!, choice)}
          review={a.policyReview}
          files={writableFiles(a.ruleDraft, asked)}
          onWrite={(criteriaId) => {
            const { instruction, filePath, selection } = a.ruleDraft!.request;
            onSend(instruction, {
              ...(filePath ? { filePath } : {}),
              ...(selection ? { selection } : {}),
              scope: writableFiles(a.ruleDraft!, asked),
              criteriaId,
            });
          }}
        />
      ) : a?.newFile ? (
        <NewFileCard
          ask={a.newFile}
          files={files}
          folders={folders}
          open={last}
          busy={chatBusy}
          onSend={onSend}
        />
      ) : item.text ? (
        <Markdown text={item.text} citeStatus={(c) => citationState(item, c)} onCite={onCite} />
      ) : null}
      {a?.clarification ? <Clarification text={a.clarification} /> : null}
      {a?.action === "test" && a.meta ? <TestIdeas onOpen={onTests} /> : null}
      {a?.scopeExpansionRequired ? (
        <ScopeExpansion
          answer={a}
          asked={asked}
          proposals={proposals}
          busy={chatBusy}
          onCite={onCite}
          onSend={onSend}
        />
      ) : null}
      {a?.proposal ? (
        <ProposalCard
          p={a.proposal}
          {...(item.checks ? { checks: item.checks } : {})}
          {...(item.proposalIssue ? { issue: item.proposalIssue } : {})}
        />
      ) : a?.proposalId && item.proposalIssue ? (
        <NotKept>
          {item.proposalIssue.kind === "gone"
            ? "The change proposal from this answer has expired: the server no longer holds it. Ask again for a new one."
            : `The change proposal from this answer could not be loaded: ${item.proposalIssue.message}`}
        </NotKept>
      ) : null}
      {a?.ruleDraft ? null : a?.criteria ? (
        <CriteriaCard c={a.criteria} review={a.policyReview} />
      ) : item.restored && a?.action === "assertions" && !a.clarification ? (
        <NotKept>
          The policy from this answer was not saved with the conversation, so it cannot be reviewed
          again. Send /policy again to get a new one.
        </NotKept>
      ) : null}
      {a?.impact ? <ImpactCard i={a.impact} summary={a.action !== "impact"} /> : null}
      {a?.warnings.length ? (
        <ul className="space-y-0.5 text-xs text-warn">
          {a.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      ) : null}
      {a ? <Provenance a={a} restored={!!item.restored} last={last} onRetry={onRetry} /> : null}
    </div>
  );
}

/** A structured part of a past answer that the server did not keep. */
function NotKept({ children }: { children: React.ReactNode }) {
  return (
    <p role="note" className="rounded-sm bg-warn-tint px-2 py-1 text-xs text-ink">
      {children}
    </p>
  );
}

function Provenance({
  a,
  restored,
  last,
  onRetry,
}: {
  a: NonNullable<AssistantItem["answer"]>;
  restored: boolean;
  last: boolean;
  onRetry: () => void;
}) {
  const m = a.meta;
  const origin = originOf(m);
  const cachedAt = m?.cachedAt ? new Date(m.cachedAt).toLocaleString() : null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3">
      <span className="font-mono">{a.action}</span>
      {m ? (
        <>
          <span>· {m.model}</span>
          {origin === "fixture" ? (
            <span
              className="rounded-sm border border-hazard/60 px-1 text-hazard"
              title="Returned by a scripted test provider. No AI model was asked."
            >
              test fixture, not AI
            </span>
          ) : null}
          {m.cached ? (
            <span
              className="rounded-sm border border-warn/50 px-1 text-warn"
              title="An earlier reply to the same request, returned without asking the model again."
            >
              cached{cachedAt ? ` ${cachedAt}` : ""}
            </span>
          ) : origin === "live" ? (
            <span
              className="rounded-sm border border-ok/50 px-1 text-ok"
              title="The model generated this reply for this request."
            >
              live
            </span>
          ) : null}
          {restored ? <span>· from saved conversation</span> : null}
          {!m.cached && !a.timings ? <span>· {(m.durationMs / 1000).toFixed(1)} s</span> : null}
        </>
      ) : (
        <span>· analyser only (no AI)</span>
      )}
      {a.context ? <span>· {a.context.refs.length} references</span> : null}
      {a.timings ? <span>· {timingsText(a.timings)}</span> : null}
      {a.verification ? <VerificationBadge v={a.verification} /> : null}
      {last && m ? (
        <button
          type="button"
          onClick={onRetry}
          className="ml-auto inline-flex items-center gap-1 rounded-sm px-1 hover:bg-accent-tint hover:text-ink"
          title="Ask again without the cache"
        >
          <RotateCw size={11} strokeWidth={2} aria-hidden /> Regenerate
        </button>
      ) : null}
    </div>
  );
}
