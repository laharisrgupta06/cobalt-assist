/**
 * Check the AI provider: key accepted, configured models available, and the account's real rate limits.
 * Makes one tiny request per configured model. Never prints the API key.
 * Usage: pnpm ai:check
 */
import { apiKey, loadConfig, OpenAICompatibleProvider } from "@cobalt/server";
import { PROVIDERS } from "../apps/server/src/ai/providers.js";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const key = apiKey(cfg);
  if (!key) {
    console.log(
      "✘ no API key configured (set " +
        (PROVIDERS[cfg.LLM_PROVIDER]?.key ?? "LLM_API_KEY") +
        " in .env)",
    );
    process.exitCode = 1;
    return;
  }
  const provider = new OpenAICompatibleProvider(
    cfg.LLM_PROVIDER,
    cfg.LLM_BASE_URL,
    key,
    cfg.LLM_TIMEOUT_MS,
  );
  const available = await provider.listModels();
  console.log(
    `provider ${cfg.LLM_PROVIDER} at ${cfg.LLM_BASE_URL}: key accepted, ${available.length} models listed`,
  );
  let ok = 0;
  for (const model of cfg.LLM_MODELS) {
    if (!available.includes(model)) {
      console.log(`✘ ${model}: not available on this account`);
      continue;
    }
    try {
      const r = await provider.completeJson(
        model,
        { messages: [{ role: "user", content: 'Return {"ok": true}.' }], maxTokens: 300 },
        {
          name: "ping",
          schema: {
            type: "object",
            properties: { ok: { type: "boolean" } },
            required: ["ok"],
            additionalProperties: false,
          },
        },
      );
      const parsed = JSON.parse(r.text) as { ok?: boolean };
      ok++;
      console.log(
        `✔ ${model}: strict JSON ${parsed.ok === true ? "ok" : `unexpected ${r.text}`} · usage ${r.usage?.inputTokens ?? "?"}+${r.usage?.outputTokens ?? "?"} tokens` +
          ` · limits: ${r.rate.limitTokens ?? "?"} tokens/min (remaining ${r.rate.remainingTokens ?? "?"}), ${r.rate.limitRequests ?? "?"} requests/day (remaining ${r.rate.remainingRequests ?? "?"})`,
      );
    } catch (err) {
      const e = err as { kind?: string; status?: number; message?: string };
      console.log(
        `✘ ${model}: ${e.kind ?? "error"} ${e.status ?? ""} ${(e.message ?? "").slice(0, 160)}`,
      );
    }
  }
  process.exitCode = ok > 0 ? 0 : 1;
}

main().catch((err: unknown) => {
  const e = err as { kind?: string; message?: string };
  console.error(`✘ ${e.kind ?? "error"}: ${(e.message ?? String(err)).slice(0, 200)}`);
  process.exitCode = 1;
});
