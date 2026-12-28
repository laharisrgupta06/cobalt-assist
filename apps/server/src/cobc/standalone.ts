/**
 * An imported project has no reviewed build settings. This works out from its sources alone which programs can
 * be built and run, and does both in the isolated runner. Nothing here runs outside a disposable container.
 */
import { mapResolver, preprocess, tokenize, type CopybookResolver, type Token } from "@cobalt/core";
import { checkRun } from "./denylist.js";
import { inSandbox, RunnerError } from "./docker.js";
import type { CompileResult } from "./runner.js";

type Files = Record<string, string>;
const PROGRAM = /\.(cbl|cob|cobol)$/i;
const COPYBOOK = /\.(cpy|copy)$/i;
/** More main programs than this get a syntax check only. */
const MAX_BUILDS = 8;
/** A container lives for five minutes. Stop before it does. */
const BUILD_WINDOW_MS = 200_000;
const RUN_LIMIT_MS = 10_000;

/** Something in the project's own code that stops a build or a run. */
export interface SourceProblem {
  file: string;
  line: number;
  message: string;
}

export interface Unit {
  file: string;
  /** What it is built from: the program itself, then every program it calls, directly or not. */
  sources: string[];
  books: string[];
  problems: SourceProblem[];
}

export interface BuildPlan {
  /** Programs that can run: no other program calls them, and they take no parameters. */
  mains: Unit[];
  /** Programs that no main program uses. */
  others: Unit[];
}

interface Source {
  ids: string[];
  calls: { name: string; line: number; file: string }[];
  takesParameters: boolean;
  books: string[];
  problems: SourceProblem[];
}

const baseOf = (path: string) => path.split("/").pop()!.replace(COPYBOOK, "").toUpperCase();

function read(file: string, files: Files, books: string[], resolver: CopybookResolver): Source {
  const { lines, copies } = preprocess(file, files[file]!, resolver);
  const tokens = tokenize(lines, { splitParens: true });
  const out: Source = { ids: [], calls: [], takesParameters: false, books: [], problems: [] };
  tokens.forEach((t, i) => {
    const next = tokens[i + 1];
    if (t.upper === "PROGRAM-ID" && t.kind === "word") {
      const name: Token | undefined = next?.kind === "period" ? tokens[i + 2] : next;
      if (name && name.kind !== "period") out.ids.push(name.text);
    }
    if (t.upper === "CALL" && next?.kind === "string")
      out.calls.push({ name: next.text, ...t.origin });
  });
  const at = tokens.findIndex(
    (t, i) => t.upper === "PROCEDURE" && tokens[i + 1]?.upper === "DIVISION",
  );
  out.takesParameters = at >= 0 && /^(USING|CHAINING)$/.test(tokens[at + 2]?.upper ?? "");
  for (const c of copies) {
    const stop = (message: string) => out.problems.push({ ...c.origin, message });
    if (c.library || /[/\\]/.test(c.name)) {
      stop(
        `COPY ${c.name} names a folder or library. That is not supported yet: use only the copybook's name`,
      );
      continue;
    }
    if (!c.file) continue; // the compiler says best that it is missing
    const same = books.filter((b) => baseOf(b) === baseOf(c.file!));
    if (same.length > 1) stop(`More than one copybook is called ${c.name}: ${same.join(", ")}`);
    else if (!/^[A-Z0-9_-]+$/.test(baseOf(c.file)))
      stop(`The copybook name ${c.name} is not supported yet: use only letters, digits, - and _`);
    if (!out.books.includes(c.file)) out.books.push(c.file);
  }
  return out;
}

/** What to build, from the sources alone. A cobalt.json in the import is never used for this. */
export function planBuild(files: Files): BuildPlan {
  const programs = Object.keys(files)
    .filter((f) => PROGRAM.test(f))
    .sort((a, b) => a.localeCompare(b));
  const books = Object.keys(files).filter((f) => COPYBOOK.test(f));
  const resolver = mapResolver(Object.fromEntries(books.map((b) => [b, files[b]!])));
  const sources = new Map(programs.map((f) => [f, read(f, files, books, resolver)]));
  const owners = new Map<string, string[]>();
  for (const [file, s] of sources)
    for (const id of s.ids)
      owners.set(id.toUpperCase(), [...(owners.get(id.toUpperCase()) ?? []), file]);
  const calledBy = (file: string) =>
    sources
      .get(file)!
      .calls.flatMap((c) => owners.get(c.name.toUpperCase()) ?? [])
      .filter((f) => f !== file);
  const called = new Set(programs.flatMap(calledBy));

  const unit = (file: string, whole: boolean): Unit => {
    const all = [file];
    if (whole)
      for (const next of all) for (const f of calledBy(next)) if (!all.includes(f)) all.push(f);
    const parts = all.map((f) => sources.get(f)!);
    const twice = whole
      ? parts.flatMap((s) =>
          s.calls.flatMap(({ name, file, line }) => {
            const named = owners.get(name.toUpperCase()) ?? [];
            return named.length > 1
              ? [
                  {
                    file,
                    line,
                    message: `More than one program is called ${name}: ${named.join(", ")}`,
                  },
                ]
              : [];
          }),
        )
      : [];
    return {
      file,
      sources: all,
      books: [...new Set(parts.flatMap((s) => s.books))],
      problems: [...parts.flatMap((s) => s.problems), ...twice],
    };
  };
  const mains = programs.filter((f) => !called.has(f) && !sources.get(f)!.takesParameters);
  const plan = { mains: mains.map((f) => unit(f, true)), others: [] as Unit[] };
  const used = new Set(plan.mains.flatMap((u) => u.sources));
  plan.others = programs.filter((f) => !used.has(f)).map((f) => unit(f, false));
  return plan;
}

/**
 * The runner accepts only plain names in src/ and copybooks/. Every file gets one, and `real` turns those
 * names in a message back into the project's own.
 */
function shipment(files: Files, units: Unit[]) {
  const sent: Files = {};
  const names = new Map<string, string>();
  const send = (file: string, name: string) => {
    sent[name] = files[file]!.replace(/^\uFEFF/, "");
    names.set(name, file);
  };
  const path = new Map<string, string>();
  for (const file of new Set(units.flatMap((u) => u.sources))) {
    const name = `src/P${String(path.size + 1).padStart(4, "0")}.cbl`;
    path.set(file, name);
    send(file, name);
  }
  // Upper case, because COPY may be written in either: see -ffold-copy.
  for (const file of new Set(units.flatMap((u) => u.books))) {
    send(file, `copybooks/${baseOf(file)}.CPY`);
    if (/\.copy$/i.test(file)) send(file, `copybooks/${baseOf(file)}.COPY`);
  }
  const real = (text: string) =>
    text.replace(/\b(?:src|copybooks)\/[A-Z0-9_-]+\.(?:cbl|CPY|COPY)\b/g, (n) => names.get(n) ?? n);
  return { sent, path: (file: string) => path.get(file)!, real };
}

// Source positions make a crash name its line. They change nothing else about the program.
const FLAGS = ["-ffold-copy=UPPER", "-fsource-location", "-I", "copybooks"];
const build = (name: string, sources: string[]) => ({
  name,
  command: ["/usr/bin/cobc", "-x", ...FLAGS, "-o", "/work/" + name, ...sources],
});

const unbuildable = (u: Unit): CompileResult => ({
  executable: u.file,
  ok: false,
  exitCode: null,
  command: [],
  stdout: "",
  stderr: "",
  diagnostics: u.problems.map((p) => ({ severity: "error", ...p })),
  durationMs: 0,
  timedOut: false,
});

export interface Limits {
  compileMs: number;
  runMs: number;
}

/** Compiles the main programs and checks the syntax of the others. With `changed`, only what those files touch. */
export async function compileProject(
  image: string,
  files: Files,
  limits: Limits,
  changed?: string[],
  signal?: AbortSignal,
): Promise<CompileResult[]> {
  const plan = planBuild(files);
  const touched = (u: Unit) =>
    !changed || [...u.sources, ...u.books].some((f) => changed.includes(f));
  const mains = plan.mains.filter(touched);
  const checked = [...mains.slice(MAX_BUILDS), ...plan.others.filter(touched)];
  const units = [...mains.slice(0, MAX_BUILDS), ...checked];
  const results = units.filter((u) => u.problems.length).map(unbuildable);
  const sound = units.filter((u) => !u.problems.length);
  if (!sound.length) return results;
  const { sent, path, real } = shipment(files, sound);
  const jobs = sound
    .filter((u) => !checked.includes(u))
    .map((u, i) => ({ ...build("p" + i, u.sources.map(path)), label: u.file, files: undefined }));
  const syntax = sound.filter((u) => checked.includes(u)).map((u) => u.file);
  const all = [
    ...jobs,
    ...(syntax.length
      ? [
          {
            name: "syntax",
            command: ["/usr/bin/cobc", "-fsyntax-only", ...FLAGS, ...syntax.map(path)],
            label: syntax.length === 1 ? syntax[0]! : `${syntax.length} other programs`,
            files: syntax,
          },
        ]
      : []),
  ];
  return inSandbox(image, async (box) => {
    const end = Date.now() + BUILD_WINDOW_MS;
    await box.send(sent);
    for (const { name, command, label, files: syntaxOnly } of all) {
      signal?.throwIfAborted();
      const left = end - Date.now();
      if (left <= 0)
        throw new RunnerError("runner_timeout", "The project took too long to compile");
      const r = await box.compile(name, command, Math.min(limits.compileMs, left));
      results.push({
        ...readable(r, real),
        executable: label,
        ...(syntaxOnly ? { syntaxOnly } : {}),
      });
    }
    return results;
  });
}

const readable = (r: CompileResult, real: (text: string) => string): CompileResult => ({
  ...r,
  command: r.command.map(real),
  stdout: real(r.stdout),
  stderr: real(r.stderr),
  diagnostics: r.diagnostics.map((d) => ({
    ...d,
    message: real(d.message),
    ...(d.file ? { file: real(d.file) } : {}),
  })),
});

export interface ProgramRun {
  program: string;
  ok: boolean;
  /** Why it was not run. Nothing was compiled or started. */
  refused?: SourceProblem[];
  /** It was not run because it does not compile. */
  build?: CompileResult;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  /** Stopped at the time limit. */
  timedOut: boolean;
  /** Stopped because it printed too much. `stdout` and `stderr` hold the beginning. */
  truncated: boolean;
  durationMs: number;
}

/** Runs one main program, without data files or typed input. The caller has checked that it is one. */
export async function runProgram(
  image: string,
  files: Files,
  unit: Unit,
  limits: Limits,
): Promise<ProgramRun> {
  const none = {
    program: unit.file,
    ok: false,
    exitCode: null,
    stdout: "",
    stderr: "",
    timedOut: false,
    truncated: false,
    durationMs: 0,
  };
  if (unit.problems.length) return { ...none, build: unbuildable(unit) };
  const used = Object.fromEntries([...unit.sources, ...unit.books].map((f) => [f, files[f]!]));
  const refused = checkRun(used).map(({ message, origin }) => ({ ...origin, message }));
  if (refused.length) return { ...none, refused };
  return inSandbox(image, async (box) => {
    const { sent, path, real } = shipment(files, [unit]);
    const { name, command } = build("program", unit.sources.map(path));
    await box.send(sent);
    const built = await box.compile(name, command, limits.compileMs);
    if (!built.ok) return { ...none, build: { ...readable(built, real), executable: unit.file } };
    const r = await box.start(name, Math.min(limits.runMs, RUN_LIMIT_MS));
    return {
      ...none,
      ...r,
      ok: r.exitCode === 0 && !r.timedOut && !r.truncated,
      // The image's XML library says this at every start. It is not about the program.
      stderr: real(r.stderr.replace(/^Warning: program compiled against libxml .*\r?\n/m, "")),
    };
  });
}
