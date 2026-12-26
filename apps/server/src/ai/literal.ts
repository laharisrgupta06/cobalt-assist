import { z } from "zod";
import { requireValid } from "./sessions.js";
import type { ProposalV1 } from "./drafts.js";

type Edit = Omit<ProposalV1["edits"][number], "explanation"> & { explanation?: string };
const MAX_OPTIONS = 32;
const VALUE_LINE = /^( {7,}\d+ +[A-Z0-9-]+ +PIC +[A-Z0-9()]+ +VALUE +)(\d*\.\d+|\d+)(\. *)$/i;

/** Numbers in ordinary decimal VALUE clauses that the candidate added or changed. */
function changedValues(edits: readonly Edit[]) {
  return edits.flatMap((edit, target) => {
    // Do not expose unchanged baseline lines copied into an expanded replacement.
    const normalize = (v: string) => v.trim().replace(/ +/g, " ").toUpperCase();
    const unchanged = new Set(edit.originalText.split("\n").map(normalize));
    return edit.replacement.split("\n").flatMap((line, i) => {
      const m = VALUE_LINE.exec(line);
      if (!m || unchanged.has(normalize(line))) return [];
      return [{ id: `T${target + 1}L${i + 1}`, target, index: i, line, parts: m }];
    });
  });
}

/** Whether a repair limited to one number has anything to choose from. */
export function canRepairNumber(edits: readonly Edit[]): boolean {
  const n = changedValues(edits).length;
  return n > 0 && n <= MAX_OPTIONS;
}

/**
 * A repair that may replace one of those numbers and nothing else. The model picks an ID and a value; it has
 * no authority over formatting, positions or the rest of the candidate, whose edits are kept as they are.
 */
export function literalOptions(edits: readonly Edit[]) {
  requireValid(
    canRepairNumber(edits),
    "Select a bounded candidate containing numeric VALUE clauses",
  );
  const options = changedValues(edits);
  const schema = z.strictObject({
    id: z.enum(options.map((o) => o.id)),
    value: z.string(),
    reason: z.string(),
  });
  return {
    schema,
    catalogue: options.map(({ id, line }) => ({ id, line })),
    resolve: (raw: unknown) => {
      const v = schema.parse(raw),
        o = options.find((x) => x.id === v.id)!;
      requireValid(/^(?:\d{1,16}|\d{0,16}\.\d{1,12})$/.test(v.value), "Expected unsigned decimal");
      // Keep the file's own style: `.35` stays without a leading zero.
      const value = o.parts[2]!.startsWith(".") ? v.value.replace(/^0+(?=\.)/, "") : v.value;
      const line = o.parts[1] + value + o.parts[3];
      requireValid(
        Number(v.value) !== Number(o.parts[2]),
        `${v.id} already has the value ${o.parts[2]}, so this changes nothing. Pick the number that causes the failure`,
      );
      requireValid(line.length <= 72, "The value does not fit in column 72");
      return {
        summary: v.reason,
        assumptions: [],
        warnings: [],
        edits: edits.map((e, i) => ({
          file: e.file,
          startLine: e.startLine,
          endLine: e.endLine,
          originalText: e.originalText,
          explanation: i === o.target ? v.reason : (e.explanation ?? "Retained"),
          replacement:
            i === o.target
              ? e.replacement
                  .split("\n")
                  .map((l, k) => (k === o.index ? line : l))
                  .join("\n")
              : e.replacement,
        })),
      };
    },
  };
}
