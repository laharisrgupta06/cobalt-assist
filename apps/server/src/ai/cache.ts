/**
 * Content-addressed response cache. Entries are real past model responses written by LlmService only;
 * callers always see `cached: true` with the original model and timestamp.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatRequest, Usage } from "./provider.js";

export interface CacheEntry {
  key: string;
  createdAt: string;
  provider: string;
  model: string;
  purpose: string;
  promptVersion: string;
  text: string;
  usage?: Usage;
}

export function cacheKey(
  provider: string,
  promptVersion: string,
  req: ChatRequest,
  schemaName?: string,
): string {
  const h = createHash("sha256");
  h.update(
    JSON.stringify({
      provider,
      promptVersion,
      schemaName: schemaName ?? null,
      messages: req.messages,
      maxTokens: req.maxTokens,
    }),
  );
  return h.digest("hex");
}

export class ResponseCache {
  constructor(
    private readonly dir: string,
    readonly enabled: boolean,
  ) {}

  get(key: string): CacheEntry | undefined {
    if (!this.enabled) return undefined;
    const p = join(this.dir, `${key}.json`);
    return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as CacheEntry) : undefined;
  }

  set(entry: CacheEntry): void {
    if (!this.enabled) return;
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, `${entry.key}.json`), JSON.stringify(entry, null, 2));
  }
}
