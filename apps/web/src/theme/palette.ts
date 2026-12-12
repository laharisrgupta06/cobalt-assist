/**
 * Colour palette for the "Coach chart" world, one source of truth for CSS custom properties, the Monaco
 * themes and the dependency map. Light is chart paper with railway navy and maroon; dark is the same
 * roles on a navy-black ground. Contrast of every text role is unit-tested (test/theme.test.ts).
 */
export type Theme = "light" | "dark";

export interface Palette {
  /** L0 canvas. */
  paper: string;
  /** L1 raised surface: lists, tables, editor, cards. */
  surface: string;
  /** Sunken surface: explorer, ruler, status bar. */
  sunken: string;
  ink: string;
  ink2: string;
  ink3: string;
  /** Hairline rule (decorative separation). */
  rule: string;
  /** Boundary of controls; at least 3:1 against paper. */
  ruleStrong: string;
  /** Text-strength accent: links, selection marks, focus ring. */
  accent: string;
  /** Fill for primary actions and the selected row; text on it is onAccent. */
  accentFill: string;
  onAccent: string;
  accentTint: string;
  bar: string;
  onBar: string;
  onBar2: string;
  hazard: string;
  hazardTint: string;
  hazardHatch: string;
  warn: string;
  warnTint: string;
  ok: string;
  okTint: string;
  pendingTint: string;
  reveal: string;
  program: string;
  copybook: string;
  dataset: string;
}

export const PALETTE: Record<Theme, Palette> = {
  light: {
    paper: "#f6f8fc",
    surface: "#ffffff",
    sunken: "#edf1f7",
    ink: "#14223b",
    ink2: "#40506b",
    ink3: "#586981",
    rule: "#d6deea",
    ruleStrong: "#78869d",
    accent: "#204cbb",
    accentFill: "#2456d6",
    onAccent: "#f7f8fa",
    accentTint: "#e9f0ff",
    bar: "#102344",
    onBar: "#f7f8fa",
    onBar2: "#c8d2e6",
    hazard: "#8c2a2a",
    hazardTint: "#f8e8e6",
    hazardHatch: "#efd2ce",
    warn: "#7a5000",
    warnTint: "#f7ecd4",
    ok: "#2b6a3c",
    okTint: "#e3f0e6",
    pendingTint: "#ecebe4",
    reveal: "#fbefc2",
    program: "#2858ce",
    copybook: "#7a5418",
    dataset: "#007266",
  },
  dark: {
    paper: "#0e1524",
    surface: "#141d30",
    sunken: "#0a101c",
    ink: "#edf3ff",
    ink2: "#c9c6bc",
    ink3: "#a3a198",
    rule: "#26314a",
    ruleStrong: "#64708c",
    accent: "#9db9ee",
    accentFill: "#315fce",
    onAccent: "#f7f8fa",
    accentTint: "#1b2c4d",
    bar: "#16274a",
    onBar: "#f2efe6",
    onBar2: "#b7c3dc",
    hazard: "#f19489",
    hazardTint: "#3a1b1f",
    hazardHatch: "#4b2328",
    warn: "#e9bd66",
    warnTint: "#33280f",
    ok: "#86d39f",
    okTint: "#14301f",
    pendingTint: "#1c2538",
    reveal: "#3b3412",
    program: "#9db9ee",
    copybook: "#ddb06a",
    dataset: "#79c9bf",
  },
};

/** CSS custom property name for a palette key: `ruleStrong` → `--c-rule-strong`. */
export const cssVar = (key: keyof Palette): string =>
  `--c-${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;

/** Writes the palette for `theme` onto an element as CSS custom properties. */
export function applyPalette(el: HTMLElement, theme: Theme): void {
  const p = PALETTE[theme];
  for (const key of Object.keys(p) as (keyof Palette)[]) el.style.setProperty(cssVar(key), p[key]);
}

const channel = (v: number): number => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
