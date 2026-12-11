/**
 * Tokenizer over preprocessed (expanded) COBOL lines.
 * Produces words, string literals and separator periods, each tagged with its physical origin.
 */
import type { Origin } from "../types.js";
import type { ExpandedLine } from "./preprocess.js";

export type TokenKind = "word" | "string" | "period";

export interface Token {
  kind: TokenKind;
  /** Token text. For strings: the literal content without quotes. */
  text: string;
  /** Upper-cased text (words only; strings keep their content). */
  upper: string;
  origin: Origin;
  /** Index of the expanded line the token came from. */
  lineIndex: number;
  /** Copy chain of that line (empty for program text). */
  copyChain: string[];
}

export interface TokenizeOptions {
  /** Split `(` and `)` into separate tokens (procedure division). PIC strings are never split. */
  splitParens?: boolean;
}

interface LogicalLine {
  text: string;
  origin: Origin;
  lineIndex: number;
  copyChain: string[];
}

/** Join continuation lines onto the previous code line. */
function logicalLines(lines: ExpandedLine[]): LogicalLine[] {
  const out: LogicalLine[] = [];
  lines.forEach((l, lineIndex) => {
    if (l.kind === "comment" || l.kind === "blank" || l.kind === "debug") return;
    const prev = out[out.length - 1];
    if (l.kind === "continuation" && prev) {
      const t = l.text.trimStart();
      // Literal continuation: the continued text starts with a quote that resumes the literal.
      if ((t.startsWith('"') || t.startsWith("'")) && hasOpenLiteral(prev.text)) {
        prev.text = prev.text.padEnd(65, " ") + t.slice(1);
      } else {
        prev.text = `${prev.text} ${t}`;
      }
      return;
    }
    out.push({ text: l.text, origin: l.origin, lineIndex, copyChain: l.copyChain });
  });
  return out;
}

function hasOpenLiteral(text: string): boolean {
  let quote: string | null = null;
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
  }
  return quote !== null;
}

const PIC_WORDS = new Set(["PIC", "PICTURE"]);

function isPicContext(tokens: Token[]): boolean {
  const a = tokens[tokens.length - 1];
  const b = tokens[tokens.length - 2];
  if (!a || a.kind !== "word") return false;
  if (PIC_WORDS.has(a.upper)) return true;
  return a.upper === "IS" && b !== undefined && PIC_WORDS.has(b.upper);
}

function pushWord(
  raw: string,
  base: Omit<Token, "kind" | "text" | "upper">,
  out: Token[],
  opts: TokenizeOptions,
): void {
  let word = raw;
  let period = false;
  if (word.length > 1 && word.endsWith(".")) {
    word = word.slice(0, -1);
    period = true;
  } else if (word === ".") {
    out.push({ ...base, kind: "period", text: ".", upper: "." });
    return;
  }
  word = word.replace(/[,;]+$/, "");
  if (word.length > 0) {
    const pic = isPicContext(out);
    if (opts.splitParens && !pic && /[()]/.test(word)) {
      for (const part of word.split(/([()])/)) {
        if (part.length > 0)
          out.push({ ...base, kind: "word", text: part, upper: part.toUpperCase() });
      }
    } else {
      out.push({ ...base, kind: "word", text: word, upper: word.toUpperCase() });
    }
  }
  if (period) out.push({ ...base, kind: "period", text: ".", upper: "." });
}

/** Tokenize expanded lines (comments and blanks are skipped, continuations joined). */
export function tokenize(lines: ExpandedLine[], opts: TokenizeOptions = {}): Token[] {
  const out: Token[] = [];
  for (const ll of logicalLines(lines)) {
    const base = { origin: ll.origin, lineIndex: ll.lineIndex, copyChain: ll.copyChain };
    const s = ll.text;
    let i = 0;
    while (i < s.length) {
      const ch = s[i] as string;
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        let value = "";
        while (j < s.length) {
          if (s[j] === ch) {
            if (s[j + 1] === ch) {
              value += ch;
              j += 2;
              continue;
            }
            break;
          }
          value += s[j];
          j++;
        }
        out.push({ ...base, kind: "string", text: value, upper: value });
        i = j + 1;
        if (s[i] === "." && (i + 1 >= s.length || /\s/.test(s[i + 1] ?? " "))) {
          out.push({ ...base, kind: "period", text: ".", upper: "." });
          i++;
        }
        continue;
      }
      let j = i;
      while (j < s.length && !/\s/.test(s[j] as string) && s[j] !== '"' && s[j] !== "'") j++;
      pushWord(s.slice(i, j), base, out, opts);
      i = j;
    }
  }
  return out;
}

/** Split a token stream into period-terminated entries (the period is not included). */
export function splitEntries(tokens: Token[]): Token[][] {
  const entries: Token[][] = [];
  let cur: Token[] = [];
  for (const t of tokens) {
    if (t.kind === "period") {
      if (cur.length > 0) entries.push(cur);
      cur = [];
    } else cur.push(t);
  }
  if (cur.length > 0) entries.push(cur);
  return entries;
}
