/**
 * What this server can compile and run right now, for the execution UI. Derived only from server facts:
 * the project kind, GET /ai/v1/readiness and whether the project server answered. "Isolated" and "Docker
 * unavailable" appear only if the server reports its runner fields; the UI never assumes a runner.
 */
import type { ProposalV1, Readiness, ValidationResult } from "../api/v1";
import type { ValidationRun } from "./useValidation";

export type ExecutionKind =
  | "isolated"
  | "reviewed-only"
  /** An imported project, with Docker: compiled and run, but never compared or accepted. */
  | "standalone"
  | "analysis-only"
  | "compiler-unavailable"
  | "docker-unavailable"
  | "runner-waiting"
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
  /** The reason: in plain words where the code is known, else as the server sent it. */
  detail?: string;
  /** `detail` is quoted from the server, not one of our explanations. */
  quoted?: boolean;
  /** Why an AI proposal cannot be validated at all; null when the server should decide. */
  block: string | null;
  /** Shown beside Validate when the request is allowed but will probably be refused. */
  hint: string | null;
  /** The bundled reviewed sample change can be compiled and run. */
  sample: boolean;
  /** The server compiles the saved revision on its own (POST /execution/compile). */
  compile?: boolean;
  /** Programs of an import that can run on their own (POST /execution/run). */
  programs?: readonly string[];
  /** The server runs a person's unsaved edits in isolation (POST /execution/validate). */
  manual?: boolean;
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
export const REASON: Record<string, string> = {
  disabled: "The isolated runner is not turned on (no reviewed runner image is configured).",
  docker_unavailable: "The Docker command is not available on the server.",
  docker_host: "The server needs a local Docker connection.",
  probe_failed: "The isolated runner did not pass its start-up checks.",
  busy: "The isolated runner is at capacity. Try again in a moment.",
  runner_error: "Docker could not start or control the runner's container.",
  runner_timeout: "The isolated runner took too long to answer.",
  cleanup_failed: "A runner container could not be removed. Check Docker on the server.",
  configuration: "This project's build settings are not supported by the isolated runner.",
  input_limit: "The sources or inputs are too large for the isolated runner.",
  output_limit: "The program produced more output than the isolated runner allows.",
  output_missing: "The program did not write one of its expected output files.",
  output_invalid: "The isolated runner returned output that could not be read.",
};

/** The daemon did not answer: the general runner codes then mean that Docker is not running. */
const reasonText = (reason: string, dockerAvailable?: boolean) =>
  dockerAvailable === false && (reason === "runner_error" || reason === "runner_timeout")
    ? "Docker is installed but not answering. Start Docker, then check again."
    : REASON[reason];

/** Docker is still waking up, or other runs hold the runner. Asking again usually succeeds. */
export const isTransient = (r: Readiness | null) =>
  !!r &&
  !r.aiGeneratedExecution &&
  !r.programRun &&
  (r.reason === "busy" || r.reason === "runner_timeout");

const RETRY_MS = [2000, 4000, 8000, 15000, 30000];
/** When to ask the server again by itself after `attempt` earlier retries; null means stop asking. */
export const recheckDelay = (r: Readiness | null, attempt: number): number | null =>
  isTransient(r) ? (RETRY_MS[attempt] ?? null) : null;

const BROWSE = "Browsing, search, dependency graph, impact and the data dictionary";
const AI = "AI explanations, change proposals and policy reviews (with your consent)";
const EDIT = "Editing, saving and comparing with the original";
/** An imported project has no earlier results, so a change to it can be compiled but not compared. */
export const NOT_COMPARED =
  "An imported project has no reference results, so changes to it cannot be compared.";
/** Shown on every AI suggestion for an imported project: exactly what was and was not checked. */
export function importNote(compiled: ProposalV1["compiled"]): { text: string; color: string } {
  switch (compiled) {
    case "ok":
      return { text: "Compiled in Docker. Its results were not compared.", color: "text-ok" };
    case "failed":
      return { text: "This change does not compile.", color: "text-hazard" };
    case "failed-before":
      return {
        text: "The saved code already does not compile, so this change is not fully checked.",
        color: "text-warn",
      };
    default:
      return {
        text: "Not compiled: imported code is never compiled or run without Docker.",
        color: "text-warn",
      };
  }
}
export const isImport = (x: Execution) => x.kind === "standalone" || x.kind === "analysis-only";
const SAMPLE = "Compiling and testing the bundled reviewed sample change";

const IMPORT_AI =
  "AI explanations and change suggestions (only after you allow it for this project)";

function imported(x: Readiness | null, error: string | null | undefined): Execution {
  const ai = x?.configured ? [IMPORT_AI] : [];
  const common = { block: NOT_COMPARED, hint: null, sample: false };
  if (x?.programRun)
    return {
      ...common,
      kind: "standalone",
      label: "Compile and run",
      tone: "ok",
      why: "This project was imported. Its code is compiled and run only in Docker, without network access or your files. Results are not compared.",
      available: [BROWSE, EDIT, "Compiling the saved code, and running one of its programs", ...ai],
      compile: !!x.standaloneCompilation,
      programs: x.programs ?? [],
    };
  const said = x?.reason ? reasonText(x.reason, x.dockerAvailable) : undefined;
  return {
    ...common,
    kind: "analysis-only",
    label: "Analysis only",
    tone: "warn",
    why: "This project was imported. Its code is never compiled or run without Docker, which this server cannot use now.",
    available: [BROWSE, EDIT, ...ai],
    ...(said
      ? { detail: said }
      : x?.reason || error
        ? { detail: (x?.reason ?? error)!, quoted: true }
        : {}),
  };
}

export function executionOf({ project, readiness, error, projectServer }: Input): Execution {
  if (project === "analysis") return imported(readiness, error);
  if (!readiness)
    return {
      kind: "unknown",
      label: error ? "Execution unknown" : "Checking execution",
      tone: "muted",
      why: error
        ? "The server did not report whether it can compile and run programs."
        : "Asking the server what it can compile and run.",
      available: [BROWSE],
      ...(error ? { detail: error, quoted: true } : {}),
      block: error ? "The server did not report whether it can run programs." : null,
      hint: null,
      sample: false,
    };
  const ai = readiness.configured ? [AI] : [];
  // The IDE offers the sample for Payroll only (see TestsView).
  const offered = project === "payroll";
  const x = readiness;
  const said = x.reason ? reasonText(x.reason, x.dockerAvailable) : undefined;
  const detail = said ? { detail: said } : x.reason ? { detail: x.reason, quoted: true } : {};
  const cobc = x.nativeCompilerAvailable ?? x.compilerAvailable;
  if (x.aiGeneratedExecution)
    return {
      kind: "isolated",
      label: "Isolated execution",
      tone: "ok",
      why: "Changes are compiled and run in the server's isolated runner, away from this machine's files.",
      available: [
        BROWSE,
        EDIT,
        ...ai,
        "Compiling and testing AI proposals and your own edits",
        ...(x.standaloneCompilation ? ["Compiling the saved code on its own"] : []),
      ],
      ...detail,
      block: null,
      hint: null,
      sample: offered,
      compile: !!x.standaloneCompilation,
      manual: true,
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
  if (isTransient(x)) {
    const busy = x.reason === "busy";
    const sample = offered && cobc;
    return {
      kind: "runner-waiting",
      label: busy ? "Runner busy" : "Runner starting",
      tone: "warn",
      why: busy
        ? "The isolated runner is set up, but other runs are using it. This page checks again by itself."
        : "The isolated runner is set up, but Docker is still starting. This page checks again by itself.",
      available: [BROWSE, EDIT, ...ai, ...(sample ? [SAMPLE] : [])],
      ...detail,
      block: null,
      hint: "The isolated runner is not ready yet. Validation may ask you to try again in a moment.",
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
      quoted: true,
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

/** Where the server says it ran the programs; servers without the runner do not say. */
export type RanIn = "docker" | "native";
export const ranIn = (r: ValidationResult | undefined): RanIn | undefined =>
  (r as { executionMode?: RanIn } | undefined)?.executionMode;
export const RAN_IN: Record<RanIn, string> = {
  docker: "isolated Docker runner",
  native: "compiler on the server's own machine",
};

/** The verdict to show: the assessment's top-level one, which also covers business rules. */
export const verdictOf = (run: ValidationRun | null | undefined) =>
  run?.status === "done" ? (run.assessment?.verdict ?? run.result?.verdict) : undefined;

/** What the results were compared with, when it was not the saved code because that does not compile. */
export function comparedWith(r: ReturnType<typeof resultOf>): string | null {
  if (!r?.comparedWith) return null;
  const what =
    r.comparedWith === "original"
      ? "the original project"
      : "your last saved code that did compile";
  return `The saved code does not compile, so this run compared the change with ${what}.`;
}

/**
 * The saved code itself failed to compile, so the server stopped before compiling the change. The verdict is
 * still "compile-failed", but it says nothing about the change.
 */
export function savedCodeBroken(result: ReturnType<typeof resultOf>): boolean {
  const c = result?.compile;
  return !!c && !c.candidate.length && c.baseline.some((r) => !r.ok);
}
