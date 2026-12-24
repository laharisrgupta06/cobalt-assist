/**
 * Static safety check before running candidate COBOL code.
 * Blocks calls to OS/file-system routines, absolute ASSIGN paths, and dynamic CALLs introduced by a change.
 */
import { mapResolver, preprocess, tokenize, type Origin, type Token } from "@cobalt/core";

export interface DenylistFinding {
  rule: "DENIED_CALL" | "DYNAMIC_CALL" | "ABSOLUTE_ASSIGN";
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

interface Scan {
  findings: DenylistFinding[];
  dynamicCalls: Map<string, number>;
}

function scanTokens(file: string, tokens: Token[]): Scan {
  const findings: DenylistFinding[] = [];
  const dynamicCalls = new Map<string, number>();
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
        dynamicCalls.set(k, (dynamicCalls.get(k) ?? 0) + 1);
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
  const copybooks = Object.fromEntries(Object.entries(files).filter(([p]) => /\.(cpy|copy)$/i.test(p)));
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
  for (const [k, n] of cand.dynamicCalls) {
    if (n > (base.dynamicCalls.get(k) ?? 0)) {
      const [file, name] = k.split(":");
      findings.push({
        rule: "DYNAMIC_CALL",
        message: `new dynamic CALL ${name ?? ""} cannot be verified before execution`,
        origin: { file: file ?? "", line: 0 },
      });
    }
  }
  return findings;
}
