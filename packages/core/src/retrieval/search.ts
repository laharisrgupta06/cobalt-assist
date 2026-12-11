/**
 * Lexical search (MiniSearch) over paragraphs, data items and programs, with COBOL-aware tokenisation
 * (WS-TDS-MON → ws, tds, mon) and a small domain synonym map for queries.
 */
import MiniSearch from "minisearch";
import { describePic } from "../cobol/pic.js";
import type { Origin } from "../types.js";
import { nodeId } from "../graph/types.js";
import type { RepoAnalysis } from "../repo.js";
import { commentsIn } from "./source.js";

export interface SearchHit {
  id: string;
  kind: "paragraph" | "data" | "program";
  label: string;
  program: string;
  origin: Origin;
  score: number;
}

interface Doc {
  id: string;
  kind: SearchHit["kind"];
  label: string;
  program: string;
  file: string;
  line: number;
  name: string;
  text: string;
  comments: string;
}

const STOP = new Set([
  "how",
  "is",
  "the",
  "a",
  "an",
  "of",
  "to",
  "what",
  "does",
  "do",
  "where",
  "which",
  "in",
  "for",
  "and",
  "it",
  "this",
  "that",
  "are",
  "be",
  "by",
  "with",
  "on",
  "from",
  "show",
  "me",
  "explain",
]);

const SYNONYMS: Record<string, string[]> = {
  monthly: ["mon"],
  month: ["mon"],
  annual: ["ann"],
  annually: ["ann"],
  yearly: ["ann"],
  year: ["ann"],
  salary: ["gross", "basic", "pay"],
  wage: ["gross", "pay"],
  income: ["taxable", "gross"],
  tax: ["tax", "slab", "cess", "rebate", "tds"],
  tds: ["tds", "tax"],
  deduction: ["deduction", "std"],
  employee: ["emp"],
  employees: ["emp"],
  department: ["dept"],
  departments: ["dept"],
  report: ["rpt", "report"],
  computed: ["compute", "calc"],
  calculated: ["compute", "calc"],
  calculation: ["compute", "calc"],
  calculate: ["compute", "calc"],
  form: ["f16"],
  form16: ["f16", "form16"],
  payslip: ["pay", "payslip"],
  rate: ["rate"],
  rates: ["rate"],
  slabs: ["slab"],
};

export const tokenizeCobol = (text: string): string[] =>
  text.split(/[^A-Za-z0-9]+/).filter((t) => t.length > 0);

export class RepoSearch {
  private readonly index: MiniSearch<Doc>;

  constructor(a: RepoAnalysis) {
    this.index = new MiniSearch<Doc>({
      fields: ["name", "text", "comments"],
      storeFields: ["kind", "label", "program", "file", "line"],
      tokenize: tokenizeCobol,
      processTerm: (t) => t.toLowerCase(),
    });
    const docs: Doc[] = [];
    for (const { model, proc } of a.programs) {
      const content = a.files[model.file] ?? "";
      docs.push({
        id: nodeId.program(model.programId),
        kind: "program",
        label: model.programId,
        program: model.programId,
        file: model.file,
        line: 1,
        name: model.programId,
        text: "",
        comments: commentsIn(content, 1, 12),
      });
      for (const p of proc.paragraphs) {
        docs.push({
          id: nodeId.paragraph(p.id),
          kind: "paragraph",
          label: p.name,
          program: model.programId,
          file: p.origin.file,
          line: p.origin.line,
          name: p.name,
          text: p.stmts.map((s) => s.text).join(" "),
          comments: commentsIn(a.files[p.origin.file] ?? "", p.origin.line, p.endLine),
        });
      }
      for (const i of model.data.items) {
        if (i.name === "FILLER") continue;
        // Copybook header comments describe the record, not every field in it.
        const header =
          i.copyChain.length > 0 && i.level === 1
            ? commentsIn(a.files[i.origin.file] ?? "", 1, 6)
            : "";
        docs.push({
          id: nodeId.data(i.id),
          kind: "data",
          label: i.name,
          program: model.programId,
          file: i.origin.file,
          line: i.origin.line,
          name: i.name,
          text: `${i.path.join(" ")} ${i.pic ? describePic(i.pic, i.usage) : "group"} ${i.conditions.map((c) => c.name).join(" ")}`,
          comments: header,
        });
      }
    }
    this.index.addAll(docs);
  }

  search(query: string, limit = 10, kinds?: SearchHit["kind"][]): SearchHit[] {
    const terms = tokenizeCobol(query.toLowerCase()).filter((t) => !STOP.has(t));
    const original = new Set(terms);
    const expanded = [...new Set(terms.flatMap((t) => [t, ...(SYNONYMS[t] ?? [])]))];
    if (expanded.length === 0) return [];
    const results = this.index.search(expanded.join(" "), {
      boost: { name: 3, comments: 1, text: 1 },
      boostDocument: (_id, _term, stored) => (stored?.kind === "paragraph" ? 1.5 : 1),
      // Synonyms widen recall but must not outrank the words the user actually typed.
      boostTerm: (term) => (original.has(term) ? 1 : 0.35),
      prefix: (term) => term.length >= 4,
      fuzzy: (term) => (term.length >= 6 ? 0.2 : false),
      combineWith: "OR",
      ...(kinds ? { filter: (r) => kinds.includes(r.kind as SearchHit["kind"]) } : {}),
    });
    // The same copybook field appears once per including program: keep the best-scoring copy.
    const seen = new Set<string>();
    const unique = results.filter((r) => {
      const key = r.kind === "data" ? `${r.file as string}:${r.line as number}` : r.id;
      return seen.has(key) ? false : (seen.add(key), true);
    });
    return unique.slice(0, limit).map((r) => ({
      id: r.id as string,
      kind: r.kind as SearchHit["kind"],
      label: r.label as string,
      program: r.program as string,
      origin: { file: r.file as string, line: r.line as number },
      score: Math.round(r.score * 100) / 100,
    }));
  }
}
