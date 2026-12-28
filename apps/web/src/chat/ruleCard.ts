/**
 * The rule card's state: what the AI thinks an edit should change, in a form a person can correct, and
 * back into the criteria that the server checks a run against. Pure, so it can be tested without a page.
 */
import type { AiStatus, Criteria, RuleDraft } from "../api/v1";
import { everyRecord } from "../ide/ownEdits";
import type { Rule } from "../ide/ruleText";
import type { UserItem } from "./reducer";

type Catalogue = AiStatus["catalogue"];
type Predicate = Rule["when"][number];
/** What the card can choose from: outputs, and input files whose original values a rule may read. */
export type Sources = Pick<AiStatus, "catalogue" | "inputs">;

/** The server accepts no more than this in the AI's rule either. */
export const MAX_CONDITIONS = 4;

export interface Condition {
  /** `DATASET.FIELD`, or empty until one is chosen. */
  field: string;
  op: Predicate["op"];
  value: string;
}

export interface Check {
  /** The output that is checked, as `DATASET.FIELD`. */
  field: string;
  /** "value": becomes `value`. "original": becomes the original value of `from`. "other": kept as it is. */
  kind: "value" | "original" | "other";
  value: string;
  from: string;
  /** The drafted rule. A check of kind "other" is shown in words and cannot be edited here. */
  rule?: Rule;
  /** A drafted rule that is not limited to the card's conditions, and must stay that way. */
  ownRecords?: boolean;
}

export interface RuleCardState {
  description: string;
  conditions: Condition[];
  /** Outputs that may change, as `DATASET.FIELD` or `DATASET.*` for a report. */
  mayChange: string[];
  checks: Check[];
}

/**
 * The files that writing a /policy rule may change: those the developer attached or named. The request also
 * lists files that were only read for the rule, so a saved conversation falls back to the open file.
 */
export function writableFiles(
  { request }: Pick<RuleDraft, "request">,
  asked?: Pick<UserItem, "filePath" | "scope">,
): string[] {
  if (asked?.scope?.length) return asked.scope;
  const file = asked?.filePath ?? request.filePath;
  return file ? [file] : (request.scope ?? []);
}

const id = (dataset: string, field: string) => `${dataset}.${field}`;
const split = (key: string) => {
  const dot = key.indexOf(".");
  return { dataset: key.slice(0, dot), field: key.slice(dot + 1) };
};
const samePredicates = (a: readonly Predicate[], b: readonly Predicate[]) =>
  a.length === b.length &&
  a.every((p, i) => {
    const q = b[i]!;
    return p.dataset === q.dataset && p.field === q.field && p.op === q.op && p.value === q.value;
  });
/** Such a rule keeps a field as it is, or compares two new values. It does not say what may change. */
const setsValue = (c: Check) =>
  c.kind !== "other" || (c.rule?.mode !== "unchanged" && c.rule?.mode !== "relationship");

export function blankCard(instruction: string): RuleCardState {
  return {
    description: instruction.replace(/^\s*\/\w+\s*/, "").trim(),
    conditions: [{ field: "", op: "=", value: "" }],
    mayChange: [],
    checks: [{ field: "", kind: "value", value: "", from: "" }],
  };
}

export function cardOf(criteria: Criteria, { catalogue }: Sources): RuleCardState {
  const { intent, rules } = criteria;
  const scope = "scope" in intent ? intent.scope : [];
  const all = everyRecord(catalogue);
  const conditions = all && samePredicates(scope, [all]) ? [] : scope;
  return {
    description: intent.description,
    conditions: conditions.map((p) => ({
      field: id(p.dataset, p.field),
      op: p.op,
      value: p.value,
    })),
    mayChange:
      "expectChange" in intent
        ? intent.expectChange.flatMap((x) => x.fields.map((f) => id(x.dataset, f)))
        : [],
    checks: rules.map((rule): Check => {
      const [token = "", ...more] = rule.expression;
      const from = /^before:([^:]+):([^:]+)$/.exec(token);
      const plain =
        (rule.mode === "value" || rule.mode === "text") &&
        rule.op === "=" &&
        !more.length &&
        !/[1-9]/.test(rule.tolerance) &&
        !token.startsWith("after:");
      return {
        field: id(rule.dataset, rule.field),
        kind: !plain ? "other" : from ? "original" : "value",
        value: plain && !from ? token : "",
        from: plain && from ? id(from[1]!, from[2]!) : "",
        rule,
        ...(samePredicates(rule.when, conditions) ? {} : { ownRecords: true }),
      };
    }),
  };
}

const fieldOf = (sources: Catalogue, key: string) => {
  const { dataset, field } = split(key);
  return sources.find((d) => d.name === dataset)?.fields.find((f) => f.name === field);
};
/** Display formats such as Z,ZZ9.99 hold text to the server, although their name says "numeric". */
export const isNumber = (pic: string) => /\bnumeric\b(?!-)/.test(pic);

/** What was typed, as the server compares it: `1,000.00` is a number and `"REJECT"` a text. */
function literal(typed: string, pic: string): string | null {
  const v = typed.trim();
  if (!isNumber(pic)) return v.replace(/^(["'])(.*)\1$/, "$2") || null;
  const plain = /^-?\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(v) ? v.replace(/,/g, "") : v;
  return /^-?\d+(\.\d+)?$/.test(plain) ? plain : null;
}

/** Outputs that may change: the chosen ones, and those that a check gives a new value. */
export function changing(card: RuleCardState): string[] {
  const checked = card.checks.filter((c) => c.field && setsValue(c)).map((c) => c.field);
  return [...new Set([...card.mayChange, ...checked])];
}

/** Outputs that may change to anything, because no check says what they must become. */
export const unchecked = (card: RuleCardState): string[] =>
  changing(card).filter((f) => !card.checks.some((c) => c.field === f));

/** The criteria to confirm, or what is still missing. */
export function criteriaOf(
  card: RuleCardState,
  { catalogue, inputs }: Sources,
  drafted?: Criteria,
): { criteria: Criteria; problem?: undefined } | { criteria?: undefined; problem: string } {
  const originals = [...catalogue, ...inputs];
  const description = card.description.trim();
  if (!description) return { problem: "Say what the rule is." };
  const conditions: Predicate[] = [];
  for (const c of card.conditions) {
    const f = fieldOf(originals, c.field);
    if (!f) return { problem: "Choose a field for each condition, or remove the condition." };
    const value = literal(c.value, f.pic);
    if (value === null)
      return {
        problem: isNumber(f.pic)
          ? `${f.name} is a number. Enter digits only, such as 1000.00.`
          : `Enter a value for ${f.name}.`,
      };
    conditions.push({ ...split(c.field), op: c.op, value });
  }
  const all = everyRecord(catalogue);
  if (!conditions.length && !all) return { problem: "Add at least one condition." };
  if (!card.checks.some(setsValue))
    return { problem: "Add a check that says what a changed field must become." };

  const used = new Set(card.checks.flatMap((c) => (c.kind === "other" && c.rule?.id) || []));
  let next = 0;
  const freshId = () => {
    do next++;
    while (used.has("R" + next));
    return "R" + next;
  };
  const rules: Rule[] = [];
  for (const c of card.checks) {
    const when = c.ownRecords ? c.rule!.when : conditions;
    if (c.kind === "other") {
      rules.push({ ...c.rule!, when });
      continue;
    }
    const f = fieldOf(catalogue, c.field);
    if (!f) return { problem: "Choose a field for each check, or remove the check." };
    let token: string;
    if (c.kind === "original") {
      const from = fieldOf(originals, c.from);
      if (!from) return { problem: `Choose the original field that ${f.name} goes back to.` };
      if (isNumber(from.pic) !== isNumber(f.pic))
        return { problem: `${from.name} and ${f.name} do not hold the same kind of value.` };
      const { dataset, field } = split(c.from);
      token = `before:${dataset}:${field}`;
    } else {
      const value = literal(c.value, f.pic);
      if (value === null)
        return {
          problem: isNumber(f.pic)
            ? `${f.name} is a number. Enter digits only, such as 1000.00.`
            : `Say what ${f.name} must become.`,
        };
      token = value;
    }
    rules.push({
      ...split(c.field),
      id: freshId(),
      description: `${f.name}: ${description}`,
      mode: isNumber(f.pic) ? "value" : "text",
      op: "=",
      expression: [token],
      when,
      tolerance: "0",
      scale: 2,
    });
  }
  const fields = new Map<string, string[]>();
  for (const key of changing(card)) {
    const { dataset, field } = split(key);
    fields.set(dataset, [...(fields.get(dataset) ?? []), field]);
  }
  return {
    criteria: {
      intent: {
        ...(drafted?.intent.kind === "bug_fix"
          ? drafted.intent
          : { kind: "business_rule_change" as const }),
        description,
        scope: conditions.length ? conditions : [all!],
        expectChange: [...fields].map(([dataset, list]) => ({ dataset, fields: list })),
      },
      rules,
      examples: drafted?.examples.length ? drafted.examples : [description],
      assumptions: drafted?.assumptions ?? [],
    },
  };
}
