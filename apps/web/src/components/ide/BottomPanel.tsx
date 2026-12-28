/**
 * Bottom panel: Problems (parser diagnostics and detected hazards, from the analyser), and the compiler,
 * execution, test, comparison and validation outputs. Output tabs show only what the server returned;
 * until a validation runs they say so.
 */
import { ChevronDown, CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { Hazard, RepoInfo } from "../../api/types";
import type { BottomTab } from "../../ide/useIdeLayout";
import { resultOf } from "../../ide/execution";
import type { ExecutionKind } from "../../ide/execution";
import type { ProgramRunState } from "../../ide/programRun";
import type { SavedCompile } from "../../ide/useRunner";
import type { ValidationRun } from "../../ide/useValidation";
import { ProgramOutput, SavedCompileOutput } from "./CompilerOutput";
import { runOutput } from "./RunOutputs";
import { IconButton } from "../../ui/IconButton";

const TABS: { id: BottomTab; label: string; empty: string }[] = [
  { id: "problems", label: "Problems", empty: "" },
  {
    id: "compiler",
    label: "Compiler",
    empty: "No compiler output yet. It appears here when a change is validated with cobc.",
  },
  {
    id: "run",
    label: "Execution",
    empty: "No execution output yet. It appears here when a validation runs the program.",
  },
  {
    id: "tests",
    label: "Tests",
    empty:
      "No test run yet. Validating a proposal runs its sample and boundary inputs; they are listed here.",
  },
  {
    id: "compare",
    label: "Comparison",
    empty:
      "No behaviour comparison yet. Validate a change to compare original and modified outputs.",
  },
  { id: "validation", label: "Validation log", empty: "No validation has run in this session." },
];

interface Problem {
  severity: "error" | "warning" | "info";
  message: string;
  file?: string;
  line?: number;
  source: string;
}

export function problemsOf(
  repo: RepoInfo | null,
  hazards: Hazard[],
  run: ValidationRun | null = null,
  compile: SavedCompile | null = null,
): Problem[] {
  const out: Problem[] = [];
  for (const b of (compile ? compile.results : resultOf(run)?.compile.candidate) ?? [])
    for (const d of b.diagnostics)
      out.push({
        severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info",
        message: d.message,
        ...(d.file ? { file: d.file, line: d.line } : {}),
        source: compile
          ? "cobc (saved code)"
          : run?.source === "edits"
            ? "cobc (your edits)"
            : "cobc (proposed change)",
      });
  for (const d of repo?.diagnostics ?? [])
    out.push({
      severity: d.severity === "error" ? "error" : d.severity === "warning" ? "warning" : "info",
      message: d.message,
      ...(d.origin ? { file: d.origin.file, line: d.origin.line } : {}),
      source: "parser",
    });
  for (const h of hazards)
    out.push({
      severity: h.severity === "high" ? "warning" : "info",
      message: `${h.kind}: ${h.message}`,
      file: h.origin.file,
      line: h.origin.line,
      source: "hazard check",
    });
  return out;
}

interface Props {
  tab: BottomTab;
  onTab: (t: BottomTab) => void;
  onClose: () => void;
  problems: Problem[];
  onOpen: (file: string, line?: number) => void;
  /** Latest validation run in this session, if any. */
  run: ValidationRun | null;
  /** A compile of the saved code that is newer than that run. */
  compile: SavedCompile | null;
  /** The latest run of one program of an imported project. */
  program: ProgramRunState | null;
  /** What this server can run, which decides how an empty tab explains itself. */
  kind: ExecutionKind;
}

const NEVER =
  "Nothing appears here now: an imported project is never compiled or run without Docker.";
const IMPORTED: Partial<Record<BottomTab, string>> = {
  compiler: "No compiler output yet. Press Compile in the Execution and tests view.",
  run: "No program has run yet. Press Run program in the Execution and tests view.",
};
const NO_COMPARISON =
  "Nothing appears here for an imported project: it has no reference results to compare with.";
const emptyText = (kind: ExecutionKind, tab: (typeof TABS)[number] | undefined) =>
  kind === "analysis-only"
    ? NEVER
    : kind === "standalone"
      ? (IMPORTED[tab?.id ?? "problems"] ?? NO_COMPARISON)
      : tab?.empty;
const ICON = { error: CircleAlert, warning: TriangleAlert, info: Info };
const TONE = { error: "text-hazard", warning: "text-warn", info: "text-accent" };

export function BottomPanel(p: Props) {
  const { tab, onTab, onClose, problems, onOpen, run, compile, program, kind } = p;
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  return (
    <section aria-label="Panel" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-8 shrink-0 items-center border-b border-rule pl-2">
        <div
          role="tablist"
          aria-label="Panel tabs"
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === tab}
              onClick={() => onTab(t.id)}
              className={`h-8 shrink-0 px-2 text-xs tracking-wide uppercase ${
                t.id === tab
                  ? "text-ink shadow-[inset_0_-1px_0_var(--c-accent)]"
                  : "text-ink-3 hover:text-ink"
              }`}
            >
              {t.label}
              {t.id === "problems" && problems.length ? (
                <span className="tabular ml-1.5 rounded-full bg-sunken px-1.5 text-[10px]">
                  {problems.length}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <IconButton
          label="Hide panel"
          kbd="Ctrl+J"
          icon={ChevronDown}
          size={24}
          onClick={onClose}
          className="mr-1"
        />
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {tab === "problems" ? (
          problems.length ? (
            <ul>
              {problems.map((p, i) => {
                const Icon = ICON[p.severity];
                return (
                  <li key={i}>
                    <button
                      type="button"
                      disabled={!p.file}
                      onClick={() => p.file && onOpen(p.file, p.line)}
                      className="flex w-full items-baseline gap-2 px-3 py-1 text-left text-sm hover:bg-accent-tint"
                    >
                      <Icon
                        size={14}
                        strokeWidth={1.75}
                        aria-label={p.severity}
                        className={`shrink-0 self-center ${TONE[p.severity]}`}
                      />
                      <span className="min-w-0 flex-1 truncate text-ink">{p.message}</span>
                      <span className="shrink-0 text-xs text-ink-3">{p.source}</span>
                      {p.file ? (
                        <span className="shrink-0 font-mono text-xs text-ink-3">
                          {p.file.split("/").pop()}:{p.line}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="p-3 text-sm text-ink-3">No problems detected in the project.</p>
          )
        ) : tab === "compiler" && compile ? (
          <SavedCompileOutput c={compile} onOpen={onOpen} />
        ) : tab === "run" && program ? (
          <ProgramOutput run={program} onOpen={onOpen} />
        ) : (
          (runOutput(tab, run, onOpen) ?? (
            <p className="p-3 text-sm text-ink-3">{emptyText(kind, current)}</p>
          ))
        )}
      </div>
    </section>
  );
}
