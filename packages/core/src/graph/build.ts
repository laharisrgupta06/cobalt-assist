/**
 * Build the code graph from analysed programs, copybooks and the job-chain manifest.
 */
import type { CopybookModel, ProgramModel } from "../cobol/program.js";
import type { DataItem } from "../cobol/parse-data.js";
import type { ProcedureDivision } from "../cobol/parse-procedure.js";
import type { Manifest } from "../manifest.js";
import type { Token } from "../cobol/tokenize.js";
import { CodeGraph, nodeId } from "./types.js";

export interface ProgramAnalysis {
  model: ProgramModel;
  proc: ProcedureDivision;
}

function addData(g: CodeGraph, p: ProgramModel): void {
  const pid = nodeId.program(p.programId);
  const byName = new Map(p.data.items.map((i) => [i.id, i]));
  for (const item of p.data.items) {
    const id = nodeId.data(item.id);
    g.addNode({
      id,
      kind: "data",
      label: item.name,
      program: p.programId,
      origin: item.origin,
      meta: {
        level: item.level,
        pic: item.picString,
        path: item.path.join("."),
        section: item.section,
        copybook: item.copyChain.at(-1),
      },
    });
    const owner =
      item.copyChain.length > 0 ? nodeId.copybook(item.copyChain.at(-1) as string) : pid;
    g.addEdge({ from: owner, to: id, kind: "DEFINES", origin: item.origin });
    if (item.parentId) g.addEdge({ from: id, to: nodeId.data(item.parentId), kind: "CHILD_OF" });
    if (item.redefines) {
      const siblings = item.parentId
        ? (byName.get(item.parentId)?.childIds ?? [])
        : p.data.recordIds;
      const target = siblings.map((s) => byName.get(s)).find((s) => s?.name === item.redefines);
      if (target)
        g.addEdge({ from: id, to: nodeId.data(target.id), kind: "REDEFINES", origin: item.origin });
    }
  }
  for (const [ix, tableId] of Object.entries(p.data.indexNames)) {
    const table = byName.get(tableId);
    g.addNode({
      id: nodeId.data(`${p.programId}::index:${ix}`),
      kind: "data",
      label: ix,
      program: p.programId,
      ...(table ? { origin: table.origin } : {}),
      meta: { index: true, table: nodeId.data(tableId) },
    });
  }
  for (const fd of p.data.fds) {
    const fid = `file:${p.programId}:${fd.name}`;
    const sel = p.selects.find((s) => s.name === fd.name);
    g.addNode({
      id: fid,
      kind: "file",
      label: fd.name,
      program: p.programId,
      origin: fd.origin,
      meta: { assign: sel?.assign },
    });
    for (const r of fd.recordIds)
      g.addEdge({ from: nodeId.data(r), to: fid, kind: "RECORD_OF", origin: fd.origin });
  }
}

/** Pair caller arguments with callee parameters field by field (by position within matching groups). */
function pairArgs(
  g: CodeGraph,
  a: DataItem,
  b: DataItem,
  aItems: Map<string, DataItem>,
  bItems: Map<string, DataItem>,
): void {
  g.addEdge({
    from: nodeId.data(a.id),
    to: nodeId.data(b.id),
    kind: "DATAFLOW",
    meta: { via: "CALL" },
  });
  g.addEdge({
    from: nodeId.data(b.id),
    to: nodeId.data(a.id),
    kind: "DATAFLOW",
    meta: { via: "CALL" },
  });
  if (a.childIds.length > 0 && a.childIds.length === b.childIds.length) {
    a.childIds.forEach((cid, k) => {
      const ca = aItems.get(cid);
      const cb = bItems.get(b.childIds[k] as string);
      if (ca && cb) pairArgs(g, ca, cb, aItems, bItems);
    });
  }
}

export function buildGraph(
  programs: ProgramAnalysis[],
  copybooks: CopybookModel[],
  manifest?: Manifest,
): CodeGraph {
  const g = new CodeGraph();
  for (const cb of copybooks)
    g.addNode({
      id: nodeId.copybook(cb.name),
      kind: "copybook",
      label: cb.name,
      origin: { file: cb.file, line: 1 },
    });
  for (const { model } of programs) {
    g.addNode({
      id: nodeId.program(model.programId),
      kind: "program",
      label: model.programId,
      program: model.programId,
      origin: { file: model.file, line: 1 },
    });
  }
  const byProgram = new Map(programs.map((p) => [p.model.programId, p]));
  for (const { model, proc } of programs) {
    const pid = nodeId.program(model.programId);
    for (const c of model.copies) {
      const from = c.copyChain.length > 0 ? nodeId.copybook(c.copyChain.at(-1) as string) : pid;
      g.addNode({
        id: nodeId.copybook(c.name),
        kind: "copybook",
        label: c.name.toUpperCase(),
        origin: { file: c.file ?? `${c.name}`, line: 1 },
      });
      g.addEdge({ from, to: nodeId.copybook(c.name), kind: "INCLUDES", origin: c.origin });
    }
    addData(g, model);
    const names = proc.paragraphs.map((p) => p.name);
    for (const para of proc.paragraphs) {
      const paraNode = nodeId.paragraph(para.id);
      g.addNode({
        id: paraNode,
        kind: "paragraph",
        label: para.name,
        program: model.programId,
        origin: para.origin,
        meta: { endLine: para.endLine, section: para.section },
      });
      g.addEdge({ from: pid, to: paraNode, kind: "CONTAINS", origin: para.origin });
      for (const s of para.stmts) {
        const control = new Set<string>();
        if (s.condition)
          for (const r of s.refs)
            if (s.tokens[r.pos] && s.condition.includes(s.tokens[r.pos] as Token))
              control.add(r.ref.itemId);
        for (const r of s.refs) if (r.inParens) control.add(r.ref.itemId);
        for (const r of s.reads) {
          if (r.kind === "file") continue;
          g.addEdge({
            from: paraNode,
            to: nodeId.data(r.itemId),
            kind: "READS_FIELD",
            origin: s.origin,
            meta: { control: control.has(r.itemId) },
          });
        }
        for (const w of s.writes)
          if (w.kind !== "file")
            g.addEdge({
              from: paraNode,
              to: nodeId.data(w.itemId),
              kind: "WRITES_FIELD",
              origin: s.origin,
            });
        for (const [src, dst] of s.flows)
          g.addEdge({
            from: nodeId.data(src),
            to: nodeId.data(dst),
            kind: "DATAFLOW",
            origin: s.origin,
            meta: { via: s.verb },
          });
        const targets: string[] = [];
        if (s.perform?.target) {
          const a = names.indexOf(s.perform.target);
          const b = s.perform.thru ? names.indexOf(s.perform.thru) : a;
          for (let k = a; k >= 0 && k <= Math.max(a, b); k++) targets.push(names[k] as string);
        }
        for (const t of [...targets, ...(s.goTo ?? [])]) {
          g.addEdge({
            from: paraNode,
            to: nodeId.paragraph(`${model.programId}:${t}`),
            kind: "PERFORMS",
            origin: s.origin,
            ...(s.goTo?.includes(t) ? { meta: { goTo: true } } : {}),
          });
        }
        for (const f of s.files ?? []) {
          const fid = `file:${model.programId}:${f.name}`;
          if (f.mode !== "input")
            g.addEdge({ from: pid, to: fid, kind: "WRITES_FILE", origin: s.origin });
          if (f.mode === "input" || f.mode === "i-o")
            g.addEdge({ from: pid, to: fid, kind: "READS_FILE", origin: s.origin });
        }
        if (s.call) {
          const callee = byProgram.get(s.call.target);
          const to = nodeId.program(s.call.target);
          if (!g.node(to))
            g.addNode({ id: to, kind: "program", label: s.call.target, meta: { external: true } });
          g.addEdge({
            from: paraNode,
            to,
            kind: "CALLS",
            origin: s.origin,
            meta: { dynamic: s.call.dynamic },
          });
          g.addEdge({ from: pid, to, kind: "CALLS", origin: s.origin });
          if (callee) {
            const calleeItems = new Map(callee.model.data.items.map((i) => [i.id, i]));
            const callerItems = proc.symbols.items;
            s.call.using.forEach((arg, k) => {
              const paramName = callee.model.procedureUsing[k];
              const param = callee.model.data.items.find(
                (i) => i.name === paramName && i.level === 1,
              );
              const argItem = callerItems.get(arg.itemId);
              if (param && argItem) pairArgs(g, argItem, param, callerItems, calleeItems);
            });
          }
        }
      }
    }
  }
  // Job chain: bind files to datasets through the DD names of each step.
  for (const step of manifest?.jobSteps ?? []) {
    const exe = manifest?.executables.find((e) => e.name === step.executable);
    const sources = exe ? [exe.main, ...exe.link] : [];
    for (const { model } of programs.filter((p) => sources.includes(p.model.file))) {
      for (const sel of model.selects) {
        const ds = step.dd[sel.assign.toUpperCase()] ?? step.dd[sel.assign];
        if (!ds) continue;
        g.addNode({
          id: nodeId.dataset(ds),
          kind: "dataset",
          label: ds,
          meta: { role: manifest?.datasets[ds]?.role },
        });
        g.addEdge({
          from: `file:${model.programId}:${sel.name}`,
          to: nodeId.dataset(ds),
          kind: "BOUND_TO",
          meta: { step: step.step, dd: sel.assign },
        });
      }
    }
  }
  linkDatasetFields(g, programs);
  return g;
}

/**
 * Field-level flow through datasets: a leaf field of a record written to a dataset flows into the leaf field at the
 * same byte offset and size of every record that reads that dataset.
 */
function linkDatasetFields(g: CodeGraph, programs: ProgramAnalysis[]): void {
  const items = new Map(
    programs.flatMap((p) => p.model.data.items.map((i) => [nodeId.data(i.id), i] as const)),
  );
  const leaves = (fileId: string): DataItem[] =>
    g.incoming(fileId, ["RECORD_OF"]).flatMap((e) => {
      const rec = items.get(e.from);
      if (!rec) return [];
      const all =
        programs.find((p) => p.model.programId === rec.id.split("::")[0])?.model.data.items ?? [];
      return all.filter(
        (i) => i.childIds.length === 0 && i.path[0] === rec.name && !i.redefines && !i.occurs,
      );
    });
  for (const ds of [...g.nodes.values()].filter((n) => n.kind === "dataset")) {
    const files = g.incoming(ds.id, ["BOUND_TO"]).map((e) => e.from);
    const writers = files.filter((f) => g.incoming(f, ["WRITES_FILE"]).length > 0);
    const readers = files.filter((f) => g.incoming(f, ["READS_FILE"]).length > 0);
    for (const w of writers) {
      for (const r of readers) {
        const rl = leaves(r);
        for (const wf of leaves(w)) {
          const match = rl.find((x) => x.offset === wf.offset && x.size === wf.size);
          if (match)
            g.addEdge({
              from: nodeId.data(wf.id),
              to: nodeId.data(match.id),
              kind: "DATAFLOW",
              meta: { via: "DATASET", dataset: ds.label },
            });
        }
      }
    }
  }
}
