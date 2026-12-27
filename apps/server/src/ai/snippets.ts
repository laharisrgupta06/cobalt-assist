/**
 * Turns the source labels in an explanation (S1, S2 … of the prompt) into `[[FILE:START-END]]` citations.
 * Models write the labels in several ways; only labels that were really supplied are replaced, and
 * grounding.ts still checks every citation against the source.
 */
const DASH = "[-\\u2010-\\u2015]";
const COMPACT =
  /(?<![\w/.\u2010-\u2015-])S(\d+)[-\u2010-\u2015](\d+)[-\u2010-\u2015](\d+)(?![\w\u2010-\u2015-])/g;
const LABEL = `S\\d+(?:\\s*${DASH}\\s*S\\d+)?`;
const LIST = `${LABEL}(?:(?:\\s*[,;&]\\s*|\\s+and\\s+)${LABEL})*`;
/** `[[S1]]`, `[S1, S2]`, `【S8–S11】`. */
const BRACKETED = new RegExp(`\\[\\[(${LIST})\\]\\]|\\[(${LIST})\\]|【(${LIST})】`, "g");
/** `(S1, S2)`: the brackets are only there for the label, so they go with it. */
const IN_PARENS = new RegExp(`\\((${LIST})\\)`, "g");
/** `S4 lines 41-50` or `S4, line 41`: the lines the model names, still to be checked. */
const WITH_LINES = new RegExp(
  `(?<![\\w\\[\\u2010-\\u2015-])S(\\d+),?\\s+lines?\\s+(\\d+)(?:\\s*${DASH}\\s*(\\d+))?(?!\\w)`,
  "g",
);
/** A label on its own in a sentence, such as `(2000-CALC, S4)`. */
const BARE = new RegExp(`(?<![\\w\\[/.\\u2010-\\u2015-])${LABEL}(?![\\w\\]\\u2010-\\u2015-])`, "g");
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;
/** A longer range is more likely a misreading than a citation. */
const MAX_RANGE = 10;

export function normalizeCitations(raw: string) {
  return raw
    .replace(/【([^【】\n]+)】/g, "[[$1]]")
    .replace(
      /(?<!\[)\[?\[([A-Za-z0-9_./-]+\.(?:cbl|cpy|cob)):\s*L?(\d+)(?:\s*[-–]\s*L?(\d+))?\]\]?(?!\])/gi,
      (_, file, start, end) => "[[" + file + ":" + start + "-" + (end ?? start) + "]]",
    );
}

/** A source label is left that was never supplied, so the answer cites something that does not exist. */
export function hasUnknownLabel(text: string, known: ReadonlySet<string> = new Set()): boolean {
  const prose = text.split(CODE).filter((_, i) => i % 2 === 0);
  return prose.some(
    (part) =>
      (part.match(COMPACT) ?? []).some((label) => !known.has(label)) ||
      (part.match(/(?<![\w\u2010-\u2015-])S\d+(?![\w\u2010-\u2015-])/g) ?? []).some(
        (l) => !known.has(l),
      ),
  );
}

/** `known`: names in the analysed code. A label that is also a COBOL name is only read in brackets. */
export function resolveSnippets(
  raw: string,
  refs: readonly string[],
  known: ReadonlySet<string> = new Set(),
) {
  /** The citations for a label list, or null if any label was not supplied. */
  const cite = (list: string): string | null => {
    const out: string[] = [];
    for (const m of list.matchAll(new RegExp(`S(\\d+)(?:\\s*${DASH}\\s*S(\\d+))?`, "g"))) {
      const from = Number(m[1]),
        to = Number(m[2] ?? m[1]);
      if (to < from || to - from >= MAX_RANGE) return null;
      for (let n = from; n <= to; n++) {
        const ref = refs[n - 1];
        if (!ref) return null;
        out.push("[[" + ref + "]]");
      }
    }
    return out.length ? out.join(" ") : null;
  };
  const isName = (list: string) => (list.match(/S\d+/g) ?? []).some((label) => known.has(label));
  const plain = (text: string) =>
    text
      .replace(COMPACT, (whole, n, start, end) => {
        const ref = /^(.+):(\d+)-(\d+)$/.exec(refs[Number(n) - 1] ?? "");
        if (
          !ref ||
          known.has(whole) ||
          known.has("S" + n) ||
          +start < Number(ref[2]) ||
          +end > Number(ref[3]) ||
          +end < +start
        )
          return whole;
        return "[[" + ref[1] + ":" + start + "-" + end + "]]";
      })
      .replace(WITH_LINES, (whole, n: string, start: string, end?: string) => {
        const file = refs[Number(n) - 1]?.replace(/:\d+-\d+$/, "");
        return file && !known.has("S" + n) ? `[[${file}:${start}-${end ?? start}]]` : whole;
      })
      .replace(IN_PARENS, (whole, list: string) => (isName(list) ? whole : (cite(list) ?? whole)))
      .replace(BARE, (whole) => (isName(whole) ? whole : (cite(whole) ?? whole)));
  const bracketed = raw.replace(
    BRACKETED,
    (whole, a?: string, b?: string, c?: string) => cite(a ?? b ?? c ?? "") ?? whole,
  );
  return normalizeCitations(
    bracketed
      .split(CODE)
      .map((part, i) => (i % 2 ? part : plain(part)))
      .join(""),
  );
}
