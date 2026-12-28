/** Which service is asked, with which key and which parameters. A local server stands in for the AI. */
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { apiKey, loadConfig, modelParams, OpenAICompatibleProvider } from "../src/index.js";
import { preferredModel, PROVIDERS, providerAt } from "../src/ai/providers.js";

/** Everything .env could set, so that these tests do not depend on the one on this computer. */
const groqLines = {
  LLM_BASE_URL: "https://api.groq.com/openai/v1",
  LLM_MODELS: "openai/gpt-oss-120b,openai/gpt-oss-20b",
  LLM_TPM_BUDGET: "7000",
  LLM_RPM_BUDGET: "25",
  LLM_API_KEY: "",
  GROQ_API_KEY: "groq-test",
  OPENROUTER_API_KEY: "openrouter-test",
};
const config = (env: Record<string, string>) => loadConfig({ ...groqLines, ...env });

describe("choosing the service", () => {
  it("switches with one line, and ignores the other service's settings", () => {
    const groq = config({ LLM_PROVIDER: "groq" });
    expect(groq).toMatchObject({ LLM_TPM_BUDGET: 7000, LLM_RPM_BUDGET: 25 });
    expect(groq.LLM_MODELS).toEqual(["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
    expect(apiKey(groq)).toBe("groq-test");

    const other = config({ LLM_PROVIDER: "openrouter" });
    expect(other).toMatchObject({
      LLM_BASE_URL: "https://openrouter.ai/api/v1",
      LLM_MODELS: ["z-ai/glm-5.3:free"],
      LLM_RPM_BUDGET: 20,
    });
    expect(apiKey(other)).toBe("openrouter-test");
  });

  it("keeps settings that belong to the chosen service", () => {
    const cfg = config({
      LLM_PROVIDER: "openrouter",
      LLM_BASE_URL: "https://openrouter.ai/api/v1",
      LLM_MODELS: "openai/gpt-oss-120b",
    });
    expect(cfg.LLM_MODELS).toEqual(["openai/gpt-oss-120b"]);
  });

  it("never offers one service's key to another", () => {
    const local = { LLM_PROVIDER: "ollama", LLM_BASE_URL: "http://localhost:11434/v1" };
    expect(apiKey(config(local))).toBeUndefined();
    expect(apiKey(config({ LLM_PROVIDER: "openrouter", OPENROUTER_API_KEY: "" }))).not.toBe(
      "groq-test",
    );
    expect(apiKey(config({ ...local, LLM_API_KEY: "own" }))).toBe("own");
  });

  it("recognises a service by its address", () => {
    expect(providerAt("https://openrouter.ai/api/v1")).toBe("openrouter");
    expect(providerAt("https://openrouter.ai.example.com/api/v1")).toBeUndefined();
    expect(providerAt("nonsense")).toBeUndefined();
  });

  it("picks the model for code and the one for questions", () => {
    const models = PROVIDERS.groq!.models;
    expect(preferredModel("groq", models, "code")).toBe("openai/gpt-oss-120b");
    expect(preferredModel("groq", models, "quick")).toBe("openai/gpt-oss-20b");
    expect(preferredModel("openrouter", ["z-ai/glm-5.3:free"], "quick")).toBe("z-ai/glm-5.3:free");
    expect(preferredModel("groq", ["another"], "code")).toBe("another");
  });
});

describe("request parameters", () => {
  const req = { messages: [], maxTokens: 1000 };
  it("sends Groq what it documents", () => {
    expect(modelParams("groq", "openai/gpt-oss-120b", req)).toEqual({
      max_completion_tokens: 1000,
      include_reasoning: false,
      reasoning_effort: "low",
    });
    expect(modelParams("groq", "qwen/qwen3.8-27b", req)).toEqual({
      max_completion_tokens: 1000,
      reasoning_format: "hidden",
    });
  });
  it("tells OpenRouter to keep the code private, and leaves room for reasoning", () => {
    expect(modelParams("openrouter", "z-ai/glm-5.3:free", req)).toEqual({
      max_tokens: 9000,
      provider: { require_parameters: true, data_collection: "deny" },
      reasoning: { effort: "low", exclude: true },
    });
  });
  it("never asks GLM for an effort that it does not accept", () => {
    const sent = (reasoningEffort: "low" | "medium" | "high") =>
      modelParams("openrouter", "z-ai/glm-5.3:free", { ...req, reasoningEffort }).reasoning;
    expect(sent("medium")).toEqual({ effort: "low", exclude: true });
    expect(sent("high")).toEqual({ effort: "high", exclude: true });
  });
});

describe("what goes over the wire", () => {
  const seen: { headers: IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
  const server = createServer((q, s) => {
    let text = "";
    q.on("data", (c) => (text += String(c)));
    q.on("end", () => {
      seen.push({ headers: q.headers, body: JSON.parse(text) as Record<string, unknown> });
      s.setHeader("content-type", "application/json");
      s.end(JSON.stringify({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] }));
    });
  });
  afterAll(() => server.close());

  it("uses one output limit, strict JSON and no details about the user", async () => {
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    const schema = { type: "object", properties: {}, required: [], additionalProperties: false };
    await new OpenAICompatibleProvider("openrouter", url, "k").completeJson(
      "z-ai/glm-5.3:free",
      { messages: [{ role: "user", content: "hi" }], maxTokens: 100 },
      { name: "s", schema },
    );
    expect(seen[0]!.body).toMatchObject({
      max_tokens: 8100,
      response_format: { type: "json_schema", json_schema: { strict: true } },
      provider: { data_collection: "deny" },
    });
    expect(seen[0]!.body).not.toHaveProperty("max_completion_tokens");
    expect(seen[0]!.body).not.toHaveProperty("user");
    expect(seen[0]!.headers).not.toHaveProperty("http-referer");
  });
});
