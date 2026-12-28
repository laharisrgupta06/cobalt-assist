/**
 * AI assistant state on the v1 API: provider status, consent, conversation list, the open conversation
 * and its streaming turn (Stop, Retry). Context sent with a message is exactly what the user attached.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  failureCode,
  streamMessage,
  v1,
  type AiStatus,
  type Conversation,
  type MessageRequest,
  type Criteria,
  type ProposalV1,
  type RuleDraft,
  type Target,
} from "../api/v1";
import { needsModel } from "./commands";
import {
  applyEvent,
  interrupted,
  itemsFrom,
  pendingAssistant,
  type AssistantItem,
  type ChatItem,
  type Selection,
  type UserItem,
} from "./reducer";
import { lookupProposals, ownedBy, proposalIds, withProposals } from "./restore";

export interface MessageContext {
  filePath?: string;
  selection?: Selection;
  scope?: string[];
  /** Set by editor actions (Ctrl+K, revise); chat text uses slash commands instead. */
  action?: NonNullable<MessageRequest["action"]>;
  proposalId?: string;
  /** Explicit line ranges for a constrained edit (Phase 3), sent apart from selection. */
  targets?: Target[];
  /** A reviewed, confirmed business policy for an edit. */
  criteriaId?: string;
  /** What an edit may change: "ask" gets a rule to confirm before any code is written. */
  expectation?: NonNullable<MessageRequest["expectation"]>;
  /** Approved paths for new files (generation). */
  newFiles?: string[];
  repairMode?: "numeric_literal";
}

/** The rule in `/policy <rule>`, or null for another message. */
export function policyCommand(text: string): string | null {
  const m = /^\/policy\b\s*/i.exec(text);
  return m ? text.slice(m[0].length) : null;
}

export interface ChatOptions {
  /** Called when an answer arrives with a change proposal. */
  onProposal?: (p: ProposalV1) => void;
  /** Files relevant to a /policy request (attached, named or copied); may be empty. */
  policyFiles?: (text: string, ctx: MessageContext) => string[];
  /** The file a question names without attaching it; it is then attached. */
  namedFile?: (text: string, ctx: MessageContext) => string | undefined;
  /** The AI change under review, which a typed `/fix` is about. */
  underReview?: () => Pick<ProposalV1, "id" | "conversationId"> | null;
}

interface Consent {
  provider: string;
  destination: string;
}

const CONSENT_KEY = "cobalt.aiConsent";
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function readConsent(workspaceId: string): Consent | null {
  try {
    const all = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? "{}") as Record<string, Consent>;
    return all[workspaceId] ?? null;
  } catch {
    return null;
  }
}

function writeConsent(workspaceId: string, c: Consent | null) {
  let all: Record<string, Consent> = {};
  try {
    all = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? "{}") as Record<string, Consent>;
  } catch {
    all = {};
  }
  if (c) all[workspaceId] = c;
  else delete all[workspaceId];
  localStorage.setItem(CONSENT_KEY, JSON.stringify(all));
}

/** The conversation open in this tab, per revision, so a page reload returns to it. */
const openKey = (s: AiStatus) => `cobalt.openChat.${s.workspaceId}@${s.revision}`;

let seq = 0;
const nextId = () => `local-${Date.now()}-${++seq}`;

export function useChat(options: ChatOptions = {}) {
  const opts = useRef(options);
  opts.current = options;
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [consent, setConsent] = useState<Consent | null>(null);
  const [asking, setAsking] = useState<{ text: string; ctx: MessageContext } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Pending proposals whose messages the server no longer keeps (`pendingProposalIds`). */
  const [earlier, setEarlier] = useState<ProposalV1[]>([]);
  const abort = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await v1.status();
      setStatus(s);
      setStatusError(null);
      setConsent(readConsent(s.workspaceId));
      const list = await v1.conversations(s.workspaceId);
      setConversations(list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    } catch (e) {
      setStatusError(errText(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const consentValid =
    !!status &&
    !!consent &&
    consent.provider === status.provider &&
    consent.destination === status.destination;

  const patchLast = (f: (a: AssistantItem) => AssistantItem) =>
    setItems((xs) => {
      const last = xs.at(-1);
      return last?.kind === "assistant" ? [...xs.slice(0, -1), f(last)] : xs;
    });

  /** Asks the server for the current state of every proposal in these items (a few local reads). */
  const syncProposals = async (
    s: AiStatus,
    conversationId: string,
    list: readonly ChatItem[],
    pending: readonly string[] = [],
  ) => {
    const ids = proposalIds(list);
    const older = pending.filter((id) => !ids.includes(id));
    if (!ids.length && !older.length) return;
    const found = await lookupProposals(
      [...ids, ...older],
      (id) => v1.proposal(s.workspaceId, id),
      (p) => ownedBy(p, s.workspaceId, conversationId),
    );
    // The developer may have moved to another conversation while these were loading.
    if (latest.current.current !== conversationId) return;
    setItems((xs) => withProposals(xs, found));
    setEarlier(
      older.flatMap((id) => {
        const hit = found.get(id);
        return hit && "found" in hit ? [hit.found] : [];
      }),
    );
  };
  const latest = useRef({ items, current, earlier });
  latest.current = { items, current, earlier };
  const resync = () => {
    const l = latest.current;
    if (status && l.current)
      void syncProposals(
        status,
        l.current,
        l.items,
        l.earlier.map((p) => p.id),
      );
  };

  const load = async (s: AiStatus, id: string) => {
    const c = await v1.conversation(s.workspaceId, id);
    const saved = itemsFrom(c);
    setCurrent(c.id);
    setItems(saved);
    setEarlier([]);
    latest.current = { items: saved, current: c.id, earlier: [] };
    await syncProposals(s, c.id, saved, c.pendingProposalIds);
  };

  const reopened = useRef(false);
  useEffect(() => {
    if (!status) return;
    const key = openKey(status);
    if (!reopened.current) {
      reopened.current = true;
      const id = sessionStorage.getItem(key);
      if (id) {
        load(status, id).catch((e: unknown) => {
          if (failureCode(e) === "missing") sessionStorage.removeItem(key);
          else setStatusError(errText(e));
        });
        return;
      }
    }
    if (current) sessionStorage.setItem(key, current);
    // Loading the saved conversation is started once above; only a change of conversation is recorded here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, current]);

  /** `granted`: the user consented in this same event, before React re-rendered with the new state. */
  const run = async (text: string, ctx: MessageContext, bypassCache = false, granted = false) => {
    if (!status || busy) return;
    // A fresh answer to the same request must not turn to the change that the last answer proposed.
    const review = opts.current.underReview?.();
    if (review && !bypassCache && !ctx.proposalId && /^\/fix(\s|$)/i.test(text))
      ctx = { ...ctx, action: "repair", proposalId: review.id };
    const named = opts.current.namedFile?.(text, ctx);
    if (named) ctx = { ...ctx, filePath: named };
    const policy = policyCommand(text);
    if (policy !== null) ctx = { ...ctx, action: "assertions" };
    // Files to read for a rule. The message keeps what the developer attached, which a change may touch.
    const related =
      ctx.action === "assertions" ? (opts.current.policyFiles?.(policy ?? text, ctx) ?? []) : [];
    const scope = related.length ? related : ctx.scope;
    const withModel = ctx.action ? ctx.action !== "impact" : needsModel(text);
    if (withModel && !consentValid && !granted) {
      setAsking({ text, ctx });
      return;
    }
    setBusy(true);
    const user: UserItem = { kind: "user", id: nextId(), text, ...ctx };
    setItems((xs) => [...xs, user, pendingAssistant(nextId())]);
    const control = new AbortController();
    abort.current = control;
    let conversationId = current;
    try {
      // The server repairs a change only in the conversation that produced it.
      if (review && ctx.proposalId === review.id && review.conversationId !== current) {
        conversationId = review.conversationId;
        await load(status, conversationId);
        setItems((xs) => [...xs, user, pendingAssistant(nextId())]);
      }
      if (!conversationId) {
        const c = await v1.createConversation(
          status.workspaceId,
          status.revision,
          text.slice(0, 80),
        );
        conversationId = c.id;
        setCurrent(c.id);
        setConversations((l) => [c, ...l]);
      }
      const body: MessageRequest = {
        revision: status.revision,
        instruction: text,
        ...(withModel ? { provider: status.provider } : {}),
        ...(ctx.filePath ? { filePath: ctx.filePath } : {}),
        ...(ctx.filePath && ctx.selection ? { selection: ctx.selection } : {}),
        ...(scope?.length ? { scope } : {}),
        ...(ctx.action ? { action: ctx.action } : {}),
        ...(ctx.proposalId ? { proposalId: ctx.proposalId } : {}),
        ...(ctx.targets?.length ? { targets: ctx.targets } : {}),
        ...(ctx.criteriaId ? { criteriaId: ctx.criteriaId } : {}),
        ...(ctx.expectation ? { expectation: ctx.expectation } : {}),
        ...(ctx.newFiles?.length ? { newFiles: ctx.newFiles } : {}),
        ...(ctx.repairMode ? { repairMode: ctx.repairMode } : {}),
        ...(bypassCache ? { bypassCache: true } : {}),
      };
      await streamMessage(
        status.workspaceId,
        conversationId,
        body,
        (e) => {
          patchLast((a) => applyEvent(a, e));
          if (e.event === "completed" && e.data.proposal)
            opts.current.onProposal?.(e.data.proposal);
        },
        control.signal,
      );
      patchLast((a) => interrupted(a, "The connection closed before the answer finished."));
    } catch (e) {
      const code = failureCode(e) ?? (control.signal.aborted ? "cancelled" : "network");
      patchLast((a) => ({
        ...a,
        phase: code === "cancelled" ? "cancelled" : "error",
        text: "",
        error: { code, error: errText(e) },
      }));
      if (code === "consent") {
        writeConsent(status.workspaceId, null);
        setConsent(null);
      }
    } finally {
      abort.current = null;
      setBusy(false);
      // A revision or repair replaces its parent, so older cards in this conversation may be closed now.
      if (ctx.proposalId) resync();
      v1.conversations(status.workspaceId)
        .then((l) => setConversations(l.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))))
        .catch(() => undefined);
    }
  };

  const send = (text: string, ctx: MessageContext = {}) => void run(text.trim(), ctx);

  /**
   * Writes the edit that a rule card was about, once the developer has settled what may change. A rule from
   * /policy is only confirmed: its ID is returned, and writing the change is a separate click.
   */
  const settleRule = async (
    { request, policy }: RuleDraft,
    choice: { criteria: Criteria } | "nothing" | "none",
  ): Promise<string | undefined> => {
    if (!status || busy) return;
    const { instruction, ...sent } = request;
    const ctx = Object.fromEntries(
      Object.entries(sent).filter(([, v]) => v !== undefined),
    ) as MessageContext;
    if (typeof choice === "string") {
      send(instruction, { ...ctx, expectation: choice });
      return;
    }
    const { criteriaId } = await v1.confirmCriteria(
      status.workspaceId,
      status.revision,
      choice.criteria,
    );
    if (policy) return criteriaId;
    send(instruction, { ...ctx, criteriaId });
  };

  const stop = () => {
    abort.current?.abort();
    if (status && current) void v1.cancel(status.workspaceId, current).catch(() => undefined);
  };

  /** Resend the last user message for a fresh (uncached) answer. */
  const retry = () => {
    const last = [...items].reverse().find((i): i is UserItem => i.kind === "user");
    if (!last) return;
    const { kind: _k, id: _i, text, ...ctx } = last;
    // A saved message does not keep its rule, so an edit from one asks for it again.
    void run(text, ctx.criteriaId ? ctx : { expectation: "ask", ...ctx }, true);
  };

  const grant = () => {
    if (!status) return;
    const c = { provider: status.provider, destination: status.destination };
    writeConsent(status.workspaceId, c);
    setConsent(c);
    const q = asking;
    setAsking(null);
    if (q) void run(q.text, q.ctx, false, true);
  };

  const revoke = () => {
    if (!status) return;
    writeConsent(status.workspaceId, null);
    setConsent(null);
  };

  const open = async (id: string) => {
    if (!status || busy) return;
    try {
      await load(status, id);
    } catch (e) {
      setStatusError(errText(e));
    }
  };

  const newChat = () => {
    if (busy) return;
    setCurrent(null);
    setItems([]);
    setEarlier([]);
    if (status) sessionStorage.removeItem(openKey(status));
  };

  const remove = async (id: string) => {
    if (!status) return;
    await v1.deleteConversation(status.workspaceId, id).catch(() => undefined);
    setConversations((l) => l.filter((c) => c.id !== id));
    if (current === id) newChat();
  };

  return {
    status,
    statusError,
    refresh,
    conversations,
    current,
    items,
    earlier,
    busy,
    send,
    settleRule,
    stop,
    retry,
    open,
    /** Re-reads proposal states after one was accepted or rejected elsewhere in the IDE. */
    syncProposals: resync,
    newChat,
    remove,
    consent: consentValid ? consent : null,
    asking,
    grant,
    decline: () => setAsking(null),
    revoke,
  };
}
