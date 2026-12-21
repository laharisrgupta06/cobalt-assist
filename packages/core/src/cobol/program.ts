/**
 * Program and copybook models: identification, FILE-CONTROL, data division (with layouts), PROCEDURE DIVISION USING.
 * Procedure statements are parsed separately (Gate 4) starting from `procedureStart`.
 */
import type { Diagnostic, Origin } from "../types.js";
import { computeLayout, findConstantTables, type ConstantTable } from "./layout.js";
import {
  parseDataEntries,
  type DataDivision,
  type DataItem,
  type DataSection,
} from "./parse-data.js";
import {
  preprocess,
  type CopybookResolver,
  type CopyDirective,
  type ExpandedLine,
} from "./preprocess.js";
import { tokenize, type Token } from "./tokenize.js";

export interface SelectEntry {
  /** File name used in the program (FD name). */
  name: string;
  /** ASSIGN target: literal or data name, as written. */
  assign: string;
  organization?: string;
  fileStatus?: string;
  origin: Origin;
}

export interface ProgramModel {
  kind: "program";
  programId: string;
  file: string;
  lines: ExpandedLine[];
  tokens: Token[];
  copies: CopyDirective[];
  selects: SelectEntry[];
  data: DataDivision;
  constantTables: ConstantTable[];
  /** Data names listed in PROCEDURE DIVISION USING, in order. */
  procedureUsing: string[];
  /** Index into `tokens` of the first token after the PROCEDURE DIVISION header, or -1. */
  procedureStart: number;
  diagnostics: Diagnostic[];
}

export interface CopybookModel {
  kind: "copybook";
  name: string;
  file: string;
  lines: ExpandedLine[];
  data: DataDivision;
  constantTables: ConstantTable[];
  diagnostics: Diagnostic[];
}

interface Entry {
  tokens: Token[];
  /** Index of the token after this entry's period. */
  next: number;
}

function entriesFrom(tokens: Token[], start = 0): Entry[] {
  const out: Entry[] = [];
  let cur: Token[] = [];
  for (let i = start; i < tokens.length; i++) {
    const t = tokens[i] as Token;
    if (t.kind === "period") {
      if (cur.length > 0) out.push({ tokens: cur, next: i + 1 });
      cur = [];
    } else cur.push(t);
  }
  if (cur.length > 0) out.push({ tokens: cur, next: tokens.length });
  return out;
}

const SECTION_MAP: Record<string, DataSection> = {
  FILE: "file",
  "WORKING-STORAGE": "working-storage",
  "LOCAL-STORAGE": "local-storage",
  LINKAGE: "linkage",
};

function parseSelect(tokens: Token[]): SelectEntry | undefined {
  let i = 1;
  if (tokens[i]?.upper === "OPTIONAL") i++;
  const name = tokens[i]?.upper;
  if (!name) return undefined;
  const sel: SelectEntry = { name, assign: "", origin: (tokens[0] as Token).origin };
  for (let k = i + 1; k < tokens.length; k++) {
    const up = tokens[k]?.upper;
    if (up === "ASSIGN") {
      let j = k + 1;
      if (tokens[j]?.upper === "TO") j++;
      sel.assign = tokens[j]?.text ?? "";
    } else if (up === "ORGANIZATION") {
      let j = k + 1;
      if (tokens[j]?.upper === "IS") j++;
      sel.organization =
        tokens[j]?.upper === "LINE"
          ? `LINE ${tokens[j + 1]?.upper ?? ""}`.trim()
          : tokens[j]?.upper;
    } else if (up === "STATUS") {
      let j = k + 1;
      if (tokens[j]?.upper === "IS") j++;
      sel.fileStatus = tokens[j]?.upper;
    }
  }
  return sel;
}

/** Build the structural model of a COBOL program (everything except procedure statements). */
export function buildProgramModel(
  file: string,
  content: string,
  resolver: CopybookResolver,
): ProgramModel {
  const pre = preprocess(file, content, resolver);
  const tokens = tokenize(pre.lines);
  const diagnostics: Diagnostic[] = [...pre.diagnostics];
  let programId = "";
  let division = "";
  let section: DataSection = "working-storage";
  let fd: string | undefined;
  let procedureStart = -1;
  let procedureUsing: string[] = [];
  const selects: SelectEntry[] = [];
  const dataEntries: { tokens: Token[]; section: DataSection; fd?: string }[] = [];
  const entries = entriesFrom(tokens);
  for (let e = 0; e < entries.length; e++) {
    const entry = entries[e] as Entry;
    const t = entry.tokens;
    const first = t[0] as Token;
    if (t[1]?.upper === "DIVISION") {
      division = first.upper;
      if (division === "PROCEDURE") {
        const usingAt = t.findIndex((x) => x.upper === "USING");
        if (usingAt >= 0) {
          procedureUsing = t
            .slice(usingAt + 1)
            .filter((x) => !["BY", "REFERENCE", "VALUE", "CONTENT", "RETURNING"].includes(x.upper))
            .map((x) => x.upper);
        }
        procedureStart = entry.next;
        break;
      }
      continue;
    }
    if (first.upper === "PROGRAM-ID") {
      programId = (t[1] ?? entries[e + 1]?.tokens[0])?.upper ?? "";
      continue;
    }
    if (t[1]?.upper === "SECTION" && t.length === 2) {
      if (division === "DATA") {
        section = SECTION_MAP[first.upper] ?? "working-storage";
        fd = undefined;
      }
      continue;
    }
    if (division === "ENVIRONMENT" && first.upper === "SELECT") {
      const sel = parseSelect(t);
      if (sel) selects.push(sel);
      continue;
    }
    if (division === "DATA") {
      if (first.upper === "FD" || first.upper === "SD") fd = t[1]?.upper;
      dataEntries.push({ tokens: t, section, ...(fd && section === "file" ? { fd } : {}) });
    }
  }
  if (!programId) {
    diagnostics.push({
      severity: "error",
      message: "PROGRAM-ID not found",
      origin: { file, line: 1 },
    });
  }
  const data = parseDataEntries(dataEntries, programId || file);
  computeLayout(data);
  diagnostics.push(...data.diagnostics);
  return {
    kind: "program",
    programId,
    file,
    lines: pre.lines,
    tokens,
    copies: pre.copies,
    selects,
    data,
    constantTables: findConstantTables(data),
    procedureUsing,
    procedureStart,
    diagnostics,
  };
}

/** Build a model of a copybook on its own (its entries are treated as WORKING-STORAGE). */
export function buildCopybookModel(
  file: string,
  content: string,
  resolver: CopybookResolver,
): CopybookModel {
  const name = (file.split("/").pop() ?? file).replace(/\.(cpy|copy|cbl|cob|cobol)$/i, "").toUpperCase();
  const pre = preprocess(file, content, resolver);
  const tokens = tokenize(pre.lines);
  const dataEntries = entriesFrom(tokens).map((e) => ({
    tokens: e.tokens,
    section: "working-storage" as const,
  }));
  const data = parseDataEntries(dataEntries, name);
  computeLayout(data);
  return {
    kind: "copybook",
    name,
    file,
    lines: pre.lines,
    data,
    constantTables: findConstantTables(data),
    diagnostics: [...pre.diagnostics, ...data.diagnostics],
  };
}

/** Look up a data item by name, optionally qualified (`SLAB-LOWER OF TAX-SLAB` → qualifiers ["TAX-SLAB"]). */
export function findItem(data: DataDivision, name: string, qualifiers: string[] = []): DataItem[] {
  const want = name.toUpperCase();
  const quals = qualifiers.map((q) => q.toUpperCase());
  return data.items.filter(
    (i) => i.name === want && quals.every((q) => i.path.slice(0, -1).includes(q)),
  );
}
