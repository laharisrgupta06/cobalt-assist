/**
 * Phase 3 parts of an assistant answer (docs/API_CONTRACTS.md): source verification, clarification
 * questions, scope-expansion requests with suggested line ranges, the rate-limit wait and timings. Each
 * renders only the fields the server returned; nothing is inferred from a missing field.
 */
import { CircleHelp, Clock3, Crop, FlaskConical, ShieldCheck, ShieldQuestion } from "lucide-react";
import { useEffect, useState } from "react";
import { projectMode } from "../../api/client";
import type { Answer, ProposalV1, Target } from "../../api/v1";
import type { MessageContext } from "../../chat/useChat";
import type { UserItem } from "../../chat/reducer";
import { Button } from "../../ui/Button";
import type { Citation } from "../Markdown";

/** `file:start-end` refs from the server, as edit targets. Anything else is ignored. */
export function parseRef(ref: string): Target | null {
  const m = /^(.+):(\d+)-(\d+)$/.exec(ref);
  if (!m) return null;
  const start = Number(m[2]),
    end = Number(m[3]);
  return start >= 1 && end >= start ? { file: m[1]!, start, end } : null;
}

export function VerificationBadge({ v }: { v: NonNullable<Answer["verification"]> }) {
  const ok = v.source === "verified";
  const Icon = ok ? ShieldCheck : ShieldQuestion;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-sm border px-1 ${ok ? "border-ok/50 text-ok" : "border-warn/50 text-warn"}`}
      title={
        ok
          ? "Every reference was checked against the source and no unknown identifiers were found. This checks references only, not the reasoning."
          : "Some references or identifiers could not be checked against the source."
      }
    >
      <Icon size={11} strokeWidth={2} aria-hidden />
      {ok ? "sources verified" : "sources unverified"}
      {v.interpretation ? " · includes AI interpretation" : ""}
    </span>
  );
}

export function Clarification({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2 rounded-sm border border-accent/40 bg-accent-tint px-3 py-2 text-sm">
      <CircleHelp
        size={15}
        strokeWidth={1.75}
        aria-hidden
        className="mt-0.5 shrink-0 text-accent"
      />
      <div>
        <p className="text-xs font-semibold text-ink-2">
          More detail is needed before this can continue
        </p>
        <p className="mt-0.5 text-ink">{text}</p>
        <p className="mt-1 text-xs text-ink-3">Answer in a new message. Nothing was approved.</p>
      </div>
    </div>
  );
}

/** /test answers in words. This says so, and leads to the place where something does run. */
export function TestIdeas({ onOpen }: { onOpen: () => void }) {
  const place = projectMode === "analysis" ? "Compile and run" : "Test your edits";
  return (
    <div className="flex items-start gap-2 rounded-sm border border-rule bg-sunken px-3 py-2 text-xs">
      <FlaskConical
        size={14}
        strokeWidth={1.75}
        aria-hidden
        className="mt-px shrink-0 text-ink-3"
      />
      <div className="min-w-0 space-y-1.5">
        <p className="text-ink-2">
          <span className="font-semibold text-ink">These are ideas in words. Nothing was run.</span>{" "}
          {projectMode === "analysis"
            ? "Compile and run shows what your programs really do."
            : "To test your own edits against today's results, change the code and use Test your edits."}
        </p>
        <Button size="sm" onClick={onOpen}>
          Open {place}
        </Button>
      </div>
    </div>
  );
}

/**
 * The request to resend with new ranges. A revision or repair cannot change its parent's ranges, so a wider
 * scope starts a fresh edit from the original code, and must repeat the instructions that led here.
 */
export function widerRequest(
  asked: UserItem | undefined,
  proposals: readonly Pick<ProposalV1, "id" | "instruction" | "parentId">[],
): { text: string; action?: NonNullable<MessageContext["action"]>; fresh: boolean } {
  if (!asked) return { text: "", fresh: false };
  if (asked.action !== "revise" && asked.action !== "repair")
    return { text: asked.text, ...(asked.action ? { action: asked.action } : {}), fresh: false };
  const steps = [asked.text];
  const seen = new Set<string>();
  let id = asked.proposalId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const p = proposals.find((x) => x.id === id);
    if (!p) break;
    steps.unshift(p.instruction);
    id = p.parentId;
  }
  return {
    text: steps.map((s) => s.trim().replace(/([^.!?])$/, "$1.")).join(" "),
    action: "edit",
    fresh: true,
  };
}

/** The model asked for a wider scope. The developer picks ranges and sends a fresh message. */
export function ScopeExpansion({
  answer,
  asked,
  proposals,
  busy,
  onCite,
  onSend,
}: {
  answer: Answer;
  asked: UserItem | undefined;
  /** Proposals of this conversation, to rebuild the instructions behind a revision. */
  proposals: readonly ProposalV1[];
  busy: boolean;
  onCite: (c: Citation) => void;
  onSend: (text: string, ctx: MessageContext) => void;
}) {
  const targets = (answer.suggestedTargets ?? []).map(parseRef).filter((t) => t !== null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const again = widerRequest(asked, proposals);
  const [edited, setText] = useState<string | null>(null);
  // Until the developer edits it, follow the instructions as saved proposals load.
  const text = edited ?? again.text;
  const chosen = targets.filter((_, i) => picked.has(i));
  return (
    <section className="rounded-sm border border-warn/50 bg-surface">
      <header className="flex h-8 items-center gap-2 border-b border-rule px-3 text-xs font-semibold text-ink-2">
        <Crop size={14} strokeWidth={1.75} aria-hidden />
        The AI needs a wider scope
      </header>
      <div className="space-y-2 p-3 text-sm">
        {answer.reason ? <p className="text-ink">{answer.reason}</p> : null}
        {targets.length ? (
          <>
            <p className="text-xs text-ink-3">
              Ranges the server retrieved as references. Pick the ones the change may touch; nothing
              is added unless you choose it.
            </p>
            <ul className="space-y-0.5">
              {targets.map((t, i) => (
                <li key={i} className="flex items-center gap-2 font-mono text-xs">
                  <input
                    type="checkbox"
                    checked={picked.has(i)}
                    aria-label={`Include ${t.file} lines ${t.start} to ${t.end}`}
                    onChange={() =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (!n.delete(i)) n.add(i);
                        return n;
                      })
                    }
                  />
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => onCite({ file: t.file, start: t.start, end: t.end })}
                  >
                    {t.file}:{t.start}-{t.end}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-xs text-ink-3">The server suggested no ranges.</p>
        )}
        {again.fresh ? (
          <p className="text-xs text-ink-3">
            A revision keeps its original lines, so this starts a new proposal. The earlier
            instructions are included below.
          </p>
        ) : null}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim() || !chosen.length) return;
            onSend(text.trim(), {
              targets: chosen,
              ...(again.action ? { action: again.action } : {}),
              // The rule was settled for this request; the wider ranges do not change it.
              ...(asked?.criteriaId
                ? { criteriaId: asked.criteriaId }
                : { expectation: asked?.expectation ?? "ask" }),
            });
          }}
        >
          <textarea
            value={text}
            rows={again.fresh ? 4 : 2}
            onChange={(e) => setText(e.target.value)}
            aria-label="Instruction for the wider scope"
            className="block w-full resize-y rounded-sm border border-rule-strong bg-surface px-2 py-1 text-sm"
          />
          <Button size="sm" type="submit" disabled={busy || !chosen.length || !text.trim()}>
            Ask with {chosen.length || "no"} range{chosen.length === 1 ? "" : "s"}
          </Button>
        </form>
      </div>
    </section>
  );
}

/** Countdown from the server's estimate; the estimate is shown as such, not as a promise. */
export function RateLimitWait({
  wait,
}: {
  wait: { model: string; waitMs: number; since: number };
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((wait.since + wait.waitMs - now) / 1000));
  return (
    <span className="inline-flex items-center gap-1">
      <Clock3 size={11} strokeWidth={2} aria-hidden />
      {wait.model} · about {left} s left (server estimate)
    </span>
  );
}

export function timingsText(t: NonNullable<Answer["timings"]>): string {
  const parts = [`${(t.total / 1000).toFixed(1)} s total`];
  if (t.rateLimit > 0) parts.push(`${(t.rateLimit / 1000).toFixed(1)} s rate-limit wait`);
  if (t.attempts.length > 1) parts.push(`${t.attempts.length} attempts`);
  return parts.join(" · ");
}
