/**
 * Unified-diff parsing and application (exact context match, with offset search).
 */

export interface Hunk {
  oldStart: number;
  lines: { kind: " " | "-" | "+"; text: string }[];
}

export interface FilePatch {
  path: string;
  hunks: Hunk[];
}

/** Parse a (git-style) unified diff into per-file patches. Paths have their a/ b/ prefixes removed. */
export function parsePatch(text: string): FilePatch[] {
  const files: FilePatch[] = [];
  let cur: FilePatch | undefined;
  let hunk: Hunk | undefined;
  // A trailing newline ends the last line; it is not an extra (blank) context line.
  for (const raw of text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n")) {
    if (raw.startsWith("+++ ")) {
      const p = raw.slice(4).split("\t")[0]?.trim() ?? "";
      cur = { path: p.replace(/^b\//, ""), hunks: [] };
      files.push(cur);
      hunk = undefined;
      continue;
    }
    if (raw.startsWith("--- ") || raw.startsWith("diff ") || raw.startsWith("index ")) continue;
    const m = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(raw);
    if (m && cur) {
      hunk = { oldStart: Number(m[1]), lines: [] };
      cur.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;
    const k = raw[0];
    if (k === " " || k === "-" || k === "+") hunk.lines.push({ kind: k, text: raw.slice(1) });
    else if (raw === "") hunk.lines.push({ kind: " ", text: "" });
  }
  return files;
}

export class PatchError extends Error {}

/** Apply hunks to file content. Throws PatchError when a hunk's context cannot be found. */
export function applyFilePatch(content: string, patch: FilePatch): string {
  const eol = content.endsWith("\n");
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  if (eol) lines.pop();
  let shift = 0;
  for (const h of patch.hunks) {
    const old = h.lines.filter((l) => l.kind !== "+").map((l) => l.text);
    const neu = h.lines.filter((l) => l.kind !== "-").map((l) => l.text);
    const expected = h.oldStart - 1 + shift;
    const matchesAt = (at: number): boolean => at >= 0 && old.every((t, k) => lines[at + k] === t);
    let at = -1;
    for (let d = 0; d <= lines.length; d++) {
      if (matchesAt(expected - d)) {
        at = expected - d;
        break;
      }
      if (matchesAt(expected + d)) {
        at = expected + d;
        break;
      }
    }
    if (at < 0) throw new PatchError(`${patch.path}: hunk at line ${h.oldStart} does not apply`);
    lines.splice(at, old.length, ...neu);
    shift += neu.length - old.length + (at - expected);
  }
  return lines.join("\n") + (eol ? "\n" : "");
}
