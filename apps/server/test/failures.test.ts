/** Each way an AI request can fail, from the service's own error to the words the developer reads. */
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { duration } from "../src/ai/failures.js";
import { REPO_ROOT } from "../src/config.js";
import { createApp, createServices, OpenAICompatibleProvider } from "../src/index.js";
import { testEnv } from "./helpers.js";

type Reply = (s: ServerResponse) => void;
const json =
  (status: number, body: object, headers: Record<string, string> = {}): Reply =>
  (s) => {
    s.writeHead(status, { "content-type": "application/json", ...headers });
    s.end(JSON.stringify(body));
  };
const error = (code: number, message = "x", metadata = {}, headers = {}) =>
  json(code, { error: { code, message, metadata } }, headers);
const answer = (content: string, finish_reason = "stop") =>
  json(200, { choices: [{ message: { content }, finish_reason }] });
const answerStream =
  (content: string): Reply =>
  (s) => {
    s.writeHead(200, { "content-type": "text/event-stream" });
    s.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`);
  };

let logged: string[] = [];
let queue: Reply[] = [];
let calls = 0;
const service = createServer((q, s) => {
  q.resume().on("end", () => {
    calls++;
    (queue.length > 1 ? queue.shift()! : queue[0]!)(s);
  });
});
let url = "";
beforeAll(async () => {
  await new Promise<void>((done) => service.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(service.address() as AddressInfo).port}/v1`;
});
afterAll(() => service.close());
beforeEach(() => (calls = 0));

async function setup(extra: object = {}, provider?: null, address = url) {
  const cfg = {
    ...testEnv().cfg,
    DEMO_REPO: join(REPO_ROOT, "examples/banking-system"),
    LLM_PROVIDER: "openrouter",
    LLM_API_KEY: undefined,
    LLM_MODELS: ["z-ai/glm-5.3:free"],
    LLM_TPM_BUDGET: 100_000,
    LLM_CACHE: "off" as const,
    ...extra,
  };
  const s = createServices(cfg, {
    workspaceId: "banking",
    provider: provider ?? new OpenAICompatibleProvider("openrouter", address, "secret-key", 400),
    ...(provider === null ? { provider: null } : {}),
  });
  logged = [];
  s.log = (line) => logged.push(line);
  const api = request(createApp(s));
  const { revision } = (await api.get("/api/ai/v1/status").expect(200)).body as {
    revision: string;
  };
  const root = "/api/ai/v1/workspaces/banking/conversations";
  const { id } = (await api.post(root).send({ revision })).body as { id: string };
  return async (instruction = "/explain this", more: object = {}) => {
    const r = await api.post(`${root}/${id}/messages`).send({
      revision,
      provider: "openrouter",
      instruction,
      filePath: "src/WITHDRAW.cbl",
      ...more,
    });
    expect(r.text).not.toContain("secret-key");
    return { status: r.status, ...(r.body as { code: string; error: string; text?: string }) };
  };
}

describe("limits", () => {
  it("says when a used-up daily limit ends, without waiting for it", async () => {
    const reset = String(Date.now() + 5 * 3_600_000 - 60_000);
    queue = [error(429, "free-models-per-day", {}, { "x-ratelimit-reset": reset })];
    expect(await (await setup())()).toMatchObject({
      code: "rate_limit",
      error: "Try again in 5 hours.",
    });
    expect(calls).toBe(1);
  });
  it("names the seconds when the service does", async () => {
    queue = [error(429, "slow down", {}, { "retry-after": "80" })];
    const r = await (await setup())();
    expect(r.code).toBe("rate_limit");
    expect(r.error).toMatch(/^Try again in (79|80) seconds\.$/);
  });
  it("does not blame the account when the model's host is full (seen live from GLM-5.3)", async () => {
    const full = { limit_source: "upstream_provider_shared_pool", provider_name: "Decart" };
    queue = [error(429, "Provider returned error", full, { "retry-after": "80" })];
    const r = await (await setup())();
    expect(r.code).toBe("host_busy");
    expect(r.error).toContain("Your own limit is not used up. Try again in");
  });
  it("keeps the reason for a refusal when a limit stops the second try", async () => {
    queue = [answer("not json"), error(429, "slow down", {}, { "retry-after": "300" })];
    const r = await (await setup({ LLM_MODELS: ["z-ai/glm-5.3:free", "b"] }))("/edit Reject all");
    expect(r).toMatchObject({ status: 422, code: "invalid_output" });
    expect(r.error).toBe(
      "The answer was not valid JSON. The limit left no room for another try. Try again in 5 minutes. Your code was not changed.",
    );
  });
  it("writes durations that are long enough", () => {
    expect([0, 40_000, 90_000, 300_001, 5_400_000].map(duration)).toEqual([
      "1 second",
      "40 seconds",
      "2 minutes",
      "6 minutes",
      "2 hours",
    ]);
  });
});

describe("too much code", () => {
  it("is found before a request is spent", async () => {
    const r = await (await setup({ LLM_TPM_BUDGET: 1500 }))();
    expect(r).toMatchObject({ status: 413, code: "too_large" });
    expect(r.error).toContain("Select a smaller part");
    expect(calls).toBe(0);
  });
  it("is recognised when the service finds it", async () => {
    queue = [error(400, "maximum context length exceeded")];
    expect(await (await setup())()).toMatchObject({ code: "too_large" });
  });
});

describe("the key and the account", () => {
  it("says which key is missing", async () => {
    const r = await (await setup({}, null))("/explain this", { provider: "none" });
    expect(r.code).toBe("not_configured");
    expect(r.error).toContain("Add OPENROUTER_API_KEY to .env");
  });
  it("says which key was rejected", async () => {
    queue = [error(401, "No auth credentials found")];
    const r = await (await setup())();
    expect(r.code).toBe("bad_key");
    expect(r.error).toContain("OpenRouter did not accept OPENROUTER_API_KEY");
    expect(calls).toBe(1);
  });
  it.each([
    ["no credit", error(402, "Insufficient credits")],
    ["a spent key", error(403, "Limit", { limit_source: "openrouter_key_limit" })],
  ])("recognises %s", async (_, reply) => {
    queue = [reply];
    const r = await (await setup())();
    expect(r.code).toBe("no_credit");
    expect(r.error).toContain("spending limit");
  });
  it("does not blame the key when the service declines the content", async () => {
    queue = [error(403, "flagged", { error_type: "content_policy_violation" })];
    expect((await (await setup())()).code).toBe("not_accepted");
  });
});

describe("an answer that the service cannot read", () => {
  const failure = (message: string, code = "output_parse_failed") => ({
    error: { message, type: "invalid_request_error", code, failed_generation: "PRIVATE COBOL" },
  });
  const wordings = [
    "Parsing failed. Please adjust your prompt. See 'failed_generation' for more details.",
    "Parsing failed. Please adjust your prompt.",
  ];
  const midStream =
    (body: object, before = ""): Reply =>
    (s) => {
      s.writeHead(200, { "content-type": "text/event-stream" });
      if (before)
        s.write(`data: ${JSON.stringify({ choices: [{ delta: { content: before } }] })}\n\n`);
      s.end(`event: error\ndata: ${JSON.stringify(body)}\n\n`);
    };
  const expected = {
    status: 502,
    code: "unreadable",
    error:
      "The AI answered, but OpenRouter could not read the answer. Your code was not changed. Retry, or ask about less code.",
  };
  it.each([
    ["at once", wordings[0]!, json],
    ["at once, in other words", wordings[1]!, json],
    ["in a stream", wordings[0]!, midStream],
    ["in a stream, in other words", wordings[1]!, midStream],
  ])("is reported as that, %s", async (_, message, kind) => {
    queue = [kind === json ? json(400, failure(message)) : midStream(failure(message))];
    const r = await (await setup())();
    expect(r).toMatchObject(expected);
    expect(JSON.stringify(r)).not.toContain("PRIVATE");
  });
  it("is reported for an edit too, whatever its code", async () => {
    queue = [json(400, failure("Failed to validate JSON.", "json_validate_failed"))];
    expect(await (await setup())("/edit Reject all")).toMatchObject(expected);
  });
  it("is reported when part of the answer had already appeared, without starting again", async () => {
    queue = [midStream(failure(wordings[1]!), "It rejects ")];
    expect(await (await setup())()).toMatchObject(expected);
    expect(calls).toBe(1);
  });
  it("leaves one line in the server's log, without any code, prompt or key", async () => {
    const reply = json(400, failure("secret-key PRIVATE COBOL"), { "x-request-id": "req_01abc" });
    queue = [reply];
    await (
      await setup()
    )("/explain MY-PRIVATE-FIELD");
    expect(logged).toHaveLength(1);
    const once = "z-ai/glm-5.3:free generation_failed 400 output_parse_failed request req_01abc";
    expect(logged[0]).toMatch(/^\d{4}-\d\d-\d\dT\S+ AI explain failed \(unreadable\): /);
    expect(logged[0]!.split("): ")[1]).toBe(`${once}, then ${once}`);
    expect(logged[0]).not.toMatch(/PRIVATE|secret/);
  });
  it("logs nothing for an answer, or for a request that never reached a model", async () => {
    queue = [answerStream("It rejects the withdrawal.")];
    await (
      await setup()
    )();
    await (
      await setup({}, null)
    )("/explain this", { provider: "none" });
    await (
      await setup()
    )("/edit Reject all", { filePath: undefined });
    expect(logged).toEqual([]);
  });
  it("does not blame the connection for another error in a stream", async () => {
    queue = [midStream({ error: { message: "Internal error", code: "internal_error" } }, "It ")];
    expect((await (await setup())()).code).toBe("service_down");
  });
});

describe("the service", () => {
  it("cannot be reached", async () => {
    const r = await (await setup({}, undefined, "http://127.0.0.1:9/v1"))();
    expect(r).toMatchObject({
      code: "unreachable",
      error: "Couldn't reach OpenRouter. Check the connection and retry.",
    });
  });
  it("takes too long", async () => {
    queue = [() => undefined];
    const r = await (await setup())();
    expect(r).toMatchObject({ status: 504, code: "timeout" });
  });
  it("gets a second try after a brief outage, and is not switched off by a longer one", async () => {
    const down = error(503, "overloaded", {}, { "retry-after": "1" });
    const ask = await setup();
    queue = [down, answerStream("It rejects the withdrawal.")];
    expect(await ask()).toMatchObject({ status: 200, text: "It rejects the withdrawal." });
    queue = [down];
    calls = 0;
    expect(await ask()).toMatchObject({
      code: "service_down",
      error: "OpenRouter has a problem right now (503). Try again in 1 second.",
    });
    expect(calls).toBe(2);
    queue = [answerStream("Back again.")];
    expect(await ask()).toMatchObject({ status: 200, text: "Back again." });
  });
  it("does not offer the model, or no host fits the privacy settings", async () => {
    queue = [error(404, "No endpoints found for z-ai/glm-5.3:free")];
    const gone = await setup();
    expect((await gone()).code).toBe("no_model");
    expect((await gone()).code).toBe("no_model");
    expect(calls).toBe(1); // it stays off
    queue = [error(404, "No endpoints found matching your data policy")];
    expect((await (await setup())()).code).toBe("no_host");
  });
  it("answers with a failure inside a successful response", async () => {
    queue = [json(200, { error: { code: 429, message: "upstream" } }, { "retry-after": "300" })];
    const r = await (await setup())("/edit Reject all");
    expect(r).toMatchObject({ code: "rate_limit", error: "Try again in 5 minutes." });
  });
});

describe("a missing part of the request", () => {
  it.each([
    ["/edit Reject all", { filePath: undefined }, "Open a file first"],
    ["/fix", {}, "Describe what's wrong, such as /fix The total is printed twice."],
    ["/format", {}, "There is no /format command"],
  ])("%s says what to do next", async (instruction, more, next) => {
    const r = await (await setup())(instruction, more);
    expect(r).toMatchObject({ status: 400, code: "needs_input" });
    expect(r.error).toContain(next);
    expect(calls).toBe(0);
  });
});
