/**
 * AI change proposals in the editor: the Ctrl+K prompt, the proposal under review, and proposals applied
 * to the local working copy (kept per workspace revision so they can be undone from Changes).
 * Accepting applies the proposal's text locally only; the server's own accept route needs a passing
 * validation run, which the validation screen will drive.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { v1, type AiStatus, type ProposalV1 } from "../api/v1";
import type { Selection } from "../chat/reducer";
import type { MessageContext } from "../chat/useChat";
import { usePersistentState } from "../ui/usePersistentState";
import { applied, conflicts, undoConflicts, unloaded, type AppliedProposal } from "./proposals";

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
  send: (text: string, ctx: MessageContext) => void;
  read: (path: string) => string | undefined;
  load: (path: string) => Promise<void>;
  write: (path: string, text: string) => void;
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
        "No revised proposal came back (stopped, failed, or answered in prose; see the assistant panel). This proposal is unchanged.",
      );
    }
  }, [d.busy]);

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
    });
    setInflight({ file: prompt.file, line: prompt.selection.endLine });
    setPrompt((p) => p && { ...p, asked: true, failed: false });
  };

  const revise = (instruction: string) => {
    if (!pending || d.busy) return;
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
  const creates = pending
    ? Object.keys(pending.changes).filter((f) => !(f in pending.originals))
    : [];

  const accept = () => {
    if (!pending || notLoaded.length) return;
    if (creates.length) {
      setNotice(
        `This proposal creates ${creates.map(fileName).join(", ")}. Creating files needs the workspace file service, which is not connected yet.`,
      );
      return;
    }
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
      v1.rejectProposal(st.workspaceId, p.id, st.revision).catch(() => {
        if (left > 0) setTimeout(() => send(left - 1), 1500);
      });
    };
    send(3);
  };

  const undo = (id: string) => {
    const a = history.find((x) => x.id === id);
    if (!a) return;
    const changed = undoConflicts(a, read);
    if (changed.length) {
      setNotice(
        `${changed.map(fileName).join(", ")} changed after the AI edit was applied. Undo it from the editor (Ctrl+Z) or discard the file's changes instead.`,
      );
      return;
    }
    for (const [f, { before }] of Object.entries(a.files)) d.write(f, before);
    setHistory((h) => h.filter((x) => x.id !== id));
    setNotice(null);
  };

  return {
    prompt,
    open,
    close: () => setPrompt(null),
    submit,
    pending,
    inflight,
    receive,
    accept,
    reject,
    revise,
    /** Files still loading; Accept waits for them. */
    loading: notLoaded,
    conflicts: blocked,
    notice,
    dismissNotice: () => setNotice(null),
    history,
    undo,
  };
}
