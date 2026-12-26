/**
 * Review bar for the AI proposal under review, above the editor: what it changes, Apply locally
 * (Alt+Enter), Reject (Esc in the editor), Revise with a follow-up instruction, the full diff, other files
 * with a preview of their changed lines,
 * and the validation row (validate, results, repair, server accept).
 */
import { Check, CircleAlert, GitCompareArrows, RotateCcw, Sparkles, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ProposalV1 } from "../../api/v1";
import { hunksFor, lineStats, proposalFiles, untouched } from "../../ide/proposals";
import { ProposalOtherFiles } from "./ProposalOtherFiles";
import { Button } from "../../ui/Button";
import { Kbd, Spinner } from "../../ui/Feedback";

interface Props {
  proposal: ProposalV1;
  /** The file shown in the editor below the bar. */
  file: string | null;
  loading: string[];
  conflicts: string[];
  notice: string | null;
  /** Brought back after a page reload. */
  restored: boolean;
  /** Written by a scripted test provider, so it must not be called an AI proposal. */
  fixture: boolean;
  revising: string | null;
  /** The server can run this project; false for imports, where nothing can be validated. */
  runnable: boolean;
  onAccept: () => void;
  onReject: () => void;
  onRevise: (instruction: string) => void;
  onOpen: (path: string) => void;
  onDiff: (path: string) => void;
  validation: ReactNode;
}

const name = (p: string) => p.split("/").pop() ?? p;

export function ProposalBar(p: Props) {
  const [revise, setRevise] = useState<string | null>(null);
  const files = proposalFiles(p.proposal);
  const here = p.file !== null && files.includes(p.file);
  const others = files.filter((f) => f !== p.file);
  const stats = p.file && here ? lineStats(hunksFor(p.proposal, p.file)) : null;
  const left = untouched(p.proposal);
  const ready = !p.loading.length && !p.revising;

  return (
    <div
      role="region"
      aria-label="AI change proposal"
      className="shrink-0 border-b border-accent/50 bg-accent-tint/60 px-3 py-2 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={14} strokeWidth={1.75} aria-hidden className="text-accent" />
        <span className="font-semibold text-ink">
          {p.fixture ? "Test fixture proposal, not AI" : "AI proposal"}
        </span>
        {stats ? (
          <span className="font-mono text-xs">
            <span className="text-ok">+{stats.added}</span>{" "}
            <span className="text-hazard">−{stats.removed}</span>
          </span>
        ) : null}
        {!here ? (
          <span className="text-xs text-ink-2">for {files.map(name).join(", ")}</span>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {here && p.file ? (
            <Button
              size="sm"
              variant="ghost"
              icon={GitCompareArrows}
              onClick={() => p.onDiff(p.file!)}
            >
              Full diff
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            icon={RotateCcw}
            disabled={!!p.revising}
            onClick={() => setRevise((r) => (r === null ? "" : null))}
          >
            Revise
          </Button>
          <Button size="sm" variant="ghost" icon={X} disabled={!!p.revising} onClick={p.onReject}>
            Reject
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={Check}
            disabled={!ready}
            onClick={p.onAccept}
            title="Write the proposal into your local working copy only (not validated, not sent to the server)"
          >
            Apply locally <Kbd>Alt+Enter</Kbd>
          </Button>
        </div>
      </div>
      {p.proposal.summary ? <p className="mt-1 text-ink-2">{p.proposal.summary}</p> : null}
      <ProposalOtherFiles
        proposal={p.proposal}
        files={here ? others : files}
        others={here}
        onOpen={p.onOpen}
        onDiff={p.onDiff}
      />
      {left.length ? (
        <p className="mt-1 text-xs text-warn">
          Not changed, although the request included {left.length > 1 ? "them" : "it"}:{" "}
          {left.map(name).join(", ")}. Check that the change is complete.
        </p>
      ) : null}
      {p.proposal.warnings.length ? (
        <ul className="mt-1 space-y-0.5 text-xs text-warn">
          {p.proposal.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      ) : null}
      {p.runnable && p.proposal.requiredValidation.length ? (
        <p className="mt-1 text-xs text-ink-3">
          Required before approval: {p.proposal.requiredValidation.join(", ")}.
        </p>
      ) : null}
      {p.validation}
      {p.conflicts.length ? (
        <p role="alert" className="mt-1 flex items-start gap-1.5 text-xs text-hazard">
          <CircleAlert size={13} strokeWidth={1.75} aria-hidden className="mt-px shrink-0" />
          {p.conflicts.map(name).join(", ")} changed since the AI read{" "}
          {p.conflicts.length > 1 ? "them" : "it"}. Accepting is blocked; reject and ask again.
        </p>
      ) : null}
      {p.restored && !p.notice ? (
        <p role="status" className="mt-1 text-xs text-ink-2">
          Restored after the page reloaded. Nothing was applied
          {p.runnable ? "; validate it again before accepting." : "."}
        </p>
      ) : null}
      {p.notice ? (
        <p role="alert" className="mt-1 text-xs text-hazard">
          {p.notice}
        </p>
      ) : null}
      {p.revising ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-3" role="status">
          <Spinner /> {p.revising}…
        </p>
      ) : revise !== null ? (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (revise.trim()) {
              p.onRevise(revise.trim());
              setRevise(null);
            }
          }}
        >
          <input
            autoFocus
            value={revise}
            onChange={(e) => setRevise(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setRevise(null)}
            aria-label="How should the proposal change?"
            placeholder="How should the proposal change?"
            className="h-7 min-w-0 flex-1 rounded-sm border border-rule-strong bg-surface px-2 text-sm"
          />
          <Button size="sm" type="submit" disabled={!revise.trim()}>
            Send
          </Button>
        </form>
      ) : null}
    </div>
  );
}
