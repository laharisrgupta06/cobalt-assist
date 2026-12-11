/**
 * DATA DIVISION parser: level-number entries → data item tree (PIC, USAGE, VALUE, OCCURS, REDEFINES, 88-levels).
 * Works on a token stream from tokenize(); entries may come from copybooks (origins point there).
 */
import type { Diagnostic, Origin } from "../types.js";
import { decodePic, normaliseUsage, type PicInfo, type Usage } from "./pic.js";
import type { Token } from "./tokenize.js";

export type DataSection = "file" | "working-storage" | "local-storage" | "linkage";

export interface Literal {
  kind: "numeric" | "string" | "figurative";
  /** Literal text as written (strings without quotes; figuratives upper-cased). */
  text: string;
}

export interface ConditionName {
  name: string;
  values: { from: Literal; thru?: Literal }[];
  origin: Origin;
}

export interface OccursInfo {
  max: number;
  min?: number;
  dependingOn?: string;
  indexedBy: string[];
}

export interface DataItem {
  /** `<scope>::<QUALIFIED.PATH>` — unique within the program or copybook. */
  id: string;
  name: string;
  level: number;
  /** Names from the 01/77 record down to this item, e.g. ["TAX-SLAB-TABLE","TAX-SLAB","SLAB-LOWER"]. */
  path: string[];
  section: DataSection;
  /** FD/SD name for records in the FILE SECTION. */
  fd?: string;
  picString?: string;
  pic?: PicInfo;
  usage: Usage;
  value?: Literal;
  occurs?: OccursInfo;
  /** Name of the redefined item (resolved later in layout). */
  redefines?: string;
  parentId?: string;
  childIds: string[];
  conditions: ConditionName[];
  origin: Origin;
  copyChain: string[];
  /** Set by computeLayout(): byte offset within its 01/77 record and size of one occurrence. */
  offset?: number;
  size?: number;
}

export interface FdEntry {
  name: string;
  kind: "FD" | "SD";
  recordIds: string[];
  origin: Origin;
}

export interface DataDivision {
  items: DataItem[];
  /** Ids of 01/77 level items in declaration order. */
  recordIds: string[];
  fds: FdEntry[];
  /** Index names declared with INDEXED BY, mapped to the table item id. */
  indexNames: Record<string, string>;
  diagnostics: Diagnostic[];
}

const CLAUSE_WORDS = new Set([
  "PIC",
  "PICTURE",
  "USAGE",
  "VALUE",
  "VALUES",
  "OCCURS",
  "REDEFINES",
  "SIGN",
  "JUST",
  "JUSTIFIED",
  "BLANK",
  "SYNC",
  "SYNCHRONIZED",
  "INDEXED",
  "EXTERNAL",
  "GLOBAL",
  "RENAMES",
  "IS",
  "ARE",
]);

const FIGURATIVE = new Set([
  "ZERO",
  "ZEROS",
  "ZEROES",
  "SPACE",
  "SPACES",
  "HIGH-VALUE",
  "HIGH-VALUES",
  "LOW-VALUE",
  "LOW-VALUES",
  "QUOTE",
  "QUOTES",
  "NULL",
  "NULLS",
]);

function isLevel(t: Token | undefined): number | undefined {
  if (!t || t.kind !== "word" || !/^\d{1,2}$/.test(t.text)) return undefined;
  const n = Number(t.text);
  return (n >= 1 && n <= 49) || n === 66 || n === 77 || n === 88 ? n : undefined;
}

function literalAt(t: Token | undefined): Literal | undefined {
  if (!t) return undefined;
  if (t.kind === "string") return { kind: "string", text: t.text };
  if (t.kind !== "word") return undefined;
  if (FIGURATIVE.has(t.upper)) return { kind: "figurative", text: t.upper };
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t.text)) return { kind: "numeric", text: t.text };
  return undefined;
}

interface ParsedEntry {
  level: number;
  name: string;
  picString?: string;
  usage?: Usage;
  values: { from: Literal; thru?: Literal }[];
  occurs?: OccursInfo;
  redefines?: string;
}

/** Parse the tokens of one level-number entry (period excluded). */
export function parseEntry(tokens: Token[]): ParsedEntry | undefined {
  const level = isLevel(tokens[0]);
  if (level === undefined) return undefined;
  let i = 1;
  let name = "FILLER";
  const second = tokens[1];
  if (
    second &&
    second.kind === "word" &&
    !CLAUSE_WORDS.has(second.upper) &&
    !normaliseUsage(second.upper)
  ) {
    name = second.upper;
    i = 2;
  }
  const e: ParsedEntry = { level, name, values: [] };
  while (i < tokens.length) {
    const t = tokens[i] as Token;
    const up = t.upper;
    if (up === "REDEFINES") {
      e.redefines = tokens[i + 1]?.upper;
      i += 2;
    } else if (up === "PIC" || up === "PICTURE") {
      i++;
      if (tokens[i]?.upper === "IS") i++;
      e.picString = tokens[i]?.text;
      i++;
    } else if (up === "USAGE") {
      i++;
      if (tokens[i]?.upper === "IS") i++;
      e.usage = normaliseUsage(tokens[i]?.upper ?? "") ?? "DISPLAY";
      i++;
    } else if (normaliseUsage(up)) {
      e.usage = normaliseUsage(up);
      i++;
    } else if (up === "VALUE" || up === "VALUES") {
      i++;
      if (tokens[i]?.upper === "IS" || tokens[i]?.upper === "ARE") i++;
      if (tokens[i]?.upper === "ALL") i++;
      for (;;) {
        const from = literalAt(tokens[i]);
        if (!from) break;
        i++;
        let thru: Literal | undefined;
        if (tokens[i]?.upper === "THRU" || tokens[i]?.upper === "THROUGH") {
          thru = literalAt(tokens[i + 1]);
          i += 2;
        }
        e.values.push(thru ? { from, thru } : { from });
      }
    } else if (up === "OCCURS") {
      const n1 = Number(tokens[i + 1]?.text);
      i += 2;
      const occ: OccursInfo = { max: n1, indexedBy: [] };
      if (tokens[i]?.upper === "TO") {
        occ.min = n1;
        occ.max = Number(tokens[i + 1]?.text);
        i += 2;
      }
      while (i < tokens.length) {
        const w = tokens[i]?.upper ?? "";
        if (w === "TIMES") i++;
        else if (w === "DEPENDING") {
          i++;
          if (tokens[i]?.upper === "ON") i++;
          occ.dependingOn = tokens[i]?.upper;
          i++;
        } else if (w === "ASCENDING" || w === "DESCENDING" || w === "KEY" || w === "IS") i++;
        else if (w === "INDEXED") {
          i++;
          if (tokens[i]?.upper === "BY") i++;
          while (
            i < tokens.length &&
            !CLAUSE_WORDS.has(tokens[i]?.upper ?? "") &&
            !normaliseUsage(tokens[i]?.upper ?? "")
          ) {
            occ.indexedBy.push(tokens[i]?.upper ?? "");
            i++;
          }
        } else if (CLAUSE_WORDS.has(w) || normaliseUsage(w)) break;
        else i++; // key names
      }
      e.occurs = occ;
    } else i++;
  }
  return e;
}

/** Build the data item tree from DATA DIVISION entries. `scope` is the program id or copybook name. */
export function parseDataEntries(
  entries: { tokens: Token[]; section: DataSection; fd?: string }[],
  scope: string,
): DataDivision {
  const items: DataItem[] = [];
  const byId = new Map<string, DataItem>();
  const recordIds: string[] = [];
  const indexNames: Record<string, string> = {};
  const diagnostics: Diagnostic[] = [];
  const fds = new Map<string, FdEntry>();
  let stack: DataItem[] = [];
  let lastItem: DataItem | undefined;
  const fillerCount = new Map<string, number>();

  for (const { tokens, section, fd } of entries) {
    const first = tokens[0] as Token;
    if (first.upper === "FD" || first.upper === "SD") {
      const name = tokens[1]?.upper ?? "";
      fds.set(name, {
        name,
        kind: first.upper as "FD" | "SD",
        recordIds: [],
        origin: first.origin,
      });
      stack = [];
      continue;
    }
    const e = parseEntry(tokens);
    if (!e) continue;
    if (e.level === 66) {
      diagnostics.push({
        severity: "warning",
        message: "level 66 RENAMES is not analysed",
        origin: first.origin,
      });
      continue;
    }
    if (e.level === 88) {
      if (!lastItem) continue;
      lastItem.conditions.push({ name: e.name, values: e.values, origin: first.origin });
      continue;
    }
    if (e.level === 1 || e.level === 77) stack = [];
    while (stack.length > 0 && (stack[stack.length - 1] as DataItem).level >= e.level) stack.pop();
    const parent = stack[stack.length - 1];
    let pathName = e.name;
    if (e.name === "FILLER") {
      const key = parent?.id ?? "<root>";
      const n = (fillerCount.get(key) ?? 0) + 1;
      fillerCount.set(key, n);
      pathName = `FILLER#${n}`;
    }
    const path = parent ? [...parent.path, pathName] : [pathName];
    const id = `${scope}::${path.join(".")}`;
    let pic: PicInfo | undefined;
    if (e.picString) {
      try {
        pic = decodePic(e.picString);
      } catch (err) {
        diagnostics.push({
          severity: "error",
          message: `bad PICTURE '${e.picString}': ${String(err)}`,
          origin: first.origin,
        });
      }
    }
    const item: DataItem = {
      id,
      name: e.name,
      level: e.level,
      path,
      section,
      ...(fd ? { fd } : {}),
      ...(e.picString ? { picString: e.picString } : {}),
      ...(pic ? { pic } : {}),
      usage: e.usage ?? parent?.usage ?? "DISPLAY",
      ...(e.values[0] ? { value: e.values[0].from } : {}),
      ...(e.occurs ? { occurs: e.occurs } : {}),
      ...(e.redefines ? { redefines: e.redefines } : {}),
      ...(parent ? { parentId: parent.id } : {}),
      childIds: [],
      conditions: [],
      origin: first.origin,
      copyChain: first.copyChain,
    };
    if (byId.has(id)) {
      diagnostics.push({
        severity: "warning",
        message: `duplicate data name ${path.join(".")}`,
        origin: first.origin,
      });
      continue;
    }
    items.push(item);
    byId.set(id, item);
    if (parent) parent.childIds.push(id);
    else {
      recordIds.push(id);
      if (fd) fds.get(fd)?.recordIds.push(id);
    }
    for (const ix of e.occurs?.indexedBy ?? []) indexNames[ix] = id;
    stack.push(item);
    lastItem = item;
  }
  return { items, recordIds, fds: [...fds.values()], indexNames, diagnostics };
}
