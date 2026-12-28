/**
 * AI change proposals in the editor: the Ctrl+K prompt, the proposal under review, and proposals applied
 * to the local working copy (kept per workspace revision so they can be undone from Changes).
 * "Apply locally" writes the proposal's text into the browser working copy only. "Accept" is the server's
 * accept route: it needs a passing validation run in this server process and writes the server's working
 * copy, after which the files are re-read from the server.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { failureCode, v1, type AiStatus, type ProposalV1 } from "../api/v1";
import type { Selection } from "../chat/reducer";
import { recoverable } from "../chat/restore";
import type { MessageContext } from "../chat/useChat";
import { usePersistentState } from "../ui/usePersistentState";
import {
  applied,
  conflicts,
  createdFiles,
  undoConflicts,
  unloaded,
  type AppliedProposal,
} from "./proposals";
import { passingRun, storedRun, type useValidation } from "./useValidation";

export interface Prompt {
  file: string;
  selection: Selection;
  nonce: number;
  /** A request was sent from this prompt. */
  asked?: boolean;
  /** That request ended without a proposal (error, stopped, or a reply in prose). */
  failed?: boolean;
}

interface Deps {
  scope: string | null;
  status: AiStatus | null;
  busy: boolean;
  /** The provider consent question is open; the request runs only if it is granted. */
  asking: boolean;
  send: (text: string, ctx: MessageContext) => void;
  read: (path: string) => string | undefined;
  load: (path: string) => Promise<void>;
  write: (path: string, text: string) => void;
  /** Drops the local edits of a file; a file that was never saved is gone with them. */
  drop: (path: string) => void;
  reload: (path: string) => Promise<void>;
  validation: ReturnType<typeof useValidation>;
  /** A validation run finished (show its results). */
  onValidated: () => void;
  /** The server's working copy changed (refresh readiness and workspace state). */
  onServerChange: () => void;
  /** The server recorded a rejection (refresh the chat's proposal cards). */
  onRejected: () => void;
  /** A new file was applied to the local working copy. */
  onCreated: (path: string) => void;
  /** The conversation open in the assistant; a proposal can be revised only in its own. */
  conversation: string | null;
  openConversation: (id: string) => Promise<void>;
}

const isApplied = (v: unknown): v is AppliedProposal[] =>
  Array.isArray(v) &&
  v.every(
    (a) => typeof a === "object" && a !== null && typeof (a as AppliedProposal).id === "string",
  );

const fileName = (p: string) => p.split("/").pop() ?? p;

export function useProposals(d: Deps) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [pending, setPending] = useState<ProposalV1 | null>(null);
  /** What the open request is for, so the editor can show progress where it was asked. */
  const [inflight, setInflight] = useState<{ file: string; line: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Set while a revision is running; a new proposal clears it. */
  const revising = useRef(false);
  const [history, setHistory] = usePersistentState<AppliedProposal[]>(
    `cobalt.applied.${d.scope ?? "none"}`,
    [],
    isApplied,
  );

  // The request finished without a proposal (error, stopped, or the model answered in prose).
  // A proposal closes the prompt as soon as it arrives, so a prompt still open here got none.
  useEffect(() => {
    if (d.busy) return;
    setInflight(null);
    setPrompt((p) => (p?.asked ? { ...p, failed: true } : p));
    if (revising.current) {
      revising.current = false;
      setNotice(
        "No revised proposal came back. See the assistant panel for the reason, or for lines it asks you to add. This proposal is unchanged.",
      );
    }
  }, [d.busy]);

  // Consent was declined, so the request was never sent: put the prompt back as it was.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current && !d.asking && !d.busy) {
      revising.current = false;
      setInflight(null);
      setPrompt((p) => (p?.asked ? { ...p, asked: false } : p));
    }
    asked.current = d.asking;
  }, [d.asking, d.busy]);

  // The proposal under review survives a page reload, in this tab and for this revision only. Its id is
  // looked up on the server, which decides whether it is still pending. Nothing is applied, and evidence
  // from before the reload cannot be used to accept it (see storedRun).
  const saved = d.scope && d.status ? `cobalt.review.${d.scope}` : null;
  const [restored, setRestored] = useState<string | null>(null);
  const settled = useRef<string | null>(null);
  const looking = useRef<string | null>(null);
  useEffect(() => {
    const st = d.status;
    if (!saved || !st || looking.current === saved) return;
    looking.current = saved;
    const id = sessionStorage.getItem(saved);
    if (!id) {
      settled.current = saved;
      return;
    }
    v1.proposal(st.workspaceId, id)
      .then((p) => {
        settled.current = saved;
        if (!recoverable(p, st)) return sessionStorage.removeItem(saved);
        setPending((now) => now ?? p);
        setRestored(p.id);
      })
      .catch((e: unknown) => {
        // Keep the id when the server could not be asked, so the next reload can try again.
        if (failureCode(e) !== "missing") return;
        settled.current = saved;
        sessionStorage.removeItem(saved);
      });
  }, [saved, d.status]);
  useEffect(() => {
    if (!saved) return;
    if (pending) sessionStorage.setItem(saved, pending.id);
    else if (settled.current === saved) sessionStorage.removeItem(saved);
  }, [saved, pending]);

  // Load every file the proposal touches, so conflicts can be checked before Accept.
  const { load, read } = d;
  useEffect(() => {
    if (pending) for (const f of unloaded(pending, read)) void load(f);
  }, [pending, load, read]);

  const receive = useCallback((p: ProposalV1) => {
    if (p.status !== "pending") return;
    revising.current = false;
    setPending(p);
    setPrompt(null);
    setNotice(null);
  }, []);

  const open = (file: string, selection: Selection) => {
    if (pending) {
      setNotice("Accept or reject the current proposal first.");
      return;
    }
    setNotice(null);
    setPrompt({ file, selection, nonce: Date.now() });
  };

  const submit = (instruction: string) => {
    if (!prompt || d.busy) return;
    d.send(instruction, {
      action: "edit",
      filePath: prompt.file,
      selection: prompt.selection,
      // The prompt in the editor has no room for a rule card, so no rule is agreed.
      expectation: "none",
    });
    setInflight({ file: prompt.file, line: prompt.selection.endLine });
    setPrompt((p) => p && { ...p, asked: true, failed: false });
  };

  /** The server revises a proposal only in the conversation that produced it. */
  const elsewhere = () => {
    if (!pending || d.conversation === pending.conversationId) return false;
    void d.openConversation(pending.conversationId);
    setNotice(
      "This proposal comes from another conversation, which is now open in the assistant. Send your request again.",
    );
    return true;
  };

  /** Ask the AI to repair the proposal from its validation evidence (action repair + proposalId). */
  const repair = (numericLiteral = false) => {
    if (!pending || d.busy || elsewhere()) return;
    d.send("/fix Correct only the reported failures", {
      action: "repair",
      proposalId: pending.id,
      ...(pending.filePath ? { filePath: pending.filePath } : {}),
      ...(numericLiteral ? { repairMode: "numeric_literal" as const } : {}),
    });
    setInflight({ file: pending.filePath ?? "", line: pending.selection?.endLine ?? 1 });
    revising.current = true;
    setNotice(null);
  };

  const revise = (instruction: string) => {
    if (!pending || d.busy || elsewhere()) return;
    d.send(instruction, {
      action: "revise",
      proposalId: pending.id,
      ...(pending.filePath ? { filePath: pending.filePath } : {}),
    });
    setInflight({ file: pending.filePath ?? "", line: pending.selection?.endLine ?? 1 });
    revising.current = true;
    setNotice(null);
  };

  const notLoaded = pending ? unloaded(pending, read) : [];
  const blocked = pending ? conflicts(pending, read) : [];
  const creates = pending ? createdFiles(pending) : [];

  const accept = () => {
    if (!pending || notLoaded.length) return;
    if (blocked.length) {
      setNotice(
        `${blocked.map(fileName).join(", ")} changed since the AI read ${blocked.length > 1 ? "them" : "it"}, so the proposal cannot be applied safely. Reject it and ask again.`,
      );
      return;
    }
    const record = applied(pending, read);
    for (const [f, text] of Object.entries(pending.changes)) d.write(f, text);
    setHistory((h) => [record, ...h].slice(0, 30));
    setPending(null);
    setNotice(null);
    if (creates[0]) d.onCreated(creates[0]);
  };

  // Evidence saved with a reopened proposal stands in until it is validated again.
  const run = pending
    ? (d.validation.latest(pending.id) ?? storedRun(pending) ?? undefined)
    : undefined;
  const validating = run?.status === "running";
  /** Why validation would test something other than what the developer sees, if it would. */
  const validateBlock =
    pending && blocked.length
      ? `${blocked.map(fileName).join(", ")} has local edits the server cannot see. Validation would test the server copy, not your edits.`
      : null;

  const validate = async () => {
    if (!pending || validating || validateBlock) return;
    setNotice(null);
    const a = await d.validation.validate(pending);
    if (a) d.onValidated();
  };

  const [accepting, setAccepting] = useState(false);
  /** Server accept: only with a passing run from this server process. */
  const acceptValidated = async () => {
    const st = d.status;
    const runId = passingRun(run);
    if (!pending || !st || !runId || accepting) return;
    if (blocked.length) {
      setNotice(
        `${blocked.map(fileName).join(", ")} has local edits. Revert them before accepting so they are not mixed with the validated change.`,
      );
      return;
    }
    setAccepting(true);
    try {
      const done = await v1.acceptProposal(st.workspaceId, pending.id, st.revision, runId);
      const record = { ...applied(done, d.read), server: true };
      await Promise.all(Object.keys(done.changes).map((f) => d.reload(f)));
      setHistory((h) => [record, ...h].slice(0, 30));
      setPending(null);
      setNotice(null);
      d.onServerChange();
    } catch (e) {
      setNotice(
        `The server did not accept the change: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      setAccepting(false);
    }
  };

  const reject = () => {
    if (!pending) return;
    const p = pending;
    setPending(null);
    setNotice(null);
    // The server records the rejection; the local view is already cleared either way. Right after
    // a stopped revision the server still holds the proposal briefly (409), so try a few times.
    const st = d.status;
    if (!st) return;
    const send = (left: number): void => {
      v1.rejectProposal(st.workspaceId, p.id, st.revision).then(d.onRejected, () => {
        if (left > 0) setTimeout(() => send(left - 1), 1500);
      });
    };
    send(3);
  };

  const undo = (id: string) => {
    const a = history.find((x) => x.id === id);
    if (!a) return;
    if (a.server) {
      setNotice(
        "This change was written to the server's working copy. Undo it by resetting the workspace (Changes view).",
      );
      return;
    }
    const changed = undoConflicts(a, read);
    if (changed.length) {
      setNotice(
        `${changed.map(fileName).join(", ")} changed after the AI edit was applied. Undo it from the editor (Ctrl+Z) or discard the file's changes instead.`,
      );
      return;
    }
    for (const [f, { before, created }] of Object.entries(a.files)) {
      if (created) d.drop(f);
      else d.write(f, before);
    }
    setHistory((h) => h.filter((x) => x.id !== id));
    setNotice(null);
  };

  return {
    prompt,
    open,
    close: () => setPrompt(null),
    submit,
    pending,
    /** The pending proposal came back after a page reload. */
    restored: !!pending && pending.id === restored,
    inflight,
    receive,
    accept,
    reject,
    revise,
    repair,
    validate,
    validating,
    validateBlock,
    run,
    acceptValidated,
    accepting,
    canAcceptValidated: !!passingRun(run),
    /** Files still loading; Accept waits for them. */
    loading: notLoaded,
    conflicts: blocked,
    notice,
    dismissNotice: () => setNotice(null),
    history,
    undo,
    /** The server's working copy was reset: its accepted changes are gone. */
    forgetServer: () => setHistory((h) => h.filter((x) => !x.server)),
  };
}
