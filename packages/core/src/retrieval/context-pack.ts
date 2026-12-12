/**
 * Context packs: a small, ranked, budgeted set of exact source excerpts for one AI task.
 * Retrieval is deterministic (graph + lexical search); the model only sees what is listed here.
 */
import type { DataItem } from "../cobol/parse-data.js";
import type { Paragraph } from "../cobol/parse-procedure.js";
import type { ProgramAnalysis } from "../graph/build.js";
import { nodeId } from "../graph/types.js";
import type { Hazard } from "../impact/hazards.js";
import type { ImpactReport } from "../impact/impact.js";
import type { RepoAnalysis } from "../repo.js";
import type { RepoSearch } from "./search.js";
import { recordRange, renderLines } from "./source.js";
import { estimateTokens } from "./tokens.js";

export interface ContextItem {
  /** Citation reference, e.g. `src/TAXCALC.cbl:41-56`. */
  ref: string;
  label: string;
  kind: "paragraph" | "record" | "table" | "hazard";
  text: string;
  tokens: number;
  priority: number;
}

export interface ContextPack {
  task: string;
  budget: number;
  items: ContextItem[];
  totalTokens: number;
  dropped: { ref: string; label: string; tokens: number }[];
}

export interface ContextRequest {
  task: string;
  budget: number;
  /** Graph node ids to centre on (paragraphs, data items, programs, copybooks). */
  seeds?: string[];
  /** Natural-language question; top search hits become seeds. */
  query?: string;
  impact?: ImpactReport;
}

interface Found {
  pa: ProgramAnalysis;
  para?: Paragraph;
  item?: DataItem;
}

function locate(a: RepoAnalysis, id: string): Found | undefined {
  for (const pa of a.programs) {
    const para = pa.proc.paragraphs.find((p) => nodeId.paragraph(p.id) === id);
    if (para) return { pa, para };
    const item = pa.model.data.items.find((i) => nodeId.data(i.id) === id);
    if (item) return { pa, item };
  }
  return undefined;
}

export function buildContextPack(
  a: RepoAnalysis,
  search: RepoSearch,
  req: ContextRequest,
): ContextPack {
  const candidates = new Map<string, ContextItem>();
  const add = (c: Omit<ContextItem, "tokens">): void => {
    const prev = candidates.get(c.ref);
    if (prev && prev.priority >= c.priority) return;
    candidates.set(c.ref, { ...c, tokens: estimateTokens(c.text) });
  };
  const addParagraph = (pa: ProgramAnalysis, p: Paragraph, priority: number): void => {
    const content = a.files[p.origin.file] ?? "";
    add({
      ref: `${p.origin.file}:${p.origin.line}-${p.endLine}`,
      label: `${pa.model.programId} paragraph ${p.name}`,
      kind: "paragraph",
      text: renderLines(content, p.origin.line, p.endLine),
      priority,
    });
  };
  const addRecord = (pa: ProgramAnalysis, item: DataItem, priority: number): void => {
    const r = recordRange(pa.model, item);
    const where =
      r.file === pa.model.file ? pa.model.programId : `copybook ${item.copyChain.at(-1) ?? r.file}`;
    add({
      ref: `${r.file}:${r.start}-${r.end}`,
      label: `${where} record ${r.record.name}`,
      kind: "record",
      text: renderLines(a.files[r.file] ?? "", r.start, r.end),
      priority,
    });
    for (const t of pa.model.constantTables.filter(
      (t) => t.recordId === r.record.id || t.valuesRecordId === r.record.id,
    )) {
      const rows = t.rows
        .map(
          (row, k) =>
            `  ${t.name}(${k + 1}): ${t.columns.map((c) => `${c}=${row[c] ?? "?"}`).join(" ")}`,
        )
        .join("\n");
      add({
        ref: `${t.origin.file}:${t.origin.line}-${t.origin.line}`,
        label: `decoded table ${t.name} (from VALUE clauses)`,
        kind: "table",
        text: rows,
        priority: priority + 3,
      });
    }
  };
  const addHazard = (h: Hazard, priority: number): void => {
    add({
      ref: `${h.origin.file}:${h.origin.line}-${h.origin.line}`,
      label: `hazard ${h.kind}`,
      kind: "hazard",
      text: `[${h.severity}] ${h.message}`,
      priority,
    });
  };

  const seeds = [...(req.seeds ?? [])];
  if (req.query)
    for (const h of search.search(req.query, 5, ["paragraph", "data"])) seeds.push(h.id);
  seeds.forEach((id, rank) => {
    if (id.startsWith("copybook:")) {
      const cb = a.copybooks.find((c) => `copybook:${c.name}` === id);
      const content = cb ? a.files[cb.file] : undefined;
      if (cb && content !== undefined) {
        const n = content
          .split("\n")
          .filter((_l, k, all) => k < all.length - 1 || _l.length > 0).length;
        add({
          ref: `${cb.file}:1-${n}`,
          label: `copybook ${cb.name}`,
          kind: "record",
          text: renderLines(content, 1, n),
          priority: 100 - rank,
        });
        for (const t of cb.constantTables) {
          const rows = t.rows
            .map(
              (row, k) =>
                `  ${t.name}(${k + 1}): ${t.columns.map((c) => `${c}=${row[c] ?? "?"}`).join(" ")}`,
            )
            .join("\n");
          add({
            ref: `${t.origin.file}:${t.origin.line}-${t.origin.line}`,
            label: `decoded table ${t.name} (from VALUE clauses)`,
            kind: "table",
            text: rows,
            priority: 99 - rank,
          });
        }
      }
      return;
    }
    const f = locate(a, id);
    if (!f) return;
    const base = 100 - rank;
    if (f.para) {
      addParagraph(f.pa, f.para, base);
      const refs = f.para.stmts
        .flatMap((s) => [...s.reads, ...s.writes])
        .filter((r) => r.kind === "data" || r.kind === "condition");
      for (const r of refs) {
        const item = f.pa.proc.symbols.item(r.itemId);
        if (item) addRecord(f.pa, item, 70);
      }
      for (const s of f.para.stmts) {
        const target = s.perform?.target;
        const p = target ? f.pa.proc.paragraphs.find((x) => x.name === target) : undefined;
        if (p) addParagraph(f.pa, p, 60);
        if (s.call) {
          const callee = a.programs.find((x) => x.model.programId === s.call?.target);
          const entry = callee?.proc.paragraphs[0];
          if (callee && entry) addParagraph(callee, entry, 55);
        }
      }
      for (const caller of f.pa.proc.paragraphs.filter((p) =>
        p.stmts.some((s) => s.perform?.target === f.para?.name),
      ))
        addParagraph(f.pa, caller, 50);
    }
    if (f.item) addRecord(f.pa, f.item, base - 5);
  });
  const relevant = new Set(seeds);
  for (const h of a.hazards) if (h.related.some((r) => relevant.has(r))) addHazard(h, 90);
  if (req.impact) {
    for (const h of req.impact.hazards) {
      addHazard(h, h.severity === "high" ? 101 : 30); // high hazards lead the prompt
      const f = locate(a, h.related.find((r) => r.startsWith("para:")) ?? "");
      if (f?.para && h.severity === "high") addParagraph(f.pa, f.para, 85);
    }
    req.impact.affected.paragraph.forEach((e, k) => {
      const f = locate(a, e.id);
      if (f?.para) addParagraph(f.pa, f.para, Math.max(10, 45 - k));
    });
  }
  const ranked = [...candidates.values()].sort(
    (x, y) => y.priority - x.priority || x.ref.localeCompare(y.ref),
  );
  const items: ContextItem[] = [];
  const dropped: ContextPack["dropped"] = [];
  let total = 0;
  for (const c of ranked) {
    if (total + c.tokens <= req.budget) {
      items.push(c);
      total += c.tokens;
    } else dropped.push({ ref: c.ref, label: c.label, tokens: c.tokens });
  }
  return { task: req.task, budget: req.budget, items, totalTokens: total, dropped };
}

/** Render a pack as plain text for a prompt. */
export function renderContextPack(pack: ContextPack): string {
  return pack.items.map((i) => `--- [${i.ref}] ${i.label}\n${i.text}`).join("\n\n");
}
