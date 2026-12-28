import { randomUUID, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProposalV1 } from "./drafts.js";
import type { Services } from "../services.js";
import { listFiles } from "../workspace/manager.js";
import type { Conversation, MessageRequest, Action, Turn } from "./contracts.js";

export class Fault extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function requireValid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Fault(400, "invalid", message);
}
/** For a request that is fine but not complete. `next` tells the developer what to do. */
export function requireInput(condition: unknown, next: string): asserts condition {
  if (!condition) throw new Fault(400, "needs_input", next);
}
export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function snapshot(s: Services) {
  const ws = s.repo.workspace;
  if (ws.revision) return ws.revision;
  const files = listFiles(ws.baseline).map((f) => [f, s.manager.readFile(ws, "baseline", f)]);
  return digest([ws.id, files]);
}
export function guard(s: Services, revision: string, current: string) {
  if (
    revision !== current ||
    s.repo.workspace.isCurrent?.() === false ||
    snapshot(s) !== current ||
    Object.keys(s.manager.changedFiles(s.repo.workspace)).length ||
    listFiles(s.repo.workspace.working).length !== listFiles(s.repo.workspace.baseline).length
  )
    throw new Fault(409, "stale", "Refresh workspace");
}
/** `policies`: the project's outputs are known, so a sentence about business rules can mean a policy. */
export function route(m: MessageRequest, policies = true): Action {
  const [command] = m.instruction.toLowerCase().split(/\s/);
  const commands = new Map<string, Action>([
    ["/explain", "explain"],
    ["/edit", "edit"],
    ["/generate", "generate"],
    ["/impact", "impact"],
    ["/test", "test"],
    ["/fix", "repair"],
    ["/refactor", "refactor"],
    ["/policy", "assertions"],
  ]);
  if (command?.startsWith("/")) {
    const a = commands.get(command);
    requireInput(a, "There is no " + command + " command. Type / to see all of them.");
    return a;
  }
  if (m.action) return m.action;
  const routes: [RegExp, Action][] = [
    [/\b(assertions?|acceptance criteria|business rules?)\b/i, "assertions"],
    [/\b(plan|outline)\b/i, "plan"],
    [/\b(tests?|fixtures?)\b/i, "test"],
    [/\b(refactor|restructure|without changing|preserve behavio[u]?r)\b/i, "refactor"],
    [/\b(repair|fix)\b/i, m.proposalId ? "repair" : "edit"],
    [/\b(revise|rework)\b/i, "revise"],
    [/\b(generate|create|write)\b/i, "generate"],
    [/^(please )?(replace|change|modify|add|insert|remove|edit|rename|update)\b/i, "edit"],
    [/\b(impact|trace|dependencies|depends|callers|affected)\b/i, "impact"],
    [/\b(debug|fails?|error|wrong)\b/i, "debug"],
    [/\b(defined|definition|references)\b/i, "lookup"],
    [/\bexplain\b/i, "explain"],
  ];
  const found = routes.find(([r, a]) => (policies || a !== "assertions") && r.test(m.instruction));
  return found?.[1] ?? (m.selection ? "explain" : "question");
}
export class Sessions {
  readonly drafts = new Map<string, ProposalV1>();
  readonly active = new Map<string, AbortController>();
  readonly conversations = new Map<string, Conversation>();
  readonly file: string;
  constructor(
    home: string,
    readonly workspaceId: string,
    readonly revision: string,
  ) {
    const dir = join(home, "conversations", workspaceId);
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, revision + ".json");
    if (!existsSync(this.file)) return;
    const stored = JSON.parse(readFileSync(this.file, "utf8")) as {
      conversations: Conversation[];
      drafts: ProposalV1[];
    };
    for (const c of stored.conversations) {
      if (c.workspaceId === workspaceId && c.revision === revision) this.conversations.set(c.id, c);
    }
    for (const p of stored.drafts)
      if (
        p.workspaceId === workspaceId &&
        p.revision === revision &&
        this.conversations.has(p.conversationId)
      )
        this.drafts.set(p.id, p);
  }
  save() {
    const tmp = this.file + "." + randomUUID();
    writeFileSync(
      tmp,
      JSON.stringify({
        conversations: [...this.conversations.values()],
        drafts: [...this.drafts.values()],
      }),
      { mode: 0o600 },
    );
    renameSync(tmp, this.file);
  }
  create(title = "New conversation") {
    const now = new Date().toISOString();
    const c: Conversation = {
      id: randomUUID(),
      workspaceId: this.workspaceId,
      revision: this.revision,
      title,
      createdAt: now,
      updatedAt: now,
      messages: [],
      summary: "",
      proposals: [],
    };
    this.conversations.set(c.id, c);
    this.save();
    return c;
  }
  get(id: string) {
    const c = this.conversations.get(id);
    if (!c) throw new Fault(404, "missing", "Conversation not found");
    return c;
  }
  commit(c: Conversation, m: MessageRequest, turn: Turn) {
    if (!c.messages.length && c.title === "New conversation") c.title = m.instruction.slice(0, 80);
    c.messages.push(
      {
        role: "user",
        text: m.instruction,
        action: turn.action,
        ...(m.proposalId ? { proposalId: m.proposalId } : {}),
        citations: [],
        warnings: [],
      },
      turn,
    );
    if (turn.proposalId) c.proposals = [...c.proposals, turn.proposalId].slice(-8);
    c.updatedAt = new Date().toISOString();
    if (c.messages.length > 16) {
      const old = c.messages.splice(0, 2);
      c.summary = (
        c.summary +
        "\n" +
        old
          .map((x) => x.text.slice(0, 150) + " " + (x.context?.symbols.slice(0, 4).join(" ") ?? ""))
          .join(" ")
      ).slice(-800);
    }
    this.save();
  }
}
