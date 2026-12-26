import { projectMode } from "../api/client";
/**
 * Presentational pieces of the workbench shell: the server-unreachable screen, the editor tab strip, the
 * editor's first-run state and the collapsible dependency-map dock.
 */
import {
  Braces,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  FileCode2,
  MessageSquareText,
  RotateCw,
  X,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { RepoInfo } from "../api/types";
import { Button } from "../ui/Button";
import { WorkspaceArt } from "./WorkspaceArt";
import { ErrorNote } from "../ui/ErrorNote";
import { IconButton } from "../ui/IconButton";

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex h-full items-center justify-center bg-paper p-8">
      <div className="w-full max-w-lg">
        <ErrorNote
          title="Cannot reach the CobaltAssist server."
          recovery={
            <>
              Start it with{" "}
              <code className="font-mono">corepack pnpm --filter @cobalt/server start</code> (port
              8787), then retry.
            </>
          }
          detail={message}
          action={
            <Button variant="primary" icon={RotateCw} onClick={onRetry}>
              Retry
            </Button>
          }
        />
      </div>
    </div>
  );
}

interface EditorTabsProps {
  tabs: string[];
  current: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
}

export function EditorTabs({ tabs, current, onSelect, onClose }: EditorTabsProps) {
  if (tabs.length === 0) return null;
  return (
    <div className="flex h-10 shrink-0 items-stretch overflow-x-auto border-b border-rule bg-sunken">
      {tabs.map((t) => {
        const on = t === current;
        return (
          <div
            key={t}
            className={`flex shrink-0 items-center gap-1 border-r border-rule pr-1 pl-3 ${on ? "border-t-2 border-t-accent-fill bg-surface text-ink" : "border-t-2 border-t-transparent text-ink-2 hover:text-ink"}`}
          >
            <button
              type="button"
              onClick={() => onSelect(t)}
              aria-current={on || undefined}
              className="font-mono text-sm"
            >
              {t.split("/").pop()}
            </button>
            <IconButton
              icon={X}
              label={`Close ${t.split("/").pop()}`}
              size={24}
              onClick={() => onClose(t)}
            />
          </div>
        );
      })}
    </div>
  );
}

interface EditorStartProps {
  repo: RepoInfo | null;
  programFile: string | null;
  copybookFile: string | null;
  question: string;
  onOpen: (path: string) => void;
  onAsk: (q: string) => void;
}

/** First-run state: the three steps that open the demo story. */
export function EditorStart({
  repo,
  programFile,
  copybookFile,
  question: initialQuestion,
  onOpen,
  onAsk,
}: EditorStartProps) {
  const question =
    projectMode === "banking" ? "How does WITHDRAW check available funds?" : initialQuestion;
  return (
    <section className="workspace-start h-full overflow-auto">
      <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center gap-6 px-[6%] py-6">
        <div className="relative">
          <WorkspaceArt />
          <div className="workspace-intro relative">
            <p className="label-caps mb-3 flex items-center gap-2 text-accent">
              <span className="h-0.5 w-6 bg-accent" />
              COBOL workspace
            </p>
            <h1 className="text-[clamp(1.7rem,5.2cqw,2.8rem)] leading-[1.1] font-bold tracking-tight text-ink">
              {repo?.name ?? "Loading repository"}
            </h1>
            <p className="mt-3 max-w-sm text-base text-ink-2">
              {projectMode === "payroll"
                ? "Trace monthly tax from the payroll program to the shared tax slabs."
                : projectMode === "banking"
                  ? "Explore withdrawals, interest and account statements. Only reviewed sample changes can run."
                  : "Analysis only. Explore source files and dependencies. Imported code is never run, and AI questions are in the main editor."}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {programFile && (
                <Button icon={FileCode2} variant="primary" onClick={() => onOpen(programFile)}>
                  Open {programFile.split("/").pop()}
                </Button>
              )}
              {copybookFile && (
                <Button icon={Braces} onClick={() => onOpen(copybookFile)}>
                  Open {copybookFile.split("/").pop()}
                </Button>
              )}
            </div>
            {projectMode !== "analysis" && (
              <button
                className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline"
                onClick={() => onAsk(question)}
              >
                <MessageSquareText aria-hidden size={16} />
                Ask “{question}”
              </button>
            )}
          </div>
        </div>
        {repo && (
          <dl className="grid grid-cols-3 gap-y-3 border-t border-rule pt-4 @min-[28rem]:grid-cols-5">
            {Object.entries({
              Programs: repo.programs.length,
              Copybooks: repo.copybooks.length,
              Paragraphs: repo.stats.nodes.paragraph ?? 0,
              Fields: repo.stats.nodes.data ?? 0,
              Edges: Object.values(repo.stats.edges).reduce((a, b) => a + b, 0),
            }).map(([label, count]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-sm text-ink-3">{label}</dt>
                <dd className="font-mono text-xl font-semibold text-ink">{count}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

interface MapDockProps {
  open: boolean;
  height: number;
  onToggle: () => void;
  splitter: ReactNode;
  children: (close: () => void) => ReactNode;
}

export function MapDock({ open, height, onToggle, splitter, children }: MapDockProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const close = () => dialog.current?.close();
  return (
    <>
      {open ? splitter : null}
      <section
        aria-label="Dependency map"
        className="flex shrink-0 flex-col border-t border-rule bg-paper"
        style={{ height: open ? height : undefined }}
      >
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-rule bg-surface px-2">
          <IconButton
            icon={open ? ChevronDown : ChevronUp}
            label={open ? "Hide dependency map" : "Show dependency map"}
            size={24}
            onClick={onToggle}
          />
          <h2 className="label-caps shrink-0 whitespace-nowrap text-ink">Dependency map</h2>
          <span className="hidden truncate text-xs text-ink-3 md:inline">
            Select a file to open it or a dataset to trace its impact.
          </span>
          <button
            className="ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-sm font-semibold text-accent hover:bg-accent-tint"
            onClick={() => {
              setExpanded(true);
              dialog.current?.showModal();
            }}
          >
            <Maximize2 size={15} aria-hidden />
            Expand
          </button>
        </div>
        {open && !expanded ? <div className="min-h-0 flex-1">{children(close)}</div> : null}
        <dialog
          ref={dialog}
          aria-label="Expanded dependency map"
          onClose={() => setExpanded(false)}
          className="m-auto h-[88dvh] w-[94vw] rounded-xl border border-rule bg-paper text-ink shadow-xl backdrop:bg-bar/60"
        >
          {expanded && (
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between border-b border-rule bg-surface px-5 py-3">
                <h2 className="font-semibold text-lg">Dependency map</h2>
                <Button icon={Minimize2} onClick={close}>
                  Close map
                </Button>
              </div>
              <div className="min-h-0 flex-1">{children(close)}</div>
            </div>
          )}
        </dialog>
      </section>
    </>
  );
}
