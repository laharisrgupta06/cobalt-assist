import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tag = "cobalt-runner:local";
const key = "COBALT_RUNNER_IMAGE";
const root = fileURLToPath(new URL("../", import.meta.url));

function docker(args: string[], timeout: number) {
  // Never echo the daemon's output or command errors. They may contain local credentials.
  return execFileSync("docker", args, {
    cwd: root,
    encoding: "utf8",
    timeout,
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

export function setupRunner(path: string, run = docker) {
  let id: string;
  try {
    if (!run(["version", "--format", "{{.Server.Version}}"], 15000)) throw new Error();
  } catch {
    throw new Error("Start Docker Desktop or the Docker daemon, then retry pnpm setup:runner.");
  }
  try {
    run(["build", "--quiet", "-t", tag, "runner"], 600000);
    id = run(["image", "inspect", "--format", "{{.Id}}", tag], 15000);
    if (!/^sha256:[0-9a-f]{64}$/.test(id)) throw new Error();
  } catch {
    throw new Error(
      "Could not build or inspect the runner. Check Docker, disk space and internet access.",
    );
  }
  const tmp = path + "." + randomUUID() + ".tmp";
  try {
    const before = existsSync(path) ? readFileSync(path, "utf8") : "";
    const line = key + "=" + id;
    const nl = before.includes("\r\n") ? "\r\n" : "\n";
    const pattern = /^([ \t]*)COBALT_RUNNER_IMAGE[ \t]*=[^\r\n]*/gm;
    const after = pattern.test(before)
      ? before.replace(pattern, "$1" + line)
      : before + (before && !before.endsWith("\n") ? nl : "") + line + nl;
    if (before !== after) {
      writeFileSync(tmp, after, { flag: "wx", mode: 0o600 });
      renameSync(tmp, path);
    }
  } catch {
    throw new Error("Could not update .env. Check file and directory permissions.");
  } finally {
    rmSync(tmp, { force: true });
  }
  return id;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log("Checking Docker and building the CobaltAssist runner…");
    const id = setupRunner(resolve(root, ".env"));
    console.log("Runner configured. Restart the server and run pnpm check:env.");
    if (process.env[key] && process.env[key] !== id)
      console.warn("Unset COBALT_RUNNER_IMAGE in your shell to use .env.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Runner setup failed.");
    process.exitCode = 1;
  }
}
