/**
 * Title bar: brand, project, panel toggles and live status of the AI provider and the compiler. Status
 * chips state facts from the server (configured provider, compiler version), never assumed values. Small
 * windows drop the chips; Settings and Execution and tests show the same facts.
 */
import { Bot, ChevronDown, Cpu, PanelBottom, PanelLeft, PanelRight, Save } from "lucide-react";
import type { AiStatus } from "../../api/v1";
import type { Execution } from "../../ide/execution";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { Tooltip } from "../../ui/Tooltip";

interface Props {
  project: string | null;
  ai: AiStatus | null;
  aiError: string | null;
  consented: boolean;
  cobc: string | null;
  execution: Execution;
  onExecution: () => void;
  sidebarOpen: boolean;
  bottomOpen: boolean;
  assistantOpen: boolean;
  onSidebar: () => void;
  onBottom: () => void;
  onAssistant: () => void;
  onProjects: () => void;
  /** Unsaved files; Save all appears while there are any. */
  unsaved: number;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
}

export function BrandMark({ className = "size-5" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 32 34" className={`shrink-0 ${className}`}>
      <path fill="#79aeff" d="M16 1 30 9 23 13 16 9 9 13 9 21 2 17 2 9Z" />
      <path fill="#447eff" d="M2 17 9 21 16 25 23 21 30 25 16 33 2 25Z" />
      <path fill="#b2f4ed" d="M16 13 23 17 16 21 9 17Z" />
    </svg>
  );
}

function Chip({
  icon: Icon,
  ok,
  label,
  detail,
}: {
  icon: typeof Bot;
  ok: boolean | null;
  label: string;
  detail: string;
}) {
  return (
    <Tooltip label={detail}>
      <span
        tabIndex={0}
        className="hidden h-6 items-center gap-1.5 rounded-sm px-2 text-xs text-ink-2 hover:bg-accent-tint lg:flex"
      >
        <span
          aria-hidden
          className={`size-1.5 rounded-full ${ok === null ? "bg-ink-3" : ok ? "bg-ok" : "bg-hazard"}`}
        />
        <Icon size={13} strokeWidth={1.75} aria-hidden />
        <span className="max-w-48 truncate">{label}</span>
      </span>
    </Tooltip>
  );
}

const DOT: Record<Execution["tone"], string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  hazard: "bg-hazard",
  muted: "bg-ink-3",
};

export function TitleBar(p: Props) {
  const cobcOk = p.cobc === null ? null : !/not found/i.test(p.cobc);
  const ai = p.ai;
  return (
    <header className="flex h-10 shrink-0 items-center gap-2 border-b border-rule bg-sunken px-2">
      <a
        href="/"
        aria-label="CobaltAssist welcome"
        className="flex items-center gap-2 pl-1 text-sm font-semibold text-ink hover:text-accent"
      >
        <BrandMark />
        CobaltAssist
      </a>
      <span aria-hidden className="text-sm text-ink-3">
        /
      </span>
      <Tooltip label="Open another project">
        <button
          type="button"
          onClick={p.onProjects}
          className="flex h-7 min-w-0 items-center gap-1 rounded-sm px-1.5 text-sm text-ink-2 hover:bg-accent-tint hover:text-ink"
        >
          <span className="truncate">{p.project ?? "Open project"}</span>
          <ChevronDown size={13} strokeWidth={1.75} aria-hidden />
        </button>
      </Tooltip>
      {p.unsaved ? (
        <Tooltip label="Commit every unsaved file as one new revision" kbd="Ctrl+S">
          <Button
            size="sm"
            variant="primary"
            icon={Save}
            loading={p.saving}
            disabled={!p.canSave}
            onClick={p.onSave}
          >
            Save all ({p.unsaved})
          </Button>
        </Tooltip>
      ) : null}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Chip
          icon={Bot}
          ok={ai ? ai.configured : p.aiError ? false : null}
          label={
            ai
              ? `${ai.provider} · ${ai.models[0] ?? "no model"}`
              : p.aiError
                ? "AI unavailable"
                : "AI"
          }
          detail={
            ai
              ? `${ai.configured ? "Configured" : "No API key"}. Sends code to ${ai.destination}. ${p.consented ? "You have consented." : "You will be asked before code is sent."}`
              : (p.aiError ?? "Checking the AI provider")
          }
        />
        <Chip
          icon={Cpu}
          ok={cobcOk}
          label={
            p.cobc === null
              ? "cobc"
              : cobcOk
                ? p.cobc.replace(/^cobc\s*\(GnuCOBOL\)\s*/i, "cobc ")
                : "cobc not found"
          }
          detail={p.cobc ?? "Checking the compiler"}
        />
        <Tooltip label="What this server can compile and run">
          <button
            type="button"
            onClick={p.onExecution}
            className="hidden h-6 items-center gap-1.5 rounded-sm px-2 text-xs whitespace-nowrap text-ink-2 hover:bg-accent-tint sm:flex"
          >
            <span aria-hidden className={`size-1.5 rounded-full ${DOT[p.execution.tone]}`} />
            {p.execution.label}
          </button>
        </Tooltip>
        <span aria-hidden className="mx-1 h-5 w-px bg-rule" />
        <IconButton
          label={p.sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          kbd="Ctrl+B"
          icon={PanelLeft}
          pressed={p.sidebarOpen}
          onClick={p.onSidebar}
        />
        <IconButton
          label={p.bottomOpen ? "Hide panel" : "Show panel"}
          kbd="Ctrl+J"
          icon={PanelBottom}
          pressed={p.bottomOpen}
          onClick={p.onBottom}
        />
        <IconButton
          label={p.assistantOpen ? "Hide AI assistant" : "Show AI assistant"}
          kbd="Ctrl+L"
          icon={PanelRight}
          pressed={p.assistantOpen}
          onClick={p.onAssistant}
        />
      </div>
    </header>
  );
}
