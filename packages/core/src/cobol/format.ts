/**
 * Fixed-format COBOL formatter and column checker.
 * Columns: 1–6 sequence (left blank), 7 indicator, 8–11 Area A, 12–72 Area B.
 * Accepts full fixed-format lines or bare code (as an AI model would write it) and always emits valid columns.
 */

const MAX_COL = 72;
const AREA_A = 8;
const AREA_B = 12;

const NON_HEADER_WORDS = new Set(["EXIT", "GOBACK", "CONTINUE", "STOP", "ELSE", "THEN"]);

export interface FormatResult {
  text: string;
  lines: string[];
  /** What the formatter changed, for transparency in the UI. */
  notes: string[];
}

export interface ColumnViolation {
  line: number;
  severity: "error" | "warning";
  message: string;
}

/** True for constructs that belong in Area A. */
export function isAreaAConstruct(code: string): boolean {
  const t = code.trim().toUpperCase();
  if (/^(IDENTIFICATION|ID|ENVIRONMENT|DATA|PROCEDURE)\s+DIVISION\b/.test(t)) return true;
  if (/^[A-Z0-9-]+\s+SECTION\s*\.?$/.test(t)) return true;
  if (/^(FD|SD|RD)\s/.test(t)) return true;
  if (/^(COPY|REPLACE|EJECT|SKIP[123])\b/.test(t)) return true; // compiler directives may start in Area A
  if (/^(0?1|77)\s/.test(t)) return true;
  if (
    /^(PROGRAM-ID|AUTHOR|INSTALLATION|DATE-WRITTEN|DATE-COMPILED|SECURITY|FILE-CONTROL|I-O-CONTROL)\b/.test(
      t,
    )
  )
    return true;
  const header = /^([A-Z0-9][A-Z0-9-]*)\s*\.$/.exec(t);
  return (
    header !== null &&
    !NON_HEADER_WORDS.has(header[1] ?? "") &&
    !(header[1] ?? "").startsWith("END-")
  );
}

/** Upper-case everything outside string literals. */
export function upperOutsideLiterals(code: string): string {
  let out = "";
  let quote: string | null = null;
  for (const ch of code) {
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
    } else out += ch.toUpperCase();
  }
  return out;
}

/** Positions (0-based) of spaces that are outside string literals. */
function breakpoints(code: string): number[] {
  const out: number[] = [];
  let quote: string | null = null;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === " ") out.push(i);
  }
  return out;
}

/** Quote character of a string literal left open at the end of `text`, if any. */
function openQuote(text: string): string | null {
  let quote: string | null = null;
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
  }
  return quote;
}

/** Place code at a column, wrapping at word boundaries (or with literal continuation) to stay within column 72. */
function placeCode(code: string, col: number, notes: string[]): string[] {
  const out: string[] = [];
  let rest = code;
  let at = col;
  let continuation = false;
  const emit = (text: string): void => {
    out.push(`${continuation ? `      -${" ".repeat(at - 8)}` : " ".repeat(at - 1)}${text}`);
  };
  while (at - 1 + rest.length > MAX_COL) {
    const room = MAX_COL - (at - 1);
    const cut = breakpoints(rest)
      .filter((p) => p > 0 && p <= room)
      .pop();
    if (cut !== undefined) {
      emit(rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut + 1).trimStart();
      continuation = false;
      at = Math.max(col, AREA_B) + 4;
      notes.push("wrapped a line longer than column 72");
      continue;
    }
    const head = rest.slice(0, room);
    const quote = openQuote(head);
    emit(head);
    // A literal that does not fit continues on a '-' line, resuming after a quote in Area B.
    rest = quote ? `${quote}${rest.slice(room)}` : rest.slice(room);
    continuation = quote !== null;
    at = AREA_B;
    notes.push(quote ? "continued a long literal" : "split an over-long word");
  }
  emit(rest);
  return out;
}

function wrapComment(text: string): string[] {
  const room = MAX_COL - 7;
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return ["      *"];
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur.length > 0 && cur.length + 1 + w.length > room) {
      out.push(`      * ${cur}`.slice(0, MAX_COL));
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  out.push(`      * ${cur}`.slice(0, MAX_COL));
  return out;
}

/** Format COBOL source lines to fixed-format column rules. */
export function formatCobol(
  input: string | string[],
  opts: { uppercase?: boolean } = {},
): FormatResult {
  const uppercase = opts.uppercase ?? true;
  const raw = Array.isArray(input)
    ? input
    : input.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  const notes: string[] = [];
  const lines: string[] = [];
  for (const original of raw) {
    const line = original.replace(/\t/g, "    ").replace(/\s+$/, "");
    if (line.trim().length === 0) {
      lines.push("");
      continue;
    }
    const seq = line.slice(0, 6);
    const fixed =
      line.length >= 7 &&
      (/^ {6}$/.test(seq) || /^\d{6}$/.test(seq)) &&
      /[ *\/\-Dd]/.test(line[6] ?? "");
    const indicator = fixed ? (line[6] as string) : " ";
    if (fixed && /^\d{6}$/.test(seq)) notes.push("cleared sequence numbers in columns 1–6");
    if (fixed && (indicator === "*" || indicator === "/")) {
      // Existing fixed-format comments are kept verbatim (sequence area cleared, cut at column 72).
      lines.push(`      ${line.slice(6, MAX_COL)}`.trimEnd());
      continue;
    }
    if (!fixed && /^\s*\*/.test(line)) {
      lines.push(...wrapComment(line.trim().replace(/^\*>?\s?/, "")));
      continue;
    }
    if (indicator === "-") {
      lines.push(`      -${line.slice(7, MAX_COL)}`.trimEnd());
      continue;
    }
    const body = fixed ? line.slice(7) : line;
    const indent = body.length - body.trimStart().length;
    let code = body.trim();
    if (uppercase) {
      const up = upperOutsideLiterals(code);
      if (up !== code) notes.push("upper-cased code outside literals");
      code = up;
    }
    const areaA = isAreaAConstruct(code);
    const col = areaA ? AREA_A : fixed ? Math.max(AREA_B, AREA_A + indent) : AREA_B + indent;
    if (!areaA && fixed && AREA_A + indent < AREA_B)
      notes.push("moved a statement from Area A to Area B");
    lines.push(...placeCode(code, col, notes));
  }
  const unique = [...new Set(notes)];
  return { text: `${lines.join("\n")}\n`, lines, notes: unique };
}

/** Check fixed-format column rules without changing anything. */
export function checkColumns(text: string): ColumnViolation[] {
  const out: ColumnViolation[] = [];
  text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach((l, i) => {
      const n = i + 1;
      if (l.trim().length === 0) return;
      if (l.trimEnd().length > MAX_COL)
        out.push({ line: n, severity: "error", message: `text beyond column ${MAX_COL}` });
      const seq = l.slice(0, 6);
      if (!/^[ \d]*$/.test(seq))
        out.push({ line: n, severity: "error", message: "code in sequence area (columns 1–6)" });
      const ind = l[6] ?? " ";
      if (!/[ *\/\-Dd]/.test(ind))
        out.push({ line: n, severity: "error", message: `invalid indicator '${ind}' in column 7` });
      if (ind === " ") {
        const first = l.slice(7).search(/\S/);
        if (first >= 0 && first < 4 && !isAreaAConstruct(l.slice(7))) {
          out.push({
            line: n,
            severity: "warning",
            message: "statement starts in Area A (columns 8–11)",
          });
        }
      }
    });
  return out;
}
