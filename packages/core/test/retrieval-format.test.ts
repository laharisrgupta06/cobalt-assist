import { describe, expect, it } from "vitest";
import {
  analyzeImpact,
  buildContextPack,
  checkColumns,
  estimateTokens,
  formatCobol,
  isAreaAConstruct,
  renderContextPack,
  RepoSearch,
} from "../src/index.js";
import { demoAnalysis, demoFile } from "./helpers.js";

const a = demoAnalysis();
const search = new RepoSearch(a);
const top = (q: string, n = 3) => search.search(q, n).map((h) => `${h.program}:${h.label}`);

describe("search", () => {
  it("finds the paragraphs that answer common questions", () => {
    expect(top("How is monthly TDS computed?", 1)).toEqual(["TAXCALC:4000-COMPUTE-CESS-TDS"]);
    expect(top("slab tax", 2)).toEqual([
      "TAXCALC:2100-TAX-ONE-SLAB",
      "TAXCALC:2000-COMPUTE-SLAB-TAX",
    ]);
    expect(top("rebate", 1)).toEqual(["TAXCALC:3000-APPLY-REBATE"]);
    expect(top("department report totals", 1)).toEqual(["PAYRPT:3000-WRITE-REPORT"]);
  });
  it("lists a shared copybook field once", () => {
    const hits = search.search("TAX-REBATE-LIMIT", 10, ["data"]);
    expect(hits.filter((h) => h.label === "TAX-REBATE-LIMIT")).toHaveLength(1);
  });
  it("returns nothing for stop words only", () => {
    expect(search.search("how is the")).toEqual([]);
  });
});

describe("context packs", () => {
  it("assembles cited, line-numbered excerpts within the budget", () => {
    const pack = buildContextPack(a, search, {
      task: "explain",
      query: "How is monthly TDS computed?",
      budget: 3500,
    });
    expect(pack.totalTokens).toBeLessThanOrEqual(3500);
    expect(pack.items[0]?.ref).toBe("src/TAXCALC.cbl:62-65");
    expect(pack.items[0]?.text.split("\n")[1]).toBe(
      "63|     COMPUTE LK-CESS-ANN ROUNDED = LK-TAX-ANN * TAX-CESS-RATE",
    );
    const refs = pack.items.map((i) => i.ref);
    expect(refs).toContain("copybooks/TAXSLAB.cpy:22-22");
    const table = pack.items.find((i) => i.kind === "table");
    expect(table?.text).toContain("TAX-SLAB(7): SLAB-LOWER=2400000.00 SLAB-RATE=0.3000");
    for (const i of pack.items.filter((x) => x.kind !== "table" && x.kind !== "hazard")) {
      const [file, range] = i.ref.split(":");
      const [s, e] = (range ?? "").split("-").map(Number);
      const src = demoFile(file!).split("\n");
      expect(i.text.split("\n")[0]).toBe(`${s}|${(src[s! - 1] ?? "").slice(6, 72).trimEnd()}`);
      expect(i.text.split("\n")).toHaveLength(e! - s! + 1);
    }
  });

  it("drops the lowest-priority items when the budget is small", () => {
    const pack = buildContextPack(a, search, {
      task: "explain",
      query: "How is monthly TDS computed?",
      budget: 300,
    });
    expect(pack.totalTokens).toBeLessThanOrEqual(300);
    expect(pack.dropped.length).toBeGreaterThan(0);
    expect(pack.items[0]?.ref).toBe("src/TAXCALC.cbl:62-65");
  });

  it("puts the high hazard and its paragraph first for a change task", () => {
    const impact = analyzeImpact(a.graph, ["copybook:TAXSLAB"], a.hazards);
    const pack = buildContextPack(a, search, {
      task: "propose",
      seeds: ["copybook:TAXSLAB"],
      impact,
      budget: 3500,
    });
    expect(pack.items[0]?.kind).toBe("hazard");
    expect(pack.items.map((i) => i.ref)).toContain("src/FORM16.cbl:71-86");
    expect(renderContextPack(pack)).toContain(
      "--- [src/FORM16.cbl:71-86] FORM16 paragraph SLAB-CALC",
    );
  });

  it("estimates tokens", () => {
    expect(estimateTokens("abcdefg")).toBe(2);
  });
});

describe("formatCobol", () => {
  it("places bare AI-style code in the right areas and upper-cases outside literals", () => {
    const r = formatCobol([
      "01  ws-x pic x(3) value 'abc'.",
      "05  ws-y pic 9.",
      "main-para.",
      "    move 1 to ws-y",
      "exit.",
    ]);
    expect(r.lines).toEqual([
      "       01  WS-X PIC X(3) VALUE 'abc'.",
      "           05  WS-Y PIC 9.",
      "       MAIN-PARA.",
      "               MOVE 1 TO WS-Y",
      "           EXIT.",
    ]);
  });

  it("wraps long statements and long literals within column 72", () => {
    const r = formatCobol([
      "perform slab-calc varying slab-ix from 1 by 1 until slab-ix > tax-slab-count",
      `display "${"X".repeat(90)}"`,
    ]);
    expect(r.lines.every((l) => l.length <= 72)).toBe(true);
    expect(r.lines.some((l) => l.startsWith("      -"))).toBe(true);
    expect(checkColumns(r.text)).toEqual([]);
  });

  it("keeps existing fixed-format source unchanged", () => {
    const src = demoFile("src/FORM16.cbl");
    expect(formatCobol(src).text).toBe(src);
  });

  it("reports column violations", () => {
    const v = checkColumns(
      ["ABCDEF MOVE 1 TO X.", "       MOVE 1 TO X.", `           ${"Y".repeat(70)}`].join("\n"),
    );
    expect(v.map((x) => [x.line, x.severity])).toEqual([
      [1, "error"],
      [1, "warning"],
      [2, "warning"],
      [3, "error"],
    ]);
    expect(isAreaAConstruct("WORKING-STORAGE SECTION.")).toBe(true);
    expect(isAreaAConstruct("GOBACK.")).toBe(false);
  });
});

describe("demo index snapshot", () => {
  it("is stable", () => {
    const summary = {
      stats: a.graph.stats(),
      programs: a.programs.map((p) => ({
        id: p.model.programId,
        paragraphs: p.proc.paragraphs.map(
          (x) => `${x.name}@${x.origin.line}-${x.endLine}:${x.stmts.length}`,
        ),
        copies: p.model.copies.map((c) => c.name),
      })),
      hazards: a.hazards.map((h) => `${h.severity} ${h.kind} ${h.origin.file}:${h.origin.line}`),
      calls: a.graph.edges
        .filter((e) => e.kind === "CALLS" || e.kind === "BOUND_TO")
        .map((e) => `${e.from} -${e.kind}-> ${e.to}`),
    };
    expect(summary).toMatchSnapshot();
  });
});
