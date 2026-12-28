/** One run of an imported program (POST /execution/run), in words. */
import type { ProgramRun } from "../api/v1";

/** The latest run of one program. `result` exists only when the server returned one. */
export interface ProgramRunState {
  program: string;
  startedAt: string;
  /** The saved code that ran. */
  revision: string;
  status: "running" | "done" | "error" | "refused";
  result?: ProgramRun;
  error?: string;
}

/** How a finished run ended. */
export function outcomeOf(run: ProgramRunState): { text: string; ok: boolean } {
  const r = run.result;
  if (!r) return { text: run.error ?? "The server returned no result.", ok: false };
  if (r.refused) return { text: "Not run: this code must be changed first.", ok: false };
  if (r.build) return { text: "Not run: it does not compile.", ok: false };
  if (r.timedOut) return { text: "Stopped: it was still running at the time limit.", ok: false };
  if (r.truncated) return { text: "Stopped: it printed too much.", ok: false };
  // 128 and above: the system stopped it, for example for touching memory that is not its own.
  if ((r.exitCode ?? 0) >= 128) return { text: `Crashed with exit code ${r.exitCode}.`, ok: false };
  return { text: `Finished with exit code ${r.exitCode ?? "none"}.`, ok: r.ok };
}

const PLACE =
  /^(?:libcob: )?(.+?\.(?:cbl|cob|cobol|cpy|copy)):(\d+): (?:(error|warning): )?(.*)$/gim;
/** Where the program stopped: "libcob: src/A.cbl:12: error: …", or for a crash without "libcob" and "error". */
export function placesIn(stderr: string) {
  return [...stderr.matchAll(PLACE)].map((m) => ({
    file: m[1]!,
    line: Number(m[2]),
    severity: m[3] === "warning" ? ("warning" as const) : ("error" as const),
    message: m[4]!,
  }));
}
