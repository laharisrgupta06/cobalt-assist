import { readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { it, expect } from "vitest";
import { createApp, createServices } from "../src/index.js";
import { hasCobc, testEnv } from "./helpers.js";

it("rejects non-source paths and fabricated approvals", async () => {
  const api = request(createApp(createServices(testEnv().cfg, { provider: null })));
  const { body } = await api.get("/api/change/draft").expect(200);
  await api
    .post("/api/change/validate")
    .send({ ...body, request: "test", changes: { "../bad.cbl": "bad" } })
    .expect(400);
  await api.post("/api/change/approve").send({ runId: "fake", acknowledged: true }).expect(409);
});
it.skipIf(!hasCobc())(
  "binds approval to a reviewed run and restores baseline on reset",
  async () => {
    const s = createServices(testEnv().cfg, { provider: null });
    const api = request(createApp(s));
    const { body } = await api.get("/api/change/draft").expect(200);
    const validate = async () => {
      const response = await api
        .post("/api/change/validate")
        .send({ ...body, request: "Budget 2027" })
        .expect(200);
      const done = response.text.split("\n\n").find((line) => line.includes("event: done"));
      return JSON.parse(done!.split("data: ")[1]!).result.runId;
    };
    const runId = await validate();
    const approve = (acknowledged: boolean) =>
      api.post("/api/change/approve").send({ runId, acknowledged });
    await approve(false).expect(409);
    expect(s.manager.changedFiles(s.repo.workspace)).toEqual({});
    const approved = await approve(true).expect(200);
    expect(approved.body.report).toContain("missing-expected");
    expect(approved.body.report).toContain("FORM16");
    expect(
      JSON.parse(readFileSync(join(s.cfg.COBALT_HOME, "evidence", runId + ".json"), "utf8"))
        .approval.acknowledged,
    ).toBe(true);
    expect(s.manager.changedFiles(s.repo.workspace)).toEqual(body.changes);
    await approve(true).expect(409);
    const stale = await validate();
    await api.post("/api/workspace/reset").send({ confirm: true }).expect(204);
    await api.post("/api/change/approve").send({ runId: stale, acknowledged: true }).expect(409);
    expect(s.manager.changedFiles(s.repo.workspace)).toEqual({});
  },
  60000,
);
