/**
 * Presentational pieces of the workbench shell: the server-unreachable screen, the editor tab strip, the
 * editor's first-run state and the collapsible dependency-map dock.
 */
import {
  Braces,
  ChevronDown,
  ChevronUp,
  FileCode2,
  MessageSquareText,
  RotateCw,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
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
  programFile: string | null;
  copybookFile: string | null;
  question: string;
  onOpen: (path: string) => void;
  onAsk: (q: string) => void;
}

/** First-run state: the three steps that open the demo story. */
export function EditorStart({
  programFile,
  copybookFile,
  question,
  onOpen,
  onAsk,
}: EditorStartProps) {
  return (
    <div className="flex h-full items-center justify-center bg-paper p-6">
      <div className="max-w-md">
        <EmptyState
          icon={FileCode2}
          title="Open a program to start"
          actions={
            <div className="flex flex-col items-start gap-2">
              {programFile ? (
                <Button variant="primary" icon={FileCode2} onClick={() => onOpen(programFile)}>
                  Open {programFile.split("/").pop()}
                </Button>
              ) : null}
              {copybookFile ? (
                <Button icon={Braces} onClick={() => onOpen(copybookFile)}>
                  Open {copybookFile.split("/").pop()}
                </Button>
              ) : null}
              <Button variant="ghost" icon={MessageSquareText} onClick={() => onAsk(question)}>
                Ask “{question}”
              </Button>
            </div>
          }
        >
          <p>
            Source opens read-only. Hover a field to decode its PIC and table values; select lines
            to explain them or chart their impact.
          </p>
        </EmptyState>
      </div>
    </div>
  );
}

interface MapDockProps {
  open: boolean;
  height: number;
  onToggle: () => void;
  splitter: ReactNode;
  children: ReactNode;
}

export function MapDock({ open, height, onToggle, splitter, children }: MapDockProps) {
  return (
    <>
      {open ? splitter : null}
      <section
        aria-label="Dependency map"
        className="flex shrink-0 flex-col border-t border-rule bg-paper"
        style={{ height: open ? height : undefined }}
      >
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-rule bg-sunken px-2">
          <IconButton
            icon={open ? ChevronDown : ChevronUp}
            label={open ? "Hide dependency map" : "Show dependency map"}
            size={24}
            onClick={onToggle}
          />
          <h2 className="label-caps shrink-0 whitespace-nowrap text-ink">Dependency map</h2>
          <span className="hidden truncate text-xs text-ink-3 md:inline">
            Select a node to open it; a dataset charts its impact.
          </span>
        </div>
        {open ? <div className="min-h-0 flex-1">{children}</div> : null}
      </section>
    </>
  );
}
