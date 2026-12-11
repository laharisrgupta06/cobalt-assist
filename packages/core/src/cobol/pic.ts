/**
 * PICTURE string decoding and storage size by USAGE.
 */

export type PicCategory =
  "numeric" | "numeric-edited" | "alphanumeric" | "alphabetic" | "alphanumeric-edited";

export type Usage =
  "DISPLAY" | "COMP" | "COMP-3" | "COMP-5" | "BINARY" | "INDEX" | "POINTER" | "COMP-1" | "COMP-2";

export interface PicInfo {
  /** Original PICTURE string as written. */
  source: string;
  /** PICTURE with repetitions expanded, e.g. `9(3)V99` → `999V99`. */
  expanded: string;
  category: PicCategory;
  /** Digit positions before the decimal point (numeric and numeric-edited). */
  intDigits: number;
  /** Digit positions after the decimal point / implied V. */
  decDigits: number;
  signed: boolean;
  /** Characters occupied with USAGE DISPLAY (V, P and an embedded S take no space). */
  displayLength: number;
}

/** Expand repetition factors: `X(4)9(2)` → `XXXX99`. */
export function expandPic(pic: string): string {
  return pic
    .toUpperCase()
    .replace(/(.)\((\d+)\)/g, (_m, ch: string, n: string) => ch.repeat(Number(n)));
}

/** Decode a PICTURE string. Throws on an empty string. */
export function decodePic(pic: string): PicInfo {
  if (pic.trim().length === 0) throw new Error("empty PICTURE string");
  const expanded = expandPic(pic.trim());
  // Treat CR / DB as two-character edit symbols.
  const symbols = expanded.replace(/CR|DB/g, "§");
  const chars = [...symbols];
  const has = (re: RegExp): boolean => re.test(symbols);
  const editing = has(/[Z*+\-§,.B0\/$]/);
  const numericSymbols = has(/[9]/) || (editing && has(/[Z*]/));

  let category: PicCategory;
  if (has(/X/)) category = editing ? "alphanumeric-edited" : "alphanumeric";
  else if (has(/A/) && !has(/9/)) category = editing ? "alphanumeric-edited" : "alphabetic";
  else if (numericSymbols && editing) category = "numeric-edited";
  else category = "numeric";

  const signed = has(/S/);
  let intDigits = 0;
  let decDigits = 0;
  let afterPoint = false;
  for (const ch of chars) {
    if (ch === "V" || (ch === "." && category === "numeric-edited")) {
      afterPoint = true;
      continue;
    }
    const isDigitPos = ch === "9" || (category === "numeric-edited" && (ch === "Z" || ch === "*"));
    if (isDigitPos) {
      if (afterPoint) decDigits++;
      else intDigits++;
    }
  }
  if (category === "numeric-edited") {
    // Floating insertion (+++, ---, $$$): all but the first symbol hold digits.
    const floating = /([+\-$])\1+/.exec(symbols);
    if (floating) intDigits += floating[0].length - 1;
  }
  let displayLength = 0;
  for (const ch of expanded.replace(/CR|DB/g, "##")) {
    if (ch === "V" || ch === "P") continue;
    if (ch === "S" && category === "numeric") continue; // embedded sign by default
    displayLength++;
  }
  return { source: pic, expanded, category, intDigits, decDigits, signed, displayLength };
}

/** Normalise a USAGE keyword to a canonical Usage, or undefined if it is not a usage word. */
export function normaliseUsage(word: string): Usage | undefined {
  const w = word.toUpperCase();
  switch (w) {
    case "DISPLAY":
      return "DISPLAY";
    case "COMP":
    case "COMPUTATIONAL":
    case "COMP-4":
    case "COMPUTATIONAL-4":
      return "COMP";
    case "BINARY":
      return "BINARY";
    case "COMP-3":
    case "COMPUTATIONAL-3":
    case "PACKED-DECIMAL":
      return "COMP-3";
    case "COMP-5":
    case "COMPUTATIONAL-5":
      return "COMP-5";
    case "COMP-1":
    case "COMPUTATIONAL-1":
      return "COMP-1";
    case "COMP-2":
    case "COMPUTATIONAL-2":
      return "COMP-2";
    case "INDEX":
      return "INDEX";
    case "POINTER":
      return "POINTER";
    default:
      return undefined;
  }
}

/** Storage size in bytes of one elementary item. */
export function storageSize(pic: PicInfo | undefined, usage: Usage): number {
  const digits = pic ? pic.intDigits + pic.decDigits : 0;
  switch (usage) {
    case "DISPLAY":
      return pic ? pic.displayLength : 0;
    case "COMP-3":
      return Math.floor(digits / 2) + 1;
    case "COMP":
    case "BINARY":
    case "COMP-5":
      if (digits <= 4) return 2;
      if (digits <= 9) return 4;
      return 8;
    case "COMP-1":
      return 4;
    case "COMP-2":
    case "INDEX":
    case "POINTER":
      return 8;
  }
}

/** Human-readable description, e.g. "signed numeric, 9 integer + 2 decimal digits, 11 bytes". */
export function describePic(pic: PicInfo, usage: Usage = "DISPLAY"): string {
  const size = storageSize(pic, usage);
  const bytes = `${size} byte${size === 1 ? "" : "s"}`;
  const u = usage === "DISPLAY" ? "" : ` ${usage}`;
  switch (pic.category) {
    case "numeric":
      return `${pic.signed ? "signed " : ""}numeric${u}, ${pic.intDigits} integer + ${pic.decDigits} decimal digits, ${bytes}`;
    case "numeric-edited":
      return `numeric-edited (display format), ${pic.intDigits} integer + ${pic.decDigits} decimal digits, ${bytes}`;
    case "alphabetic":
      return `alphabetic text, ${bytes}`;
    default:
      return `text (${pic.category}), ${bytes}`;
  }
}
