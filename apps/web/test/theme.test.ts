/**
 * Theme preferences and palette contrast. Every text role must reach WCAG AA (4.5:1) on the surfaces it is
 * used on, and control boundaries 3:1, in both themes.
 */
import { describe, expect, it } from "vitest";
import { contrast, cssVar, PALETTE, type Palette, type Theme } from "../src/theme/palette";
import { parsePrefs, resolveTheme } from "../src/theme/prefs";

describe("display preferences", () => {
  it("resolves the system preference against the media query", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("parses stored prefs and falls back on bad input", () => {
    // Dark is the default theme (IDE brief, 20 Dec).
    expect(parsePrefs(null)).toEqual({ theme: "dark", largeText: false });
    expect(parsePrefs("not json")).toEqual({ theme: "dark", largeText: false });
    expect(parsePrefs('{"theme":"neon","largeText":"yes"}')).toEqual({
      theme: "dark",
      largeText: false,
    });
    expect(parsePrefs('{"theme":"system","largeText":true}')).toEqual({
      theme: "system",
      largeText: true,
    });
  });

  it("names CSS variables in kebab case", () => {
    expect(cssVar("ruleStrong")).toBe("--c-rule-strong");
    expect(cssVar("onBar2")).toBe("--c-on-bar2");
  });
});

type Pair = [fg: keyof Palette, bg: keyof Palette];

const TEXT: Pair[] = [
  ["ink", "paper"],
  ["ink", "surface"],
  ["ink", "sunken"],
  ["ink2", "paper"],
  ["ink2", "surface"],
  ["ink2", "sunken"],
  ["ink2", "pendingTint"],
  ["ink3", "paper"],
  ["ink3", "surface"],
  ["ink3", "sunken"],
  ["ink", "accentTint"],
  ["ink", "hazardTint"],
  ["paper", "ink"],
  ["accent", "paper"],
  ["accent", "surface"],
  ["onAccent", "accentFill"],
  ["onBar", "bar"],
  ["onBar2", "bar"],
  ["hazard", "surface"],
  ["hazard", "hazardTint"],
  ["hazard", "hazardHatch"],
  ["warn", "surface"],
  ["warn", "warnTint"],
  ["ok", "surface"],
  ["ok", "okTint"],
  ["program", "surface"],
  ["copybook", "surface"],
  ["dataset", "surface"],
];

const BOUNDARY: Pair[] = [
  ["ruleStrong", "paper"],
  ["ruleStrong", "surface"],
  ["accent", "surface"],
];

describe.each(["light", "dark"] as Theme[])("%s palette contrast", (theme) => {
  const p = PALETTE[theme];
  it.each(TEXT)("%s on %s is at least 4.5:1", (fg, bg) => {
    expect(contrast(p[fg], p[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(BOUNDARY)("%s against %s is at least 3:1", (fg, bg) => {
    expect(contrast(p[fg], p[bg])).toBeGreaterThanOrEqual(3);
  });
});
