/**
 * Verification of model output against the context it was given.
 *  - citations [[FILE:START-END]] must fall inside a context item's range
 *  - COBOL-style identifiers must exist in the analysed code
 */
import type { ContextPack } from "@cobalt/core";

export interface CitationCheck {
  text: string;
  file: string;
  start: number;
  end: number;
  valid: boolean;
  reason?: string;
}

export interface Verification {
  citations: CitationCheck[];
  unknownIdentifiers: string[];
  verified: boolean;
}

const CITATION = /\[\[([^\]:]+):(\d+)(?:-(\d+))?\]\]/g;
// Whole COBOL words with at least one hyphen (may start with a digit, e.g. paragraph 4000-COMPUTE-CESS-TDS).
const IDENT = /(?<![A-Za-z0-9-])[A-Z0-9]+(?:-[A-Z0-9]+)+(?![A-Za-z0-9-])/g;
/** Hyphenated words of the language itself: naming one is not naming something in the code. */
const LANGUAGE = new Set([
  ...["WORKING-STORAGE", "LOCAL-STORAGE", "FILE-CONTROL", "INPUT-OUTPUT", "PROGRAM-ID"],
  ...["COMP-3", "PACKED-DECIMAL", "HIGH-VALUE", "HIGH-VALUES", "LOW-VALUE", "LOW-VALUES"],
]);

export function packRanges(pack: ContextPack): { file: string; start: number; end: number }[] {
  return pack.items
    .map((i) => /^(.+):(\d+)-(\d+)$/.exec(i.ref))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ file: m[1] as string, start: Number(m[2]), end: Number(m[3]) }));
}

export function checkCitations(
  text: string,
  ranges: { file: string; start: number; end: number }[],
): CitationCheck[] {
  return [...text.matchAll(CITATION)].map((m) => {
    const file = (m[1] ?? "").trim();
    const start = Number(m[2]);
    const end = Number(m[3] ?? m[2]);
    const sameFile = ranges.filter((r) => r.file === file);
    if (sameFile.length === 0)
      return {
        text: m[0],
        file,
        start,
        end,
        valid: false,
        reason: "file not in the provided context",
      };
    if (end < start)
      return { text: m[0], file, start, end, valid: false, reason: "invalid line range" };
    const inside = sameFile.some((r) => start >= r.start && end <= r.end);
    return inside
      ? { text: m[0], file, start, end, valid: true }
      : {
          text: m[0],
          file,
          start,
          end,
          valid: false,
          reason: "lines outside the provided context",
        };
  });
}

export function unknownIdentifiers(text: string, known: Set<string>): string[] {
  const withoutCitations = text.replace(CITATION, " ");
  const found = new Set<string>();
  for (const m of withoutCitations.matchAll(IDENT)) {
    const id = m[0];
    // Ignore ordinary hyphenated words and section names that are not COBOL identifiers.
    if (!/[A-Z]/.test(id) || /^(END|NOT|NON|PER|PRE|RE|CO|SUB)-/.test(id)) continue;
    if (!known.has(id) && !LANGUAGE.has(id)) found.add(id);
  }
  return [...found].sort();
}

export function verifyAnswer(text: string, pack: ContextPack, known: Set<string>): Verification {
  const citations = checkCitations(text, packRanges(pack));
  const unknown = unknownIdentifiers(text, known);
  return {
    citations,
    unknownIdentifiers: unknown,
    verified: citations.length > 0 && citations.every((c) => c.valid) && unknown.length === 0,
  };
}
