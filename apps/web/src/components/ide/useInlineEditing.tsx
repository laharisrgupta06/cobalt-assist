/**
 * Wires inline AI editing (Ctrl+K) and proposal review to the chat stream, the local working copies and
 * the editor tabs. Returns what the editor, the proposal bar and the chat's proposal cards need.
 */
import type { MutableRefObject } from "react";
import type { ProposalV1 } from "../../api/v1";
import type { ProposalReview } from "../../chat/proposalReview";
import { isScripted } from "../../chat/origin";
import { PHASE_LABEL, type Selection } from "../../chat/reducer";
import type { useChat } from "../../chat/useChat";
import { isNewFile, proposalFiles } from "../../ide/proposals";
import { isImport, type Execution } from "../../ide/execution";
import { useProposals } from "../../ide/useProposals";
import type { useValidation } from "../../ide/useValidation";
import type { InlineAccess } from "./InlineLayer";
import { ProposalBar } from "./ProposalBar";
import { ProposalValidation } from "./ProposalValidation";

interface Deps {
  /** Set by this hook; the chat calls it when a completed answer carries a proposal. */
  receive: MutableRefObject<(p: ProposalV1) => void>;
  chat: ReturnType<typeof useChat>;
  scope: string | null;
  read: (path: string) => string | undefined;
  load: (path: string) => Promise<void>;
  write: (path: string, text: string) => void;
  drop: (path: string) => void;
  reload: (path: string) => Promise<void>;
  validation: ReturnType<typeof useValidation>;
  onValidated: () => void;
  onServerChange: () => void;
  execution: Execution;
  /** Opens the view that explains what this server can run. */
  showExecution: () => void;
  localEdits: Set<string>;
  file: string | null;
  openFile: (path: string) => void;
  showReview: (path: string) => void;
  showAssistant: () => void;
}

export function useInlineEditing(d: Deps) {
  const { chat } = d;
  const P = useProposals({
    scope: d.scope,
    status: chat.status,
    busy: chat.busy,
    asking: !!chat.asking,
    send: chat.send,
    read: d.read,
    load: d.load,
    write: d.write,
    drop: d.drop,
    reload: d.reload,
    validation: d.validation,
    onValidated: d.onValidated,
    onServerChange: d.onServerChange,
    onRejected: chat.syncProposals,
    onCreated: d.openFile,
    conversation: chat.current,
    openConversation: chat.open,
  });
  d.receive.current = (p) => {
    P.receive(p);
    // A file the proposal creates does not exist yet, so it cannot be opened.
    const f = p.filePath ?? proposalFiles(p).find((x) => !isNewFile(p, x));
    if (f) d.openFile(f);
  };

  const lastItem = chat.items.at(-1);
  const lastAnswer = lastItem?.kind === "assistant" ? lastItem : null;
  const asked = chat.items.at(-2);
  // A typed /fix works on this proposal too.
  const about = !!P.pending && asked?.kind === "user" && asked.proposalId === P.pending.id;
  const running =
    chat.busy && (P.inflight || about) && lastAnswer ? PHASE_LABEL[lastAnswer.phase] : null;
  // The consent dialog lives in the assistant panel; show it when the request will need it.
  const needConsent = () => {
    if (!chat.consent) d.showAssistant();
  };

  const inline: InlineAccess = {
    prompt: P.prompt,
    running: P.prompt ? running : null,
    error: P.prompt?.failed
      ? (lastAnswer?.error?.error ??
        "The AI replied without proposing a change. Its reply is in the assistant panel.")
      : null,
    disabled: !chat.status
      ? "The AI assistant is unavailable"
      : d.localEdits.size
        ? "Save all (Ctrl+S) first: the AI works on the saved revision"
        : null,
    pending: P.pending,
    conflicts: P.conflicts,
    localEdits: d.localEdits,
    onPrompt: P.open,
    onTests: (filePath: string, selection: Selection) => {
      d.showAssistant();
      if (!d.localEdits.size)
        chat.send("/test Design tests for the selected code.", { filePath, selection });
    },
    onSubmit: (text) => {
      needConsent();
      P.submit(text);
    },
    onStop: chat.stop,
    onClose: P.close,
    onAccept: P.accept,
    onReject: P.reject,
  };

  const review: ProposalReview = {
    stateOf: (id) =>
      P.pending?.id === id ? "reviewing" : P.history.some((h) => h.id === id) ? "applied" : null,
    review: (p) => d.receive.current(p),
    evidence: (p) => {
      d.validation.showStored(p);
      d.onValidated();
    },
    revision: chat.status?.revision ?? null,
  };

  const banner = P.pending ? (
    <ProposalBar
      proposal={P.pending}
      file={d.file}
      loading={P.loading}
      conflicts={P.conflicts}
      notice={P.notice}
      restored={P.restored}
      fixture={isScripted(chat.status?.provider ?? "")}
      revising={P.prompt ? null : running}
      runnable={!isImport(d.execution)}
      onAccept={P.accept}
      onReject={P.reject}
      onRevise={(t) => {
        needConsent();
        P.revise(t);
      }}
      onOpen={d.openFile}
      onDiff={d.showReview}
      validation={
        <ProposalValidation
          run={P.run}
          execution={d.execution}
          compiled={P.pending.compiled}
          block={P.validateBlock}
          repairs={P.pending.repairs}
          numberRepair={P.pending.numberRepair ?? false}
          canAccept={P.canAcceptValidated}
          accepting={P.accepting}
          busy={chat.busy}
          onValidate={() => void P.validate()}
          onRepair={(n) => {
            needConsent();
            P.repair(n);
          }}
          onAccept={() => void P.acceptValidated()}
          onResults={() => {
            if (P.pending) d.validation.showStored(P.pending);
            d.onValidated();
          }}
          onExecution={d.showExecution}
        />
      }
    />
  ) : null;

  /** Alt+Enter outside the editor: accept the pending proposal, if there is one. */
  const acceptKey = () => {
    if (!P.pending) return false;
    P.accept();
    return true;
  };

  return { P, inline, review, banner, acceptKey };
}
