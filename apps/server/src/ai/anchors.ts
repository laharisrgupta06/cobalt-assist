/**
 * Corrections for slips models make when quoting source lines. The quoted code itself must still match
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

/** Column 7 holds an indicator and columns 1-6 at most one word, as in fixed format. */
const fixedLine = (l: string) =>
  (l.length < 7 || /[ *\/\-Dd$]/.test(l[6]!)) && !/\S\s+\S/.test(l.slice(0, 6));
/** `PAYR0010` and `PAYR0015` have the same shape. */
const shape = (tag: string) => tag.trim().replace(/\d/g, "9");
const front = (l: string) => shape(l.slice(0, 6));
/** One word in columns 73-80 with a blank before it. Code that runs past column 72 rarely has one. */
const back = (l: string) => (/^\s+\S{1,8}\s*$/.test(l.slice(71)) ? shape(l.slice(72)) : "");

/**
 * Real fixed-format sources often number or tag their lines in columns 1-6 and 73-80, which the compiler
 * ignores. Models drop or misplace such tags, and the formatter would lay a copied one out as code. This
 * returns `text` without the tags that look like those of the file (`lines`), so the model sees, quotes and
 * writes only code. Every column that holds code stays as it is.
 */
export function withoutMargins(lines: readonly string[], text: string): string {
  const fronts = new Set(lines.map(front).filter(Boolean));
  const backs = new Set(lines.map(back).filter(Boolean));
  if ((!fronts.size && !backs.size) || !lines.every(fixedLine)) return text;
  return text
    .split("\n")
    .map((l) => {
      const code = backs.has(back(l)) ? l.slice(0, 72).trimEnd() : l;
      return fronts.has(front(code)) && fixedLine(code) ? " ".repeat(6) + code.slice(6) : code;
    })
    .join("\n");
}
