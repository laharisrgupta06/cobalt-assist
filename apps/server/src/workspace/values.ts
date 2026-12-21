import type { RepoAnalysis } from "@cobalt/core";

// Work in units of the least significant digit, never binary floating point.
export function neighbors(text: string, whole: number, scale: number, signed = false) {
  if (
    !/^-?\d+(\.\d+)?$/.test(text) ||
    whole + scale > 38 ||
    whole + scale < 1 ||
    whole < 0 ||
    scale < 0
  )
    return [];
  const [a = "", b = ""] = text.split(".");
  if (b.length > scale) return [];
  const n = BigInt(a + b.padEnd(scale, "0"));
  const max = 10n ** BigInt(whole + scale) - 1n,
    min = signed ? -max : 0n;
  return [...new Set([n - 1n, n, n + 1n, min, 0n, max])]
    .filter((x) => x >= min && x <= max)
    .map((x) => {
      const raw = (x < 0n ? -x : x).toString().padStart(scale + 1, "0");
      return (x < 0n ? "-" : "") + (scale ? raw.slice(0, -scale) + "." + raw.slice(-scale) : raw);
    });
}
export function boundaries(a: RepoAnalysis) {
  const cases = [];
  for (const { model: m } of a.programs) {
    const tokens = m.tokens;
    for (let i = Math.max(0, m.procedureStart); i < tokens.length - 3; i++) {
      if (!["IF", "AND", "OR"].includes(tokens[i]!.upper)) continue;
      const field = tokens[i + 1]!.upper;
      const op = tokens[i + 2]!.text;
      if (!["<", ">", "=", "<=", ">="].includes(op)) continue;
      const items = m.data.items.filter((x) => x.name === field);
      const pic = items[0]?.pic;
      if (items.length !== 1 || pic?.category !== "numeric" || items[0]?.usage !== "DISPLAY")
        continue;
      const t = tokens[i + 3]!;
      for (const value of neighbors(
        t.upper === "ZERO" ? "0" : t.text,
        pic.intDigits,
        pic.decDigits,
        pic.signed,
      )) {
        cases.push({
          id: [m.file, i, field, value].join("/"),
          name: field + " " + op + " " + t.text,
          category: "boundary",
          source: t.origin,
          input: { [field]: value },
          expected: null,
          actual: null,
          status: "unbound",
          reason: "Map the field to an input record and supply an assertion before running.",
        });
      }
    }
  }
  return {
    cases,
    limitation: cases.length ? null : "No supported direct numeric comparisons were found.",
  };
}
