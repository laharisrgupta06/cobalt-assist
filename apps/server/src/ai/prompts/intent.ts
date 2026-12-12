/** intent.v1 — change request → testable behaviour contract (strict JSON). */
import type { ChatMessage, JsonSchemaSpec } from "../provider.js";

export const INTENT_VERSION = "intent.v1";

export const OPS = [">", ">=", "<", "<=", "=", "!="] as const;

export function intentSchema(datasets: string[]): JsonSchemaSpec {
  return {
    name: "change_intent",
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["description", "scope", "expectChange"],
      properties: {
        description: { type: "string" },
        scope: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["dataset", "field", "op", "value"],
            properties: {
              dataset: { type: "string", enum: datasets },
              field: { type: "string" },
              op: { type: "string", enum: [...OPS] },
              value: { type: "string" },
            },
          },
        },
        expectChange: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["dataset", "fields"],
            properties: {
              dataset: { type: "string", enum: datasets },
              fields: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    },
  };
}

export function intentMessages(request: string, catalogue: string): ChatMessage[] {
  return [
    {
      role: "system",
      content: [
        "You are CobaltAssist. Turn a change request for a COBOL batch system into a testable behaviour contract.",
        "The system will run the old and new code on the same inputs and compare every output record field by field.",
        "- description: one sentence restating the intended behaviour change.",
        '- scope: predicates over BASELINE output fields that select exactly the records whose values should change (AND-ed). Values are plain numbers without separators, e.g. "3000000".',
        '- expectChange: for each output dataset that should change, the fields that may change for in-scope records. Use ["*"] for report datasets (no record layout).',
        "- Everything not listed must stay identical. Use only dataset and field names from the CATALOGUE.",
      ].join("\n"),
    },
    { role: "user", content: `CHANGE REQUEST:\n${request}\n\nCATALOGUE:\n${catalogue}` },
  ];
}
