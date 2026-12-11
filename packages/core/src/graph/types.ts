/**
 * Typed code graph: nodes and directed edges with source positions.
 */
import type { Origin } from "../types.js";

export type NodeKind = "program" | "copybook" | "paragraph" | "data" | "file" | "dataset";

export type EdgeKind =
  | "INCLUDES" // program/copybook → copybook
  | "DEFINES" // program/copybook → data item
  | "CHILD_OF" // data → parent data
  | "REDEFINES" // data → redefined data
  | "CONTAINS" // program → paragraph
  | "PERFORMS" // paragraph → paragraph (meta.goTo for GO TO)
  | "CALLS" // paragraph/program → program
  | "READS_FIELD" // paragraph → data (meta.control when read in a condition or subscript)
  | "WRITES_FIELD" // paragraph → data
  | "DATAFLOW" // data → data (meta.via: MOVE, COMPUTE, CALL, …)
  | "READS_FILE" // program → file
  | "WRITES_FILE" // program → file
  | "RECORD_OF" // data (FD record) → file
  | "BOUND_TO"; // file → dataset (job step DD mapping)

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  program?: string;
  origin?: Origin;
  meta?: Record<string, unknown>;
}

export interface GraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  origin?: Origin;
  meta?: Record<string, unknown>;
}

export class CodeGraph {
  readonly nodes = new Map<string, GraphNode>();
  readonly edges: GraphEdge[] = [];
  private readonly outIdx = new Map<string, GraphEdge[]>();
  private readonly inIdx = new Map<string, GraphEdge[]>();
  private readonly keys = new Set<string>();

  addNode(n: GraphNode): GraphNode {
    const existing = this.nodes.get(n.id);
    if (existing) return existing;
    this.nodes.set(n.id, n);
    return n;
  }

  addEdge(e: GraphEdge): void {
    const key = `${e.from}|${e.to}|${e.kind}|${e.meta?.via ?? ""}`;
    if (this.keys.has(key) || e.from === e.to) return;
    this.keys.add(key);
    this.edges.push(e);
    (this.outIdx.get(e.from) ?? this.outIdx.set(e.from, []).get(e.from))?.push(e);
    (this.inIdx.get(e.to) ?? this.inIdx.set(e.to, []).get(e.to))?.push(e);
  }

  outgoing(id: string, kinds?: EdgeKind[]): GraphEdge[] {
    const list = this.outIdx.get(id) ?? [];
    return kinds ? list.filter((e) => kinds.includes(e.kind)) : list;
  }

  incoming(id: string, kinds?: EdgeKind[]): GraphEdge[] {
    const list = this.inIdx.get(id) ?? [];
    return kinds ? list.filter((e) => kinds.includes(e.kind)) : list;
  }

  node(id: string): GraphNode | undefined {
    return this.nodes.get(id);
  }

  /** Counts per node and edge kind. */
  stats(): { nodes: Record<string, number>; edges: Record<string, number> } {
    const nodes: Record<string, number> = {};
    const edges: Record<string, number> = {};
    for (const n of this.nodes.values()) nodes[n.kind] = (nodes[n.kind] ?? 0) + 1;
    for (const e of this.edges) edges[e.kind] = (edges[e.kind] ?? 0) + 1;
    return { nodes, edges };
  }

  toJSON(): { nodes: GraphNode[]; edges: GraphEdge[] } {
    return { nodes: [...this.nodes.values()], edges: this.edges };
  }
}

export const nodeId = {
  program: (id: string) => `program:${id}`,
  copybook: (name: string) => `copybook:${name.toUpperCase()}`,
  paragraph: (paraId: string) => `para:${paraId}`,
  data: (itemId: string) => `data:${itemId}`,
  file: (fileId: string) => fileId,
  dataset: (name: string) => `dataset:${name}`,
};
