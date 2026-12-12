/**
 * Explain panel: ask a question (or explain the selection); the answer streams in and every citation is
 * checked by the server against the context pack. Cached answers are labelled with model and timestamp.
 */
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { explainStream } from "../api/client";
import type { ExplainRequest, ExplainResult, LlmEvent } from "../api/types";
import type { LineRange } from "./Editor";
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
  onDone: () => void;
}

const SUGGESTIONS = [
  "How is monthly TDS computed?",
  "Which programs use the tax slab table?",
  "What does FORM16 produce and from which inputs?",
];

export function ExplainPanel(p: Props) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<ExplainResult | null>(null);
  const [events, setEvents] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const ask = async (req: ExplainRequest) => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setAsked(
      req.question ??
        (req.selection
          ? `Explain ${req.selection.file} lines ${req.selection.startLine}-${req.selection.endLine}`
          : "Explain"),
    );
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
            setError(d.unavailable ? `AI unavailable: ${d.error}` : d.error);
          }
        },
      });
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (abort.current === ctrl) setBusy(false);
      p.onDone();
    }
  };

  useEffect(() => {
    if (p.pending) void ask(p.pending.request);
  }, [p.pending?.nonce]);

  useEffect(() => () => abort.current?.abort(), []);

  const citeStatus = (c: Citation): { status: CiteStatus; reason?: string } => {
    if (!result) return { status: "pending" };
    const hit = result.verification.citations.find(
      (v) => v.file === c.file && v.start === c.start && v.end === c.end,
    );
    if (!hit) return { status: "pending" };
    return hit.valid
      ? { status: "verified" }
      : { status: "unverified", ...(hit.reason ? { reason: hit.reason } : {}) };
  };

  const submit = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || busy) return;
    void ask({ question: trimmed });
  };

  const v = result?.verification;
  const bad = v ? v.citations.filter((c) => !c.valid).length : 0;
  const meta = result?.meta;

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-slate-700/70 p-3">
        {p.aiConfigured === false ? (
          <p className="rounded border border-amber-600/60 bg-amber-500/10 p-2 text-[12px] text-amber-200">
            AI is not configured on the server (no API key). Deterministic features (impact, map,
            data dictionary) still work.
          </p>
        ) : null}
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(question);
            }
          }}
          rows={2}
          placeholder="Ask about the code… (Enter to send)"
          aria-label="Question"
          className="w-full resize-none rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
        />
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={busy || !question.trim()}
            onClick={() => submit(question)}
            className="rounded bg-sky-600 px-3 py-1 text-[12px] font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
          >
            Ask
          </button>
          <button
            type="button"
            disabled={busy || !p.currentFile || !p.selection}
            onClick={() =>
              p.currentFile &&
              p.selection &&
              void ask({
                selection: {
                  file: p.currentFile,
                  startLine: p.selection.start,
                  endLine: p.selection.end,
                },
              })
            }
            className="rounded border border-slate-600 px-2 py-1 text-[12px] text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            Explain selection
          </button>
          {busy ? (
            <button
              type="button"
              onClick={() => abort.current?.abort()}
              className="rounded border border-slate-600 px-2 py-1 text-[12px] text-slate-300 hover:bg-slate-700"
            >
              Stop
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => {
                setQuestion(s);
                submit(s);
              }}
              className="rounded-full border border-slate-600/70 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {asked ? <p className="mb-2 text-[12px] text-slate-400">Q: {asked}</p> : null}
        {events.length ? (
          <ul className="mb-2 space-y-0.5 text-[11px] text-slate-400">
            {events.map((e, i) => (
              <li key={i}>• {e}</li>
            ))}
          </ul>
        ) : null}
        {text ? <Markdown text={text} citeStatus={citeStatus} onCite={p.onCite} /> : null}
        {busy && !text ? (
          <p className="text-[13px] text-slate-400">Building context and waiting for the model…</p>
        ) : null}
        {error ? <p className="mt-2 text-[13px] text-red-400">{error}</p> : null}
        {result && v && meta ? (
          <div className="mt-3 space-y-2 border-t border-slate-700/70 pt-2 text-[12px]">
            <div className="flex flex-wrap gap-1.5">
              <Chip ok={v.verified}>{v.verified ? "✓ verified" : "⚠ not fully verified"}</Chip>
              <Chip ok={bad === 0}>
                citations {v.citations.length - bad}/{v.citations.length} valid
              </Chip>
              <Chip ok={v.unknownIdentifiers.length === 0}>
                {v.unknownIdentifiers.length === 0
                  ? "no unknown identifiers"
                  : `unknown: ${v.unknownIdentifiers.join(", ")}`}
              </Chip>
              {v.citations.length === 0 ? <Chip ok={false}>no citations</Chip> : null}
            </div>
            <p className="text-slate-400">
              {meta.cached ? (
                <span className="mr-1 rounded bg-violet-500/20 px-1 text-violet-200">
                  CACHED · {meta.model} ·{" "}
                  {meta.cachedAt ? new Date(meta.cachedAt).toLocaleString() : "unknown time"}
                </span>
              ) : (
                <span className="mr-1 rounded bg-sky-500/20 px-1 text-sky-200">
                  LIVE · {meta.model}
                </span>
              )}
              {meta.provider} · {(meta.durationMs / 1000).toFixed(1)} s
              {meta.usage
                ? ` · ${meta.usage.inputTokens} in / ${meta.usage.outputTokens} out tokens`
                : ""}
              {meta.attempts.length > 1
                ? ` · attempts: ${meta.attempts.map((a) => `${a.model} ${a.outcome}`).join(" → ")}`
                : ""}
            </p>
            <details>
              <summary className="cursor-pointer text-slate-300">
                Context used ({result.pack.items.length} excerpts, {result.pack.totalTokens}/
                {result.pack.budget} tokens)
              </summary>
              <ul className="mt-1 space-y-0.5">
                {result.pack.items.map((it) => {
                  const m = /^(.+):(\d+)-(\d+)$/.exec(it.ref);
                  return (
                    <li key={it.ref}>
                      <button
                        type="button"
                        disabled={!m}
                        onClick={() =>
                          m &&
                          p.onCite({ file: m[1] ?? "", start: Number(m[2]), end: Number(m[3]) })
                        }
                        className="font-mono text-[11px] text-sky-300 hover:underline disabled:text-slate-400"
                      >
                        {it.ref}
                      </button>{" "}
                      <span className="text-slate-400">
                        {it.label} · {it.tokens} tok
                      </span>
                    </li>
                  );
                })}
                {result.pack.dropped.length ? (
                  <li className="text-slate-500">
                    dropped for budget: {result.pack.dropped.map((d) => d.ref).join(", ")}
                  </li>
                ) : null}
              </ul>
            </details>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Chip({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span
      className={`rounded border px-1.5 ${ok ? "border-emerald-600/60 text-emerald-300" : "border-amber-600/60 text-amber-300"}`}
    >
      {children}
    </span>
  );
}

function describe(e: LlmEvent): string {
  switch (e.type) {
    case "model":
      return `model: ${e.model}`;
    case "waiting":
      return `rate limit: waiting ${(e.waitMs / 1000).toFixed(1)} s for ${e.model}`;
    case "fallback":
      return `fallback from ${e.from}${e.to ? ` to ${e.to}` : ""}: ${e.reason}`;
    case "cache-hit":
      return `cache hit (${e.model}, cached ${new Date(e.cachedAt).toLocaleString()})`;
  }
}
