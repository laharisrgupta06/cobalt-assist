/**
 * Deterministic hazard detection:
 *  - HARDCODED_TABLE_BOUND: a table index/subscript compared with a literal close to the table's OCCURS size.
 *  - TRUNCATION_RISK: a numeric/alphanumeric target that can hold fewer digits/characters than its source.
 */
import type { Origin } from "../types.js";
import type { DataItem } from "../cobol/parse-data.js";
import type { Paragraph } from "../cobol/parse-procedure.js";
import { isNumericLiteral, type Stmt } from "../cobol/statements.js";
import type { Token } from "../cobol/tokenize.js";
import type { ProgramAnalysis } from "../graph/build.js";
import { nodeId } from "../graph/types.js";

export type HazardKind = "HARDCODED_TABLE_BOUND" | "TRUNCATION_RISK";

export interface Hazard {
  kind: HazardKind;
  severity: "high" | "medium" | "low";
  program: string;
  paragraph: string;
  origin: Origin;
  message: string;
  /** Graph node ids this hazard concerns (table, fields, paragraph). */
  related: string[];
}

const REL =
  /^(NOT )?(>=|<=|>|<|=|GREATER( THAN)?( OR EQUAL( TO)?)?|LESS( THAN)?( OR EQUAL( TO)?)?|EQUAL( TO)?)$/;

function relationalAt(tokens: Token[], i: number): { op: string; next: number } | undefined {
  for (let len = 5; len >= 1; len--) {
    const words = tokens
      .slice(i, i + len)
      .map((t) => t.upper)
      .join(" ");
    if (REL.test(words)) return { op: words, next: i + len };
  }
  return undefined;
}

function occursAncestor(
  item: DataItem | undefined,
  items: Map<string, DataItem>,
): DataItem | undefined {
  let cur = item;
  while (cur && !cur.occurs) cur = cur.parentId ? items.get(cur.parentId) : undefined;
  return cur;
}

function tableBoundHazards(
  pa: ProgramAnalysis,
  para: Paragraph,
  s: Stmt,
  subscriptOf: Map<string, string>,
): Hazard[] {
  if (!s.condition) return [];
  const items = pa.proc.symbols.items;
  const out: Hazard[] = [];
  const start = s.tokens.indexOf(s.condition[0] as Token);
  for (const r of s.refs.filter((x) => x.pos >= start)) {
    const tableId = r.ref.tableId ?? subscriptOf.get(r.ref.itemId);
    const table = occursAncestor(tableId ? items.get(tableId) : undefined, items);
    if (!table?.occurs) continue;
    const rel = relationalAt(s.tokens, r.pos + 1);
    const lit = rel ? s.tokens[rel.next] : undefined;
    if (!rel || !isNumericLiteral(lit)) continue;
    const n = Number(lit?.text);
    const max = table.occurs.max;
    if (Math.abs(n - max) > 1) continue;
    const countItems = [...items.values()].filter(
      (i) =>
        i.value?.kind === "numeric" &&
        Number(i.value.text) === max &&
        i.copyChain.at(-1) === table.copyChain.at(-1) &&
        i.id !== table.id &&
        !i.parentId,
    );
    const suggestion = countItems[0] ? ` Use ${countItems[0].name} instead.` : "";
    const where = `${table.origin.file}:${table.origin.line}`;
    out.push({
      kind: "HARDCODED_TABLE_BOUND",
      severity: "high",
      program: pa.model.programId,
      paragraph: para.name,
      origin: r.ref.origin,
      message:
        `${r.ref.name} is compared with the literal ${lit?.text}, but table ${table.name} is declared with OCCURS ${max} (${where}). ` +
        `If the table grows, entries beyond ${n} are silently ignored.${suggestion}`,
      related: [
        nodeId.data(table.id),
        nodeId.paragraph(para.id),
        ...countItems.slice(0, 1).map((c) => nodeId.data(c.id)),
      ],
    });
  }
  return out;
}

/** Upper bound of integer digits an arithmetic expression can produce (undefined when unknown). */
export function expressionDigits(
  tokens: Token[],
  items: Map<string, DataItem>,
  resolve: (t: Token) => string | undefined,
): number | undefined {
  let i = 0;
  const atom = (): number | undefined => {
    const t = tokens[i];
    if (!t) return undefined;
    if (t.text === "(") {
      i++;
      const v = expr();
      if (tokens[i]?.text === ")") i++;
      return v;
    }
    i++;
    if (t.text === "-" || t.text === "+") return atom();
    if (isNumericLiteral(t))
      return (t.text.replace(/^[+-]/, "").split(".")[0] ?? "").replace(/^0+/, "").length;
    const id = resolve(t);
    let depth = 0;
    if (tokens[i]?.text === "(") {
      do {
        if (tokens[i]?.text === "(") depth++;
        if (tokens[i]?.text === ")") depth--;
        i++;
      } while (depth > 0 && i < tokens.length);
    }
    const pic = id ? items.get(id)?.pic : undefined;
    return pic && (pic.category === "numeric" || pic.category === "numeric-edited")
      ? pic.intDigits
      : undefined;
  };
  const decOf = (t: Token | undefined): number => {
    const id = t ? resolve(t) : undefined;
    return (id ? items.get(id)?.pic?.decDigits : undefined) ?? 0;
  };
  const term = (): number | undefined => {
    let v = atom();
    while (tokens[i]?.text === "*" || tokens[i]?.text === "/") {
      const op = tokens[i]?.text;
      const rhsTok = tokens[i + 1];
      i++;
      const r = atom();
      if (v === undefined || r === undefined) return undefined;
      v = op === "*" ? v + r : r > 0 ? Math.max(1, v - (r - 1)) : v + decOf(rhsTok);
    }
    return v;
  };
  const expr = (): number | undefined => {
    let v = term();
    while (tokens[i]?.text === "+" || tokens[i]?.text === "-") {
      i++;
      const r = term();
      if (v === undefined || r === undefined) return undefined;
      v = Math.max(v, r);
    }
    return v;
  };
  return expr();
}

function truncationHazards(pa: ProgramAnalysis, para: Paragraph, s: Stmt): Hazard[] {
  const items = pa.proc.symbols.items;
  const out: Hazard[] = [];
  const push = (
    target: DataItem,
    severity: Hazard["severity"],
    msg: string,
    sources: string[],
  ): void => {
    out.push({
      kind: "TRUNCATION_RISK",
      severity,
      program: pa.model.programId,
      paragraph: para.name,
      origin: s.origin,
      message: msg,
      related: [nodeId.data(target.id), ...sources.map(nodeId.data), nodeId.paragraph(para.id)],
    });
  };
  const numeric = (i: DataItem | undefined) =>
    i?.pic && (i.pic.category === "numeric" || i.pic.category === "numeric-edited");
  if (s.verb === "MOVE") {
    const src = s.refs.find(
      (r) => !r.inParens && r.pos < s.tokens.findIndex((t) => t.upper === "TO"),
    );
    const srcItem = src ? items.get(src.ref.itemId) : undefined;
    for (const w of s.writes) {
      const dst = items.get(w.itemId);
      if (!dst?.pic || !srcItem?.pic || srcItem.childIds.length > 0) continue;
      if (numeric(dst) && numeric(srcItem) && dst.pic.intDigits < srcItem.pic.intDigits) {
        push(
          dst,
          "medium",
          `MOVE ${srcItem.name} (${srcItem.pic.intDigits} integer digits) to ${dst.name} (${dst.pic.intDigits}) drops high-order digits for large values.`,
          [srcItem.id],
        );
      } else if (!numeric(dst) && !numeric(srcItem) && (dst.size ?? 0) < (srcItem.size ?? 0)) {
        push(
          dst,
          "medium",
          `MOVE ${srcItem.name} (${srcItem.size} chars) to ${dst.name} (${dst.size}) truncates text.`,
          [srcItem.id],
        );
      }
    }
  }
  if (s.verb === "COMPUTE") {
    const eq = s.tokens.findIndex((t) => t.text === "=" || t.upper === "EQUAL");
    if (eq < 0) return out;
    const resolve = (t: Token) => s.refs.find((r) => s.tokens[r.pos] === t)?.ref.itemId;
    const bound = expressionDigits(s.tokens.slice(eq + 1), items, resolve);
    for (const w of s.writes) {
      const dst = items.get(w.itemId);
      if (bound === undefined || !dst?.pic || !numeric(dst) || dst.pic.intDigits >= bound) continue;
      push(
        dst,
        "low",
        `COMPUTE ${dst.name} holds ${dst.pic.intDigits} integer digits but the expression can produce up to ${bound}; overflow is silently truncated without ON SIZE ERROR.`,
        s.reads.map((r) => r.itemId),
      );
    }
  }
  return out;
}

export function detectHazards(programs: ProgramAnalysis[]): Hazard[] {
  const out: Hazard[] = [];
  for (const pa of programs) {
    // Which data items are used as subscripts of which table.
    const subscriptOf = new Map<string, string>();
    for (const para of pa.proc.paragraphs) {
      for (const s of para.stmts) {
        s.refs.forEach((r, k) => {
          if (!r.subscripted) return;
          for (const inner of s.refs.slice(k + 1)) {
            if (!inner.inParens) break;
            subscriptOf.set(inner.ref.itemId, r.ref.itemId);
          }
        });
      }
    }
    for (const para of pa.proc.paragraphs) {
      for (const s of para.stmts)
        out.push(...tableBoundHazards(pa, para, s, subscriptOf), ...truncationHazards(pa, para, s));
    }
  }
  const seen = new Set<string>();
  const rank = { high: 0, medium: 1, low: 2 };
  return out
    .filter((h) => {
      const k = `${h.kind}|${h.origin.file}:${h.origin.line}|${h.related[0]}`;
      return seen.has(k) ? false : (seen.add(k), true);
    })
    .sort((a, b) => rank[a.severity] - rank[b.severity]);
}
