/**
 * Run a manifest's job chain with compiled executables. Files are mapped through DD_<name> environment
 * variables; the environment is otherwise cleared and each step has a timeout.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Manifest } from "@cobalt/core";
import { run } from "../cobc/exec.js";

export interface StepResult {
  step: string;
  executable: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  skipped: boolean;
}

export interface JobRun {
  ok: boolean;
  steps: StepResult[];
  /** Output dataset name → content (only datasets that were produced). */
  outputs: Record<string, string>;
}

export async function runJobChain(
  manifest: Manifest,
  binDir: string,
  ioDir: string,
  inputs: Record<string, string>,
  timeoutMs: number,
): Promise<JobRun> {
  mkdirSync(ioDir, { recursive: true });
  for (const [ds, content] of Object.entries(inputs))
    writeFileSync(join(ioDir, `${ds}.dat`), content);
  const steps: StepResult[] = [];
  let failed = false;
  for (const step of manifest.jobSteps) {
    if (failed) {
      steps.push({
        step: step.step,
        executable: step.executable,
        exitCode: null,
        stdout: "",
        stderr: "",
        durationMs: 0,
        timedOut: false,
        skipped: true,
      });
      continue;
    }
    const env: Record<string, string> =
      process.platform === "win32"
        ? {
            PATH: process.env.PATH ?? "",
            ...(process.env.COB_CONFIG_DIR ? { COB_CONFIG_DIR: process.env.COB_CONFIG_DIR } : {}),
          }
        : { PATH: "/usr/bin:/bin" };
    for (const [dd, ds] of Object.entries(step.dd)) env[`DD_${dd}`] = join(ioDir, `${ds}.dat`);
    const r = await run(join(binDir, step.executable), [], { cwd: ioDir, env, timeoutMs });
    steps.push({
      step: step.step,
      executable: step.executable,
      exitCode: r.exitCode,
      stdout: r.stdout,
      stderr: r.error ? `${r.stderr}${r.error}` : r.stderr,
      durationMs: r.durationMs,
      timedOut: r.timedOut,
      skipped: false,
    });
    if (r.exitCode !== 0) failed = true;
  }
  const outputs: Record<string, string> = {};
  for (const [name, ds] of Object.entries(manifest.datasets)) {
    const p = join(ioDir, `${name}.dat`);
    if (ds.role === "output" && existsSync(p)) outputs[name] = readFileSync(p, "utf8");
  }
  return { ok: !failed, steps, outputs };
}
