import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { mapResolver, type CopybookResolver } from "../src/index.js";

export const DEMO = join(import.meta.dirname, "..", "..", "..", "demo-repo");

export function demoFile(rel: string): string {
  return readFileSync(join(DEMO, rel), "utf8");
}

export function demoCopybooks(overrides: Record<string, string> = {}): Record<string, string> {
  const files: Record<string, string> = {};
  for (const f of readdirSync(join(DEMO, "copybooks")))
    files[`copybooks/${f}`] = demoFile(`copybooks/${f}`);
  return { ...files, ...overrides };
}

export function demoResolver(overrides: Record<string, string> = {}): CopybookResolver {
  return mapResolver(demoCopybooks(overrides));
}

/** Build fixed-format source from code lines (each prefixed with 7 spaces, comment lines with "      *"). */
export function cobol(...lines: string[]): string {
  return lines.map((l) => (l.startsWith("*") ? `      ${l}` : `       ${l}`)).join("\n") + "\n";
}
