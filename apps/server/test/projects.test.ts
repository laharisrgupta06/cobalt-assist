import { fixtureText } from "../../../scripts/bank-fixtures.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import request from "supertest";
import { expect, it } from "vitest";
import { REPO_ROOT } from "../src/config.js";
import { projectApp } from "../src/workspace/projects.js";
import { neighbors } from "../src/workspace/values.js";
import { testEnv, hasCobc } from "./helpers.js";
const base = "/api/projects";
const tiny = readFileSync(join(REPO_ROOT, "examples/tiny/HELLO.COB"), "utf8");
function zip(path: string, data: string) {
  const name = Buffer.from(path),
    content = Buffer.from(data);
  const h = Buffer.alloc(30),
    d = Buffer.alloc(46),
    end = Buffer.alloc(22);
  h.writeUInt32LE(0x04034b50);
  h.writeUInt16LE(20, 4);
  h.writeUInt32LE(crc32(content), 14);
  h.writeUInt32LE(content.length, 18);
  h.writeUInt32LE(content.length, 22);
  h.writeUInt16LE(name.length, 26);
  d.writeUInt32LE(0x02014b50);
  h.copy(d, 6, 4, 30);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12);
  end.writeUInt32LE(30 + name.length + content.length, 16);
  return Buffer.concat([h, name, content, d, name, end]);
}
it("imports zipped source with no manifest and retains it on restart", async () => {
  const { cfg } = testEnv();
  const api = request(projectApp(cfg));
  const {
    body: { id },
  } = await api
    .post(base)
    .type("application/zip")
    .send(zip("folder/Hello.CoBoL", tiny))
    .expect(201);
  const prefix = base + "/" + id;
  const reopened = request(projectApp(cfg));
  const { body } = await reopened.get(prefix + "/summary").expect(200);
  expect(body.possibleMains).toEqual(["Hello.CoBoL"]);
  expect(body.mode).toBe("analysis");
  expect((await reopened.get(prefix + "/repo")).body.programs[0].id).toBe("HELLO");
  await reopened
    .post(prefix + "/change/validate")
    .send({})
    .expect(403);
  await reopened
    .post(prefix + "/explain")
    .send({})
    .expect(403);
});
it("rejects unsafe imports and stale or unreviewed changes", async () => {
  const api = request(projectApp(testEnv().cfg));
  for (const name of ["../bad.cbl", "/a.cbl", "x.sh", "a\\b.cbl", "x/.env"])
    await api.post(base).type("application/zip").send(zip(name, tiny)).expect(400);
  await api
    .post(base)
    .send({ files: { "A.cbl": tiny, "a.CBL": tiny } })
    .expect(400);
  await api
    .post(base + "/banking/change/validate")
    .send({ changes: { "a.cbl": "bad" } })
    .expect(403);
  await api
    .post(base + "/banking/change/approve")
    .send({ runId: "invalid" })
    .expect(409);
});
it("uses core COPY resolution, identifies numeric boundaries and does not trust commands", async () => {
  const api = request(projectApp(testEnv().cfg));
  const files = {
    "main.CBL": tiny
      .replace(
        "       PROCEDURE",
        "       DATA DIVISION.\n       WORKING-STORAGE SECTION.\n       COPY MONEY.\n       PROCEDURE",
      )
      .replace("           STOP", "           IF CASH < 1000 DISPLAY CASH END-IF\n           STOP"),
    "MONEY.CoPy": "       01 CASH PIC 9(5)V99.\n",
    "cobalt.json": '{"command":"untrusted"}',
  };
  const {
    body: { id },
  } = await api.post(base).send({ files }).expect(201);
  const prefix = base + "/" + id;
  const { body } = await api.get(prefix + "/summary").expect(200);
  expect(body.programs[0].copies[0].file).toBe("MONEY.CoPy");
  expect(body.issues.join(" ")).toContain("Invalid");
  const vals = (await api.get(prefix + "/tests/boundaries")).body.cases;
  expect(vals.map((v: any) => v.input.CASH)).toContain("999.99");
  expect(vals[0].status).toBe("unbound");
});
it("handles precision and representable limits exactly", () => {
  expect(neighbors("1000", 5, 2).slice(0, 3)).toEqual(["999.99", "1000.00", "1000.01"]);
  expect(neighbors("99", 2, 0)).toEqual(["98", "99", "0"]);
  expect(neighbors("0", 2, 2, true)[0]).toBe("-0.01");
});
it.skipIf(!hasCobc())(
  "checks actual bank statements before and after and isolates approvals",
  async () => {
    const { cfg } = testEnv(),
      api = request(projectApp(cfg)),
      p = base + "/banking";
    const { body: draft } = await api.get(p + "/change/draft").expect(200);
    const response = await api.post(p + "/change/validate").send(draft);
    expect(response.status, response.text).toBe(200);
    const done = response.text.split("\n\n").find((x) => x.startsWith("event: done"));
    expect(done, response.text).toBeDefined();
    const result = JSON.parse(done!.split("data: ")[1]!).result;
    expect(result.verdict).toBe("pass");
    expect(result.characterization.counts).toMatchObject({ total: 10, expected: 2, unchanged: 8 });
    const runId = result.runId;
    for (const [folder, golden] of [
      ["baseline", "before"],
      ["candidate", "after"],
    ]) {
      const observed = readFileSync(
        join(cfg.COBALT_HOME, "projects", "runs", runId, "io-" + folder, "STATEMENTS.dat"),
        "utf8",
      );
      const reference = readFileSync(
        join(REPO_ROOT, "examples/banking-system/expected/" + golden + ".dat"),
        "utf8",
      );
      expect(fixtureText(observed)).toBe(fixtureText(reference));
    }
    await api
      .post(p + "/change/approve")
      .send({ runId })
      .expect(200);
    expect((await api.get(p + "/export")).body.changes).toEqual(draft.changes);
    expect((await api.get(base + "/payroll/export")).body.changes).toEqual({});
    await api
      .post(p + "/workspace/reset")
      .send({ confirm: true })
      .expect(204);
    await api
      .post(p + "/change/approve")
      .send({ runId })
      .expect(409);
    expect((await api.get(p + "/export")).body.changes).toEqual({});
  },
  30000,
);
