/**
 * Build the executables of a COBOL repo with GnuCOBOL. Output is reported verbatim.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Manifest } from "@cobalt/core";
import { parseDiagnostics, type CobcDiagnostic } from "./diagnostics.js";
import { compilerEnv, run } from "./exec.js";

export interface CompileResult {
  executable: string;
  ok: boolean;
  exitCode: number | null;
  /** Command as executed (cwd = repo dir). */
  command: string[];
  stdout: string;
  stderr: string;
  diagnostics: CobcDiagnostic[];
  durationMs: number;
  timedOut: boolean;
  /** These files were only checked for errors, not built: no main program uses them. */
  syntaxOnly?: string[];
}

export interface CobcOptions {
  cobc: string;
  timeoutMs: number;
}

export async function cobcVersion(opts: CobcOptions): Promise<string> {
  const r = await run(opts.cobc, ["--version"], {
    cwd: process.cwd(),
    env: compilerEnv(),
    timeoutMs: 10_000,
  });
  return r.exitCode === 0
    ? (r.stdout.split("\n")[0] ?? "").trim()
    : `unavailable (${r.error ?? r.stderr.trim()})`;
}

/** Compile every executable in the manifest into `binDir`. Paths in diagnostics are repo-relative. */
export async function buildAll(
  opts: CobcOptions,
  repoDir: string,
  manifest: Manifest,
  binDir: string,
): Promise<CompileResult[]> {
  mkdirSync(binDir, { recursive: true });
  const results: CompileResult[] = [];
  for (const exe of manifest.executables) {
    const args = [
      "-x",
      ...manifest.cobcFlags,
      ...manifest.copybookDirs.flatMap((d) => ["-I", d]),
      "-o",
      join(binDir, exe.name),
      exe.main,
      ...exe.link,
    ];
    const r = await run(opts.cobc, args, {
      cwd: repoDir,
      env: compilerEnv(),
      timeoutMs: opts.timeoutMs,
    });
    results.push({
      executable: exe.name,
      ok: r.exitCode === 0,
      exitCode: r.exitCode,
      command: [opts.cobc, ...args.map((a) => (a.startsWith(binDir) ? `<bin>/${exe.name}` : a))],
      stdout: r.stdout,
      stderr: r.error ? `${r.stderr}${r.error}` : r.stderr,
      diagnostics: parseDiagnostics(`${r.stdout}\n${r.stderr}`),
      durationMs: r.durationMs,
      timedOut: r.timedOut,
    });
  }
  return results;
}
