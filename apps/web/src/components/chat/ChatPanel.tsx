/**
 * Right sidebar: the AI assistant. One running conversation with history, new chat, streaming answers with
 * Stop and Retry, provider consent, and the editor's file and selection as context.
 */
import { History, MessageSquarePlus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { useChat } from "../../chat/useChat";
import type { Selection, UserItem } from "../../chat/reducer";
import { Button } from "../../ui/Button";
import { ErrorNote } from "../../ui/ErrorNote";
import { IconButton } from "../../ui/IconButton";
import type { Citation } from "../Markdown";
import { ProposalCard } from "./AnswerParts";
import { AssistantMessage, UserMessage } from "./ChatMessage";
import { Composer } from "./Composer";
import { ConsentDialog } from "./ConsentDialog";

interface Props {
  chat: ReturnType<typeof useChat>;
  files: string[];
  /** Where the AI may create a file that a message names. */
  folders?: { program: string[]; copybook: string[] };
  currentFile: string | null;
  selection: Selection | null;
  focusNonce: number;
  prefill: { text: string; nonce: number } | null;
  /** Files edited only in this browser; the server refuses AI requests until they are saved. */
  unsynced: ReadonlySet<string>;
  /** Save all; absent when saving is not possible here. */
  onSave?: () => void;
  onCite: (c: Citation) => void;
  onTests: () => void;
}

const STARTERS = [
  { label: "Explain this file", text: "/explain What does this program do, step by step?" },
  {
    label: "What does it read and write?",
    // The command matters: without it the server takes "write" as a request for new code.
    text: "/explain Which files and datasets does this program read and write?",
  },
  { label: "Impact of this file", text: "/impact What would a change to this file affect?" },
];

export function ChatPanel({
  chat,
  files,
  folders,
  currentFile,
  selection,
  focusNonce,
  prefill,
  unsynced,
  onSave,
  onCite,
  onTests,
}: Props) {
  const [showHistory, setShowHistory] = useState(false);
  const [local, setLocal] = useState<{ text: string; nonce: number } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const last = chat.items.at(-1);
  const proposals = [
    ...chat.earlier,
    ...chat.items.flatMap((i) =>
      i.kind === "assistant" && i.answer?.proposal ? [i.answer.proposal] : [],
    ),
  ];
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [chat.items.length, last?.kind === "assistant" ? last.text.length : 0]);

  return (
    <section aria-label="AI assistant" className="flex h-full min-h-0 flex-col bg-paper">
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-rule pr-1 pl-3">
        <Sparkles size={14} strokeWidth={1.75} aria-hidden className="text-accent" />
        <h2 className="truncate text-[11px] font-semibold tracking-wider text-ink-3 uppercase">
          AI assistant
        </h2>
        <div className="ml-auto flex items-center">
          <IconButton
            label="Conversation history"
            icon={History}
            pressed={showHistory}
            onClick={() => setShowHistory((s) => !s)}
          />
          <IconButton
            label="New conversation"
            icon={MessageSquarePlus}
            disabled={chat.busy}
            onClick={() => {
              chat.newChat();
              setShowHistory(false);
            }}
          />
        </div>
      </header>

      {showHistory ? (
        <div className="max-h-64 shrink-0 overflow-auto border-b border-rule bg-surface">
          {chat.conversations.length ? (
            <ul>
              {chat.conversations.map((c) => (
                <li
                  key={c.id}
                  className={`group flex items-center gap-1 pr-1 pl-3 hover:bg-accent-tint ${c.id === chat.current ? "bg-accent-tint" : ""}`}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 py-1.5 text-left"
                    onClick={() => {
                      void chat.open(c.id);
                      setShowHistory(false);
                    }}
                  >
                    <span className="block truncate text-sm text-ink">{c.title}</span>
                    <span className="text-[11px] text-ink-3">
                      {new Date(c.updatedAt).toLocaleString()} · {c.messages.length} messages
                    </span>
                  </button>
                  <IconButton
                    label={`Delete conversation ${c.title}`}
                    icon={Trash2}
                    size={24}
                    className="invisible group-hover:visible"
                    onClick={() => void chat.remove(c.id)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2 text-sm text-ink-3">No saved conversations yet.</p>
          )}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
        {chat.statusError ? (
          <ErrorNote
            title="The AI assistant is unavailable."
            recovery="Check that the server is running, then reload."
            detail={chat.statusError}
          />
        ) : chat.items.length === 0 ? (
          <div className="space-y-3 pt-2 text-sm text-ink-2">
            <p>
              Ask about this project. Answers cite the source lines they rely on, and each citation
              is checked against the code.
            </p>
            <div className="flex flex-col items-start gap-1">
              {STARTERS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  disabled={!currentFile}
                  onClick={() => setLocal({ text: s.text, nonce: Date.now() })}
                  className="rounded-sm border border-rule px-2 py-1 text-left text-sm text-ink enabled:hover:bg-accent-tint disabled:text-ink-3"
                >
                  {s.label}
                </button>
              ))}
              {!currentFile ? (
                <p className="text-xs text-ink-3">Open a COBOL file to use these.</p>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {chat.earlier.length ? (
              <section aria-label="Proposals from earlier messages" className="space-y-2">
                <p className="text-xs text-ink-3">
                  Proposals from earlier messages that this conversation no longer keeps:
                </p>
                {chat.earlier.map((p) => (
                  <ProposalCard key={p.id} p={p} />
                ))}
              </section>
            ) : null}
            {chat.items.map((it, i) =>
              it.kind === "user" ? (
                <UserMessage key={it.id} item={it} />
              ) : (
                <AssistantMessage
                  key={it.id}
                  item={it}
                  last={i === chat.items.length - 1}
                  asked={chat.items
                    .slice(0, i)
                    .reverse()
                    .find((x): x is UserItem => x.kind === "user")}
                  proposals={proposals}
                  busy={chat.busy}
                  onCite={onCite}
                  onStop={chat.stop}
                  onRetry={chat.retry}
                  onSend={chat.send}
                  status={chat.status}
                  onRule={chat.settleRule}
                  files={files}
                  folders={folders}
                  onTests={onTests}
                />
              ),
            )}
          </div>
        )}
        <div ref={end} />
      </div>

      {unsynced.size ? (
        <div className="flex items-center gap-2 border-t border-rule px-3 py-1.5 text-xs text-warn">
          <p className="min-w-0 flex-1">
            {unsynced.size === 1 ? "1 file has" : `${unsynced.size} files have`} unsaved edits. The
            AI reads the saved revision: save before asking.
          </p>
          {onSave ? (
            <Button size="sm" variant="secondary" onClick={onSave}>
              Save all
            </Button>
          ) : null}
        </div>
      ) : null}
      {chat.asking && chat.status ? (
        <ConsentDialog status={chat.status} onAllow={chat.grant} onCancel={chat.decline} />
      ) : null}
      <Composer
        files={files}
        folders={folders}
        currentFile={currentFile}
        selection={selection}
        busy={chat.busy}
        disabled={!chat.status || unsynced.size > 0}
        {...(chat.status && unsynced.size ? { disabledReason: "Save your edits to ask" } : {})}
        focusNonce={focusNonce}
        prefill={local && (!prefill || local.nonce > prefill.nonce) ? local : prefill}
        onSend={(text, ctx) => chat.send(text, { expectation: "ask", ...ctx })}
        onStop={chat.stop}
      />
    </section>
  );
}
