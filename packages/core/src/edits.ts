/**
 * Apply AI-proposed line edits safely: every edit is anchored by the exact text it replaces (whitespace-insensitive),
 * relocated only when that text occurs exactly once elsewhere, and its replacement is passed through the formatter.
 */
import { formatCobol } from "./cobol/format.js";
import { splitLines } from "./text-diff.js";

export interface ProposedEdit {
  file: string;
  startLine: number;
  endLine: number;
  originalText: string;
  replacement: string;
}

export interface EditResult {
  index: number;
  file: string;
  startLine: number;
  endLine: number;
  status: "applied" | "relocated" | "rejected";
  reason?: string;
  formatterNotes: string[];
}

const LINE_NO = /^\s*\d+\|/;
const leading = (l: string): number => l.length - l.trimStart().length;
const norm = (l: string): string =>
  l.replace(LINE_NO, "").replace(/\s+/g, " ").trim().toUpperCase();
const clean = (text: string): string[] =>
  text.length === 0 ? [] : splitLines(text).map((l) => l.replace(LINE_NO, ""));

function findWindow(lines: string[], want: string[]): number[] {
  const hits: number[] = [];
  if (want.length === 0) return hits;
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (want.every((w, k) => norm(lines[i + k] ?? "") === w)) hits.push(i);
  }
  return hits;
}

export function applyEdits(
  files: Record<string, string>,
  edits: ProposedEdit[],
  format: (lines: string[]) => { lines: string[]; notes: string[] } = (l) => formatCobol(l),
): { changes: Record<string, string>; results: EditResult[] } {
  const results: EditResult[] = [];
  const planned = new Map<string, { at: number; len: number; lines: string[]; index: number }[]>();
  edits.forEach((e, index) => {
    const base = {
      index,
      file: e.file,
      startLine: e.startLine,
      endLine: e.endLine,
      formatterNotes: [] as string[],
    };
    const content = files[e.file];
    if (content === undefined) {
      results.push({ ...base, status: "rejected", reason: `unknown file ${e.file}` });
      return;
    }
    const lines = splitLines(content);
    const want = clean(e.originalText)
      .map(norm)
      .filter((l, k, all) => l.length > 0 || k < all.length - 1);
    let at = e.startLine - 1;
    let len = Math.max(0, e.endLine - e.startLine + 1);
    let status: EditResult["status"] = "applied";
    let reason: string | undefined;
    const insertion = want.length === 0 && e.endLine === e.startLine - 1;
    if (!insertion) {
      const here = lines.slice(at, at + len).map(norm);
      if (len !== want.length || here.some((l, k) => l !== want[k])) {
        const hits = findWindow(lines, want);
        if (hits.length === 1) {
          at = hits[0] as number;
          len = want.length;
          status = "relocated";
          reason = `originalText found at line ${at + 1}, not ${e.startLine}`;
        } else {
          results.push({
            ...base,
            status: "rejected",
            reason:
              hits.length === 0
                ? "originalText does not match the file"
                : `originalText occurs ${hits.length} times`,
          });
          return;
        }
      }
    } else if (at < 0 || at > lines.length) {
      results.push({ ...base, status: "rejected", reason: "insertion point outside the file" });
      return;
    }
    // Models copy lines as shown in context (often without the 6-column sequence area). Re-align the replacement by
    // the difference between the model's copy of the first original line and the real line, so columns are kept.
    const modelFirst = clean(e.originalText).find((l) => l.trim().length > 0);
    const realFirst = lines[at];
    const shift =
      !insertion && modelFirst !== undefined && realFirst !== undefined
        ? leading(realFirst) - leading(modelFirst)
        : 0;
    const replacement = clean(e.replacement).map((l) => {
      if (l.trim().length === 0 || shift === 0) return l;
      return shift > 0 ? " ".repeat(shift) + l : l.slice(Math.min(-shift, leading(l)));
    });
    const formatted = format(replacement);
    const list = planned.get(e.file) ?? [];
    if (list.some((p) => at < p.at + Math.max(p.len, 1) && p.at < at + Math.max(len, 1))) {
      results.push({ ...base, status: "rejected", reason: "overlaps another edit" });
      return;
    }
    list.push({ at, len, lines: formatted.lines, index });
    planned.set(e.file, list);
    results.push({
      ...base,
      startLine: at + 1,
      endLine: at + len,
      status,
      ...(reason ? { reason } : {}),
      formatterNotes: formatted.notes,
    });
  });
  const changes: Record<string, string> = {};
  for (const [file, list] of planned) {
    const lines = splitLines(files[file] as string);
    for (const p of [...list].sort((a, b) => b.at - a.at)) lines.splice(p.at, p.len, ...p.lines);
    changes[file] = `${lines.join("\n")}\n`;
  }
  return { changes, results: results.sort((a, b) => a.index - b.index) };
}
