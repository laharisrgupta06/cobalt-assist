/**
 * "Other files (n)" for a proposal that changes more than the file in view: each file with its line
 * counts and a short preview of the first changed lines, computed from the proposal's own original and
 * changed text. Open shows the file with the inline proposal; Full diff compares it side by side. A new
 * file has neither until the proposal is applied.
 */
import { ChevronDown, ChevronRight, FileCode2, GitCompareArrows } from "lucide-react";
import { useState } from "react";
import type { ProposalV1 } from "../../api/v1";
import { hunksFor, lineStats, previewLines } from "../../ide/proposals";
import { Button } from "../../ui/Button";

interface Props {
  proposal: ProposalV1;
  files: readonly string[];
  /** The proposal's focus file is open, so these are "other" files rather than the whole list. */
  others: boolean;
  onOpen: (path: string) => void;
  onDiff: (path: string) => void;
}

export function ProposalOtherFiles({ proposal, files, others, onOpen, onDiff }: Props) {
  const [open, setOpen] = useState(!others);
  if (!files.length) return null;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section className="mt-1 text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 rounded-sm px-1 text-ink-2 hover:bg-accent-tint hover:text-ink"
      >
        <Chevron size={13} strokeWidth={1.75} aria-hidden />
        {others ? "Other files" : "Files"} ({files.length})
      </button>
      {open ? (
        <ul className="mt-1 space-y-1.5">
          {files.map((f) => (
            <FilePreview
              key={f}
              proposal={proposal}
              file={f}
              onOpen={() => onOpen(f)}
              onDiff={() => onDiff(f)}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function FilePreview(p: {
  proposal: ProposalV1;
  file: string;
  onOpen: () => void;
  onDiff: () => void;
}) {
  const stats = lineStats(hunksFor(p.proposal, p.file));
  const { lines, more, isNew } = previewLines(p.proposal, p.file, 6);
  const name = p.file.split("/").pop() ?? p.file;
  return (
    <li className="rounded-sm border border-rule bg-surface">
      <div className="flex items-center gap-2 px-2 py-1">
        <FileCode2 size={13} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-3" />
        <span className="truncate font-mono text-ink" title={p.file}>
          {name}
        </span>
        {isNew ? <span className="text-accent">new file</span> : null}
        <span className="font-mono">
          <span className="text-ok">+{stats.added}</span>{" "}
          <span className="text-hazard">−{stats.removed}</span>
        </span>
        {isNew ? (
          <span className="ml-auto text-ink-3">created when applied</span>
        ) : (
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="ghost" onClick={p.onOpen}>
              Open
            </Button>
            <Button size="sm" variant="ghost" icon={GitCompareArrows} onClick={p.onDiff}>
              Full diff
            </Button>
          </span>
        )}
      </div>
      {lines.length ? (
        <pre
          aria-label={`First changed lines of ${name}`}
          className="overflow-x-auto border-t border-rule py-1 font-mono text-[11px] leading-4"
        >
          {lines.map((l, i) => (
            <div
              key={i}
              className={l.kind === "add" ? "bg-ok-tint text-ink" : "bg-hazard-tint text-ink-2"}
            >
              <span className="inline-block w-10 pr-1 text-right text-ink-3 select-none">
                {l.line}
              </span>
              <span aria-hidden className="select-none">
                {l.kind === "add" ? "+ " : "− "}
              </span>
              <span className="sr-only">{l.kind === "add" ? "added: " : "removed: "}</span>
              {l.text}
            </div>
          ))}
          {more ? <div className="pl-11 text-ink-3">… {more} more changed lines</div> : null}
        </pre>
      ) : null}
    </li>
  );
}
