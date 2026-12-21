import type { RepoAnalysis } from "./repo.js";
import type { Stmt } from "./cobol/statements.js";
import type { Origin } from "./types.js";
import { nodeId } from "./graph/types.js";
export type FieldQuery = {
  ids?: string[];
  file?: string;
  start?: number;
  end?: number;
  paragraph?: string;
  direction?: "forward" | "reverse";
};
export type FieldEdge = {
  id: string;
  source: string;
  target: string;
  operation: string;
  program: string;
  origin: Origin;
  statement: string;
  quality: "resolved" | "conservative";
  condition?: string;
};
type Output = { dataset: string; field: string; id: string };
export function buildLineage(a: RepoAnalysis) {
  const items = new Map(
    a.programs.flatMap((p) => p.model.data.items.map((i) => [i.id, i] as const)),
  );
  const programFiles = new Map(a.programs.map((p) => [p.model.programId, p.model.file]));
  const columns = new Set(
    a.programs.flatMap((p) =>
      p.model.constantTables.flatMap((t) => items.get(t.itemId)?.childIds ?? []),
    ),
  );
  const nodes = new Map(
    [...a.graph.nodes.values()]
      .filter((n) => n.kind === "data")
      .map((n) => [
        n.id.slice(5),
        {
          id: n.id.slice(5),
          name: n.label,
          tableColumn: columns.has(n.id.slice(5)),
          program: n.program!,
          file: programFiles.get(n.program!),
          section: items.get(n.id.slice(5))?.section,
          pic: items.get(n.id.slice(5))?.picString,
          origin: n.origin!,
          path: items.get(n.id.slice(5))?.path,
          copybook: n.meta?.copybook,
        },
      ]),
  );
  const outputs: Output[] = [],
    edges: FieldEdge[] = [],
    issues: { origin?: Origin; message: string }[] = a.diagnostics.map((d) => ({
      origin: d.origin,
      message: d.message,
    }));
  const outgoing = new Map<string, FieldEdge[]>(),
    incoming = new Map<string, FieldEdge[]>();
  const sites: { file: string; line: number; end: number; paragraph: string; writes: string[] }[] =
    [];
  function link(
    source: string,
    target: string,
    operation: string,
    origin: Origin,
    statement: string,
    weak = false,
    condition?: string,
  ) {
    const n = nodes.get(source);
    if (!n || !nodes.has(target)) {
      issues.push({ origin, message: "Unresolved " + operation });
      return;
    }
    const edge: FieldEdge = {
      id: "e" + edges.length,
      source,
      target,
      operation,
      program: operation === "RETURN REFERENCE" ? nodes.get(target)!.program : n.program,
      origin,
      statement,
      quality: weak ? "conservative" : "resolved",
      condition,
    };
    edges.push(edge);
    for (const [map, id] of [
      [outgoing, source],
      [incoming, target],
    ] as const) {
      if (!map.has(id)) map.set(id, []);
      map.get(id)!.push(edge);
    }
  }
  function leaves(id: string) {
    const todo = [id],
      out: string[] = [];
    while (todo.length) {
      const k = todo.pop()!,
        children = items.get(k)?.childIds;
      if (children?.length) todo.push(...children);
      else out.push(k);
    }
    return out.reverse();
  }
  function pair(x: string, y: string, op: string, s: Stmt) {
    const left = leaves(x),
      right = leaves(y);
    const connect = (u: string, v: string, weak = false) =>
      link(u, v, op, s.origin, s.text, weak || s.refs.some((r) => r.subscripted));
    if (left.length === 1 && right.length === 1) {
      const l = items.get(left[0]!),
        r = items.get(right[0]!);
      const mismatch =
        (op.startsWith("CALL") || op.startsWith("RETURN")) && (!l?.size || l.size !== r?.size);
      if (mismatch) issues.push({ origin: s.origin, message: "Uncertain parameter layout" });
      connect(left[0]!, right[0]!, mismatch);
      return;
    }
    if (right.length === 1 && op === "WRITE") {
      for (const u of left) connect(u, right[0]!, true);
      return;
    }
    const matches =
      left.length === right.length &&
      left.every((id, k) => {
        const l = items.get(id)!,
          r = items.get(right[k]!)!;
        return (
          l.size !== undefined &&
          l.size === r.size &&
          l.offset !== undefined &&
          r.offset !== undefined &&
          l.offset - (items.get(x)?.offset ?? 0) === r.offset - (items.get(y)?.offset ?? 0) &&
          !l.occurs &&
          !r.occurs &&
          !l.redefines &&
          !r.redefines
        );
      });
    if (matches) left.forEach((u, k) => connect(u, right[k]!));
    else {
      issues.push({ origin: s.origin, message: "Incompatible group " + op });
      connect(x, y, true);
    }
  }
  for (const e of a.graph.edges) {
    if (e.kind === "DATAFLOW" && e.meta?.via === "DATASET") {
      const x = e.from.slice(5),
        y = e.to.slice(5);
      link(
        x,
        y,
        "DATASET",
        items.get(x)!.origin,
        String(e.meta.dataset) + " layout by byte offset",
        true,
      );
    }
    if (e.kind === "REDEFINES") {
      const x = e.from.slice(5),
        y = e.to.slice(5);
      for (const id of leaves(x))
        link(y, id, "REDEFINES", items.get(x)!.origin, "Storage overlay " + x, true);
      for (const id of leaves(y))
        link(id, y, "GROUP", items.get(id)!.origin, "Storage member " + y, true);
    }
    if (e.kind === "RECORD_OF" && a.graph.incoming(e.to, ["WRITES_FILE"]).length) {
      for (const binding of a.graph.outgoing(e.to, ["BOUND_TO"])) {
        const dataset = a.graph.node(binding.to)!.label,
          d = a.manifest?.datasets[dataset];
        if (d?.role !== "output") continue;
        const record = items.get(e.from.slice(5))!;
        if ("record" in d.layout && d.layout.record !== record.name) {
          issues.push({ origin: record.origin, message: "Unmatched dataset layout " + dataset });
          continue;
        }
        for (const id of leaves(record.id))
          outputs.push({ id, dataset, field: "report" in d.layout ? "*" : items.get(id)!.name });
      }
    }
  }
  for (const { model, proc } of a.programs) {
    const counts = new Map<string, number>();
    for (const i of model.data.items) counts.set(i.name, (counts.get(i.name) ?? 0) + 1);
    for (const p of proc.paragraphs) {
      const stack: { kind: string; tests: Stmt[] }[] = [];
      for (const s of p.stmts) {
        const writes = s.writes.filter((w) => w.kind !== "file").map((w) => w.itemId);
        const warn = (message: string) => issues.push({ origin: s.origin, message });
        if (
          s.refs.some(
            (r) =>
              (counts.get(r.ref.name) ?? 0) > 1 &&
              !["OF", "IN"].includes(s.tokens[r.pos + 1]?.upper ?? ""),
          )
        ) {
          warn("Ambiguous unqualified reference in " + s.verb);
          for (const close of s.closes ?? []) if (close === ".") stack.length = 0;
          continue;
        }
        if (s.call) {
          const matches = a.programs.filter((q) => q.model.programId === s.call!.target);
          const callee = matches[0]?.model;
          if (s.call.dynamic || !callee || matches.length !== 1)
            warn("Dynamic or unresolved CALL " + s.call.target);
          else {
            const at = s.tokens.findIndex((t) => t.upper === "USING");
            const args = at < 0 ? [] : s.tokens.slice(at + 1);
            let k = 0,
              mode = "REFERENCE";
            const pairs: { from: string; to: string; mode: string }[] = [];
            for (const t of args) {
              if (t.upper === "BY" || t.text === ",") continue;
              if (["REFERENCE", "CONTENT", "VALUE"].includes(t.upper)) {
                mode = t.upper;
                continue;
              }
              const ref = s.refs.find((r) => s.tokens[r.pos] === t);
              const param = callee.data.items.find(
                (i) =>
                  i.section === "linkage" &&
                  i.name === callee.procedureUsing[k] &&
                  [1, 77].includes(i.level),
              );
              if (!ref || !param || ref.subscripted) break;
              pairs.push({ from: ref.ref.itemId, to: param.id, mode });
              k++;
            }
            if (
              k !== callee.procedureUsing.length ||
              args.filter((t) => !["BY", "REFERENCE", "CONTENT", "VALUE", ","].includes(t.upper))
                .length !== k
            )
              warn("Unsupported CALL arguments");
            else
              for (const b of pairs) {
                pair(b.from, b.to, "CALL " + b.mode, s);
                if (b.mode === "REFERENCE") pair(b.to, b.from, "RETURN REFERENCE", s);
              }
          }
        } else {
          for (const [x, y] of s.flows) {
            if (
              ["ADD", "SUBTRACT", "MULTIPLY", "DIVIDE"].includes(s.verb) &&
              writes.includes(x) &&
              !s.tokens.some((t) => t.upper === "GIVING")
            )
              continue;
            pair(x, y, s.verb, s);
          }
          if (
            ["ADD", "SUBTRACT", "MULTIPLY", "DIVIDE"].includes(s.verb) &&
            !s.tokens.some((t) => t.upper === "GIVING")
          )
            for (const x of writes) link(x, x, s.verb, s.origin, s.text);
        }
        if (
          [
            "INSPECT",
            "SEARCH",
            "SORT",
            "STRING",
            "UNSTRING",
            "ALTER",
            "GO",
            "INITIALIZE",
            "MERGE",
            "SET",
          ].includes(s.verb) ||
          s.tokens.some((t) => ["CORR", "CORRESPONDING"].includes(t.upper))
        )
          warn("Partial or unsupported " + s.verb);
        if (s.verb === "IF" || s.verb === "EVALUATE" || s.perform?.inline)
          stack.push({ kind: s.verb, tests: [s] });
        if (s.verb === "WHEN") {
          const frame = stack.at(-1);
          if (frame?.kind === "EVALUATE") frame.tests = [frame.tests[0]!, s];
          else warn("Unresolved WHEN");
        }
        const tests = stack.flatMap((f) => f.tests);
        if (s.perform?.target) {
          if (s.condition) tests.push(s);
          for (const e of a.graph
            .outgoing(nodeId.paragraph(p.id), ["PERFORMS"])
            .filter((e) => e.origin?.line === s.origin.line))
            for (const w of a.graph.outgoing(e.to, ["WRITES_FIELD"])) writes.push(w.to.slice(5));
        }
        for (const w of writes) {
          for (const t of tests)
            for (const r of t.reads) link(r.itemId, w, "CONTROL", t.origin, s.text, true, t.text);
          for (const r of s.refs.filter((r) => r.inParens))
            link(r.ref.itemId, w, "INDEX", s.origin, s.text, true);
        }
        sites.push({
          ...s.origin,
          end: s.tokens.at(-1)?.origin.line ?? s.origin.line,
          paragraph: p.id,
          writes: writes.length ? writes : s.condition ? s.reads.map((r) => r.itemId) : [],
        });
        for (const close of s.closes ?? []) {
          if (close === ".") stack.length = 0;
          else if (close === "END-" + stack.at(-1)?.kind) stack.pop();
        }
      }
    }
  }
  function query(q: FieldQuery) {
    const roots = new Set((q.ids ?? []).filter((id) => nodes.has(id)));
    if (q.file || q.paragraph) {
      const inside = (o: Origin, end = o.line) =>
        (!q.file || q.file === o.file) && end >= (q.start ?? 1) && o.line <= (q.end ?? Infinity);
      if (!q.paragraph)
        for (const n of nodes.values()) if (n.origin && inside(n.origin)) roots.add(n.id);
      for (const site of sites)
        if (inside(site, site.end) && (!q.paragraph || q.paragraph === site.paragraph))
          for (const w of site.writes) roots.add(w);
    }
    const reverse = q.direction === "reverse",
      queue = [...roots].sort(),
      seen = new Set(queue),
      tree = new Map<string, FieldEdge>(),
      result: FieldEdge[] = [];
    for (let i = 0; i < queue.length; i++) {
      for (const e of (reverse ? incoming : outgoing).get(queue[i]!) ?? []) {
        const next = reverse ? e.source : e.target;
        result.push(e);
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
          tree.set(next, e);
        }
      }
    }
    const path = (id: string) => {
      const ids: string[] = [];
      while (tree.has(id)) {
        const e = tree.get(id)!;
        ids.push(e.id);
        id = reverse ? e.target : e.source;
      }
      return ids.reverse();
    };
    const reached = queue.map((id) => nodes.get(id)!);
    const direct = queue.filter((id) => {
      const e = tree.get(id);
      return e && roots.has(reverse ? e.target : e.source);
    });
    const near = new Set(direct);
    const affected = outputs.filter((o) => seen.has(o.id));
    return {
      roots: [...roots].sort(),
      nodes: reached,
      edges: result,
      via: Object.fromEntries([...tree].map(([id, e]) => [id, e.id])),
      programs: [...new Set(reached.map((n) => n.program))],
      datasets: [...new Set(affected.map((o) => o.dataset))],
      outputs: affected.map((o) => ({ ...o, path: path(o.id) })),
      direct,
      transitive: queue.filter((id) => !roots.has(id) && !near.has(id)),
      unresolvedDependencies: issues.concat(
        (q.ids ?? []).filter((id) => !nodes.has(id)).map(() => ({ message: "Unknown field ID" })),
      ),
      analysisComplete: false,
    };
  }
  return { nodes, outputs, edges, query };
}
export type LineageIndex = ReturnType<typeof buildLineage>;
export type FieldImpact = ReturnType<LineageIndex["query"]>;
