/**
 * Typed client for the CobaltAssist API (same origin via the Vite proxy) plus a POST-capable SSE reader.
 * The browser's EventSource only supports GET, and the streaming routes are POST, so streams use fetch.
 */
import type {
  AiStatus,
  ExplainRequest,
  FileContent,
  FileEntry,
  GraphData,
  Hazard,
  Health,
  ImpactRequest,
  ImpactResponse,
  RepoInfo,
  SearchHit,
  SymbolInfo,
} from "./types";
import type { FileOperation } from "../ide/fileOps";

// Keep each tab on its own project. Without a project, preserve the original API.
const selected =
  typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("project");
const base =
  selected && /^(payroll|banking|[a-f0-9-]{36})$/.test(selected)
    ? "/api/projects/" + selected
    : "/api";

/** The project this tab is on (`?project=`), or null for the default payroll sample. */
export const currentProject = base === "/api" || selected === "payroll" ? null : selected;

export const projectMode =
  base === "/api" || selected === "payroll"
    ? "payroll"
    : selected === "banking"
      ? "banking"
      : "analysis";

let dirty = false;
export function setDirty(value: boolean) {
  dirty = value;
}
/** Requests that act on the saved revision: AI v1, and the older intent, propose and approve routes. */
const NEEDS_SAVED =
  /\/(messages(?:\/stream)?|validate|accept|lineage(?:\/review)?|criteria|execution\/compile|change\/(?:intent|propose|validate-proposal|approve))$/;
/** The one run that takes the unsaved edits themselves. It saves and approves nothing. */
const SENDS_EDITS = "/execution/validate";
function checkSynced(path: string) {
  if (dirty && path !== SENDS_EDITS && NEEDS_SAVED.test(path))
    throw new ApiError(
      "Save all local edits before using AI, or validating or approving changes.",
      0,
      "unsaved",
    );
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Machine-readable failure code from the body (`{error, code}`), when the server sent one. */
    readonly code?: string,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  checkSynced(path);
  const res = await fetch(`${base}${path}`, init);
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    const b = body as { error?: string; code?: string } | undefined;
    throw new ApiError(b?.error ?? `${res.status} ${res.statusText}`.trim(), res.status, b?.code);
  }
  return body as T;
}

export const post = <T>(path: string, data: unknown): Promise<T> =>
  request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

const q = encodeURIComponent;

export const api = {
  health: () => request<Health>("/health"),
  repo: () => request<RepoInfo>("/repo"),
  files: () => request<FileEntry[]>("/files"),
  file: (path: string, side: "working" | "baseline" = "working") =>
    request<FileContent>(`/files/content?path=${q(path)}&side=${side}`),
  graph: (level: "program" | "all" = "program") => request<GraphData>(`/graph?level=${level}`),
  impact: (req: ImpactRequest) => post<ImpactResponse>("/impact", req),
  search: (text: string, limit = 15) => request<SearchHit[]>(`/search?q=${q(text)}&limit=${limit}`),
  hazards: () => request<Hazard[]>("/hazards"),
  symbol: (id: string) => request<SymbolInfo>(`/symbol?id=${q(id)}`),
  aiStatus: () => request<AiStatus>("/ai/status"),
  /** Discards saved changes: the protected original under a fresh revision. */
  resetWorkspace: (revision?: string) =>
    request<void>("/workspace/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(revision ? { confirm: true, revision } : { confirm: true }),
    }),
  workspace: () => request<WorkspaceInfo>("/workspace"),
  /** Saves complete file texts as one new revision; 409 `stale` if another save came first. `created`
   * names the files that do not exist yet. */
  saveFiles: (revision: string, changes: Record<string, string>, created: string[] = []) =>
    request<SaveResult>("/workspace/files", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision, changes, ...(created.length ? { created } : {}) }),
    }),
  /** Creates, renames or deletes one source file as a new revision; 409 `stale` like a save. */
  fileOperation: (revision: string, operation: FileOperation) =>
    post<SaveResult>("/workspace/files/operation", { revision, operation }),
  projects: () => fetch("/api/projects").then(json<string[]>),
  /** Imports a folder (relative path → text) or a ZIP for analysis; returns the new project id. */
  importProject: (body: Record<string, string> | Blob) =>
    fetch("/api/projects", {
      method: "POST",
      headers: {
        "Content-Type": body instanceof Blob ? "application/zip" : "application/json",
      },
      body: body instanceof Blob ? body : JSON.stringify({ files: body }),
    }).then(json<{ id: string; mode: string }>),
};

export interface WorkspaceInfo {
  workspaceId: string;
  revision: string;
  /** Saved changes differ from the protected original. */
  modified: boolean;
  /** Files the saved revision has and the original does not, and the reverse. */
  added?: string[];
  removed?: string[];
}

export interface SaveResult {
  workspaceId: string;
  revision: string;
  diagnostics: unknown[];
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => undefined)) as
    (T & { error?: string; code?: string }) | undefined;
  if (!res.ok)
    throw new ApiError(
      body?.error ?? `${res.status} ${res.statusText}`.trim(),
      res.status,
      body?.code,
    );
  return body as T;
}

export interface SseHandlers {
  onEvent: (event: string, data: unknown) => void;
  signal?: AbortSignal;
}

/** POST a JSON body and dispatch each Server-Sent Event as it arrives. */
export async function postSse(path: string, body: unknown, h: SseHandlers): Promise<void> {
  checkSynced(path);
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    ...(h.signal ? { signal: h.signal } : {}),
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    let b: { error?: string; code?: string } | undefined;
    try {
      b = JSON.parse(text) as typeof b;
    } catch {
      b = undefined;
    }
    throw new ApiError(
      b?.error ?? (text || `${res.status} ${res.statusText}`),
      res.status,
      b?.code,
    );
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      dispatch(buf.slice(0, idx), h.onEvent);
      buf = buf.slice(idx + 2);
    }
  }
  if (buf.trim()) dispatch(buf, h.onEvent);
}

function dispatch(block: string, onEvent: SseHandlers["onEvent"]): void {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  if (data.length === 0) return;
  const raw = data.join("\n");
  let parsed: unknown = raw;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // keep raw text
  }
  onEvent(event, parsed);
}

export const explainStream = (req: ExplainRequest, h: SseHandlers) => postSse("/explain", req, h);
