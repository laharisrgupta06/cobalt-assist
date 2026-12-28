/**
 * What the server reports while Docker is slow, busy or missing, with a scripted Docker CLI. A slow or
 * busy runner once looked like "Reviewed samples only" on a machine where everything was set up.
 */
import { beforeEach, expect, it, vi } from "vitest";
import request from "supertest";
import type { inSandbox as InSandbox, probe as Probe } from "../src/cobc/docker.js";

type Reply = { out?: string; code?: number; timeout?: boolean; wait?: number };
const state = vi.hoisted(() => ({
  reply: (_: string[]): Reply => ({}),
  calls: [] as { args: string[]; timeout: number }[],
}));
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  return {
    ...real,
    execFile: (file: string, args: string[], opts: { timeout: number }, done: unknown) => {
      if (file !== "docker")
        return (real.execFile as unknown as typeof real.execFile)(file, args, opts, done as never);
      state.calls.push({ args, timeout: opts.timeout });
      const r = state.reply(args);
      const err = r.timeout
        ? Object.assign(new Error("killed"), { killed: true, code: null })
        : r.code
          ? Object.assign(new Error("failed"), { code: r.code })
          : null;
      setTimeout(
        () => (done as (e: unknown, o: string, s: string) => void)(err, r.out ?? "", ""),
        r.wait ?? 0,
      );
      return { stdin: { on() {}, end() {} } };
    },
  };
});
import { probe, inSandbox } from "../src/cobc/docker.js";
import { projectApp } from "../src/workspace/projects.js";
import { testEnv } from "./helpers.js";

const image = "sha256:" + "a".repeat(64);
const healthy = (args: string[]): Reply =>
  args[0] === "version" ? { out: "29" } : args.includes("probe") ? { out: "GnuCOBOL 3.2" } : {};
const starts = () => state.calls.filter((c) => c.args[0] === "run");
const check: typeof Probe = probe;
const open: typeof InSandbox = inSandbox;

beforeEach(() => {
  state.calls.length = 0;
  state.reply = healthy;
});

it("recovers when Docker is slow to start its first container", async () => {
  let first = true;
  state.reply = (args) => {
    if (args[0] === "run" && first) {
      first = false;
      return { timeout: true };
    }
    return healthy(args);
  };
  expect(await check(image)).toMatchObject({ isolatedRunnerOperational: true, reason: null });
  expect(starts()).toHaveLength(2);
  // An idle Docker Desktop was measured at 9.5 s, so 10 s was too tight.
  expect(starts()[0]!.timeout).toBeGreaterThanOrEqual(30000);
  expect(state.calls.filter((c) => c.args[0] === "rm")).toHaveLength(2);
});
it("stops after one retry and does not retry a permanent failure", async () => {
  state.reply = (args) => (args[0] === "run" ? { timeout: true } : healthy(args));
  expect(await check(image)).toMatchObject({ reason: "runner_timeout", dockerAvailable: true });
  expect(starts()).toHaveLength(2);
  state.calls.length = 0;
  state.reply = (args) => (args[0] === "run" ? { code: 125 } : healthy(args));
  expect(await check(image)).toMatchObject({ reason: "runner_error" });
  expect(starts()).toHaveLength(1);
});
it("shares one container between checks made at the same time, then checks afresh", async () => {
  state.reply = (args) => ({ ...healthy(args), wait: 5 });
  const all = await Promise.all(Array.from({ length: 12 }, () => check(image)));
  expect(all.every((r) => r.isolatedRunnerOperational)).toBe(true);
  expect(starts()).toHaveLength(1);
  await check(image);
  expect(starts()).toHaveLength(2);
});
it("answers try again, not a refusal, while the runner is slow or busy", async () => {
  const cfg = { ...testEnv().cfg, COBALT_RUNNER_IMAGE: image, COBC_PATH: "absent" };
  const api = request(projectApp(cfg));
  const root = "/api/projects/banking";
  const { body: r } = await api.get(root + "/ai/v1/readiness").expect(200);
  const draft = (await api.get(root + "/change/draft").expect(200)).body;
  draft.changes["src/WITHDRAW.cbl"] += "      * edited\n";
  const send = () =>
    api
      .post(root + "/execution/validate")
      .send({ ...draft, revision: r.revision, confirmed: true });

  state.reply = (args) => (args[0] === "run" ? { timeout: true } : healthy(args));
  expect((await send().expect(503)).body.code).toBe("runner_timeout");

  state.reply = healthy;
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  const holders = Array.from({ length: 4 }, () => open(image, () => held));
  await vi.waitFor(() => expect(starts().length).toBeGreaterThanOrEqual(4));
  expect((await send().expect(503)).body.code).toBe("busy");
  release();
  await Promise.all(holders);

  // Set up wrongly: still a refusal.
  state.reply = (args) => (args[0] === "run" ? { code: 125 } : healthy(args));
  expect((await send().expect(403)).body.code).toBe("restricted");
}, 30000);
