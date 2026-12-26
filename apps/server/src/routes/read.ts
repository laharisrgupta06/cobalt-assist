/**
 * Read-only routes over the analysed repository.
 */
import { Router } from "express";
import {
  analyzeImpact,
  describePic,
  programTests,
  seedsForLines,
  type GraphNode,
} from "@cobalt/core";
import type { Services } from "../services.js";
import { listFiles } from "../workspace/manager.js";
import { requiredFiles, sourceFolders } from "../workspace/source-paths.js";

const MAP_KINDS = new Set(["program", "copybook", "dataset", "file"]);

export function readRoutes(s: Services): Router {
  const r = Router();
  const a = () => s.repo.analysis;

  r.get("/repo", (_req, res) => {
    const an = a();
    const { manifest, working } = s.repo.workspace;
    res.json({
      name: manifest.name,
      description: manifest.description,
      programs: an.programs.map((p) => ({
        id: p.model.programId,
        file: p.model.file,
        paragraphs: p.proc.paragraphs.length,
        dataItems: p.model.data.items.length,
        copies: p.model.copies.map((c) => c.name),
      })),
      copybooks: an.copybooks.map((c) => ({
        name: c.name,
        file: c.file,
        tables: c.constantTables.map((t) => t.name),
      })),
      datasets: Object.entries(manifest.datasets).map(([name, d]) => ({
        name,
        role: d.role,
        key: d.key ?? null,
      })),
      stats: an.graph.stats(),
      hazards: {
        total: an.hazards.length,
        high: an.hazards.filter((h) => h.severity === "high").length,
      },
      diagnostics: an.diagnostics,
      // Where a new program or copybook may go, and which files cobalt.json needs.
      folders: sourceFolders(manifest),
      required: [...requiredFiles(working, manifest, Object.keys(an.files))],
      // Programs that can be tested without running the whole job.
      tests: programTests(an, manifest),
    });
  });

  r.get("/files", (_req, res) => {
    res.json(
      listFiles(s.repo.workspace.working).map((path) => ({
        path,
        kind: /\.(cpy|copy)$/i.test(path)
          ? "copybook"
          : /\.(cbl|cob|cobol)$/i.test(path)
            ? "program"
            : "other",
      })),
    );
  });

  r.get("/files/content", (req, res) => {
    const path = String(req.query.path ?? "");
    const side = req.query.side === "baseline" ? "baseline" : "working";
    res.json({ path, side, content: s.manager.readFile(s.repo.workspace, side, path) });
  });

  r.get("/graph", (req, res) => {
    const g = a().graph;
    const level = String(req.query.level ?? "program");
    const keep = (n: GraphNode) => (level === "all" ? true : MAP_KINDS.has(n.kind));
    const nodes = [...g.nodes.values()].filter(keep);
    const ids = new Set(nodes.map((n) => n.id));
    let edges = g.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
    if (level !== "all") {
      // Collapse file nodes into program ↔ dataset edges for the map.
      const files = nodes.filter((n) => n.kind === "file");
      const extra = files.flatMap((f) => {
        const ds = g.outgoing(f.id, ["BOUND_TO"]).map((e) => e.to);
        const prog = `program:${f.program}`;
        const writes = g.incoming(f.id, ["WRITES_FILE"]).length > 0;
        return ds.map((d) =>
          writes
            ? { from: prog, to: d, kind: "WRITES_FILE" as const }
            : { from: d, to: prog, kind: "READS_FILE" as const },
        );
      });
      edges = [...edges.filter((e) => e.kind === "INCLUDES" || e.kind === "CALLS"), ...extra];
      res.json({ nodes: nodes.filter((n) => n.kind !== "file"), edges });
      return;
    }
    res.json({ nodes, edges });
  });

  r.post("/impact", (req, res) => {
    const body = (req.body ?? {}) as { seeds?: string[]; file?: string; lines?: number[] };
    const seeds = [
      ...(body.seeds ?? []),
      ...(body.file && body.lines ? seedsForLines(a().graph, body.file, body.lines) : []),
    ];
    const report = analyzeImpact(a().graph, seeds, a().hazards);
    const g = a().graph;
    const label = (id: string) => g.node(id)?.label ?? id;
    res.json({
      ...report,
      affected: Object.fromEntries(
        Object.entries(report.affected).map(([k, list]) => [
          k,
          list.map((e) => ({
            ...e,
            why: e.why.map((w) => ({ ...w, fromLabel: label(w.from), toLabel: label(w.to) })),
          })),
        ]),
      ),
    });
  });

  r.get("/search", (req, res) => {
    res.json(s.repo.search.search(String(req.query.q ?? ""), Number(req.query.limit ?? 10)));
  });

  r.get("/hazards", (_req, res) => res.json(a().hazards));

  r.get("/symbol", (req, res) => {
    const id = String(req.query.id ?? "");
    const g = a().graph;
    const node = g.node(id);
    if (!node) {
      res.status(404).json({ error: `unknown symbol ${id}` });
      return;
    }
    const itemId = id.replace(/^data:/, "");
    const item = a()
      .programs.flatMap((p) => p.model.data.items)
      .find((i) => i.id === itemId);
    const table = a()
      .programs.flatMap((p) => p.model.constantTables)
      .find((t) => t.itemId === itemId || t.recordId === itemId);
    const by = (kind: "READS_FIELD" | "WRITES_FIELD") =>
      g.incoming(id, [kind]).map((e) => ({
        paragraph: g.node(e.from)?.label,
        program: g.node(e.from)?.program,
        origin: e.origin,
      }));
    res.json({
      node,
      ...(item
        ? {
            item: {
              name: item.name,
              level: item.level,
              path: item.path,
              pic: item.picString ?? null,
              description: item.pic ? describePic(item.pic, item.usage) : "group item",
              usage: item.usage,
              value: item.value ?? null,
              occurs: item.occurs ?? null,
              redefines: item.redefines ?? null,
              conditions: item.conditions,
              origin: item.origin,
              copybook: item.copyChain.at(-1) ?? null,
              offset: item.offset,
              size: item.size,
            },
            readers: by("READS_FIELD"),
            writers: by("WRITES_FIELD"),
          }
        : {}),
      ...(table ? { table: { name: table.name, columns: table.columns, rows: table.rows } } : {}),
    });
  });

  r.get("/ai/status", (_req, res) => {
    res.json({
      configured: s.llm.configured,
      provider: s.llm.providerId,
      cache: s.cfg.LLM_CACHE,
      contextTokens: s.cfg.LLM_CONTEXT_TOKENS,
      models: s.llm.governor.status(),
      activity: s.llm.activity,
    });
  });
  return r;
}
