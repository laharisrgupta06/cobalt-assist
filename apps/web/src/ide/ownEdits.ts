/**
 * What a person expects their own edits to change, turned into the intent the server compares against.
 * Pure: datasets and fields come from the server's catalogue, and nothing is guessed from the code.
 */
import type { IntentSpec } from "@cobalt/core";
import type { AiStatus } from "../api/v1";

export type Catalogue = AiStatus["catalogue"];
type Predicate = IntentSpec["scope"][number];
export const OPS: readonly Predicate["op"][] = [">", ">=", "<", "<=", "=", "!="];

export interface Expectation {
  /** "nothing": every output must stay the same. "some": only the chosen fields may change. */
  kind: "nothing" | "some";
  /** Chosen outputs as `DATASET.FIELD`, or `DATASET.*` for a report. */
  outputs: string[];
  /** The records expected to change; null means every record. */
  where: Predicate | null;
}

export const NOTHING: Expectation = { kind: "nothing", outputs: [], where: null };

const isNumeric = (pic: string) => /\bnumeric\b/.test(pic);

/** A condition every record meets. The server requires one even when no output may change. */
export function everyRecord(catalogue: Catalogue): Predicate | null {
  const ds = catalogue.find((d) => !d.report && d.key && d.fields.some((f) => f.name === d.key));
  const key = ds?.fields.find((f) => f.name === ds.key);
  if (!ds || !key) return null;
  return isNumeric(key.pic)
    ? { dataset: ds.name, field: key.name, op: ">=", value: "0" }
    : { dataset: ds.name, field: key.name, op: ">=", value: "" };
}

/** The intent to send, or what is still missing. */
export function intentOf(
  x: Expectation,
  catalogue: Catalogue,
): { intent: IntentSpec; problem?: undefined } | { intent?: undefined; problem: string } {
  const all = everyRecord(catalogue);
  if (x.kind === "nothing")
    return all
      ? { intent: { description: "No output should change.", scope: [all], expectChange: [] } }
      : { problem: "This project has no output records to compare." };
  if (!x.outputs.length) return { problem: "Choose at least one output that may change." };
  if (x.where) {
    const { dataset, field, value } = x.where;
    const f = catalogue.find((d) => d.name === dataset)?.fields.find((y) => y.name === field);
    if (!f) return { problem: "Choose a field for the condition." };
    if (!value.trim()) return { problem: "Enter a value for the condition." };
    if (isNumeric(f.pic) && !/^-?\d+(\.\d+)?$/.test(value.trim()))
      return { problem: `${field} is a number. Enter digits only, such as 3000000 or 12.50.` };
  }
  const scope = x.where ? { ...x.where, value: x.where.value.trim() } : all;
  if (!scope) return { problem: "This project has no output records to compare." };
  const fields = new Map<string, string[]>();
  for (const o of x.outputs) {
    const dot = o.indexOf(".");
    const name = o.slice(0, dot);
    fields.set(name, [...(fields.get(name) ?? []), o.slice(dot + 1)]);
  }
  const which = x.where
    ? `records where ${scope.field} ${scope.op} ${scope.value}`
    : "every record";
  return {
    intent: {
      description: `Only ${x.outputs.join(", ")} should change, for ${which}.`,
      scope: [scope],
      expectChange: [...fields].map(([dataset, f]) => ({ dataset, fields: f })),
    },
  };
}

/** The edits still are exactly the texts a run used. */
export const sameEdits = (a: Record<string, string> | undefined, b: Record<string, string>) =>
  !!a &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([f, text]) => b[f] === text);
