import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, WorkspaceManager, type Config } from "../src/index.js";

export function hasCobc(): boolean {
  try {
    execFileSync(process.env.COBC_PATH ?? "cobc", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** Config + workspace manager rooted in a fresh temp directory (never the real .cobalt). */
export function testEnv(): { cfg: Config; manager: WorkspaceManager } {
  const home = mkdtempSync(join(tmpdir(), "cobalt-test-"));
  const cfg = loadConfig({ ...process.env, COBALT_HOME: home });
  return { cfg, manager: new WorkspaceManager(home) };
}
