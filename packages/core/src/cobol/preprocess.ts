/**
 * COPY / COPY REPLACING expansion with a source map.
 * Every expanded line keeps the physical origin (program or copybook file and line) and the copy chain.
 * Pure: copybook text is supplied by the caller through a CopybookResolver.
 */
import type { Diagnostic, Origin } from "../types.js";
import { readFixedFormat, type LineKind } from "./source.js";

export interface ExpandedLine {
  text: string;
  kind: LineKind;
  origin: Origin;
  /** Copybook names from the outermost COPY to the innermost (empty for program lines). */
  copyChain: string[];
  areaA: boolean;
}

export interface Replacement {
  from: string;
  to: string;
  mode: "pseudo" | "word";
}

export interface CopyDirective {
  name: string;
  library?: string;
  replacing: Replacement[];
  origin: Origin;
  /** Resolved copybook file, or undefined when unresolved. */
  file?: string;
  /** Copy chain of the line that contains this COPY. */
  copyChain: string[];
}

export interface CopybookResolver {
  resolve(name: string, library?: string): { file: string; content: string } | undefined;
}

export interface PreprocessResult {
  lines: ExpandedLine[];
  copies: CopyDirective[];
  diagnostics: Diagnostic[];
}

export interface PreprocessOptions {
  maxDepth?: number;
}

const WORD_CHARS = "A-Za-z0-9-";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Find the column of a `COPY` statement word outside string literals, or -1. */
function findCopyWord(text: string): number {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/c/i.test(ch ?? "") && /^copy(?![A-Za-z0-9-])/i.test(text.slice(i))) {
      const before = i === 0 ? " " : (text[i - 1] ?? " ");
      if (!/[A-Za-z0-9-]/.test(before)) return i;
    }
  }
  return -1;
}

/** Find the terminating period of a COPY statement (outside literals and pseudo-text). */
function findTerminator(text: string, from: number): number {
  let quote: string | null = null;
  let pseudo = false;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (pseudo) {
      if (ch === "=" && text[i + 1] === "=") {
        pseudo = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "=" && text[i + 1] === "=") {
      pseudo = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "." && (i + 1 >= text.length || /\s/.test(text[i + 1] ?? " "))) return i;
  }
  return -1;
}

/** Parse the text of one COPY statement (without the terminating period). */
export function parseCopyStatement(stmt: string): Omit<CopyDirective, "origin" | "copyChain"> {
  const parts = [...stmt.matchAll(/==([\s\S]*?)==|"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => {
    if (m[1] !== undefined)
      return { kind: "pseudo" as const, text: m[1].trim().replace(/\s+/g, " ") };
    const lit = m[2] ?? m[3];
    if (lit !== undefined) return { kind: "literal" as const, text: lit };
    return { kind: "word" as const, text: m[4] ?? "" };
  });
  let i = 1; // parts[0] is COPY
  const nameTok = parts[i++];
  const name = (nameTok?.text ?? "").replace(/\.(cpy|copy|cbl|cob|cobol)$/i, "");
  let library: string | undefined;
  const replacing: Replacement[] = [];
  while (i < parts.length) {
    const p = parts[i] as { kind: string; text: string };
    const up = p.text.toUpperCase();
    if (p.kind === "word" && (up === "OF" || up === "IN")) {
      library = parts[i + 1]?.text;
      i += 2;
    } else if (p.kind === "word" && up === "REPLACING") {
      i++;
      while (i + 2 < parts.length + 1) {
        const from = parts[i];
        const by = parts[i + 1];
        const to = parts[i + 2];
        if (!from || !by || !to || by.text.toUpperCase() !== "BY") break;
        replacing.push({
          from: from.text,
          to: to.text,
          mode: from.kind === "pseudo" ? "pseudo" : "word",
        });
        i += 3;
      }
    } else i++;
  }
  return { name, ...(library ? { library } : {}), replacing };
}

/** Apply REPLACING operands to one line of copybook text. */
export function applyReplacements(text: string, reps: Replacement[]): string {
  let out = text;
  for (const r of reps) {
    if (r.from.length === 0) continue;
    const words = r.from.split(" ").map(escapeRe);
    const body = words.join("\\s+");
    const partial = r.mode === "pseudo" && /[^A-Za-z0-9-]/.test(r.from.replace(/ /g, ""));
    const re = partial
      ? new RegExp(body, "gi")
      : new RegExp(`(?<![${WORD_CHARS}])${body}(?![${WORD_CHARS}])`, "gi");
    out = out.replace(re, () => r.to);
  }
  return out;
}

interface Ctx {
  resolver: CopybookResolver;
  maxDepth: number;
  copies: CopyDirective[];
  diagnostics: Diagnostic[];
}

function expand(file: string, content: string, chain: string[], ctx: Ctx): ExpandedLine[] {
  const src = readFixedFormat(file, content);
  const out: ExpandedLine[] = [];
  const mk = (text: string, kind: LineKind, line: number, areaA: boolean): ExpandedLine => ({
    text,
    kind,
    origin: { file, line },
    copyChain: chain,
    areaA,
  });
  let i = 0;
  while (i < src.length) {
    const line = src[i] as (typeof src)[number];
    const col = line.kind === "code" ? findCopyWord(line.text) : -1;
    if (col < 0) {
      out.push(mk(line.text, line.kind, line.line, line.areaA));
      i++;
      continue;
    }
    // Gather the COPY statement, possibly spanning several lines.
    const origin: Origin = { file, line: line.line };
    let stmt = line.text.slice(col);
    let end = findTerminator(stmt, 0);
    let j = i;
    while (end < 0 && j + 1 < src.length) {
      j++;
      const next = src[j] as (typeof src)[number];
      if (next.kind === "comment" || next.kind === "blank") continue;
      stmt += ` ${next.text.trim()}`;
      end = findTerminator(stmt, 0);
    }
    const prefix = line.text.slice(0, col);
    if (prefix.trim().length > 0) out.push(mk(prefix.trimEnd(), "code", line.line, line.areaA));
    if (end < 0) {
      ctx.diagnostics.push({
        severity: "error",
        message: "COPY statement without terminating period",
        origin,
      });
      i = j + 1;
      continue;
    }
    const directive = parseCopyStatement(stmt.slice(0, end));
    const suffix = stmt.slice(end + 1).trim();
    const record: CopyDirective = { ...directive, origin, copyChain: chain };
    ctx.copies.push(record);
    const upperName = directive.name.toUpperCase();
    if (chain.map((c) => c.toUpperCase()).includes(upperName)) {
      ctx.diagnostics.push({
        severity: "error",
        message: `recursive COPY of ${directive.name}`,
        origin,
      });
    } else if (chain.length >= ctx.maxDepth) {
      ctx.diagnostics.push({
        severity: "error",
        message: `COPY nesting deeper than ${ctx.maxDepth}`,
        origin,
      });
    } else {
      const found = ctx.resolver.resolve(directive.name, directive.library);
      if (!found) {
        ctx.diagnostics.push({
          severity: "error",
          message: `copybook not found: ${directive.name}`,
          origin,
        });
      } else {
        record.file = found.file;
        const inner = expand(found.file, found.content, [...chain, upperName], ctx);
        for (const l of inner) {
          const text =
            l.kind === "comment" || directive.replacing.length === 0
              ? l.text
              : applyReplacements(l.text, directive.replacing);
          out.push({ ...l, text });
        }
      }
    }
    if (suffix.length > 0) {
      const last = src[j] as (typeof src)[number];
      out.push(mk(`    ${suffix}`, "code", last.line, false));
    }
    i = j + 1;
  }
  return out;
}

/** Expand all COPY statements in a program (or copybook) file. */
export function preprocess(
  file: string,
  content: string,
  resolver: CopybookResolver,
  opts: PreprocessOptions = {},
): PreprocessResult {
  const ctx: Ctx = { resolver, maxDepth: opts.maxDepth ?? 8, copies: [], diagnostics: [] };
  const lines = expand(file, content, [], ctx);
  return { lines, copies: ctx.copies, diagnostics: ctx.diagnostics };
}

/** Build a resolver from an in-memory map of copybook file path → content. */
export function mapResolver(files: Record<string, string>): CopybookResolver {
  const entries = Object.entries(files);
  return {
    resolve(name: string) {
      const want = name.toUpperCase();
      for (const [file, content] of entries) {
        const base = (file.split("/").pop() ?? file).toUpperCase();
        if (base === want || base.replace(/\.(CPY|COPY|CBL|COB|COBOL)$/, "") === want)
          return { file, content };
      }
      return undefined;
    },
  };
}
