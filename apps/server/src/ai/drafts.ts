import { z } from "zod";
import { randomUUID } from "node:crypto";
import { checkColumns, splitLines, unifiedDiff, analyzeImpact, seedsForLines } from "@cobalt/core";
import { cobol, semanticChanges } from "./language.js";
import { digest, requireInput, requireValid } from "./sessions.js";
import { selection } from "./grounding.js";
import type { Draft, MessageRequest } from "./contracts.js";
import { impactSummary } from "./tasks/change.js";
import { legacyIntent, type Criteria, type Assessment } from "./criteria.js";
import { quotedEnd, withoutLineNumbers, withoutMargins } from "./anchors.js";
import { canRepairNumber } from "./literal.js";
import { candidateProblem } from "./candidate.js";
import { looseText } from "./repair.js";
import { newSourceProblem } from "../workspace/source-paths.js";
import type { Services } from "../services.js";

export const editsZ = z.strictObject({
  summary: z.string(),
  warnings: z.array(z.string()),
  assumptions: z.array(z.string()),
  edits: z
    .array(
      z.strictObject({
        file: z.string(),
        startLine: z.number().int().positive(),
        endLine: z.number().int().nonnegative(),
        originalText: z.string(),
        replacement: z.string(),
        explanation: z.string(),
      }),
    )
    .min(1)
    .max(40),
});
export interface ProposalV1 extends Draft {
  targets?: MessageRequest["targets"];
  conversationId: string;
  criteria: Criteria;
  scope: string[];
  newFiles: string[];
  parentId?: string;
  repairs: number;
  history: string[];
  semantic: ReturnType<typeof semanticChanges>;
  impact: ReturnType<typeof impactSummary>;
  /** A repair limited to one number (`repairMode: "numeric_literal"`) has a number to choose from. */
  numberRepair?: boolean;
  validation?: Assessment;
  /** What the compiler said about this edit in the isolated runner. Absent when nothing asked it. */
  compiled?: import("../services.js").EditCheck["compiled"];
  /** The compiler's first error in this edit, when it does not compile. */
  compileError?: string;
  /** It repairs saved code that does not compile, so a run compares it with the last code that did. */
  fixesSaved?: boolean;
  /** What decides which changed results are expected. Absent when the request did not say. */
  expectation?: import("./rule-draft.js").Expectation;
  selection?: MessageRequest["selection"];
  filePath?: string;
}
export function allowed(s: Services, m: MessageRequest, parent?: ProposalV1) {
  const existing = parent?.scope ?? m.scope ?? (m.filePath ? [m.filePath] : []);
  const fresh = parent?.newFiles ?? m.newFiles ?? [];
  const ws = s.repo.workspace;
  const files = s.repo.analysis.files;
  requireInput(
    existing.length + fresh.length,
    "Open a file first, or name one in your message, such as @src/NAME.cbl.",
  );
  requireValid(
    new Set(fresh.map((f) => f.toLowerCase())).size === fresh.length,
    "Duplicate new paths",
  );
  for (const f of existing) requireValid(Object.hasOwn(files, f), "Unknown source " + f);
  for (const f of fresh) {
    const others = [...Object.keys(files), ...fresh.filter((x) => x !== f)];
    const problem = newSourceProblem(f, ws.manifest, others, [ws.baseline, ws.working]);
    requireValid(!problem, problem ?? "");
  }
  return {
    scope: existing,
    newFiles: fresh,
    filePath: parent ? parent.filePath : m.filePath,
    selection: parent ? parent.selection : m.selection,
  };
}
// Only adjust a plain fixed-format declaration when the name alone changes.
function alignRename(original: string, replacement: string) {
  const declaration =
    /^([ 0-9]{6} +(?:0[1-9]|[1-4][0-9]|77) +)([A-Z0-9][A-Z0-9-]*)( +)(PIC(?:TURE)? +[^\r\n]*)$/i;
  const before = declaration.exec(original),
    after = declaration.exec(replacement);
  if (
    !before ||
    !after ||
    before[1] !== after[1] ||
    before[2] === after[2] ||
    before[4] !== after[4]
  )
    return replacement;
  const gap = before[2]!.length + before[3]!.length - after[2]!.length;
  requireValid(gap > 0, "Rename leaves no space before PIC. Choose a shorter name.");
  return after[1]! + after[2]! + " ".repeat(gap) + after[4]!;
}
export function draft(
  s: Services,
  conversationId: string,
  m: MessageRequest,
  criteria: Criteria,
  output: unknown,
  parent?: ProposalV1,
  repair = false,
): ProposalV1 {
  const limits = allowed(s, m, parent);
  const range = selection(s.repo, { ...m, ...limits });
  const files = { ...s.repo.analysis.files };
  const body = editsZ.parse(output);
  for (const f of limits.newFiles) files[f] = "";
  let untagged = false;
  for (const e of body.edits) {
    requireValid(
      [...limits.scope, ...limits.newFiles].includes(e.file),
      "Edit outside reviewed scope",
    );
    const lines = splitLines(files[e.file]!);
    requireValid(
      e.startLine <= lines.length + 1 && e.endLine >= e.startLine - 1 && e.endLine <= lines.length,
      "Invalid anchor range",
    );
    if (limits.newFiles.includes(e.file))
      requireValid(
        e.startLine === 1 && e.endLine === 0 && !e.originalText,
        "Use insertion for new files",
      );
    const inSelection = () =>
      requireValid(
        !range ||
          e.file !== range.file ||
          (e.startLine >= range.start && e.startLine <= range.end + 1 && e.endLine <= range.end),
        "Edit outside selected lines",
      );
    inSelection();
    // Models sometimes copy the prompt's line numbers, or count the lines they quote wrongly.
    const plain = (text: string) =>
      withoutMargins(lines, withoutLineNumbers(text.replace(/\r\n/g, "\n")));
    e.originalText = plain(e.originalText);
    e.replacement = plain(e.replacement);
    // The lines as the model saw them: without tags outside the code columns, otherwise exact.
    const shown = withoutMargins(lines, lines.join("\n")).split("\n");
    const end = quotedEnd(shown, e.startLine, e.originalText);
    if (end !== undefined && end !== e.endLine) {
      e.endLine = end;
      inSelection();
    }
    requireValid(
      !e.replacement.includes("\u0000") &&
        !e.replacement.split("\n").some((line) => /^.{6}-/.test(line) && line.length > 72),
      "Invalid continuation or NUL",
    );
    const actual = shown.slice(e.startLine - 1, e.endLine).join("\n");
    const supplied = e.originalText;
    if (
      actual !== supplied &&
      parent?.edits.some(
        (old) =>
          old.file === e.file &&
          old.startLine === e.startLine &&
          old.endLine === e.endLine &&
          old.replacement === supplied,
      )
    )
      requireValid(
        false,
        "Anchor mismatch: use baseline originalText, not the previous replacement",
      );
    // Only normalize whitespace in ordinary code lines at the exact requested position.
    const ordinary = (line: string) =>
      /^ {7}/.test(line) && !line.includes("'") && !line.includes('"');
    const expected = actual.split("\n"),
      given = supplied.split("\n");
    requireValid(
      actual === supplied ||
        (expected.length === given.length &&
          expected.every(
            (line, i) =>
              line === given[i] ||
              (ordinary(line) &&
                /^ *[A-Za-z0-9]/.test(given[i]!) &&
                line.trim() === given[i]!.trim()),
          )),
      `Anchor mismatch at ${e.file} line ${e.startLine}: originalText is not an exact copy of lines ${e.startLine}-${e.endLine}`,
    );
    e.originalText = lines.slice(e.startLine - 1, e.endLine).join("\n");
    untagged ||= e.originalText !== actual;
    const replacements = e.replacement.split("\n");
    if (replacements.length === expected.length)
      e.replacement = replacements.map((line, i) => alignRename(expected[i]!, line)).join("\n");
    requireValid(
      lines.length * (lines.length + e.replacement.split("\n").length) < 12_000_000,
      "File too large for line diff",
    );
  }
  const { changes, results } = cobol.apply(files, body.edits);
  requireValid(
    results.every((r) => r.status === "applied"),
    "Invalid or overlapping edits",
  );
  const originals: Record<string, string> = {};
  let diff = "";
  for (const [f, content] of Object.entries(changes)) {
    const original = files[f]!;
    requireValid(
      content.trim() && content !== original.replace(/\r\n/g, "\n"),
      "Empty or unchanged edit",
    );
    // Imported sources may already use columns the formatter does not. Only lines the edit wrote must comply.
    const kept = new Set(splitLines(original)),
      now = splitLines(content);
    const issues = checkColumns(content).filter((i) => !kept.has(now[i.line - 1]!));
    requireValid(!issues.some((i) => i.severity === "error"), "Invalid fixed-format columns");
    if (original.includes("\r\n")) changes[f] = content.replace(/\n/g, "\r\n");
    originals[f] = original;
    diff += unifiedDiff(f, original, changes[f]!);
  }
  const hash = digest(Object.entries(changes).sort());
  // A repair that only moves spaces or line breaks would fail the same way.
  const loose = digest(
    Object.entries(changes)
      .map(([f, text]) => [f, looseText(text)])
      .sort(),
  );
  requireValid(
    !parent?.history.includes(hash) && !(repair && parent?.history.includes(loose)),
    "Repeated proposal: this is the code that already failed",
  );
  const a = s.repo.analysis;
  const problem = candidateProblem(a, s.repo.workspace.manifest, changes, parent?.changes);
  requireValid(!problem, problem ?? "");
  const seeds = body.edits.flatMap((e) => [
    ...seedsForLines(a.graph, e.file, [e.startLine, e.endLine]),
    ...a.copybooks.filter((x) => x.file === e.file).map((x) => "copybook:" + x.name),
  ]);
  return {
    ...limits,
    targets: parent?.targets ?? m.targets,
    ...body,
    id: randomUUID(),
    workspaceId: s.repo.workspace.id,
    conversationId,
    revision: m.revision,
    instruction: m.instruction,
    criteria,
    intent: legacyIntent(criteria),
    changes,
    originals,
    diff,
    warnings: [
      ...body.warnings,
      ...results.flatMap((r) => r.formatterNotes),
      ...(untagged
        ? ["Changed lines lose their tags in columns 1-6 and 73-80, which are not code."]
        : []),
      "Structural comparison does not establish equivalence.",
    ],
    impact: impactSummary(analyzeImpact(a.graph, seeds, a.hazards)),
    semantic: semanticChanges(a, changes),
    status: "pending",
    numberRepair: canRepairNumber(body.edits),
    parentId: parent?.id,
    history: [...(parent?.history ?? []), hash, loose],
    repairs: (parent?.repairs ?? 0) + Number(repair),
    requiredValidation: ["compile", "regression", ...(criteria.rules.length ? ["assertions"] : [])],
  };
}
