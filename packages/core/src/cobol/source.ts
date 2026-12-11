/**
 * Fixed-format COBOL line model.
 * Columns: 1–6 sequence area, 7 indicator, 8–11 Area A, 12–72 Area B, 73–80 identification.
 */

export type LineKind = "code" | "comment" | "blank" | "continuation" | "debug";

export interface SourceLine {
  file: string;
  /** 1-based physical line number. */
  line: number;
  /** Column 7 character (space when absent). */
  indicator: string;
  /** Columns 8–72, trailing spaces removed, inline `*>` comment removed. */
  text: string;
  /** True when the text begins in Area A (columns 8–11). */
  areaA: boolean;
  kind: LineKind;
  raw: string;
}

const TAB_WIDTH = 8;

function expandTabs(raw: string): string {
  if (!raw.includes("\t")) return raw;
  let out = "";
  for (const ch of raw) {
    if (ch === "\t") out += " ".repeat(TAB_WIDTH - (out.length % TAB_WIDTH));
    else out += ch;
  }
  return out;
}

/** Remove a `*>` inline comment that is not inside a string literal. */
export function stripInlineComment(text: string): string {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "*" && text[i + 1] === ">") {
      return text.slice(0, i);
    }
  }
  return text;
}

function classify(indicator: string, text: string): LineKind {
  if (indicator === "*" || indicator === "/") return "comment";
  if (indicator === "-") return "continuation";
  if (indicator === "D" || indicator === "d") return "debug";
  return text.trim().length === 0 ? "blank" : "code";
}

/** Split a fixed-format source file into classified lines. */
export function readFixedFormat(file: string, content: string): SourceLine[] {
  const rows = content.replace(/\r\n?/g, "\n").split("\n");
  if (rows.length > 0 && rows[rows.length - 1] === "") rows.pop();
  return rows.map((rawRow, idx) => {
    const raw = expandTabs(rawRow);
    const indicator = raw.length >= 7 ? (raw[6] ?? " ") : " ";
    const isComment = indicator === "*" || indicator === "/";
    const body = raw.slice(7, 72);
    const text = isComment ? body.trimEnd() : stripInlineComment(body).trimEnd();
    const firstNonBlank = body.search(/\S/);
    return {
      file,
      line: idx + 1,
      indicator: indicator === "" ? " " : indicator,
      text,
      areaA: firstNonBlank >= 0 && firstNonBlank < 4,
      kind: classify(indicator, text),
      raw: rawRow,
    };
  });
}
