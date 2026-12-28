/**
 * Static safety check before running COBOL code. A change to a reviewed sample may not add calls to OS or
 * file-system routines, absolute ASSIGN paths or dynamic CALLs. Imported code is unreviewed throughout, so
 * before a run all of it is checked, more strictly. The disposable container remains the real boundary.
 */
import { mapResolver, preprocess, tokenize, type Origin, type Token } from "@cobalt/core";

export interface DenylistFinding {
  rule:
    | "DENIED_CALL"
    | "UNKNOWN_CALL"
    | "DYNAMIC_CALL"
    | "ABSOLUTE_ASSIGN"
    | "DYNAMIC_ASSIGN"
    | "UNREADABLE";
  message: string;
  origin: Origin;
}

const DENIED_CALLS = new Set([
  "SYSTEM",
  "CBL_DELETE_FILE",
  "CBL_DELETE_DIR",
  "CBL_RENAME_FILE",
  "CBL_COPY_FILE",
  "CBL_CREATE_DIR",
  "CBL_CHANGE_DIR",
  "CBL_EXEC_RUN_UNIT",
  "CBL_GC_FORK",
  "CBL_GC_WAITPID",
  "C$DELETE",
  "C$COPY",
  "C$CHDIR",
  "C$MAKEDIR",
  "C$SYSTEM",
  "C$RUN",
  "CBL_WRITE_FILE",
  "CBL_OPEN_FILE",
  "CBL_CREATE_FILE",
]);

/** Library routines that only compute or wait. */
const HARMLESS_CALLS = new Set([
  "CBL_AND",
  "CBL_EQ",
  "CBL_IMP",
  "CBL_NIMP",
  "CBL_NOR",
  "CBL_NOT",
  "CBL_OC_NANOSLEEP",
  "CBL_OR",
  "CBL_TOLOWER",
  "CBL_TOUPPER",
  "CBL_XOR",
  "C$JUSTIFY",
  "C$NARG",
  "C$PARAMSIZE",
  "C$SLEEP",
  "C$TOLOWER",
  "C$TOUPPER",
]);

interface Scan {
  findings: DenylistFinding[];
  dynamicCalls: Map<string, Origin[]>;
}

function scanTokens(file: string, tokens: Token[]): Scan {
  const findings: DenylistFinding[] = [];
  const dynamicCalls = new Map<string, Origin[]>();
  tokens.forEach((t, i) => {
    const next = tokens[i + 1];
    if (t.upper === "CALL" && next) {
      if (next.kind === "string") {
        if (DENIED_CALLS.has(next.text.toUpperCase())) {
          findings.push({
            rule: "DENIED_CALL",
            message: `CALL "${next.text}" is not allowed in candidate code`,
            origin: t.origin,
          });
        }
      } else if (next.kind === "word") {
        const k = `${file}:${next.upper}`;
        dynamicCalls.set(k, [...(dynamicCalls.get(k) ?? []), t.origin]);
      }
    }
    if (t.upper === "ASSIGN") {
      const target = tokens[i + 1]?.upper === "TO" ? tokens[i + 2] : next;
      if (target?.kind === "string" && /[/\\$~]/.test(target.text)) {
        findings.push({
          rule: "ABSOLUTE_ASSIGN",
          message: `ASSIGN TO "${target.text}" must be a plain DD name`,
          origin: t.origin,
        });
      }
    }
  });
  return { findings, dynamicCalls };
}

function scanRepo(files: Record<string, string>): Scan {
  const copybooks = Object.fromEntries(
    Object.entries(files).filter(([p]) => /\.(cpy|copy)$/i.test(p)),
  );
  const resolver = mapResolver(copybooks);
  const all: Scan = { findings: [], dynamicCalls: new Map() };
  for (const [path, content] of Object.entries(files)) {
    if (!/\.(cbl|cob|cobol)$/i.test(path)) continue;
    const s = scanTokens(
      path,
      tokenize(preprocess(path, content, resolver).lines, { splitParens: true }),
    );
    all.findings.push(...s.findings);
    for (const [k, v] of s.dynamicCalls) all.dynamicCalls.set(k, v);
  }
  return all;
}

/** Findings that block execution of the candidate. Dynamic CALLs already present in the baseline are allowed. */
export function checkCandidate(
  candidate: Record<string, string>,
  baseline: Record<string, string>,
): DenylistFinding[] {
  const cand = scanRepo(candidate);
  const base = scanRepo(baseline);
  const findings = [...cand.findings];
  for (const [k, calls] of cand.dynamicCalls) {
    if (calls.length > (base.dynamicCalls.get(k)?.length ?? 0)) {
      findings.push({
        rule: "DYNAMIC_CALL",
        message: `new dynamic CALL ${k.split(":")[1] ?? ""} cannot be verified before execution`,
        origin: calls.at(-1)!,
      });
    }
  }
  return findings;
}

/** Only what an edit adds: the saved code of an import may already hold such a call. */
export function checkAdded(
  candidate: Record<string, string>,
  saved: Record<string, string>,
): DenylistFinding[] {
  const known = checkCandidate(saved, saved).map((f) => f.message);
  return checkCandidate(candidate, saved).filter((f) => {
    const at = known.indexOf(f.message);
    if (at >= 0) known.splice(at, 1);
    return at < 0;
  });
}

/** Words that may stand between ASSIGN and the file name. */
const ASSIGN_WORDS =
  /^(TO|USING|FILE|EXTERNAL|MULTIPLE|REEL|UNIT|DISK|DISC|RANDOM|TAPE|MAGNETIC-TAPE|CASSETTE|CARD-PUNCH|CARD-READER|PRINT|PRINTER|LINE|ADVANCING)$/;
const FORMAT_CHANGE = />>\s*(SET\s+)?SOURCE|\$\s*SET\s+SOURCEFORMAT/i;

/**
 * Everything that must change before these files may run together: a program, all it calls and their
 * copybooks. A literal CALL must name one of these programs, or a routine that only computes: GnuCOBOL would
 * look for any other name in the operating system's own library.
 */
export function checkRun(files: Record<string, string>): DenylistFinding[] {
  const findings: DenylistFinding[] = [];
  const add = (rule: DenylistFinding["rule"], origin: Origin, message: string) => {
    // A copybook is read once for every program that uses it.
    if (!findings.some((f) => f.message === message && isSame(f.origin, origin)))
      findings.push({ rule, message, origin });
  };
  for (const [file, text] of Object.entries(files))
    text.split(/\r?\n/).forEach((line, i) => {
      if (!/^.{6}[*/]/.test(line) && FORMAT_CHANGE.test(line))
        add("UNREADABLE", { file, line: i + 1 }, "Only fixed-format source can be checked and run");
    });
  const resolver = mapResolver(
    Object.fromEntries(Object.entries(files).filter(([p]) => /\.(cpy|copy)$/i.test(p))),
  );
  const programs = Object.entries(files)
    .filter(([p]) => /\.(cbl|cob|cobol)$/i.test(p))
    .map(([path, content]) => {
      // DEBUGGING MODE turns debug lines into code.
      const lines = preprocess(path, content, resolver).lines.map((l) =>
        l.kind === "debug" ? { ...l, kind: "code" as const } : l,
      );
      return { path, tokens: tokenize(lines, { splitParens: true }) };
    });
  const names = new Set<string>();
  for (const { tokens } of programs)
    tokens.forEach((t, i) => {
      if (t.kind !== "word" || t.upper !== "PROGRAM-ID") return;
      const at = tokens[i + 1]?.kind === "period" ? i + 2 : i + 1;
      // PROGRAM-ID. X AS "Y" can only be called as "Y".
      const name = tokens[at + 1]?.upper === "AS" ? tokens[at + 2] : tokens[at];
      if (name) names.add(name.text);
    });
  for (const { path, tokens } of programs) {
    for (const f of scanTokens(path, tokens).findings)
      add(f.rule, f.origin, f.message.replace(" in candidate code", ""));
    // Data items: a level number at the start of a sentence, then the name.
    const fields = new Set(
      tokens
        .filter(
          (t, i) =>
            /^\d{1,2}$/.test(tokens[i - 1]?.text ?? "") &&
            tokens[i - 2]?.kind === "period" &&
            t.kind === "word",
        )
        .map((t) => t.upper),
    );
    tokens.forEach((t, i) => {
      if (t.kind !== "word") return;
      if (t.upper === "ASSIGN") {
        let at = i + 1;
        while (ASSIGN_WORDS.test(tokens[at]?.upper ?? "")) at++;
        const target = tokens[at];
        if (target?.kind === "string" && /[/\\$~]/.test(target.text))
          add("ABSOLUTE_ASSIGN", t.origin, `ASSIGN TO "${target.text}" must be a plain DD name`);
        else if (target?.upper === "DYNAMIC" || (target && fields.has(target.upper)))
          add(
            "DYNAMIC_ASSIGN",
            t.origin,
            `ASSIGN TO ${target.text} chooses its file while running, so it cannot be checked first`,
          );
      }
      if (
        (t.upper === "SET" && tokens[i + 1]?.upper === "ENVIRONMENT") ||
        (t.upper === "UPON" && tokens[i + 1]?.upper === "ENVIRONMENT-VALUE")
      )
        add(
          "DYNAMIC_ASSIGN",
          t.origin,
          "Changing an environment setting is not allowed: it can point a file name somewhere else",
        );
      if (t.upper === "REPLACE")
        add("UNREADABLE", t.origin, "A program that uses REPLACE cannot be checked and run yet");
      const next = tokens[i + 1];
      if (t.upper !== "CALL" || !next) return;
      if (next.kind !== "string" || tokens[i + 2]?.upper === "&")
        add(
          "DYNAMIC_CALL",
          t.origin,
          `CALL ${next.text} chooses its program while running, so it cannot be checked first`,
        );
      else if (
        !names.has(next.text) &&
        !HARMLESS_CALLS.has(next.text) &&
        !DENIED_CALLS.has(next.upper.toUpperCase())
      )
        add("UNKNOWN_CALL", t.origin, unknown(next.text, names));
    });
  }
  return findings;
}

const isSame = (a: Origin, b: Origin) => a.file === b.file && a.line === b.line;
function unknown(name: string, names: Set<string>): string {
  const near = [...names].find((n) => n.toUpperCase() === name.toUpperCase());
  return near
    ? `CALL "${name}" does not match PROGRAM-ID ${near}: upper and lower case differ`
    : `CALL "${name}" names no program in this project`;
}
