/**
 * Line diff (LCS) and unified-diff rendering.
 */

export type LineOp = { kind: "same" | "del" | "add"; text: string; a?: number; b?: number };

/** Longest-common-subsequence line diff. `a`/`b` are 1-based line numbers in each side. */
export function diffLines(before: string[], after: string[]): LineOp[] {
  const n = before.length;
  const m = after.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] =
        before[i] === after[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const ops: LineOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({ kind: "same", text: before[i]!, a: i + 1, b: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      ops.push({ kind: "del", text: before[i]!, a: i + 1 });
      i++;
    } else {
      ops.push({ kind: "add", text: after[j]!, b: j + 1 });
      j++;
    }
  }
  for (; i < n; i++) ops.push({ kind: "del", text: before[i]!, a: i + 1 });
  for (; j < m; j++) ops.push({ kind: "add", text: after[j]!, b: j + 1 });
  return ops;
}

export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Render a git-style unified diff for one file (empty string when identical). */
export function unifiedDiff(path: string, before: string, after: string, context = 3): string {
  const ops = diffLines(splitLines(before), splitLines(after));
  const changed = ops.map((o, idx) => (o.kind === "same" ? -1 : idx)).filter((x) => x >= 0);
  if (changed.length === 0) return "";
  const hunks: [number, number][] = [];
  for (const idx of changed) {
    const start = Math.max(0, idx - context);
    const end = Math.min(ops.length - 1, idx + context);
    const last = hunks[hunks.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else hunks.push([start, end]);
  }
  const out = [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`];
  for (const [s, e] of hunks) {
    const slice = ops.slice(s, e + 1);
    const aLines = slice.filter((o) => o.kind !== "add");
    const bLines = slice.filter((o) => o.kind !== "del");
    const aStart = aLines[0]?.a ?? (ops.slice(0, s).filter((o) => o.kind !== "add").length || 0);
    const bStart = bLines[0]?.b ?? (ops.slice(0, s).filter((o) => o.kind !== "del").length || 0);
    out.push(`@@ -${aStart},${aLines.length} +${bStart},${bLines.length} @@`);
    for (const o of slice)
      out.push(`${o.kind === "same" ? " " : o.kind === "del" ? "-" : "+"}${o.text}`);
  }
  return `${out.join("\n")}\n`;
}
