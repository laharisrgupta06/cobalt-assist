/**
 * What this server can compile and run right now, for the execution UI. Derived only from server facts:
 * the project kind, GET /ai/v1/readiness and whether the project server answered. "Isolated" and "Docker
 * unavailable" appear only if the server reports its runner fields; the UI never assumes a runner.
 */
import type { Readiness } from "../api/v1";
import type { ValidationRun } from "./useValidation";

export type ExecutionKind =
  | "isolated"
  | "reviewed-only"
  | "analysis-only"
  | "compiler-unavailable"
  | "docker-unavailable"
  | "unknown";

export interface Execution {
  kind: ExecutionKind;
  /** Short form for the title bar. */
  label: string;
  tone: "ok" | "warn" | "hazard" | "muted";
  /** Why execution is limited (or that it is not). */
  why: string;
  /** What still works in this state. */
  available: string[];
  /** The server's own words, when it gave a reason. */
  detail?: string;
  /** Why an AI proposal cannot be validated at all; null when the server should decide. */
  block: string | null;
  /** Shown beside Validate when the request is allowed but will probably be refused. */
  hint: string | null;
  /** The bundled reviewed sample change can be compiled and run. */
  sample: boolean;
}

interface Input {
  project: "payroll" | "banking" | "analysis";
  /** GET /readiness; null until it answers. */
  readiness: Readiness | null;
  /** The readiness request failed. */
  error?: string | null;
  /** The project server answered (GET /workspace), so its reviewed-patches-only rule applies. */
  projectServer: boolean;
}

/** Plain wording for the runner's reason codes; an unknown code is shown as the server sent it. */
const REASON: Record<string, string> = {
  disabled: "The isolated runner is not turned on (no reviewed runner image is configured).",
  docker_unavailable: "The Docker command is not available on the server.",
  docker_host: "The server needs a local Docker connection.",
  probe_failed: "The isolated runner did not pass its start-up checks.",
  busy: "The isolated runner is at capacity.",
};

const BROWSE = "Browsing, search, dependency graph, impact and the data dictionary";
const AI = "AI explanations, change proposals and policy reviews (with your consent)";
const EDIT = "Editing, saving and comparing with the original";
const SAMPLE = "Compiling and testing the bundled reviewed sample change";

export function executionOf({ project, readiness, error, projectServer }: Input): Execution {
  if (project === "analysis")
    return {
      kind: "analysis-only",
      label: "Analysis only",
      tone: "warn",
      why: "This project was imported. Imported code is never compiled, run or sent to an AI provider on this server.",
      available: [BROWSE, EDIT],
      block: "This is an imported, analysis-only project: its code is not compiled or run here.",
      hint: null,
      sample: false,
    };
  if (!readiness)
    return {
      kind: "unknown",
      label: error ? "Execution unknown" : "Checking execution",
      tone: "muted",
      why: error
        ? "The server did not report whether it can compile and run programs."
        : "Asking the server what it can compile and run.",
      available: [BROWSE],
      ...(error ? { detail: error } : {}),
      block: error ? "The server did not report whether it can run programs." : null,
      hint: null,
      sample: false,
    };
  const ai = readiness.configured ? [AI] : [];
  // The IDE offers the sample for Payroll only (see TestsView).
  const offered = project === "payroll";
  const x = readiness;
  const detail = x.reason ? { detail: REASON[x.reason] ?? x.reason } : {};
  const cobc = x.nativeCompilerAvailable ?? x.compilerAvailable;
  if (x.aiGeneratedExecution)
    return {
      kind: "isolated",
      label: "Isolated execution",
      tone: "ok",
      why: "Changes are compiled and run in the server's isolated runner, away from this machine's files.",
      available: [BROWSE, EDIT, ...ai, "Compiling and testing AI proposals"],
      ...detail,
      block: null,
      hint: null,
      sample: offered,
    };
  if (x.dockerAvailable === false) {
    const sample = offered && cobc;
    return {
      kind: "docker-unavailable",
      label: "Docker unavailable",
      tone: "hazard",
      why: "The isolated runner needs Docker, and the server cannot reach it. AI proposals are not compiled or run until Docker is available.",
      available: [BROWSE, EDIT, ...ai, ...(sample ? [SAMPLE] : [])],
      ...detail,
      block: "Docker is unavailable, so AI proposals cannot be compiled or run.",
      hint: null,
      sample,
    };
  }
  if (!cobc)
    return {
      kind: "compiler-unavailable",
      label: "Compiler unavailable",
      tone: "hazard",
      why: "The server could not start GnuCOBOL (cobc), so nothing can be compiled or run.",
      available: [BROWSE, EDIT, ...ai],
      detail: readiness.compiler,
      block: "The COBOL compiler is unavailable on the server.",
      hint: null,
      sample: false,
    };
  if (projectServer || x.mode === "reviewed-only")
    return {
      kind: "reviewed-only",
      label: "Reviewed samples only",
      tone: "warn",
      why: "Until an isolated runner exists, this server compiles and runs only the bundled change a person has reviewed. It refuses AI proposals and edited code, because running unreviewed code here would not be safe.",
      available: [BROWSE, EDIT, ...ai, ...(offered ? [SAMPLE] : [])],
      ...detail,
      block: null,
      hint: "This server runs only the reviewed sample change, so it will probably refuse this proposal.",
      sample: offered,
    };
  return {
    kind: "unknown",
    label: "Execution rules unknown",
    tone: "muted",
    why: "The compiler is available, but the server did not say which code it may run.",
    available: [BROWSE, ...ai],
    block: null,
    hint: null,
    sample: false,
  };
}

/** A finished run's server result: from the assessment (AI proposals) or directly (the sample change). */
export const resultOf = (run: ValidationRun | null | undefined) =>
  run?.status === "done" ? (run.assessment?.result ?? run.result) : undefined;

/** The verdict to show: the assessment's top-level one, which also covers business rules. */
export const verdictOf = (run: ValidationRun | null | undefined) =>
  run?.status === "done" ? (run.assessment?.verdict ?? run.result?.verdict) : undefined;
