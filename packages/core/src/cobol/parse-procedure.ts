/**
 * PROCEDURE DIVISION: sections, paragraphs and statements (flattened; nested statements are listed in order).
 */
import type { Diagnostic, Origin } from "../types.js";
import type { ProgramModel } from "./program.js";
import { analyseStatement, type Stmt } from "./statements.js";
import { SymbolTable } from "./symbols.js";
import { tokenize, type Token } from "./tokenize.js";

export interface Paragraph {
  /** `<PROGRAM>:<NAME>` */
  id: string;
  name: string;
  program: string;
  section?: string;
  isSection: boolean;
  /** Header position. */
  origin: Origin;
  /** Last physical line of the paragraph in the same file. */
  endLine: number;
  stmts: Stmt[];
}

export interface ProcedureDivision {
  program: string;
  paragraphs: Paragraph[];
  symbols: SymbolTable;
  diagnostics: Diagnostic[];
}

export const VERBS = new Set([
  "ACCEPT",
  "ADD",
  "ALTER",
  "CALL",
  "CANCEL",
  "CLOSE",
  "COMPUTE",
  "CONTINUE",
  "DELETE",
  "DISPLAY",
  "DIVIDE",
  "EVALUATE",
  "EXIT",
  "GO",
  "GOBACK",
  "IF",
  "INITIALIZE",
  "INSPECT",
  "MERGE",
  "MOVE",
  "MULTIPLY",
  "OPEN",
  "PERFORM",
  "READ",
  "RELEASE",
  "RETURN",
  "REWRITE",
  "SEARCH",
  "SET",
  "SORT",
  "START",
  "STOP",
  "STRING",
  "SUBTRACT",
  "UNSTRING",
  "WRITE",
  "WHEN",
]);

const PHRASE_AFTER_NOT = new Set(["AT", "ON", "INVALID", "END", "OVERFLOW", "EXCEPTION", "SIZE"]);

/** True when this token ends the current statement without starting a new one. */
function isSeparator(tokens: Token[], i: number): boolean {
  const t = tokens[i] as Token;
  const next = tokens[i + 1]?.upper ?? "";
  if (t.upper === "ELSE" || t.upper === "THEN" || t.upper.startsWith("END-")) return true;
  if (t.upper === "NOT" && PHRASE_AFTER_NOT.has(next)) return true;
  if (t.upper === "AT" && (next === "END" || next === "END-OF-PAGE" || next === "EOP")) return true;
  if (t.upper === "INVALID" && (next === "KEY" || next === "")) return true;
  if (t.upper === "ON" && (next === "SIZE" || next === "EXCEPTION" || next === "OVERFLOW"))
    return true;
  return false;
}

/** Skip separator phrase words (e.g. NOT AT END, ON SIZE ERROR) and return the next index. */
function skipPhrase(tokens: Token[], i: number): number {
  const words = new Set([
    "ELSE",
    "THEN",
    "NOT",
    "AT",
    "END",
    "ON",
    "SIZE",
    "ERROR",
    "INVALID",
    "KEY",
    "EXCEPTION",
    "OVERFLOW",
    "END-OF-PAGE",
    "EOP",
  ]);
  let j = i;
  if ((tokens[j]?.upper ?? "").startsWith("END-")) return j + 1;
  while (j < tokens.length && words.has(tokens[j]?.upper ?? "")) j++;
  return j;
}

export function parseProcedure(model: ProgramModel): ProcedureDivision {
  const symbols = new SymbolTable(model);
  const tokens = tokenize(model.lines, { splitParens: true });
  const diagnostics: Diagnostic[] = [];
  let start = tokens.findIndex(
    (t, i) => t.upper === "PROCEDURE" && tokens[i + 1]?.upper === "DIVISION",
  );
  if (start < 0) return { program: model.programId, paragraphs: [], symbols, diagnostics };
  while (start < tokens.length && tokens[start]?.kind !== "period") start++;
  start++;

  const lineStart = (i: number): boolean =>
    i === 0 || tokens[i - 1]?.lineIndex !== tokens[i]?.lineIndex;
  const isHeader = (i: number): "section" | "paragraph" | undefined => {
    const t = tokens[i];
    if (!t || t.kind !== "word" || !lineStart(i) || !model.lines[t.lineIndex]?.areaA)
      return undefined;
    if (tokens[i + 1]?.upper === "SECTION" && tokens[i + 2]?.kind === "period") return "section";
    if (tokens[i + 1]?.kind === "period") return "paragraph";
    return undefined;
  };

  // First pass: procedure names, so PERFORM targets can be told apart from inline PERFORMs.
  const names = new Set<string>();
  for (let i = start; i < tokens.length; i++)
    if (isHeader(i)) names.add((tokens[i] as Token).upper);

  const paragraphs: Paragraph[] = [];
  let section: string | undefined;
  let cur: Paragraph | undefined;
  let stmt: Token[] = [];
  const flush = (): void => {
    if (stmt.length === 0) return;
    if (!cur) {
      const o = (stmt[0] as Token).origin;
      cur = {
        id: `${model.programId}:(MAIN)`,
        name: "(MAIN)",
        program: model.programId,
        isSection: false,
        origin: o,
        endLine: o.line,
        stmts: [],
      };
      paragraphs.push(cur);
    }
    cur.stmts.push(analyseStatement(stmt, symbols, names));
    stmt = [];
  };

  for (let i = start; i < tokens.length; i++) {
    const t = tokens[i] as Token;
    const header = isHeader(i);
    if (header) {
      flush();
      const name = t.upper;
      if (header === "section") section = name;
      cur = {
        id: `${model.programId}:${name}`,
        name,
        program: model.programId,
        ...(header === "paragraph" && section ? { section } : {}),
        isSection: header === "section",
        origin: t.origin,
        endLine: t.origin.line,
        stmts: [],
      };
      paragraphs.push(cur);
      i += header === "section" ? 2 : 1;
      continue;
    }
    if (cur && t.origin.file === cur.origin.file)
      cur.endLine = Math.max(cur.endLine, t.origin.line);
    if (t.kind === "period") {
      flush();
      const last = cur?.stmts.at(-1);
      if (last) (last.closes ??= []).push(".");
      continue;
    }
    if (isSeparator(tokens, i)) {
      flush();
      const last = cur?.stmts.at(-1);
      if (last && t.upper.startsWith("END-")) (last.closes ??= []).push(t.upper);
      i = skipPhrase(tokens, i) - 1;
      continue;
    }
    if (t.kind === "word" && VERBS.has(t.upper) && stmt.length > 0) flush();
    if (stmt.length === 0 && !(t.kind === "word" && VERBS.has(t.upper))) {
      diagnostics.push({
        severity: "warning",
        message: `unexpected token '${t.text}' outside a statement`,
        origin: t.origin,
      });
      continue;
    }
    stmt.push(t);
  }
  flush();

  // READ: the file's FD records are written, and flow into an INTO target.
  for (const p of paragraphs) {
    for (const s of p.stmts) {
      if (s.verb !== "READ" || !s.files?.[0]) continue;
      const recs = symbols.fdRecords(model, s.files[0].name);
      for (const r of recs) {
        s.writes.push({ name: r.name, itemId: r.id, kind: "data", origin: s.origin });
        for (const into of s.writes.filter((w) => w.itemId !== r.id && w.kind === "data"))
          s.flows.push([r.id, into.itemId]);
      }
    }
  }
  return { program: model.programId, paragraphs, symbols, diagnostics };
}
