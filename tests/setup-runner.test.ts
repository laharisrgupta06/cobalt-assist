import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setupRunner } from "../scripts/setup-runner.js";

let dir: string, path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runner-test-"));
  path = join(dir, ".env");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const id = "sha256:" + "a".repeat(64);
const ok = (args: string[]) => (args[0] === "image" ? id : "ok");
it("probes, builds and pins the local runner even on first setup", () => {
  const run = vi.fn(ok);
  setupRunner(path, run);
  expect(run.mock.calls.map(([args]) => args)).toEqual([
    ["version", "--format", "{{.Server.Version}}"],
    ["build", "--quiet", "-t", "cobalt-runner:local", "runner"],
    ["image", "inspect", "--format", "{{.Id}}", "cobalt-runner:local"],
  ]);
  expect(readFileSync(path, "utf8")).toBe("COBALT_RUNNER_IMAGE=" + id + "\n");
});
it("preserves unrelated lines, whitespace, comments and line endings across repeated setup", () => {
  const prefix = "# COBALT_RUNNER_IMAGE=example\r\nOTHER='keep=me'\r\n";
  writeFileSync(path, prefix + "  COBALT_RUNNER_IMAGE = old\r\nEND=1");
  setupRunner(path, ok);
  setupRunner(path, ok);
  expect(readFileSync(path, "utf8")).toBe(prefix + "  COBALT_RUNNER_IMAGE=" + id + "\r\nEND=1");
  writeFileSync(path, "OTHER=1");
  setupRunner(path, ok);
  expect(readFileSync(path, "utf8")).toBe("OTHER=1\nCOBALT_RUNNER_IMAGE=" + id + "\n");
});
it.each(["version", "build", "image", "invalid"])("leaves .env alone when %s fails", (stage) => {
  writeFileSync(path, "OTHER=private");
  expect(() =>
    setupRunner(path, (args) => {
      if (args[0] === stage) throw Error("private");
      return stage === "invalid" ? "private" : ok(args);
    }),
  ).toThrow(/^(Start Docker|Could not build)/);
  expect(readFileSync(path, "utf8")).toBe("OTHER=private");
  expect(readdirSync(dir)).toEqual([".env"]);
});
