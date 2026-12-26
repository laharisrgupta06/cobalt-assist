import { projectMode } from "../api/client";
/**
 * Explain panel: ask a question (or explain the selection); the answer streams in and every citation is
 * checked by the server against the context pack before it reads "confirmed".
 */
import { ArrowRight, MessageSquareText, Square, TextSelect } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { explainStream } from "../api/client";
import type { ExplainRequest, ExplainResult, LlmEvent } from "../api/types";
import { Button } from "../ui/Button";
import { Provenance } from "../ui/Chart";
import { EmptyState } from "../ui/EmptyState";
import { ErrorNote } from "../ui/ErrorNote";
import { Pending } from "../ui/Feedback";
import { Field, inputClass } from "../ui/Field";
import { isString, usePersistentState } from "../ui/usePersistentState";
import type { LineRange } from "./Editor";
import { Evidence } from "./explain/Evidence";
import { Markdown, type Citation, type CiteStatus } from "./Markdown";

export interface ExplainAsk {
  request: ExplainRequest;
  nonce: number;
}

interface Props {
  aiConfigured: boolean | null;
  currentFile: string | null;
  selection: LineRange | null;
  pending: ExplainAsk | null;
  onCite: (c: Citation) => void;
}

export const SUGGESTIONS =
  projectMode === "banking"
    ? [
        "How does WITHDRAW check available funds?",
        "Which programs share ACCOUNT?",
        "How is interest calculated?",
      ]
    : [
        "How is monthly TDS computed?",
        "Which programs use the tax slab table?",
        "What does FORM16 produce and from which inputs?",
      ];

export function ExplainPanel(p: Props) {
  const [question, setQuestion] = usePersistentState(
    "cobalt.explainDraft." + projectMode,
    "",
    isString,
  );
  const [note, setNote] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [asked, setAsked] = useState<{ text: string; req: ExplainRequest } | null>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<ExplainResult | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [error, setError] = useState<{ message: string; unavailable: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const ask = async (req: ExplainRequest) => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    const label =
      req.question ??
      (req.selection
        ? `Explain ${req.selection.file.split("/").pop()} lines ${req.selection.startLine}–${req.selection.endLine}`
        : "Explain");
    setAsked({ text: label, req });
    setText("");
    setResult(null);
    setEvents([]);
    setError(null);
    setBusy(true);
    try {
      await explainStream(req, {
        signal: ctrl.signal,
        onEvent: (event, data) => {
          if (event === "delta") setText((t) => t + (data as { text: string }).text);
          else if (event === "status") setEvents((e) => [...e, describe(data as LlmEvent)]);
          else if (event === "done") {
            const r = data as ExplainResult;
            setResult(r);
            setText(r.answer);
          } else if (event === "error") {
            const d = data as { error: string; unavailable?: boolean };
            setError({ message: d.error, unavailable: Boolean(d.unavailable) });
          }
        },
      });
    } catch (e) {
      if (!ctrl.signal.aborted)
        setError({ message: e instanceof Error ? e.message : String(e), unavailable: false });
    } finally {
      if (abort.current === ctrl) setBusy(false);
    }
  };

  useEffect(() => {
    if (p.pending) void ask(p.pending.request);
  }, [p.pending?.nonce]);

  useEffect(() => () => abort.current?.abort(), []);

  const citeStatus = (c: Citation): { status: CiteStatus; reason?: string } => {
    const hit = result?.verification.citations.find(
      (v) => v.file === c.file && v.start === c.start && v.end === c.end,
    );
    if (!hit) return { status: "pending" };
    return hit.valid
      ? { status: "verified" }
      : { status: "unverified", ...(hit.reason ? { reason: hit.reason } : {}) };
  };

  const submit = (q: string) => {
    const trimmed = q.trim();
    if (busy) return;
    if (!trimmed) {
      setNote("Type a question, or pick one of the suggestions.");
      field.current?.focus();
      return;
    }
    setNote(null);
    void ask({ question: trimmed });
  };
  const explainSelection = () => {
    if (busy) return;
    if (!selection) {
      setNote("Select lines in the editor first, then explain them.");
      return;
    }
    setNote(null);
    void ask({ selection });
  };
  const selection =
    p.currentFile && p.selection
      ? { file: p.currentFile, startLine: p.selection.start, endLine: p.selection.end }
      : null;

  if (projectMode === "analysis")
    return (
      <p className="p-4">
        This older screen has no AI for imported code: open the project in the main editor to ask
        questions. Impact and Data dictionary work here.
      </p>
    );
  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-rule p-4">
        {p.aiConfigured === false ? (
          <p className="border border-warn bg-warn-tint p-3 text-sm text-ink">
            AI is not configured on the server, so questions cannot be answered. Add a Groq key to{" "}
            <code className="font-mono">.env</code> and restart the server. Impact, map and
            dictionary work without it.
          </p>
        ) : null}
        <Field
          id="explain-question"
          label="Ask about the code"
          hint="Enter to send · Shift+Enter for a new line"
        >
          <textarea
            ref={field}
            id="explain-question"
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              setNote(null);
            }}
            aria-describedby={note ? "explain-note" : undefined}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(question);
              }
            }}
            rows={2}
            placeholder={SUGGESTIONS[0]}
            className={`${inputClass} resize-none`}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            icon={MessageSquareText}
            loading={busy}
            onClick={() => submit(question)}
          >
            Ask
          </Button>
          <Button icon={TextSelect} disabled={busy} onClick={explainSelection}>
            {selection
              ? `Explain lines ${selection.startLine}–${selection.endLine}`
              : "Explain selection"}
          </Button>
          {busy ? (
            <Button variant="ghost" icon={Square} onClick={() => abort.current?.abort()}>
              Stop
            </Button>
          ) : null}
        </div>
        <p id="explain-note" role="status" className="empty:hidden text-sm text-ink-2">
          {note}
        </p>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {!asked ? (
          <EmptyState icon={MessageSquareText} title="Suggested questions">
            <p>Follow citations to the source. Each reference is checked against the code.</p>
            <ul className="mt-4 space-y-2">
              {SUGGESTIONS.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setQuestion(s);
                      submit(s);
                    }}
                    className="flex w-full flex-row-reverse justify-between items-center gap-3 rounded-lg border border-rule bg-surface px-3 py-3 text-left text-sm text-accent hover:bg-accent-tint disabled:opacity-50"
                  >
                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden />
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </EmptyState>
        ) : (
          <div className="space-y-1">
            <p className="label-caps text-ink-3">Question</p>
            <p className="text-base text-ink">{asked.text}</p>
          </div>
        )}
        {events.length ? (
          <ol
            className="space-y-1 border-l border-rule pl-3 text-xs text-ink-3"
            aria-label="Model activity"
          >
            {events.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ol>
        ) : null}
        {asked && (text || busy) ? (
          <div className="space-y-2" aria-live="polite" aria-busy={busy}>
            <p className="label-caps flex items-center gap-2 text-ink-3">
              Answer <Provenance source="model">model text</Provenance>
            </p>
            {text ? (
              <Markdown text={text} citeStatus={citeStatus} onCite={p.onCite} />
            ) : (
              <Pending lines={4} label="Building context and waiting for the model" />
            )}
          </div>
        ) : null}
        {error ? (
          <ErrorNote
            title={
              error.unavailable
                ? "The model is unavailable right now."
                : "The explanation did not finish."
            }
            recovery={
              error.unavailable
                ? "Try again in a minute; the governor waits for the rate limit. Impact and the dictionary keep working."
                : "Ask again. If it repeats, check the server log."
            }
            detail={error.message}
            action={
              asked ? (
                <Button size="sm" onClick={() => void ask(asked.req)}>
                  Ask again
                </Button>
              ) : undefined
            }
          />
        ) : null}
        {result ? <Evidence result={result} onCite={p.onCite} /> : null}
      </div>
    </div>
  );
}

function describe(e: LlmEvent): string {
  switch (e.type) {
    case "model":
      return `Using ${e.model}`;
    case "waiting":
      return `Rate limit: waiting ${(e.waitMs / 1000).toFixed(1)} s for ${e.model}`;
    case "fallback":
      return `Fell back from ${e.from}${e.to ? ` to ${e.to}` : ""}: ${e.reason}`;
    case "cache-hit":
      return `Cache hit (${e.model}, cached ${new Date(e.cachedAt).toLocaleString()})`;
  }
}
