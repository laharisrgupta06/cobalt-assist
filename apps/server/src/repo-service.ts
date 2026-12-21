/**
 * Analysis of a workspace's baseline: programs, copybooks, graph, hazards and search index.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeRepo, nodeId, RepoSearch, type RepoAnalysis } from "@cobalt/core";
import { listFiles, type Workspace } from "./workspace/manager.js";

export class RepoService {
  analysis: RepoAnalysis;
  search: RepoSearch;

  constructor(readonly workspace: Workspace) {
    this.analysis = this.load();
    this.search = new RepoSearch(this.analysis);
  }

  private load(): RepoAnalysis {
    const files: Record<string, string> = {};
    for (const rel of listFiles(this.workspace.baseline)) {
      if (/\.(cbl|cob|cobol|cpy|copy)$/i.test(rel))
        files[rel] = readFileSync(join(this.workspace.baseline, rel), "utf8");
    }
    return analyzeRepo(files, this.workspace.manifest);
  }

  /** Graph seeds for a free-text change request: top search hits plus the copybooks that define hit fields. */
  seedsForRequest(text: string, limit = 6): string[] {
    const out: string[] = [];
    for (const h of this.search.search(text, limit, ["paragraph", "data"])) {
      out.push(h.id);
      const cb = this.analysis.graph.node(h.id)?.meta?.copybook;
      if (typeof cb === "string") out.push(nodeId.copybook(cb));
    }
    return [...new Set(out)].slice(0, limit);
  }

  /** Names a model may legitimately mention: data items, paragraphs, programs, copybooks, files, datasets. */
  knownNames(): Set<string> {
    const names = new Set<string>();
    for (const n of this.analysis.graph.nodes.values()) names.add(n.label.toUpperCase());
    for (const p of this.analysis.programs) {
      for (const i of p.model.data.items) for (const c of i.conditions) names.add(c.name);
    }
    return names;
  }
}
