/**
 * A business rule in plain words, worked out only from the rule the server will check (its postfix
 * expression), never from the AI's description of it. The two can disagree, and the reviewer has to see
 * the rule that counts. Arithmetic is exact, like the checker's.
 */
import type { Criteria } from "../api/v1";

export type Rule = Criteria["rules"][number];
type Ratio = readonly [bigint, bigint];
type Op = "+" | "-" | "*" | "/" | "min" | "max";
type Node =
  | { kind: "number"; text: string }
  | { kind: "field"; side: string; dataset: string; field: string }
  | { kind: "op"; op: Op; a: Node; b: Node };

const OPS: readonly string[] = ["+", "-", "*", "/", "min", "max"];
const REF = /^(before|after):([^:]+):([^:]+)$/;
const NUMBER = /^-?\d{1,60}(\.\d{1,32})?$/;

/** The expression as a tree, or null when it is not a well-formed postfix expression. */
function parse(tokens: readonly string[]): Node | null {
  const stack: Node[] = [];
  for (const t of tokens) {
    const m = REF.exec(t);
    if (m) stack.push({ kind: "field", side: m[1]!, dataset: m[2]!, field: m[3]! });
    else if (OPS.includes(t)) {
      const b = stack.pop();
      const a = stack.pop();
      if (!a || !b) return null;
      stack.push({ kind: "op", op: t as Op, a, b });
    } else if (NUMBER.test(t)) stack.push({ kind: "number", text: t });
    else return null;
  }
  return stack.length === 1 ? stack[0]! : null;
}

const ratio = (v: string): Ratio => [
  BigInt(v.replace(".", "")),
  10n ** BigInt(v.split(".")[1]?.length ?? 0),
];

/** Exact value, with `known` standing in for every field; null when a field is unknown or on a zero division. */
function valueOf(n: Node, known?: Ratio): Ratio | null {
  if (n.kind === "number") return ratio(n.text);
  if (n.kind === "field") return known ?? null;
  const x = valueOf(n.a, known);
  const y = valueOf(n.b, known);
  if (!x || !y) return null;
  const [a, b] = x;
  const [c, d] = y;
  if (n.op === "+") return [a * d + b * c, b * d];
  if (n.op === "-") return [a * d - b * c, b * d];
  if (n.op === "*") return [a * c, b * d];
  if (n.op === "min") return a * d < c * b ? x : y;
  if (n.op === "max") return a * d > c * b ? x : y;
  if (!c) return null;
  return c < 0n ? [-a * d, -b * c] : [a * d, b * c];
}

/** The number written out, or null when it has no short exact decimal form. */
function exact([n, d]: Ratio): string | null {
  for (let places = 0; places <= 16; places++) {
    const scaled = n * 10n ** BigInt(places);
    if (scaled % d) continue;
    const digits = (scaled < 0n ? -scaled : scaled) / d;
    const s = digits.toString().padStart(places + 1, "0");
    return `${scaled < 0n ? "-" : ""}${places ? `${s.slice(0, -places)}.${s.slice(-places)}` : s}`;
  }
  return null;
}

/** Rounded once, half away from zero, as the checker does. */
function rounded([n, d]: Ratio, scale: number): string {
  const a = n < 0n ? -n : n;
  const units = (2n * a * 10n ** BigInt(scale) + d) / (2n * d);
  const s = units.toString().padStart(scale + 1, "0");
  return `${n < 0n && units ? "-" : ""}${scale ? `${s.slice(0, -scale)}.${s.slice(-scale)}` : s}`;
}

const isZero = (n: Node) => valueOf(n)?.[0] === 0n;
const less = ([a, b]: Ratio, [c, d]: Ratio) => a * d < c * b;
const size = ([n, d]: Ratio): Ratio => [n < 0n ? -n : n, d];

/** `max(x - y, 0)`, in either order: the part of x above y. */
function excess(n: Node): { of: Node; above: Node } | null {
  if (n.kind !== "op" || n.op !== "max") return null;
  const inner = isZero(n.b) ? n.a : isZero(n.a) ? n.b : null;
  return inner?.kind === "op" && inner.op === "-" ? { of: inner.a, above: inner.b } : null;
}

/** A constant times something else, in either order. */
function share(n: Node): { rate: Ratio; rateNode: Node; of: Node } | null {
  if (n.kind !== "op" || n.op !== "*") return null;
  const a = valueOf(n.a);
  const b = valueOf(n.b);
  if (a && !b) return { rate: a, rateNode: n.a, of: n.b };
  if (b && !a) return { rate: b, rateNode: n.b, of: n.a };
  return null;
}

const SIGN: Partial<Record<Op, string>> = { "+": "+", "-": "−", "*": "×", "/": "÷" };

function words(n: Node, dataset: string, inside = false): string {
  const constant = valueOf(n);
  const text = constant && exact(constant);
  if (text) return text;
  if (n.kind === "number") return n.text;
  if (n.kind === "field") {
    const name = n.dataset === dataset ? n.field : `${n.dataset}.${n.field}`;
    return `${n.side === "after" ? "the new" : "the original"} ${name}`;
  }
  const w = (x: Node) => words(x, dataset, true);
  const ex = excess(n);
  if (ex) {
    const s =
      valueOf(ex.of) && !valueOf(ex.above)
        ? `the amount by which ${w(ex.above)} is below ${w(ex.of)}`
        : `the part of ${w(ex.of)} above ${w(ex.above)}`;
    return inside ? `(${s})` : s;
  }
  const part = share(n);
  if (part && less(size(part.rate), [1n, 1n])) {
    const percent = exact([part.rate[0] * 100n, part.rate[1]]);
    if (percent) {
      const how = part.rateNode.kind === "op" ? ` (${infix(part.rateNode)})` : "";
      const s = `${percent}%${how} of ${words(part.of, dataset, false)}`;
      return inside ? `(${s})` : s;
    }
  }
  const s =
    n.op === "min" || n.op === "max"
      ? `the ${n.op === "min" ? "smaller" : "larger"} of ${w(n.a)} and ${w(n.b)}`
      : `${w(n.a)} ${SIGN[n.op]} ${w(n.b)}`;
  return inside ? `(${s})` : s;
}

/** Constants as written, so a rate difference shows both rates. */
function infix(n: Node): string {
  if (n.kind === "number") return n.text;
  if (n.kind === "field") return n.field;
  const part = (x: Node) => (x.kind === "op" ? `(${infix(x)})` : infix(x));
  return SIGN[n.op]
    ? `${part(n.a)} ${SIGN[n.op]} ${part(n.b)}`
    : `the ${n.op === "min" ? "smaller" : "larger"} of ${part(n.a)} and ${part(n.b)}`;
}

const COMPARE: Record<string, string> = {
  "=": "",
  "!=": "anything but ",
  ">": "more than ",
  ">=": "at least ",
  "<": "less than ",
  "<=": "at most ",
};

/** The direction of a change, when the rule alone settles it. */
function direction(n: Node): "up" | "down" | null {
  const sign = (r: Ratio) => (r[0] < 0n ? "down" : "up");
  const constant = valueOf(n);
  if (constant) return sign(constant);
  if (excess(n)) return "up";
  const part = share(n);
  return part && excess(part.of) ? sign(part.rate) : null;
}

/** The same expression with a falling rate or amount written as a positive one. */
function positive(n: Node): Node {
  const flip = (x: Node): Node =>
    x.kind === "op" && x.op === "-"
      ? { ...x, a: x.b, b: x.a }
      : { kind: "number", text: exact(size(valueOf(x)!)) ?? "0" };
  const part = share(n);
  if (!part) return flip(n);
  return { kind: "op", op: "*", a: part.of, b: flip(part.rateNode) };
}

export interface RuleText {
  /** What the server will check. */
  sentence: string;
  /** The rule worked out for one made-up value. */
  example?: string;
  /** Something about the rule that is easy to misread. */
  caution?: string;
}

/** The rule in plain words; null when it cannot be read, so the caller shows only the exact rule. */
export function ruleText(r: Rule): RuleText | null {
  const where = r.when.length
    ? `where the original ${r.when.map((p) => `${p.dataset === r.dataset ? p.field : `${p.dataset}.${p.field}`} ${p.op} ${p.value}`).join(" and ")}`
    : "for every record";
  if (r.mode === "unchanged") return { sentence: `${r.field} must stay the same ${where}.` };
  if (r.mode === "text") {
    const [token = ""] = r.expression;
    const m = REF.exec(token);
    const what = m
      ? words({ kind: "field", side: m[1]!, dataset: m[2]!, field: m[3]! }, r.dataset)
      : JSON.stringify(token);
    return { sentence: `${r.field} must be ${COMPARE[r.op] ?? `${r.op} `}${what} ${where}.` };
  }
  const n = parse(r.expression);
  if (!n) return null;
  const off = /[1-9]/.test(r.tolerance) ? `, give or take ${r.tolerance},` : "";
  const constant = valueOf(n);
  if (r.mode !== "difference")
    return {
      sentence: `${r.field} must be ${COMPARE[r.op] ?? `${r.op} `}${words(n, r.dataset)}${off} ${where}.`,
    };
  if (constant?.[0] === 0n && r.op === "=")
    return { sentence: `${r.field} must stay the same${off} ${where}.` };

  // "At most 100" also allows a fall, and "more than -100" a rise, so those keep the neutral wording.
  const way = direction(n);
  const verb =
    way === "up" && ["=", ">", ">="].includes(r.op)
      ? "go up by"
      : way === "down" && r.op === "="
        ? "go down by"
        : null;
  const shown = verb === "go down by" ? positive(n) : n;
  const amount = `${constant ? "a fixed " : ""}${words(shown, r.dataset)}`;
  const sentence = verb
    ? `${r.field} must ${verb} ${COMPARE[r.op] ?? ""}${amount}${off} ${where}.`
    : `The change in ${r.field} must be ${COMPARE[r.op] ?? ""}${amount}${off} ${where}.`;
  const fixed = constant && less(size(constant), [1n, 1n]) ? exact(size(constant)) : null;
  const caution = fixed
    ? `This is a fixed amount of ${fixed}, not a percentage. If you meant a percentage, do not confirm this policy; ask for the change again.`
    : undefined;
  const example = exampleOf(r, n);
  return { sentence, ...(example ? { example } : {}), ...(caution ? { caution } : {}) };
}

/** Works the rule out just above its threshold: "If PAY-TAXABLE-ANN is 2500000, PAY-TAX-ANN goes up by 2000.00." */
function exampleOf(r: Rule, n: Node): string | undefined {
  const ex = excess(share(n)?.of ?? n);
  if (!ex || ex.of.kind !== "field" || r.op !== "=" || r.when.length) return undefined;
  const above = valueOf(ex.above);
  const threshold = above && exact(above);
  if (!threshold || !/^[1-9]\d+$/.test(threshold)) return undefined;
  const value = BigInt(threshold) + 10n ** BigInt(threshold.length - 2);
  const change = valueOf(n, [value, 1n]);
  if (!change || !change[0]) return undefined;
  const name = ex.of.dataset === r.dataset ? ex.of.field : `${ex.of.dataset}.${ex.of.field}`;
  return `If ${name} is ${value}, ${r.field} goes ${change[0] < 0n ? "down" : "up"} by ${rounded(size(change), r.scale)}.`;
}
