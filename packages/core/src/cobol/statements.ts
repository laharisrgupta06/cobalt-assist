/**
 * Per-verb analysis of one COBOL statement: reads, writes, data flow, PERFORM/CALL/GO TO targets, conditions.
 */
import type { Origin } from "../types.js";
import type { SymbolTable, SymRef } from "./symbols.js";
import type { Token } from "./tokenize.js";

export interface PlacedRef {
  ref: SymRef;
  pos: number;
  /** Inside a subscript, e.g. SLAB-IX in SLAB-LOWER (SLAB-IX). Grouping parentheses do not count. */
  inParens: boolean;
  /** True when this ref is immediately followed by a subscript "(". */
  subscripted: boolean;
}

export interface Stmt {
  closes?: string[];
  verb: string;
  text: string;
  tokens: Token[];
  refs: PlacedRef[];
  reads: SymRef[];
  writes: SymRef[];
  /** (source item id, target item id) pairs. */
  flows: [string, string][];
  literals: string[];
  perform?: { target?: string; thru?: string; varying?: string; until?: Token[]; inline: boolean };
  call?: { target: string; dynamic: boolean; using: SymRef[] };
  goTo?: string[];
  /** Condition tokens for IF / WHEN / EVALUATE / PERFORM UNTIL. */
  condition?: Token[];
  files?: { name: string; mode: "input" | "output" | "extend" | "i-o" }[];
  origin: Origin;
}

const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)$/;

export function isNumericLiteral(t: Token | undefined): boolean {
  return t !== undefined && t.kind === "word" && NUMERIC.test(t.text);
}

/** Find resolvable symbol references, handling OF/IN qualification and subscript parentheses. */
export function placeRefs(tokens: Token[], symbols: SymbolTable): PlacedRef[] {
  const out: PlacedRef[] = [];
  // Stack of open parentheses: true = subscript (follows a data name), false = expression grouping.
  const stack: boolean[] = [];
  let lastWasName = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as Token;
    if (t.text === "(") {
      stack.push(lastWasName);
      lastWasName = false;
      continue;
    }
    if (t.text === ")") {
      stack.pop();
      lastWasName = false;
      continue;
    }
    const depth = stack.filter(Boolean).length;
    lastWasName = false;
    if (t.kind !== "word" || isNumericLiteral(t)) continue;
    if (i > 0 && ["OF", "IN"].includes(tokens[i - 1]?.upper ?? "") && out.length > 0) continue; // a qualifier
    const quals: string[] = [];
    let j = i + 1;
    while (["OF", "IN"].includes(tokens[j]?.upper ?? "") && tokens[j + 1]) {
      quals.push((tokens[j + 1] as Token).upper);
      j += 2;
    }
    const ref = symbols.resolve(t.upper, quals, t.origin);
    if (ref) {
      out.push({ ref, pos: i, inParens: depth > 0, subscripted: tokens[j]?.text === "(" });
      lastWasName = j === i + 1;
    }
  }
  return out;
}

const idx = (tokens: Token[], words: string[], from = 0): number => {
  let depth = 0;
  for (let i = from; i < tokens.length; i++) {
    const t = tokens[i] as Token;
    if (t.text === "(") depth++;
    else if (t.text === ")") depth--;
    else if (depth === 0 && words.includes(t.upper)) return i;
  }
  return -1;
};

function finish(s: Stmt, readRefs: PlacedRef[], writeRefs: PlacedRef[], flow = true): Stmt {
  s.reads = [...readRefs, ...s.refs.filter((r) => r.inParens && !readRefs.includes(r))].map(
    (r) => r.ref,
  );
  s.writes = writeRefs.map((r) => r.ref);
  if (flow) {
    const sources = readRefs.filter(
      (r) => !r.inParens && r.ref.kind !== "file" && r.ref.kind !== "condition",
    );
    for (const src of sources)
      for (const dst of s.writes)
        if (src.ref.itemId !== dst.itemId) s.flows.push([src.ref.itemId, dst.itemId]);
  }
  return s;
}

/** Analyse a statement starting with its verb token. `paragraphs` are the known procedure names. */
export function analyseStatement(
  tokens: Token[],
  symbols: SymbolTable,
  paragraphs: Set<string>,
): Stmt {
  const verb = (tokens[0] as Token).upper;
  const refs = placeRefs(tokens, symbols);
  const s: Stmt = {
    verb,
    text: tokens.map((t) => (t.kind === "string" ? `"${t.text}"` : t.text)).join(" "),
    tokens,
    refs,
    reads: [],
    writes: [],
    flows: [],
    literals: tokens.filter(isNumericLiteral).map((t) => t.text),
    origin: (tokens[0] as Token).origin,
  };
  const top = refs.filter((r) => !r.inParens);
  const before = (k: number) => top.filter((r) => r.pos < k);
  const after = (k: number) => top.filter((r) => r.pos > k);
  switch (verb) {
    case "MOVE": {
      const k = idx(tokens, ["TO"]);
      return k < 0 ? finish(s, top, []) : finish(s, before(k), after(k));
    }
    case "COMPUTE": {
      const k = idx(tokens, ["=", "EQUAL"]);
      return k < 0 ? finish(s, top, []) : finish(s, after(k), before(k));
    }
    case "ADD":
    case "SUBTRACT":
    case "MULTIPLY":
    case "DIVIDE": {
      const g = idx(tokens, ["GIVING"]);
      const r = idx(tokens, ["REMAINDER"]);
      const k = idx(
        tokens,
        verb === "ADD"
          ? ["TO"]
          : verb === "SUBTRACT"
            ? ["FROM"]
            : verb === "MULTIPLY"
              ? ["BY"]
              : ["INTO", "BY"],
      );
      const end = r >= 0 ? r : tokens.length;
      const rem = r >= 0 ? after(r) : [];
      if (g >= 0) return finish(s, before(g), [...after(g).filter((x) => x.pos < end), ...rem]);
      const targets = k >= 0 ? after(k).filter((x) => x.pos < end) : [];
      const readsAll = top.filter((x) => x.pos < end);
      return finish(s, readsAll, [...targets, ...rem]);
    }
    case "IF":
    case "WHEN":
    case "EVALUATE":
      s.condition = tokens.slice(1);
      return finish(s, top, [], false);
    case "PERFORM": {
      const next = tokens[1];
      const outOfLine = next !== undefined && paragraphs.has(next.upper);
      const thruAt = idx(tokens, ["THRU", "THROUGH"]);
      const varyingAt = idx(tokens, ["VARYING"]);
      const untilAt = idx(tokens, ["UNTIL"]);
      s.perform = {
        inline: !outOfLine,
        ...(outOfLine ? { target: next.upper } : {}),
        ...(thruAt >= 0 && tokens[thruAt + 1] ? { thru: (tokens[thruAt + 1] as Token).upper } : {}),
        ...(varyingAt >= 0 && tokens[varyingAt + 1]
          ? { varying: (tokens[varyingAt + 1] as Token).upper }
          : {}),
        ...(untilAt >= 0 ? { until: tokens.slice(untilAt + 1) } : {}),
      };
      if (untilAt >= 0) s.condition = tokens.slice(untilAt + 1);
      const varRef = varyingAt >= 0 ? top.find((x) => x.pos === varyingAt + 1) : undefined;
      return finish(
        s,
        top.filter((x) => x !== varRef),
        varRef ? [varRef] : [],
        false,
      );
    }
    case "CALL": {
      const target = tokens[1];
      const u = idx(tokens, ["USING"]);
      const using = u >= 0 ? after(u) : [];
      const byRef = using.filter(
        (x) =>
          !["CONTENT", "VALUE"].includes(tokens[x.pos - 1]?.upper ?? "") &&
          !["CONTENT", "VALUE"].includes(tokens[x.pos - 2]?.upper ?? ""),
      );
      s.call = {
        target: target?.kind === "string" ? target.text.toUpperCase() : (target?.upper ?? ""),
        dynamic: target?.kind !== "string",
        using: using.map((x) => x.ref),
      };
      return finish(s, top, byRef, false);
    }
    case "READ": {
      const k = idx(tokens, ["INTO"]);
      const file = top.find((x) => x.ref.kind === "file");
      s.files = file ? [{ name: file.ref.name, mode: "input" }] : [];
      return finish(s, file ? [file] : [], k >= 0 ? after(k).slice(0, 1) : []);
    }
    case "WRITE":
    case "REWRITE": {
      const k = idx(tokens, ["FROM"]);
      const rec = top[0] && top[0].pos === 1 ? [top[0]] : [];
      return finish(s, k >= 0 ? after(k).slice(0, 1) : [], rec);
    }
    case "OPEN": {
      let mode: "input" | "output" | "extend" | "i-o" = "input";
      s.files = [];
      for (const t of tokens.slice(1)) {
        if (["INPUT", "OUTPUT", "EXTEND", "I-O"].includes(t.upper))
          mode = t.upper.toLowerCase() as typeof mode;
        else if (symbols.resolve(t.upper, [], t.origin)?.kind === "file")
          s.files.push({ name: t.upper, mode });
      }
      return finish(s, [], [], false);
    }
    case "SET": {
      const k = idx(tokens, ["TO", "UP", "DOWN"]);
      return k < 0 ? finish(s, top, []) : finish(s, after(k), before(k), false);
    }
    case "INITIALIZE":
    case "ACCEPT":
      return finish(s, [], top.slice(0, verb === "ACCEPT" ? 1 : undefined));
    case "STRING":
    case "UNSTRING": {
      const k = idx(tokens, ["INTO"]);
      const p = idx(tokens, ["POINTER", "TALLYING"]);
      const targets = k >= 0 ? after(k).filter((x) => p < 0 || x.pos < p) : [];
      return finish(s, k >= 0 ? before(k) : top, verb === "STRING" ? targets.slice(0, 1) : targets);
    }
    case "GO":
      s.goTo = tokens
        .slice(1)
        .filter((t) => paragraphs.has(t.upper))
        .map((t) => t.upper);
      return finish(s, top, [], false);
    default:
      return finish(s, top, [], false);
  }
}
