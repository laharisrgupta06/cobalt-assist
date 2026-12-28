/**
 * `/fix` when no failed AI change is waiting: it works on the saved code. The compiler says whether there is
 * anything to repair, and the last saved code that compiled shows what was changed since. No model decides that.
 */
import { splitLines, unifiedDiff } from "@cobalt/core";
import type { SavedCheck, Services } from "../services.js";
import { withoutMargins } from "./anchors.js";
import type { MessageRequest } from "./contracts.js";
import { changedLines } from "./repair.js";
import { requireInput } from "./sessions.js";

const MAX_ERRORS = 6;
const MAX_FILES = 6;
const MAX_CHANGES = 60;

export interface SavedFault {
  /** The sources that a repair may change: those with errors, then those changed since they compiled. */
  files: string[];
  /** The compiler's messages, each with its file and line. */
  errors: string[];
  /** The lines that changed since the code last compiled, before (-) and now (+). */
  changes: string[];
  /** Where to look in the saved code. */
  places: { file: string; line: number }[];
}

/** What the developer typed after the command. */
export const problemOf = (instruction: string) => instruction.replace(/^\/fix\b/i, "").trim();

const EXAMPLE = "such as /fix The total is printed twice.";

/** What is wrong with the saved code, or a note that the described problem has to be handled as a change. */
export async function savedFault(
  s: Services,
  m: MessageRequest,
  signal: AbortSignal,
): Promise<{ fault: SavedFault } | { note: string }> {
  const checked: SavedCheck = (await s.checkSaved?.(signal)) ?? {
    compiled: "unchecked",
    errors: [],
    detail: "the isolated runner is not set up.",
  };
  if (checked.compiled !== "failed") {
    const ok = checked.compiled === "ok";
    const said = ok
      ? "No compile errors found."
      : "The saved code was not compiled: " + checked.detail;
    requireInput(problemOf(m.instruction), `${said} Describe what's wrong, ${EXAMPLE}`);
    return { note: said + " This is handled as a change." };
  }
  const now = s.repo.analysis.files;
  const before = (await s.lastWorking?.(signal))?.files;
  const edited = before ? Object.keys(now).filter((f) => before[f] !== now[f]) : [];
  const places = checked.errors.flatMap(({ file, line }) =>
    file && line && Object.hasOwn(now, file) ? [{ file, line }] : [],
  );
  const changes: string[] = [];
  for (const file of edited) {
    // As the model sees the source: without the tags beside the code.
    const code = (text: string) => withoutMargins(splitLines(text), splitLines(text).join("\n"));
    const diff = unifiedDiff(file, code(before![file] ?? ""), code(now[file]!), 0);
    changes.push(file, ...changedLines(diff));
    for (const [, line] of diff.matchAll(/^@@ -\S+ \+(\d+)/gm))
      places.push({ file, line: Math.max(1, Number(line)) });
  }
  const errors = checked.errors
    .slice(0, MAX_ERRORS)
    .map((e) => [e.file, e.line, " " + e.message].filter(Boolean).join(":").trim().slice(0, 240));
  const files = [...new Set([...places.map((p) => p.file), ...edited, ...(m.scope ?? [])])];
  if (!files.length && m.filePath) files.push(m.filePath);
  requireInput(
    files.length,
    `The saved code does not compile: ${errors[0]}. Open the file to repair, then send /fix again.`,
  );
  return {
    fault: {
      files: files.slice(0, MAX_FILES),
      errors,
      changes: changes.slice(0, MAX_CHANGES),
      places,
    },
  };
}
