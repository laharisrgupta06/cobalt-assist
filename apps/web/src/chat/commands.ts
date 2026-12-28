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
  /** Works on what the programs write when they run, which an imported project never does here. */
  needsRun?: boolean;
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
    hint: "Write a new file, such as @copybooks/NAME.cpy",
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
    needsRun: true,
  },
  {
    name: "/fix",
    label: "Fix",
    hint: "Repair a compile error, a failed AI change or a problem you describe",
    usesModel: true,
  },
];

/** The commands to offer: an imported project (`runs` false) gets only those that work without a run. */
export const commandsFor = (runs: boolean): readonly Command[] =>
  runs ? COMMANDS : COMMANDS.filter((c) => !c.needsRun);

/** The command at the start of `text`, if it is a known one. */
export function commandOf(text: string): Command | undefined {
  const first = text.trimStart().split(/\s/, 1)[0]?.toLowerCase() ?? "";
  return COMMANDS.find((c) => c.name === first);
}

/** Commands matching a partial `/word` the user is typing at the start of the composer. */
export function matchCommands(text: string, among: readonly Command[] = COMMANDS): Command[] {
  const m = /^\/(\S*)$/.exec(text.trimStart());
  if (!m) return [];
  const q = (m[1] ?? "").toLowerCase();
  return among.filter((c) => c.name.slice(1).startsWith(q));
}

/** Whether sending `text` shares code with the model provider (everything but `/impact`). */
export const needsModel = (text: string): boolean => commandOf(text)?.usesModel ?? true;

/**
 * New files named as `@folder/NAME.cpy` in a message. Naming one lets the AI create it, and only it: the
 * server refuses any other new path. `misplaced` are source names outside the folders for that kind.
 */
export function newFileMentions(
  text: string,
  known: ReadonlySet<string>,
  folders: { program: string[]; copybook: string[] } | undefined,
): { created: string[]; misplaced: string[] } {
  const out = { created: [] as string[], misplaced: [] as string[] };
  // These never write code, whatever files they name.
  if (!folders || /^\s*\/(explain|impact|test|policy)\b/i.test(text)) return out;
  const taken = new Set([...known].map((f) => f.toLowerCase()));
  for (const m of text.matchAll(/(?:^|\s)@([\w./-]+\.(?:cbl|cob|cpy))(?![\w/-])/gi)) {
    const path = m[1] ?? "";
    if (taken.has(path.toLowerCase())) continue;
    taken.add(path.toLowerCase());
    const folder = path.split("/").slice(0, -1).join("/") || ".";
    const allowed = /\.cpy$/i.test(path) ? folders.copybook : folders.program;
    (allowed.includes(folder) ? out.created : out.misplaced).push(path);
  }
  return out;
}

/** Why a typed path cannot be the new file, or null. The server checks it again. */
export function newFileProblem(
  path: string,
  known: ReadonlySet<string>,
  folders: { program: string[]; copybook: string[] } | undefined,
): string | null {
  if (!/^[\w./-]*[\w-]\.(cbl|cob|cpy)$/i.test(path))
    return "Use letters, digits, - or _ and end the name with .cbl, .cob or .cpy.";
  if ([...known].some((f) => f.toLowerCase() === path.toLowerCase()))
    return "That file already exists. Choose another name.";
  if (folders && !newFileMentions("@" + path, known, folders).created.length)
    return `Programs go in ${folders.program.join(" or ")}, copybooks in ${folders.copybook.join(" or ")}.`;
  return null;
}

/** Files referenced as `@path` in a message, kept only if they exist in `known`. */
export function referencedFiles(text: string, known: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|\s)@([\w./-]+)/g)) {
    const p = m[1] ?? "";
    if (known.has(p) && !out.includes(p)) out.push(p);
  }
  return out;
}
