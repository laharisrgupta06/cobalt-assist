import {
  analyzeRepo,
  formatCobol,
  type RepoAnalysis,
  type Manifest,
  type ProposedEdit,
  applyEdits,
} from "@cobalt/core";
export interface LanguageAdapter<A> {
  id: string;
  displayName: string;
  extensions: string[];
  capabilities: {
    compile: boolean;
    execute: boolean;
    testDesign: boolean;
    dependencies: boolean;
    includes: boolean;
  };
  parse(files: Record<string, string>, manifest?: Manifest): A;
  symbols(a: A): string[];
  dependencies(a: A): { from: string; to: string; kind: string }[];
  apply(files: Record<string, string>, edits: ProposedEdit[]): ReturnType<typeof applyEdits>;
  prompt: string;
}
export const cobol: LanguageAdapter<RepoAnalysis> = {
  id: "cobol",
  displayName: "COBOL",
  extensions: [".cbl", ".cob", ".cpy"],
  capabilities: {
    compile: true,
    execute: true,
    testDesign: true,
    dependencies: true,
    includes: true,
  },
  parse: analyzeRepo,
  symbols: (a) => [...a.graph.nodes.keys()],
  dependencies: (a) => a.graph.edges,
  apply: (files, edits) => applyEdits(files, edits, (lines) => formatCobol(lines)),
  prompt:
    "Fixed format COBOL. Keep columns 1-6 blank, indicator 7, Area A 8-11 and Area B 12-72. Use existing copybooks.",
};
function facts(a: RepoAnalysis) {
  const map = new Map<string, string>();
  for (const model of [...a.copybooks, ...a.programs.map((p) => p.model)]) {
    for (const i of model.data.items) {
      const key = "field " + i.id;
      map.set(
        key,
        JSON.stringify({
          pic: i.picString,
          occurs: i.occurs?.max,
          value: i.value?.text,
          redefines: i.redefines,
        }),
      );
    }
  }
  for (const p of a.programs)
    for (const para of p.proc.paragraphs) {
      map.set("paragraph " + para.id, para.name);
      para.stmts.forEach((s, i) => {
        if (/\b(IF|UNTIL|WHEN|EVALUATE)\b|\d/.test(s.text))
          map.set("statement " + para.id + " " + i, s.text);
      });
    }
  for (const e of cobol.dependencies(a))
    if (["INCLUDES", "CALLS"].includes(e.kind)) map.set(e.kind + " " + e.from + " " + e.to, e.to);
  for (const h of a.hazards)
    map.set("hazard " + h.kind + " " + h.origin.file + " " + h.related.join(","), h.message);
  return map;
}
export function semanticChanges(a: RepoAnalysis, changes: Record<string, string>) {
  const before = facts(a),
    after = facts(cobol.parse({ ...a.files, ...changes }, a.manifest));
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((k) => before.get(k) !== after.get(k))
    .map((key) => ({ key, before: before.get(key) ?? null, after: after.get(key) ?? null }));
}
