/**
 * Render physical source ranges with line numbers for AI context and citations.
 */
import type { DataItem } from "../cobol/parse-data.js";
import type { ProgramModel } from "../cobol/program.js";

/** `41|           IF ...` — columns 7–72 of each line, right-trimmed. */
export function renderLines(content: string, start: number, end: number): string {
  const lines = content.split("\n");
  const out: string[] = [];
  for (let n = start; n <= Math.min(end, lines.length); n++)
    out.push(`${n}|${(lines[n - 1] ?? "").slice(6, 72).trimEnd()}`);
  return out.join("\n");
}

/** Comment text (column 7 = '*') in a line range. */
export function commentsIn(content: string, start: number, end: number): string {
  const lines = content.split("\n").slice(Math.max(0, start - 1), end);
  return lines
    .filter((l) => l[6] === "*")
    .map((l) =>
      l
        .slice(7, 72)
        .replace(/[*=-]{3,}/g, " ")
        .trim(),
    )
    .filter((t) => t.length > 0)
    .join(" ");
}

/** Line range of a record definition (01 item and all its descendants in the same file). */
export function recordRange(
  model: ProgramModel,
  item: DataItem,
): { file: string; start: number; end: number; record: DataItem } {
  let rec = item;
  const byId = new Map(model.data.items.map((i) => [i.id, i]));
  while (rec.parentId && byId.get(rec.parentId)) rec = byId.get(rec.parentId) as DataItem;
  const file = rec.origin.file;
  let end = rec.origin.line;
  for (const i of model.data.items) {
    if (i.path[0] !== rec.name || i.origin.file !== file) continue;
    end = Math.max(end, i.origin.line, ...i.conditions.map((c) => c.origin.line));
  }
  return { file, start: rec.origin.line, end, record: rec };
}
