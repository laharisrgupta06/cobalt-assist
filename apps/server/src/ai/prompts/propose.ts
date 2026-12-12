/** propose.v1 / repair.v1 — anchored line edits (strict JSON). */
import type { ChatMessage, JsonSchemaSpec } from "../provider.js";

export const PROPOSE_VERSION = "propose.v1";
export const REPAIR_VERSION = "repair.v1";

export const EDIT_SCHEMA: JsonSchemaSpec = {
  name: "cobol_change",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["rationale", "edits", "risks"],
    properties: {
      rationale: { type: "string" },
      edits: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["file", "startLine", "endLine", "originalText", "replacement"],
          properties: {
            file: { type: "string" },
            startLine: { type: "integer" },
            endLine: { type: "integer" },
            originalText: { type: "string" },
            replacement: { type: "string" },
          },
        },
      },
      risks: { type: "array", items: { type: "string" } },
    },
  },
};

const RULES = [
  "Edit format: each edit replaces lines startLine..endLine of `file` (paths and line numbers exactly as in CONTEXT).",
  "originalText must be the exact current text of those lines (without the `NN|` prefixes), joined with \\n.",
  "replacement holds the new lines joined with \\n (it may have more or fewer lines; to insert, include the original line plus the new ones).",
  "Make the smallest COMPLETE change: change every place needed for the behaviour to stay consistent, especially places listed under HAZARDS.",
  "Prefer existing named constants and counters over literals. Reuse existing data names and conventions.",
  "Column positions do not matter (a formatter fixes them), but write one clause or statement per line.",
  "Never add DISPLAY statements, CALLs to system routines, or new file assignments.",
  "rationale: 2–5 sentences, cite sources as [[FILE:START-END]]. risks: anything a reviewer should double-check.",
].join("\n- ");

export function proposeMessages(input: {
  request: string;
  intent: string;
  impact: string;
  context: string;
}): ChatMessage[] {
  return [
    {
      role: "system",
      content: `You are CobaltAssist. You propose a minimal, complete COBOL change for review.\n- ${RULES}`,
    },
    {
      role: "user",
      content: `CHANGE REQUEST:\n${input.request}\n\nDECLARED INTENT (will be tested):\n${input.intent}\n\nIMPACT ANALYSIS AND HAZARDS:\n${input.impact}\n\nCONTEXT:\n${input.context}`,
    },
  ];
}

export function repairMessages(input: {
  request: string;
  previous: string;
  diagnostics: string;
  context: string;
}): ChatMessage[] {
  return [
    {
      role: "system",
      content: `You are CobaltAssist. Your previous COBOL change failed to compile. Return a corrected, complete set of edits against the ORIGINAL files.\n- ${RULES}`,
    },
    {
      role: "user",
      content: `CHANGE REQUEST:\n${input.request}\n\nPREVIOUS EDITS:\n${input.previous}\n\nGNUCOBOL DIAGNOSTICS (verbatim):\n${input.diagnostics}\n\nCONTEXT (original files):\n${input.context}`,
    },
  ];
}
