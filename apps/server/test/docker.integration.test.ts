import { execFileSync } from "node:child_process";
import request from "supertest";
import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import { projectApp } from "../src/workspace/projects.js";
import { inSandbox, probe } from "../src/cobc/docker.js";
import { testEnv } from "./helpers.js";

const image = process.env.COBALT_TEST_IMAGE;
const list = () =>
  execFileSync("docker", ["ps", "-aq", "--filter", "label=cobalt.disposable=true"], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .filter(Boolean);
describe.skipIf(!image)("real isolated Docker engine", () => {
  let prior: string[] = [];
  beforeAll(() => {
    prior = list();
  });
  // Other test files run containers at the same time and remove their own; a real leftover stays.
  afterAll(async () => {
    const seen = list().filter((id) => !prior.includes(id));
    const left = () => list().filter((id) => seen.includes(id));
    await vi.waitFor(() => expect(left()).toEqual([]), { timeout: 30000, interval: 500 });
  }, 40000);
  it("checks effective restrictions, distinct containers and cleanup", async () => {
    expect(await probe(image)).toMatchObject({ isolatedRunnerOperational: true });
    await inSandbox(image!, (one) =>
      inSandbox(image!, async (two) => {
        expect(one.name).not.toBe(two.name);
        const inspect = (name: string) =>
          JSON.parse(execFileSync("docker", ["inspect", name], { encoding: "utf8" }))[0];
        for (const box of [one, two]) {
          const info = inspect(box.name);
          expect(info.HostConfig).toMatchObject({
            NetworkMode: "none",
            Privileged: false,
            ReadonlyRootfs: true,
            PidsLimit: 64,
            Memory: 536870912,
            NanoCpus: 1000000000,
          });
          expect(info.Mounts.every((m: { Type: string }) => m.Type === "tmpfs")).toBe(true);
        }
        const exec = (name: string, ...args: string[]) =>
          execFileSync("docker", ["exec", name, ...args], { stdio: "pipe" });
        exec(one.name, "touch", "/work/marker");
        exec(two.name, "test", "!", "-e", "/work/marker");
        expect(() => exec(one.name, "touch", "/tmp/denied")).toThrow();
      }),
    );
  }, 90000);
  it("validates manual banking edits, diagnostics, timeout, and standalone saved revision", async () => {
    const cfg = {
      ...testEnv().cfg,
      COBALT_RUNNER_IMAGE: image,
      COBC_PATH: "missing-native-cobc",
      RUN_TIMEOUT_MS: 2000,
    };
    const api = request(projectApp(cfg)),
      root = "/api/projects/banking";
    const { body: r } = await api.get(root + "/ai/v1/readiness").expect(200);
    expect(r).toMatchObject({
      aiGeneratedExecution: true,
      nativeCompilerAvailable: false,
      mode: "isolated",
    });
    const draft = (await api.get(root + "/change/draft")).body;
    const file = "src/WITHDRAW.cbl",
      source = draft.changes[file];
    const run = async (text: string) => {
      const { body } = await api
        .post(root + "/execution/validate")
        .send({
          revision: r.revision,
          intent: draft.intent,
          confirmed: true,
          changes: { [file]: text },
        })
        .expect(200);
      expect(body.executionMode).toBe("docker");
      return body;
    };
    const edited = source + "      * manually reviewed change\n";
    const proof = await run(edited);
    expect(proof.verdict).toBe("pass");
    expect(proof.characterization.counts).toMatchObject({ expected: 2, unchanged: 8 });
    const bad = await run(source.replace("GOBACK", "INVALID-VERB"));
    expect(bad.verdict).toBe("compile-failed");
    expect(bad.compile.candidate[0].diagnostics.length).toBeGreaterThan(0);
    const hung = await run(
      source.replace(
        "100-WITHDRAW.",
        "100-WITHDRAW.\n           PERFORM FOREVER CONTINUE END-PERFORM",
      ),
    );
    expect(hung.verdict).toBe("run-failed");
    expect(hung.runs.candidate[0].timedOut).toBe(true);
    const { body: next } = await api
      .put(root + "/workspace/files")
      .send({ revision: r.revision, changes: { [file]: edited } })
      .expect(200);
    await api
      .post(root + "/execution/compile")
      .send({ revision: r.revision })
      .expect(409);
    expect(
      (
        await api
          .post(root + "/execution/compile")
          .send({ revision: next.revision })
          .expect(200)
      ).body.ok,
    ).toBe(true);
  }, 180000);
});
