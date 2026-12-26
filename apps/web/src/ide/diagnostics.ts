/**
 * Compiler diagnostics from a validation run, placed on the editor only when the editor shows exactly the
 * text cobc compiled (otherwise line numbers could point at the wrong code, so nothing is shown).
 */
import { resultOf } from "./execution";
import type { CompileResult } from "../api/v1";
import type { SavedCompile } from "./useRunner";
import type { ValidationRun } from "./useValidation";

export interface LineDiagnostic {
  severity: "error" | "warning" | "info";
  message: string;
  line: number;
}

/**
 * `value` is the editor text for `file`. For a file the proposal changed, the compiled text is the
 * proposal's version; for any other file it is the server copy, so it matches only when the browser has
 * no local edits to it.
 */
export function runDiagnostics(
  run: ValidationRun | null,
  file: string,
  value: string | undefined,
  locallyEdited: boolean,
): LineDiagnostic[] {
  const result = resultOf(run);
  if (!run || !result || value === undefined) return [];
  const changed = run.changes?.[file];
  const matches = changed !== undefined ? changed === value : !locallyEdited;
  return matches ? forFile(result.compile.candidate, file) : [];
}

/** The same for a compile of the saved revision: shown only on files without unsaved edits. */
export const savedDiagnostics = (
  c: SavedCompile | null,
  file: string,
  locallyEdited: boolean,
): LineDiagnostic[] => (c?.results && !locallyEdited ? forFile(c.results, file) : []);

/** The saved compile, when it is newer than the latest validation run; otherwise null. */
export const latestCompile = (c: SavedCompile | null, run: ValidationRun | null) =>
  c && (!run || c.startedAt > run.startedAt) ? c : null;

function forFile(builds: readonly CompileResult[], file: string): LineDiagnostic[] {
  const out: LineDiagnostic[] = [];
  for (const b of builds)
    for (const d of b.diagnostics)
      if (d.file === file && d.line)
        out.push({
          severity:
            d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info",
          message: `${d.message}${d.context ? ` (${d.context})` : ""} · cobc, ${b.executable}`,
          line: d.line,
        });
  // The same diagnostic is reported once per executable that includes a copybook.
  const seen = new Set<string>();
  return out.filter((d) => {
    const k = `${d.line}:${d.severity}:${d.message.split(" · ")[0]}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
