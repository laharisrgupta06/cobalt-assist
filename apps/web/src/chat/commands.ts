/**
 * Chat quick actions. The server routes on the leading slash command (docs/API_CONTRACTS.md); these
 * descriptions drive the composer's command menu.
 */
export interface Command {
  name: string;
  label: string;
  hint: string;
  /** Needs the AI provider (and so the user's consent). `/impact` is deterministic. */
  usesModel: boolean;
}

export const COMMANDS: readonly Command[] = [
  {
    name: "/explain",
    label: "Explain",
    hint: "Explain code or behaviour with citations",
    usesModel: true,
  },
  { name: "/edit", label: "Edit", hint: "Change the selected code or files", usesModel: true },
  {
    name: "/refactor",
    label: "Refactor",
    hint: "Restructure without changing behaviour",
    usesModel: true,
  },
  {
    name: "/generate",
    label: "Generate",
    hint: "Write new code from a description",
    usesModel: true,
  },
  {
    name: "/impact",
    label: "Impact",
    hint: "What a change would affect (no AI)",
    usesModel: false,
  },
  {
    name: "/test",
    label: "Test",
    hint: "Design tests for the selection or program",
    usesModel: true,
  },
  {
    name: "/policy",
    label: "Business policy",
    hint: "Draft a business change policy and review its impact",
    usesModel: true,
  },
  {
    name: "/fix",
    label: "Fix",
    hint: "Repair a failed proposal from its evidence",
    usesModel: true,
  },
];

/** The command at the start of `text`, if it is a known one. */
export function commandOf(text: string): Command | undefined {
  const first = text.trimStart().split(/\s/, 1)[0]?.toLowerCase() ?? "";
  return COMMANDS.find((c) => c.name === first);
}

/** Commands matching a partial `/word` the user is typing at the start of the composer. */
export function matchCommands(text: string): Command[] {
  const m = /^\/(\S*)$/.exec(text.trimStart());
  if (!m) return [];
  const q = (m[1] ?? "").toLowerCase();
  return COMMANDS.filter((c) => c.name.slice(1).startsWith(q));
}

/** Whether sending `text` shares code with the model provider (everything but `/impact`). */
export const needsModel = (text: string): boolean => commandOf(text)?.usesModel ?? true;

/** Files referenced as `@path` in a message, kept only if they exist in `known`. */
export function referencedFiles(text: string, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|\s)@([\w./-]+)/g)) {
    const p = m[1] ?? "";
    if (known.has(p) && !out.includes(p)) out.push(p);
  }
  return out;
}
