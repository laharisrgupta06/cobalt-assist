import { z } from "zod";
import { requireValid } from "./sessions.js";
import type { Target } from "./constrained.js";
import type { ProposalV1 } from "./drafts.js";

// Enumerate only ordinary decimal VALUE clauses in approved candidate replacements.
// The model has no authority over formatting, offsets, or the rest of the edit.
export function literalOptions(
  ts: Target[],
  edits: Pick<ProposalV1["edits"][number], "file" | "startLine" | "endLine" | "replacement">[],
) {
  const options = ts.flatMap((t) => {
    const edit = edits.find(
      (e) => e.file === t.file && e.startLine === t.startLine && e.endLine === t.endLine,
    );
    if (!edit) return [];
    // Do not expose unchanged baseline lines copied into an expanded replacement.
    const normalize = (v: string) => v.trim().replace(/ +/g, " ").toUpperCase();
    const unchanged = new Set(t.originalText.split("\n").map(normalize));
    return edit.replacement.split("\n").flatMap((line, i) => {
      const m = /^( {7,}\d+ +[A-Z0-9-]+ +PIC +[A-Z0-9()]+ +VALUE +)(\d*\.\d+|\d+)(\. *)$/i.exec(
        line,
      );
      if (!m || unchanged.has(normalize(line))) return [];
      return [
        {
          id: t.targetId + "L" + (i + 1),
          targetId: t.targetId,
          line,
          old: m[2]!,
          replace: (value: string) => {
            requireValid(
              /^(?:\d{1,16}|\d{0,16}\.\d{1,12})$/.test(value),
              "Expected unsigned decimal",
            );
            const lines = edit.replacement.split("\n");
            lines[i] = m[1] + value + m[3];
            requireValid(lines[i]!.length <= 72 && value !== m[2], "Invalid literal replacement");
            return lines.join("\n");
          },
        },
      ];
    });
  });
  requireValid(
    options.length && options.length <= 32,
    "Select a bounded candidate containing numeric VALUE clauses",
  );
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
      return {
        scopeExpansionRequired: false,
        reason: v.reason,
        edits: [{ targetId: o.targetId, replacement: o.replace(v.value) }],
      };
    },
  };
}
