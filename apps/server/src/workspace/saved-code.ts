/**
 * Whether the saved code compiles, and which earlier version last did. Everything is compiled in the isolated
 * runner and nothing is run. A revision never changes, so each answer is worked out once.
 */
import { existsSync } from "node:fs";
import { sourceFiles } from "../characterize/harness.js";
import type { CobcDiagnostic } from "../cobc/diagnostics.js";
import { RunnerError } from "../cobc/docker.js";
import type { CompileResult } from "../cobc/runner.js";
import type { SavedCheck, WorkingCode } from "../services.js";
import { fingerprint, type Revisions } from "./revisions.js";

type Place = Pick<CobcDiagnostic, "file" | "line" | "message">;
/** How far back to look for code that compiles, and for how long. */
const MAX_STEPS = 4;
const SEARCH_MS = 30_000;

export const describe = (d: Place) =>
  [d.file, d.line, d.message].filter(Boolean).join(": ").slice(0, 180);

/** Each error once: a copybook's error is reported for every program that uses it. */
export function errorsIn(results: CompileResult[]) {
  const seen = new Map<string, Place>();
  for (const r of results.filter((x) => !x.ok)) {
    const errors = r.diagnostics.filter((d) => d.severity === "error");
    for (const { file, line, message } of errors.length
      ? errors
      : [{ file: r.executable, message: "rejected by cobc" } as Place])
      seen.set(describe({ file, line, message }), { file, line, message });
  }
  return [...seen.values()];
}

export interface SavedCodeDeps {
  store: Revisions;
  revision: string;
  /** Compiles every program among these files. Absent when nothing can compile them here. */
  compile?: (files: Record<string, string>, signal?: AbortSignal) => Promise<CompileResult[]>;
  /** The original is known to compile, as for a bundled sample. */
  trustOriginal: boolean;
}

export function savedCode({ store, revision, compile, trustOriginal }: SavedCodeDeps) {
  const unchecked = (detail: string): SavedCheck => ({ compiled: "unchecked", errors: [], detail });
  let known: SavedCheck | undefined;
  let working: { found: WorkingCode | undefined } | undefined;

  /** True or false only when the compiler answered. */
  const compiles = (results: CompileResult[]) =>
    results.every((r) => r.ok)
      ? true
      : results.some((r) => !r.ok && (r.timedOut || (r.exitCode !== 1 && !r.diagnostics.length)))
        ? undefined
        : false;

  async function check(signal?: AbortSignal): Promise<SavedCheck> {
    if (known) return known;
    if (!compile) return unchecked("the isolated runner is not set up.");
    let results: CompileResult[];
    try {
      results = await compile(sourceFiles(store.folder(revision)), signal);
    } catch (e) {
      if (!(e instanceof RunnerError)) throw e;
      return unchecked("the isolated runner did not answer.");
    }
    store.current(revision);
    const ok = compiles(results);
    if (ok === undefined) return unchecked("the compiler did not finish.");
    return (known = { compiled: ok ? "ok" : "failed", errors: ok ? [] : errorsIn(results) });
  }

  /** The newest saved version before this one that compiles, or else the original project. */
  async function lastWorking(signal?: AbortSignal): Promise<WorkingCode | undefined> {
    if (working) return working.found;
    if (!compile) return;
    const original = store.source.baseline;
    const end = Date.now() + SEARCH_MS;
    const tried = new Set([fingerprint(store.folder(revision))]);
    const earlier = (store.head().earlier ?? []).slice(0, MAX_STEPS).map((r) => store.folder(r));
    let found: WorkingCode | undefined;
    for (const dir of [...earlier, original]) {
      if (!existsSync(dir)) continue;
      const print = fingerprint(dir);
      if (tried.has(print)) continue;
      tried.add(print);
      const files = sourceFiles(dir);
      const same = print === store.original;
      if (!(same && trustOriginal)) {
        if (Date.now() > end) continue;
        if (!compiles(await compile(files, signal))) continue;
      }
      found = { dir, files, original: same };
      break;
    }
    store.current(revision);
    working = { found };
    return found;
  }
  return { check, lastWorking };
}
