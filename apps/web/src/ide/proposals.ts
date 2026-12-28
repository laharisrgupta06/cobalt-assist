/**
 * Applying AI proposals to the local working copy. A proposal carries the full original and changed text
 * of every file it touches; it may only be applied where the working copy still matches the original the
 * model saw, and an applied proposal may only be undone while the files still hold what it wrote.
 */
import type { ProposalV1 } from "../api/v1";
import { diffLines, splitLines, type Hunk } from "./lineDiff";

export type ReadFile = (path: string) => string | undefined;

/** What tells a file the proposal creates from one it changes. The server gives a new file an empty
 * original, so `newFiles` decides. */
type Texts = Pick<ProposalV1, "changes" | "originals"> & Partial<Pick<ProposalV1, "newFiles">>;
export const isNewFile = (p: Omit<Texts, "changes">, file: string): boolean =>
  p.originals[file] === undefined || !!p.newFiles?.includes(file);

/** Files the proposal creates. */
export const createdFiles = (p: Texts): string[] =>
  Object.keys(p.changes).filter((f) => isNewFile(p, f));

/** Files a proposal changes, the focus file first. */
export function proposalFiles(p: Pick<ProposalV1, "changes" | "filePath">): string[] {
  const files = Object.keys(p.changes).sort();
  const focus = p.filePath && files.includes(p.filePath) ? [p.filePath] : [];
  return [...focus, ...files.filter((f) => f !== p.filePath)];
}

type Asked = Pick<ProposalV1, "changes" | "scope" | "fixesSaved"> &
  Partial<Pick<ProposalV1, "criteria" | "filePath" | "newFiles">>;
/** /generate wrote a new file, and the open one was only background: the message does not name it. */
const onlyOpen = ({ criteria, filePath, newFiles }: Asked, file: string): boolean =>
  file === filePath &&
  !!newFiles?.length &&
  criteria?.intent.kind === "code_generation" &&
  !criteria.intent.description.includes("@" + file);

/** Files the request allowed the AI to change that this proposal leaves as they are. */
export const untouched = (p: Asked): string[] =>
  // For a compile error the server chose the files, and one of them is usually enough.
  p.fixesSaved ? [] : p.scope.filter((f) => !(f in p.changes) && !onlyOpen(p, f));

/** Files whose working copy no longer matches what the model was given (they changed since). */
export function conflicts(p: Texts, read: ReadFile): string[] {
  return Object.keys(p.changes).filter((f) => {
    const now = read(f);
    // A new file: fine while it still does not exist.
    if (isNewFile(p, f)) return now !== undefined;
    return now !== undefined && now !== p.originals[f];
  });
}

/** Files that are not loaded yet; the caller loads them before checking conflicts. */
export const unloaded = (p: Texts, read: ReadFile) =>
  Object.keys(p.changes).filter((f) => !isNewFile(p, f) && read(f) === undefined);

export interface AppliedProposal {
  id: string;
  summary: string;
  instruction: string;
  appliedAt: string;
  /** `created` marks a file the proposal added; undo removes it. */
  files: Record<string, { before: string; after: string; created?: true }>;
  /** Written to the server's working copy by the accept route (not undoable in the browser). */
  server?: boolean;
}

export function applied(p: ProposalV1, read: ReadFile, at = new Date()): AppliedProposal {
  const files: AppliedProposal["files"] = {};
  for (const [f, after] of Object.entries(p.changes))
    files[f] = {
      before: read(f) ?? p.originals[f] ?? "",
      after,
      ...(isNewFile(p, f) ? { created: true as const } : {}),
    };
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

export interface PreviewLine {
  kind: "add" | "del";
  /** 1-based line number in the original (del) or the proposal (add). */
  line: number;
  text: string;
}

/** The first changed lines of one file in a proposal, for a compact preview; `more` counts the rest. */
export function previewLines(
  p: Texts,
  file: string,
  max = 8,
): { lines: PreviewLine[]; more: number; isNew: boolean } {
  const before = splitLines(p.originals[file] ?? "");
  const after = splitLines(p.changes[file] ?? "");
  const all: PreviewLine[] = [];
  for (const h of hunksFor(p, file)) {
    for (let i = h.aStart; i < h.aEnd; i++)
      all.push({ kind: "del", line: i + 1, text: before[i]! });
    for (let i = h.bStart; i < h.bEnd; i++) all.push({ kind: "add", line: i + 1, text: after[i]! });
  }
  return {
    lines: all.slice(0, max),
    more: Math.max(0, all.length - max),
    isNew: isNewFile(p, file),
  };
}
