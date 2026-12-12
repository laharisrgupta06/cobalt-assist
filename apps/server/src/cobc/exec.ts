/**
 * execFile wrapper that never throws: always returns exit code, output, duration and timeout flag.
 * No shell is involved.
 */
import { execFile } from "node:child_process";

export interface ExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  error?: string;
}

export function run(
  cmd: string,
  args: string[],
  opts: { cwd: string; env: Record<string, string>; timeoutMs: number },
): Promise<ExecResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        cwd: opts.cwd,
        env: opts.env,
        timeout: opts.timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        killSignal: "SIGKILL",
      },
      (err, stdout, stderr) => {
        const e = err as
          (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
        const timedOut = Boolean(e?.killed);
        const exitCode = e ? (typeof e.code === "number" ? e.code : null) : 0;
        resolve({
          exitCode,
          stdout: String(stdout),
          stderr: String(stderr),
          durationMs: Date.now() - started,
          timedOut,
          ...(e && typeof e.code !== "number" && !timedOut ? { error: e.message } : {}),
        });
      },
    );
  });
}

/** Minimal environment for the compiler: PATH and temp/home only (no secrets such as API keys). */
export function compilerEnv(): Record<string, string> {
  const keep = ["PATH", "TMPDIR", "TEMP", "TMP", "HOME", "LANG"];
  const env: Record<string, string> = {};
  for (const k of keep) if (process.env[k]) env[k] = process.env[k] as string;
  for (const [k, v] of Object.entries(process.env)) if (k.startsWith("COB_") && v) env[k] = v;
  return env;
}
