/**
 * API response types. Domain types come from the shared core and server packages (type-only imports,
 * erased at build time); route payloads the server builds inline are described here to match it.
 */
import type {
  ConditionName,
  GraphEdge,
  GraphNode,
  Hazard,
  ImpactEntry,
  ImpactStep,
  Literal,
  NodeKind,
  OccursInfo,
  Origin,
  ProgramTest,
} from "@cobalt/core";
import type { CitationCheck, ExplainResult, LlmEvent, ModelStatus } from "@cobalt/server";

export type {
  CitationCheck,
  ExplainResult,
  GraphEdge,
  GraphNode,
  Hazard,
  LlmEvent,
  ModelStatus,
  NodeKind,
  Origin,
};

export interface Health {
  ok: boolean;
  core: string;
  cobc: string;
  ai: boolean;
}

export interface RepoInfo {
  name: string;
  description: string;
  programs: { id: string; file: string; paragraphs: number; dataItems: number; copies: string[] }[];
  copybooks: { name: string; file: string; tables: string[] }[];
  datasets: { name: string; role: string; key: string | null }[];
  stats: { nodes: Record<string, number>; edges: Record<string, number> };
  hazards: { total: number; high: number };
  diagnostics: { severity: string; message: string; origin?: Origin }[];
  /** Where new programs and copybooks may go. */
  folders?: { program: string[]; copybook: string[] };
  /** Files that cobalt.json names; they cannot be renamed or deleted. */
  required?: string[];
  /** Programs that can be tested without running the whole job. */
  tests?: ProgramTest[];
}

export interface FileEntry {
  path: string;
  kind: "program" | "copybook" | "other";
}

export interface FileContent {
  path: string;
  side: "working" | "baseline";
  content: string;
  /** The file was added later, so it has no original. */
  created?: boolean;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export type LabelledStep = ImpactStep & { fromLabel: string; toLabel: string };
export type LabelledEntry = Omit<ImpactEntry, "why"> & { why: LabelledStep[] };

export interface ImpactResponse {
  seeds: string[];
  affected: Partial<Record<NodeKind, LabelledEntry[]>>;
  hazards: Hazard[];
}

export interface ImpactRequest {
  seeds?: string[];
  file?: string;
  lines?: number[];
}

export interface SearchHit {
  id: string;
  kind: NodeKind;
  label: string;
  program?: string;
  origin?: Origin;
  score: number;
}

export interface SymbolAccess {
  paragraph?: string;
  program?: string;
  origin?: Origin;
}

export interface SymbolInfo {
  node: GraphNode;
  item?: {
    name: string;
    level: number;
    path: string[];
    pic: string | null;
    description: string;
    usage: string;
    value: Literal | null;
    occurs: OccursInfo | null;
    redefines: string | null;
    conditions: ConditionName[];
    origin: Origin;
    copybook: string | null;
    offset: number;
    size: number;
  };
  readers?: SymbolAccess[];
  writers?: SymbolAccess[];
  table?: { name: string; columns: string[]; rows: Record<string, string>[] };
}

export interface AiStatus {
  activity?: { model: string; cached: boolean; waitingUntil?: number };
  configured: boolean;
  provider: string;
  cache: "on" | "off";
  contextTokens: number;
  models: ModelStatus[];
}

export interface ExplainRequest {
  question?: string;
  selection?: { file: string; startLine: number; endLine: number };
  symbol?: string;
  bypassCache?: boolean;
}
