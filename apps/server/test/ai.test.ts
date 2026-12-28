import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  createApp,
  createServices,
  explain,
  Governor,
  LlmService,
  LlmUnavailableError,
  ProviderError,
  ResponseCache,
  unknownIdentifiers,
  type ExplainResult,
} from "../src/index.js";
import { FakeProvider } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const MODELS = ["m1", "m2", "m3"];
const req = { messages: [{ role: "user" as const, content: "hello" }], maxTokens: 100 };
const opts = { purpose: "test", promptVersion: "t.v1" };
const cacheDir = () => mkdtempSync(join(tmpdir(), "cobalt-cache-"));

describe("Governor", () => {
  it("waits by the limit that the service reports, which refills all the time", () => {
    let now = 0;
    const g = new Governor(["m"], 8000, 30, () => now);
    // Seen live from Groq: the report leaves out the answer, and cached text does not count.
    const settle = g.reserve("m", 4800);
    now = 2000;
    g.observe("m", { limitTokens: 8000, remainingTokens: 7900 });
    // Until the answer is counted, all of the request is.
    expect(g.waitFor("m", 5000)).toBe(14_250 + 500);
    settle(1100, 1000);
    expect(g.waitFor("m", 5000)).toBe(0);
    // No report covers this one yet, so it counts in full.
    g.reserve("m", 5000)(5000, 4000);
    expect(g.waitFor("m", 5000)).toBe(23_250 + 500);
    now += 23_750;
    expect(g.waitFor("m", 5000)).toBe(0);
  });
  it("keeps its own window when no limit is reported, or a lower one is set", () => {
    let now = 0;
    const g = new Governor(["m"], 8000, 30, () => now);
    g.reserve("m", 4800);
    now = 2000;
    expect(g.waitFor("m", 5000)).toBe(58_000);
    g.observe("m", { limitTokens: 250_000, remainingTokens: 240_000 });
    expect(g.waitFor("m", 5000)).toBe(58_000);
  });
  it("prefers the first model and moves on when its minute budget is used", () => {
    let now = 0;
    const g = new Governor(MODELS, 1000, 30, () => now);
    expect(g.plan(600)).toEqual({ model: "m1", waitMs: 0 });
    g.reserve("m1", 600);
    expect(g.plan(600)).toEqual({ model: "m2", waitMs: 0 });
    g.reserve("m2", 600);
    g.reserve("m3", 600);
    const p = g.plan(600);
    expect(p.model).toBe("m1");
    expect("waitMs" in p && p.waitMs).toBe(60_000);
    now = 60_001;
    expect(g.plan(600)).toEqual({ model: "m1", waitMs: 0 });
  });

  it("honours cool-downs, disabled models and impossible requests", () => {
    const g = new Governor(MODELS, 1000, 30, () => 0);
    g.coolDown("m1", 5000);
    g.disable("m2", "decommissioned");
    expect(g.plan(100)).toEqual({ model: "m3", waitMs: 0 });
    expect(g.plan(5000).model).toBeUndefined();
    expect(g.status().find((s) => s.model === "m2")?.disabled).toBe("decommissioned");
  });
});

describe("LlmService", () => {
  const svc = (
    steps: ConstructorParameters<typeof FakeProvider>[0],
    cache = new ResponseCache(cacheDir(), true),
  ) => {
    const p = new FakeProvider(steps);
    return { p, llm: new LlmService(p, new Governor(MODELS, 8000, 30), cache) };
  };

  it("falls back to the next model on a 429 and records the attempts", async () => {
    const { p, llm } = svc([
      { error: new ProviderError("rate_limit", "slow down", 429, 1000) },
      { text: "answer" },
    ]);
    const events: string[] = [];
    const out = await llm.stream(req, { ...opts, onEvent: (e) => events.push(e.type) }, () => {});
    expect(out.text).toBe("answer");
    expect(out.meta.model).toBe("m2");
    expect(out.meta.attempts.map((a) => a.outcome)).toEqual(["rate_limit", "ok"]);
    expect(p.calls.map((c) => c.model)).toEqual(["m1", "m2"]);
    expect(events).toEqual(["model", "fallback", "model"]);
    expect(llm.governor.status()[0]?.coolingMs).toBeGreaterThan(0);
  });

  it("serves an identical request from the cache, labelled as cached", async () => {
    const cache = new ResponseCache(cacheDir(), true);
    const first = svc([{ text: "real answer" }], cache);
    await first.llm.stream(req, opts, () => {});
    const second = svc([], cache);
    const deltas: string[] = [];
    const out = await second.llm.stream(req, opts, (d) => deltas.push(d));
    expect(out.meta.cached).toBe(true);
    expect(out.meta.model).toBe("m1");
    expect(out.meta.cachedAt).toBeTruthy();
    expect(deltas.join("")).toBe("real answer");
    expect(second.p.calls).toHaveLength(0);
  });

  it("rejects invalid JSON and schema violations, then uses the next model", async () => {
    const { llm } = svc([{ text: "not json" }, { text: '{"x": 1}' }, { text: '{"ok": true}' }]);
    const out = await llm.json(
      req,
      { name: "s", schema: {} },
      (x) => {
        if ((x as { ok?: boolean }).ok !== true) throw new Error("ok missing");
        return x as { ok: boolean };
      },
      opts,
    );
    expect(out.value.ok).toBe(true);
    expect(out.meta.attempts.map((a) => a.outcome)).toEqual([
      "invalid_output",
      "invalid_output",
      "ok",
    ]);
  });

  it("stops immediately on an auth error and never switches models mid-stream", async () => {
    await expect(
      svc([{ error: new ProviderError("auth", "bad key", 401) }]).llm.stream(req, opts, () => {}),
    ).rejects.toBeInstanceOf(LlmUnavailableError);
    const partial = svc([{ partialThenError: "half an ans" }, { text: "should not be used" }]);
    await expect(partial.llm.stream(req, opts, () => {})).rejects.toThrow("connection reset");
    expect(partial.p.calls).toHaveLength(1);
  });

  it("reports when no provider is configured", async () => {
    const llm = new LlmService(
      undefined,
      new Governor(MODELS, 8000, 30),
      new ResponseCache(cacheDir(), false),
    );
    expect(llm.configured).toBe(false);
    await expect(llm.stream(req, opts, () => {})).rejects.toThrow(/no AI provider configured/);
  });
});

describe("explain task (fake provider)", () => {
  it("verifies citations and identifiers against the context pack", async () => {
    const good = "Monthly TDS is (tax + cess) / 12 in LK-TDS-MON [[src/TAXCALC.cbl:62-65]].";
    const s1 = createServices(testEnv().cfg, {
      provider: new FakeProvider([{ text: good }]),
      workspaceId: "ex1",
    });
    const r1 = await explain(s1, { question: "How is monthly TDS computed?" }, () => {});
    expect(r1.verification).toMatchObject({ verified: true, unknownIdentifiers: [] });
    expect(r1.pack.items[0]?.ref).toBe("src/TAXCALC.cbl:62-65");

    const bad = "It uses WS-MAGIC-RATE [[src/TAXCALC.cbl:1-5]] and [[src/OTHER.cbl:3-4]].";
    const s2 = createServices(testEnv().cfg, {
      provider: new FakeProvider([{ text: bad }]),
      workspaceId: "ex2",
    });
    const r2 = await explain(s2, { question: "How is monthly TDS computed?" }, () => {});
    expect(r2.verification.verified).toBe(false);
    expect(r2.verification.unknownIdentifiers).toEqual(["WS-MAGIC-RATE"]);
    // Words of the language itself are not names in the code.
    expect(unknownIdentifiers("Add it to WORKING-STORAGE as COMP-3 WS-X.", new Set())).toEqual([
      "WS-X",
    ]);
    expect(r2.verification.citations.map((c) => c.reason)).toEqual([
      "lines outside the provided context",
      "file not in the provided context",
    ]);
  });
});

describe("API routes", () => {
  const { cfg } = testEnv();
  const s = createServices(cfg, {
    provider: new FakeProvider([
      { text: "TDS is computed in 4000-COMPUTE-CESS-TDS [[src/TAXCALC.cbl:62-65]]." },
    ]),
    workspaceId: "routes",
  });
  const app = createApp(s);

  it("serves repository summary, files, graph, search, symbols and hazards", async () => {
    const repo = await request(app).get("/api/repo");
    expect(repo.body.programs.map((p: { id: string }) => p.id)).toEqual([
      "FORM16",
      "PAYROLL",
      "PAYRPT",
      "TAXCALC",
    ]);
    expect(repo.body.hazards.high).toBe(2);
    const files = await request(app).get("/api/files");
    expect(files.body.map((f: { path: string }) => f.path)).toContain("copybooks/TAXSLAB.cpy");
    const content = await request(app).get("/api/files/content").query({ path: "src/TAXCALC.cbl" });
    expect(content.body.content).toContain("PROGRAM-ID. TAXCALC.");
    const graph = await request(app).get("/api/graph");
    expect(graph.body.edges).toContainEqual({
      from: "program:PAYROLL",
      to: "dataset:PAYSLIPS",
      kind: "WRITES_FILE",
    });
    expect(graph.body.nodes.every((n: { kind: string }) => n.kind !== "file")).toBe(true);
    const hits = await request(app).get("/api/search").query({ q: "rebate" });
    expect(hits.body[0].label).toBe("3000-APPLY-REBATE");
    const sym = await request(app)
      .get("/api/symbol")
      .query({ id: "data:TAXCALC::TAX-SLAB-TABLE.TAX-SLAB" });
    expect(sym.body.table.rows).toHaveLength(7);
    expect(sym.body.item.copybook).toBe("TAXSLAB");
    const lower = await request(app)
      .get("/api/symbol")
      .query({ id: "data:TAXCALC::TAX-SLAB-TABLE.TAX-SLAB.SLAB-LOWER" });
    expect(lower.body.item.description).toBe("numeric, 9 integer + 2 decimal digits, 11 bytes");
    expect(lower.body.readers.map((r: { paragraph: string }) => r.paragraph)).toContain(
      "2100-TAX-ONE-SLAB",
    );
    expect((await request(app).get("/api/hazards")).body[0].kind).toBe("HARDCODED_TABLE_BOUND");
  });

  it("computes impact from seeds or changed lines, with labelled why paths", async () => {
    const r = await request(app)
      .post("/api/impact")
      .send({ file: "copybooks/TAXSLAB.cpy", lines: [22] });
    expect(r.body.affected.program.map((p: { label: string }) => p.label).sort()).toEqual([
      "FORM16",
      "PAYROLL",
      "PAYRPT",
      "TAXCALC",
    ]);
    expect(r.body.affected.dataset[0].why[0].fromLabel).toBeTruthy();
  });

  it("streams an explanation over SSE", async () => {
    const r = await request(app)
      .post("/api/explain")
      .send({ question: "How is monthly TDS computed?" })
      .buffer(true)
      .parse((res, cb) => {
        let data = "";
        res.on("data", (c: Buffer) => (data += c.toString()));
        res.on("end", () => cb(null, data));
      });
    const events = (r.body as string)
      .split("\n\n")
      .filter(Boolean)
      .map((block) => ({
        event: /event: (\w+)/.exec(block)?.[1],
        data: JSON.parse(/data: (.*)/.exec(block)?.[1] ?? "null"),
      }));
    expect(
      events
        .filter((e) => e.event === "delta")
        .map((e) => e.data.text)
        .join(""),
    ).toContain("4000-COMPUTE-CESS-TDS");
    const done = events.find((e) => e.event === "done")?.data as ExplainResult;
    expect(done.verification.verified).toBe(true);
    expect(done.meta.provider).toBe("fake");
  });

  it("reports AI status without exposing the key, and rejects path traversal", async () => {
    const st = await request(app).get("/api/ai/status");
    expect(st.body).toMatchObject({ configured: true, provider: "fake" });
    expect(JSON.stringify(st.body)).not.toMatch(/gsk_|API_KEY/);
    const bad = await request(app).get("/api/files/content").query({ path: "../../package.json" });
    expect(bad.status).toBe(400);
  });
});

describe("code model preference", () => {
  const primary = "openai/gpt-oss-120b",
    backup = "openai/gpt-oss-20b";
  const schema = { name: "edits", schema: {} };
  const options = { ...opts, preferred: primary, purpose: "edit" };
  const ok = { text: '{"ok":true}' };
  it("gives a second consecutive edit a countdown on 120b", async () => {
    let now = 0;
    const g = new Governor([primary, backup], 8000, 30, () => now);
    const provider = new FakeProvider([ok, ok]);
    const llm = new LlmService(provider, g, new ResponseCache(cacheDir(), false));
    const call = () => llm.json({ ...req, maxTokens: 6500 }, schema, async (x) => x, options);
    await call();
    now = 59970;
    const events: string[] = [];
    await llm.json({ ...req, maxTokens: 6500 }, schema, async (x) => x, {
      ...options,
      onEvent: (e) => {
        events.push(e.type);
        if (e.type === "waiting") {
          expect(e.waitMs).toBe(30);
          now += e.waitMs;
        }
      },
    });
    expect(events).toEqual(["waiting", "model"]);
    expect(provider.calls.map((c) => c.model)).toEqual([primary, primary]);
  });
  it("waits up to a minute, with immediate fallback for long cooldowns and disabled models", () => {
    const g = new Governor([primary, backup], 8000, 30, () => 0);
    g.reserve(primary, 6500);
    expect(g.plan(6500, new Set(), primary, 60000)).toEqual({ model: primary, waitMs: 60000 });
    expect(g.plan(6500, new Set(), primary)).toEqual({ model: backup, waitMs: 0 });
    g.coolDown(primary, 61000);
    expect(g.plan(6500, new Set(), primary, 60000).model).toBe(backup);
    g.disable(primary, "offline");
    expect(g.plan(6500, new Set(), primary, 60000).model).toBe(backup);
  });
  it("retries a refused policy on 120b once then uses 20b", async () => {
    const provider = new FakeProvider([{ text: "{}" }, { text: "{}" }, ok]);
    const llm = new LlmService(
      provider,
      new Governor([primary, backup], 8000, 30),
      new ResponseCache(cacheDir(), false),
    );
    const res = await llm.json(
      req,
      schema,
      async (x) => {
        if (!(x as { ok: boolean }).ok) throw new Error("bad");
        return x;
      },
      { ...options, purpose: "assertions" },
    );
    expect(res.meta.attempts.map((a) => a.model)).toEqual([primary, primary, backup]);
  });
});

it("awaits async validation on cache hits and retries a newly detected compiler failure", async () => {
  const provider = new FakeProvider([{ text: "1" }, { text: "2" }]);
  const llm = new LlmService(
    provider,
    new Governor(["m1"], 8000, 30),
    new ResponseCache(cacheDir(), true),
  );
  let count = 0;
  const call = () =>
    llm.json(
      req,
      { name: "edits", schema: {} },
      async (x) => {
        count++;
        return Number(x);
      },
      opts,
      async (n) => (count > 1 && n === 1 ? "missing period" : undefined),
    );
  expect((await call()).value).toBe(1);
  expect((await call()).value).toBe(2);
  expect(count).toBe(3);
  expect(provider.calls).toHaveLength(2);
});
