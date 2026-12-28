import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, posix } from "node:path";
import type { Manifest } from "@cobalt/core";
import type { JobRun } from "../characterize/job-runner.js";
import { parseDiagnostics } from "./diagnostics.js";
import type { CompileResult } from "./runner.js";

export const isolation = [
  "--pull=never",
  "--network=none",
  "--user=65534:65534",
  "--read-only",
  "--cap-drop=ALL",
  "--security-opt=no-new-privileges",
  "--pids-limit=64",
  "--cpus=1",
  "--memory=512m",
  "--memory-swap=512m",
  "--ulimit=nofile=128:128",
  "--ulimit=fsize=4194304:4194304",
  "--tmpfs=/work:rw,exec,nosuid,nodev,size=96m,mode=0700,uid=65534,gid=65534",
  "--ipc=none",
  "--log-driver=none",
  "--label=cobalt.disposable=true",
];

export class RunnerError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// Resolve the local endpoint before redacting HOME and DOCKER_CONFIG.
// Docker Desktop on macOS can run without /var/run/docker.sock.
export function localDockerHost(
  host = process.env.DOCKER_HOST,
  platform = process.platform,
  home = homedir(),
  isSocket = (path: string) => statSync(path, { throwIfNoEntry: false })?.isSocket() === true,
): string | undefined {
  if (host) {
    if (!host.startsWith("unix:///"))
      throw new RunnerError("docker_host", "A local Docker Unix socket is required");
    return host;
  }
  if (platform === "darwin") {
    const socket = posix.join(home, ".docker", "run", "docker.sock");
    if (isSocket(socket)) return "unix://" + socket;
  }
  return undefined;
}

// Empty config prevents Docker client proxy variables/credentials entering the container.
async function cli(
  args: string[],
  timeout: number,
  input?: string,
  maxBuffer = 256 * 1024,
  /** On too much output, stop and return the beginning instead of failing. */
  keepStart = false,
) {
  const host = localDockerHost();
  const dir = mkdtempSync(join(tmpdir(), "cobalt-cli-"));
  const start = Date.now();
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    DOCKER_CONFIG: dir,
    ...(host ? { DOCKER_HOST: host } : {}),
  };
  try {
    return await new Promise<{
      exitCode: number | null;
      stdout: string;
      stderr: string;
      durationMs: number;
      timedOut: boolean;
      truncated: boolean;
    }>((resolve, reject) => {
      const child = execFile(
        "docker",
        args,
        { env, timeout, maxBuffer, killSignal: "SIGKILL", encoding: "utf8" },
        (err, stdout, stderr) => {
          const truncated = err?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
          if (truncated && !keepStart)
            return reject(new RunnerError("output_limit", "Container output limit exceeded"));
          if (err && !truncated && !err.killed && typeof err.code !== "number")
            return reject(new RunnerError("docker_unavailable", "Docker CLI unavailable"));
          resolve({
            exitCode: err ? (typeof err.code === "number" ? err.code : null) : 0,
            stdout,
            stderr,
            durationMs: Date.now() - start,
            timedOut: !!err?.killed && !truncated,
            truncated,
          });
        },
      );
      child.stdin?.on("error", () => {}); // early container exit is reported by execFile
      child.stdin?.end(input);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function required(args: string[], timeout = 10000, input?: string, limit?: number) {
  const r = await cli(args, timeout, input, limit);
  if (r.exitCode !== 0 || r.timedOut)
    throw new RunnerError(
      r.timedOut ? "runner_timeout" : "runner_error",
      "Container " + args[0] + " failed: " + r.stderr.slice(0, 512),
    );
  return r.stdout.trim();
}

// Docker Desktop can need about 10 s for its first container after an idle period.
const START_TIMEOUT_MS = 30000;

const imageId = /^sha256:[0-9a-f]{64}$/;
export function supported(m: Manifest) {
  const names = m.executables.map((e) => e.name);
  return (
    m.sourceFormat === "fixed" &&
    m.copybookDirs.length === 1 &&
    m.copybookDirs[0] === "copybooks" &&
    m.cobcFlags.every((f) => ["-Wall", "-ftrace"].includes(f)) &&
    names.length > 0 &&
    names.length <= 8 &&
    new Set(names).size === names.length &&
    m.executables.every(
      (e) =>
        /^[a-z][a-z0-9_-]*$/i.test(e.name) &&
        [e.main, ...e.link].every((f) => /^src\/[a-z0-9_-]+\.(cbl|cob|cobol)$/i.test(f)),
    ) &&
    Object.keys(m.datasets).every((k) => /^[A-Z0-9_-]+$/.test(k)) &&
    Object.values(m.datasets).some((ds) => ds.role === "output") &&
    m.jobSteps.length > 0 &&
    m.jobSteps.length <= 16 &&
    m.jobSteps.every(
      (step) =>
        names.includes(step.executable) &&
        Object.entries(step.dd).every(
          ([d, n]) => /^[A-Z0-9_-]+$/.test(d) && Object.hasOwn(m.datasets, n),
        ),
    )
  );
}

export class Sandbox {
  readonly name = "cobalt-" + randomUUID();
  version = "";
  constructor(private image: string) {}
  private async bridge(op: "sources" | "inputs" | "outputs" | "probe", payload?: unknown) {
    const data = JSON.stringify(payload);
    if (data && Buffer.byteLength(data) > 8 * 1024 * 1024)
      throw new RunnerError("input_limit", "Input exceeds 8 MiB");
    return required(
      ["exec", "-i", this.name, "/usr/bin/python3", "-I", "/opt/bridge.py", op],
      20000,
      data,
      op === "outputs" ? 4 * 1024 * 1024 : 65536,
    );
  }
  async open() {
    if (!imageId.test(this.image))
      throw new RunnerError("disabled", "A reviewed image ID is required");
    await required(
      ["run", "-d", "--rm", "--name", this.name, ...isolation, this.image],
      START_TIMEOUT_MS,
    );
    this.version = await this.bridge("probe");
    if (!this.version.includes("GnuCOBOL"))
      throw new RunnerError("probe_failed", "Compiler probe failed");
  }
  async close() {
    const r = await cli(["rm", "-f", this.name], 10000);
    if (r.exitCode !== 0 && !r.stderr.includes("No such container"))
      throw new RunnerError("cleanup_failed", "Check disposable container " + this.name);
  }
  /** Copies the sources in. A container takes them once. */
  async send(files: Record<string, string>) {
    await this.bridge("sources", files);
  }
  /** Runs one compiler command. The caller builds it from fixed flags and names, never from a request. */
  async compile(name: string, command: string[], timeout: number): Promise<CompileResult> {
    const { truncated: _, ...r } = await cli(
      ["exec", this.name, ...command],
      Math.min(timeout, 60000),
    );
    return {
      ...r,
      command,
      executable: name,
      ok: r.exitCode === 0 && !r.timedOut,
      diagnostics: parseDiagnostics(r.stdout + "\n" + r.stderr),
    };
  }
  /** Runs one built program in an empty folder, without input, and keeps what it printed until it was stopped. */
  async start(name: string, timeout: number) {
    await this.bridge("inputs", {});
    return cli([...this.program(), "/work/" + name], timeout, undefined, undefined, true);
  }
  /** The start of every command that runs a built program: in io/, with nothing from the environment. */
  private program(env: string[] = []) {
    return [
      "exec",
      "-w",
      "/work/io",
      this.name,
      "/usr/bin/env",
      "-i",
      "PATH=/usr/bin:/bin",
      "TMPDIR=/work",
      ...env,
    ];
  }
  async build(
    m: Manifest,
    files: Record<string, string>,
    timeout: number,
    changed: string[] = [],
    signal?: AbortSignal,
    /** Go on after a program that does not compile, to find every error. */
    all = false,
  ) {
    if (!supported(m))
      throw new RunnerError("configuration", "Unsupported execution configuration");
    await this.send(files);
    const results: CompileResult[] = [];
    // Compile unlinked program edits too, without adding executables to the job manifest.
    const linked = new Set(m.executables.flatMap((e) => [e.main, ...e.link]));
    const extra = changed.filter(
      (f) => /^src\/[a-z0-9_-]+\.(cbl|cob|cobol)$/i.test(f) && !linked.has(f),
    );
    const commands = m.executables.map((e) => ({
      name: e.name,
      command: [
        "/usr/bin/cobc",
        "-x",
        ...m.cobcFlags,
        "-I",
        "copybooks",
        "-o",
        "/work/" + e.name,
        e.main,
        ...e.link,
      ],
    }));
    if (extra.length)
      commands.push({
        name: "syntax",
        command: ["/usr/bin/cobc", "-fsyntax-only", ...m.cobcFlags, "-I", "copybooks", ...extra],
      });
    for (const { name, command } of commands) {
      signal?.throwIfAborted();
      const r = await this.compile(name, command, timeout);
      results.push(r);
      if (!r.ok && !all) break;
    }
    return results;
  }
  async run(m: Manifest, inputs: Record<string, string>, timeout: number): Promise<JobRun> {
    if (!supported(m))
      throw new RunnerError("configuration", "Unsupported execution configuration");
    await this.bridge("inputs", inputs);
    const job: JobRun = { ok: false, steps: [], visited: new Set(), outputs: {} };
    const outputs = Object.keys(m.datasets).filter((n) => m.datasets[n]?.role === "output");
    const paths = outputs.map((n) => n + ".dat");
    const traces: string[] = [];
    for (const step of m.jobSteps) {
      const env = Object.entries(step.dd).map(
        ([dd, name]) => "DD_" + dd + "=/work/io/" + name + ".dat",
      );
      if (m.cobcFlags.includes("-ftrace")) {
        const trace = "trace-" + traces.length + ".log";
        traces.push(trace);
        env.push("COB_SET_TRACE=Y", "COB_TRACE_FILE=/work/io/" + trace);
      }
      const { truncated: _, ...r } = await cli(
        [...this.program(env), "/work/" + step.executable],
        Math.min(30000, timeout),
      );
      job.steps.push({ ...r, step: step.step, executable: step.executable, skipped: false });
      if (r.timedOut || r.exitCode !== 0) return job;
    }
    const response = await this.bridge("outputs", [...paths, ...traces]);
    let data: unknown;
    try {
      data = JSON.parse(response);
    } catch {
      throw new RunnerError("output_invalid", "Malformed output response");
    }
    if (!data || typeof data !== "object")
      throw new RunnerError("output_invalid", "Invalid dataset response");
    const files = data as Record<string, unknown>;
    for (const name of outputs) {
      const content = files[name + ".dat"];
      if (typeof content !== "string" || !content.length)
        throw new RunnerError("output_missing", "Missing or empty " + name);
      job.outputs[name] = content;
    }
    for (const t of traces) {
      const log = files[t];
      if (typeof log === "string")
        for (const match of log.matchAll(/Program-Id:\s+(\S+)\s+Paragraph:\s+(\S+)/gi))
          job.visited.add((match[1] + ":" + match[2]).toUpperCase());
    }
    job.ok = true;
    return job;
  }
}

let active = 0;
export async function inSandbox<T>(image: string, work: (box: Sandbox) => Promise<T>) {
  if (active >= 4) throw new RunnerError("busy", "Runner capacity reached");
  if (!imageId.test(image))
    throw new RunnerError("disabled", "No reviewed runner image configured");
  active++;
  const box = new Sandbox(image);
  try {
    await box.open();
    return await work(box);
  } finally {
    try {
      await box.close();
    } finally {
      active--;
    }
  }
}

/** Failures that pass by themselves: Docker is still waking up, or other runs hold the runner. */
export const transient = (reason: string | null) =>
  reason === "busy" || reason === "runner_timeout";

export interface RunnerStatus {
  dockerAvailable: boolean;
  isolatedRunnerOperational: boolean;
  version: string | null;
  reason: string | null;
}

const checking = new Map<string, Promise<RunnerStatus>>();
/**
 * Is the runner usable now? Callers that ask at the same time share one check, so that open tabs do not
 * use up the runner. This only reports: every sandbox still runs the full isolation probe when it opens.
 */
export function probe(image?: string): Promise<RunnerStatus> {
  const key = image ?? "";
  const running = checking.get(key);
  if (running) return running;
  const check = (async () => {
    const first = await probeOnce(image);
    return first.reason === "runner_timeout" ? probeOnce(image) : first;
  })().finally(() => checking.delete(key));
  checking.set(key, check);
  return check;
}

async function probeOnce(image?: string): Promise<RunnerStatus> {
  let dockerAvailable = false;
  try {
    await required(["version", "--format", "{{.Server.Version}}"], 5000);
    dockerAvailable = true;
    const version = await inSandbox(image ?? "", async (box) => box.version);
    return { dockerAvailable, isolatedRunnerOperational: true, version, reason: null };
  } catch (err) {
    return {
      dockerAvailable,
      isolatedRunnerOperational: false,
      version: null,
      reason: err instanceof RunnerError ? err.code : "probe_failed",
    };
  }
}
