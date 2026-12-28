import { it, expect, vi } from "vitest";
import request from "supertest";
import { projectApp } from "../src/workspace/projects.js";
import { isolation, supported, inSandbox, localDockerHost } from "../src/cobc/docker.js";
import { testEnv, hasCobc } from "./helpers.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config.js";

const bank = "/api/projects/banking";
const image = "sha256:" + "0".repeat(64);
it("allows only known build flags and source paths", () => {
  const m = JSON.parse(readFileSync(join(REPO_ROOT, "demo-repo/cobalt.json"), "utf8"));
  expect(supported(m)).toBe(true);
  expect(supported({ ...m, cobcFlags: ["-unsafe"] })).toBe(false);
  m.executables[0].main = "../outside.cbl";
  expect(supported(m)).toBe(false);
  expect(isolation).toEqual(
    expect.arrayContaining([
      "--network=none",
      "--user=65534:65534",
      "--read-only",
      "--pids-limit=64",
      "--cap-drop=ALL",
      "--cpus=1",
      "--memory=512m",
    ]),
  );
  expect(isolation.some((a) => /^--(privileged|mount|volume|env)/.test(a))).toBe(false);
});
it("rejects mutable tags without starting a job", async () => {
  const fn = vi.fn();
  await expect(inSandbox("sample:latest", fn)).rejects.toMatchObject({ code: "disabled" });
  expect(fn).not.toHaveBeenCalled();
});
it("reports failed probes and never executes a non-reviewed candidate natively", async () => {
  const { cfg } = testEnv();
  const api = request(projectApp({ ...cfg, COBALT_RUNNER_IMAGE: image }));
  vi.stubEnv("DOCKER_HOST", "unix:///nonexistent-cobalt-test.sock");
  try {
    const { body: r } = await api.get(bank + "/ai/v1/readiness").expect(200);
    expect(r).toMatchObject({
      aiGeneratedExecution: false,
      executionConfigured: true,
      dockerAvailable: false,
      isolatedRunnerOperational: false,
      reviewedSampleExecution: hasCobc(),
      standaloneCompilation: false,
    });
    const draft = (await api.get(bank + "/change/draft")).body;
    const post = () =>
      api
        .post(bank + "/execution/validate")
        .send({ ...draft, revision: r.revision, confirmed: true });
    if (hasCobc())
      expect((await post().expect(200)).body).toMatchObject({
        executionMode: "native",
        verdict: "pass",
      });
    draft.changes["src/WITHDRAW.cbl"] += "      * harmless edit\n";
    await post().expect(403);
    await api
      .post(bank + "/execution/compile")
      .send({ revision: "old" })
      .expect(409);
    await api
      .post(bank + "/execution/compile")
      .send({ revision: r.revision })
      .expect(503);
  } finally {
    vi.unstubAllEnvs();
  }
}, 30000);
it("separates declared configuration from import permission", async () => {
  const api = request(projectApp({ ...testEnv().cfg, COBALT_RUNNER_IMAGE: undefined }));
  const {
    body: { id },
  } = await api
    .post("/api/projects")
    .send({ files: { "src/A.cbl": "       IDENTIFICATION DIVISION.\n       PROGRAM-ID. A.\n" } })
    .expect(201);
  const prefix = "/api/projects/" + id;
  const { body } = await api.get(prefix + "/ai/v1/readiness").expect(200);
  expect(body).toMatchObject({
    executionConfigured: false,
    aiGeneratedExecution: false,
    mode: "analysis",
    reviewedSampleExecution: false,
  });
  const run = { revision: body.revision, program: "src/A.cbl", confirmed: true };
  await api
    .post(prefix + "/execution/compile")
    .send({ revision: body.revision })
    .expect(403);
  await api
    .post(prefix + "/execution/run")
    .send(run)
    .expect(403);
});
it("never compiles or runs an import when Docker is off, not even with a native compiler", async () => {
  const api = request(projectApp({ ...testEnv().cfg, COBALT_RUNNER_IMAGE: image }));
  vi.stubEnv("DOCKER_HOST", "unix:///nonexistent-cobalt-test.sock");
  try {
    const hello = readFileSync(join(REPO_ROOT, "examples/tiny/HELLO.COB"), "utf8");
    const { id } = (await api.post("/api/projects").send({ files: { "HELLO.COB": hello } })).body;
    const prefix = "/api/projects/" + id;
    const { body } = await api.get(prefix + "/ai/v1/readiness").expect(200);
    expect(body).toMatchObject({
      mode: "analysis",
      dockerAvailable: false,
      standaloneCompilation: false,
      programRun: false,
      programs: ["HELLO.COB"],
    });
    const { revision } = body;
    await api
      .post(prefix + "/execution/compile")
      .send({ revision })
      .expect(503);
    await api
      .post(prefix + "/execution/run")
      .send({ revision, program: "HELLO.COB", confirmed: true })
      .expect(503);
  } finally {
    vi.unstubAllEnvs();
  }
}, 30000);
it("runs one program only for imports, because a sample is a whole job", async () => {
  const api = request(projectApp({ ...testEnv().cfg, COBALT_RUNNER_IMAGE: image }));
  const { revision } = (await api.get(bank + "/ai/v1/status")).body;
  await api
    .post(bank + "/execution/run")
    .send({ revision, program: "src/PROCESS.cbl", confirmed: true })
    .expect(403);
});

it("finds the per-user Desktop socket even with an empty Docker client config", () => {
  const exists = vi.fn((path: string) => path === "/Users/test/.docker/run/docker.sock");
  expect(localDockerHost("", "darwin", "/Users/test", exists)).toBe(
    "unix:///Users/test/.docker/run/docker.sock",
  );
  expect(localDockerHost("", "darwin", "/Users/other", exists)).toBeUndefined();
  expect(localDockerHost("", "linux", "/Users/test", exists)).toBeUndefined();
});
it("respects explicit Unix sockets and refuses remote daemon overrides", () => {
  const exists = vi.fn(() => true);
  expect(localDockerHost("unix:///custom.sock", "darwin", "/Users/test", exists)).toBe(
    "unix:///custom.sock",
  );
  expect(() => localDockerHost("tcp://remote:2375", "darwin", "/Users/test", exists)).toThrow(
    /Unix socket/,
  );
  expect(exists).not.toHaveBeenCalled();
});
