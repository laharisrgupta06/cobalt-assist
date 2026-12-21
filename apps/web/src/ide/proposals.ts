/**
 * Applying AI proposals to the local working copy. A proposal carries the full original and changed text
 * of every file it touches; it may only be applied where the working copy still matches the original the
 * model saw, and an applied proposal may only be undone while the files still hold what it wrote.
 */
import type { ProposalV1 } from "../api/v1";
import { diffLines, splitLines, type Hunk } from "./lineDiff";

export type ReadFile = (path: string) => string | undefined;

/** Files a proposal changes, the focus file first. */
export function proposalFiles(p: Pick<ProposalV1, "changes" | "filePath">): string[] {
  const files = Object.keys(p.changes).sort();
  const focus = p.filePath && files.includes(p.filePath) ? [p.filePath] : [];
  return [...focus, ...files.filter((f) => f !== p.filePath)];
}

/** Files whose working copy no longer matches what the model was given (they changed since). */
export function conflicts(p: Pick<ProposalV1, "changes" | "originals">, read: ReadFile): string[] {
  return Object.keys(p.changes).filter((f) => {
    const original = p.originals[f];
    const now = read(f);
    // A new file: fine while it still does not exist.
    if (original === undefined) return now !== undefined;
    return now !== undefined && now !== original;
  });
}

/** Files that are not loaded yet; the caller loads them before checking conflicts. */
export const unloaded = (p: Pick<ProposalV1, "changes" | "originals">, read: ReadFile) =>
  Object.keys(p.changes).filter((f) => p.originals[f] !== undefined && read(f) === undefined);

export interface AppliedProposal {
  id: string;
  summary: string;
  instruction: string;
  appliedAt: string;
  files: Record<string, { before: string; after: string }>;
  /** Written to the server's working copy by the accept route (not undoable in the browser). */
  server?: boolean;
}

export function applied(p: ProposalV1, read: ReadFile, at = new Date()): AppliedProposal {
  const files: AppliedProposal["files"] = {};
  for (const [f, after] of Object.entries(p.changes))
    files[f] = { before: read(f) ?? p.originals[f] ?? "", after };
  return {
    id: p.id,
    summary: p.summary,
    instruction: p.instruction,
    appliedAt: at.toISOString(),
    files,
  };
}

/** Files edited after the proposal was applied; undo would overwrite those edits. */
export const undoConflicts = (a: AppliedProposal, read: ReadFile) =>
  Object.entries(a.files)
    .filter(([f, { after }]) => read(f) !== after)
    .map(([f]) => f);

/** Hunks between the working text and the proposal's text for one file. */
export function hunksFor(p: Pick<ProposalV1, "changes" | "originals">, file: string): Hunk[] {
  const after = p.changes[file];
  if (after === undefined) return [];
  return diffLines(splitLines(p.originals[file] ?? ""), splitLines(after));
}

/** Counts for a short "+3 −1" label. */
export function lineStats(hunks: readonly Hunk[]) {
  return hunks.reduce(
    (s, h) => ({ added: s.added + h.bEnd - h.bStart, removed: s.removed + h.aEnd - h.aStart }),
    { added: 0, removed: 0 },
  );
}
