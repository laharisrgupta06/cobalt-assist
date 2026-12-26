/**
 * Corrections for two slips models make when quoting source lines. The quoted code itself must still match
 * the file exactly and the start line is never changed, so an edit cannot move to other code.
 */

/** The `41|` prefix the prompt shows before each source line, copied into the answer by mistake. */
const PREFIX = /^\s?\d{1,6}\|/;

/** Removes copied line-number prefixes when every line that has text carries one. */
export function withoutLineNumbers(text: string): string {
  const lines = text.split("\n");
  const written = lines.filter((l) => l.trim());
  if (!written.length || !written.every((l) => PREFIX.test(l))) return text;
  return lines.map((l) => l.replace(PREFIX, "")).join("\n");
}

/** The end line of `quoted` when it is an exact copy of the lines from `startLine` on. */
export function quotedEnd(
  lines: readonly string[],
  startLine: number,
  quoted: string,
): number | undefined {
  if (!quoted.trim()) return undefined;
  const want = quoted.split("\n");
  return want.every((l, i) => lines[startLine - 1 + i] === l)
    ? startLine + want.length - 1
    : undefined;
}
