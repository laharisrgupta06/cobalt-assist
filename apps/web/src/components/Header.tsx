import type { LlmMeta } from "@cobalt/server";
import { post } from "../api/client";
/**
 * App bar: product, repository and its real index counts, the "chart prepared" stamp after an impact run,
 * compiler and AI status (polled from the governor's own accounting), panel toggles and display controls.
 */
import {
  ALargeSmall,
  RotateCcw,
  CircleAlert,
  CircleCheck,
  Monitor,
  Moon,
  PanelLeft,
  PanelRight,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { AiStatus, Health, RepoInfo } from "../api/types";
import type { DisplayPrefs, ThemePref } from "../theme/prefs";
import { clock } from "../ui/Chart";
import { IconButton } from "../ui/IconButton";
import { Tooltip } from "../ui/Tooltip";

interface Props {
  changing: boolean;
  onChange: () => void;
  lastAI: LlmMeta | undefined;
  repo: RepoInfo | null;
  health: Health | null;
  preparedAt: Date | null;
  prefs: DisplayPrefs;
  onPrefs: (p: Partial<DisplayPrefs>) => void;
  explorerOpen: boolean;
  panelOpen: boolean;
  onExplorer: () => void;
  onPanel: () => void;
}

const THEMES: { id: ThemePref; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "Light theme", icon: Sun },
  { id: "dark", label: "Dark theme", icon: Moon },
  { id: "system", label: "Match system theme", icon: Monitor },
];

export function Header(p: Props) {
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [aiError, setAiError] = useState(false);

  useEffect(() => {
    let live = true;
    const poll = () =>
      api.aiStatus().then(
        (s) => {
          if (!live) return;
          setAi(s);
          setAiError(false);
        },
        () => live && setAiError(true),
      );
    void poll();
    const t = setInterval(poll, 1000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  const n = p.repo?.stats.nodes ?? {};
  const edges = p.repo ? Object.values(p.repo.stats.edges).reduce((a, b) => a + b, 0) : 0;
  const counts = p.repo
    ? `${p.repo.programs.length} PGM · ${p.repo.copybooks.length} CPY · ${n.paragraph ?? 0} PARA · ${n.data ?? 0} DATA · ${edges} EDGES`
    : "";
  const cobcOk = p.health ? !/unavailable/i.test(p.health.cobc) : null;

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 overflow-hidden bg-bar px-2 text-on-bar md:gap-3 md:px-3">
      <IconButton
        tone="bar"
        icon={PanelLeft}
        label={p.explorerOpen ? "Hide explorer" : "Show explorer"}
        pressed={p.explorerOpen}
        onClick={p.onExplorer}
      />
      <span className="font-label text-xl font-semibold tracking-[0.02em]">CobaltAssist</span>
      <button
        className="border border-on-bar px-2 py-1 text-sm"
        aria-pressed={p.changing}
        onClick={p.onChange}
      >
        {p.changing ? "Code" : "Change"}
      </button>
      <IconButton
        tone="bar"
        icon={RotateCcw}
        label="Reset demo workspace"
        onClick={() => {
          if (
            confirm(
              "Reset demo workspace? This discards edits and restores the baseline. Evidence stays saved.",
            )
          )
            void post("/workspace/reset", { confirm: true })
              .then(() => location.reload())
              .catch((e) => alert(e.message));
        }}
      />
      {p.repo ? (
        <Tooltip label={`${p.repo.description} · ${counts}`} className="hidden min-w-0 xl:flex">
          <span className="flex min-w-0 items-center gap-2 font-mono text-sm text-on-bar-2">
            <span className="shrink-0 text-on-bar">{p.repo.name}</span>
            <span className="tabular truncate">{counts}</span>
          </span>
        </Tooltip>
      ) : null}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {p.preparedAt ? (
          <span className="label-caps hidden border border-on-bar px-2 py-1 whitespace-nowrap md:inline">
            Chart prepared {clock(p.preparedAt)}
          </span>
        ) : null}
        {p.health ? (
          <Tooltip label={p.health.cobc}>
            <span className="flex items-center gap-2 text-sm whitespace-nowrap">
              {cobcOk ? (
                <CircleCheck size={16} strokeWidth={1.75} aria-hidden />
              ) : (
                <CircleAlert size={16} strokeWidth={1.75} aria-hidden />
              )}
              <span className="hidden xl:inline">
                {cobcOk
                  ? p.health.cobc.split("\n")[0]?.replace(/\(GnuCOBOL\)\s*/, "")
                  : "cobc not found"}
              </span>
            </span>
          </Tooltip>
        ) : null}
        {(ai?.activity?.cached ?? p.lastAI?.cached) && <span className="text-xs">CACHED</span>}
        <AiState ai={ai} error={aiError} />
        <div role="group" aria-label="Theme" className="flex items-center">
          {THEMES.map((t) => (
            <IconButton
              key={t.id}
              tone="bar"
              icon={t.icon}
              label={t.label}
              pressed={p.prefs.theme === t.id}
              onClick={() => p.onPrefs({ theme: t.id })}
            />
          ))}
        </div>
        <span className="hidden md:flex">
          <IconButton
            tone="bar"
            icon={ALargeSmall}
            label={p.prefs.largeText ? "Use normal text size" : "Use large text for recording"}
            pressed={p.prefs.largeText}
            onClick={() => p.onPrefs({ largeText: !p.prefs.largeText })}
          />
        </span>
        <IconButton
          tone="bar"
          icon={PanelRight}
          label={p.panelOpen ? "Hide side panel" : "Show side panel"}
          pressed={p.panelOpen}
          onClick={p.onPanel}
        />
      </div>
    </header>
  );
}

function AiState({ ai, error }: { ai: AiStatus | null; error: boolean }) {
  if (error || !ai) {
    return (
      <span className="hidden text-sm whitespace-nowrap text-on-bar-2 xl:inline">
        {error ? "AI status unavailable" : "AI status…"}
      </span>
    );
  }
  if (!ai.configured) {
    return (
      <Tooltip label="No API key on the server. Impact, map and dictionary still work.">
        <span className="flex items-center gap-2 text-sm whitespace-nowrap">
          <CircleAlert size={16} strokeWidth={1.75} aria-hidden />
          <span className="hidden xl:inline">AI not configured</span>
        </span>
      </Tooltip>
    );
  }
  const active =
    ai.models.find((m) => m.model === ai.activity?.model) ??
    ai.models.find((m) => !m.disabled && m.coolingMs === 0) ??
    ai.models[0];
  const wait = Math.max(0, (ai.activity?.waitingUntil ?? 0) - Date.now());
  const pct = active
    ? Math.min(100, Math.round((active.usedTokens / Math.max(1, active.budget)) * 100))
    : 0;
  const detail = ai.models
    .map((m) => {
      const state = m.disabled
        ? `disabled (${m.disabled})`
        : m.coolingMs > 0
          ? `cooling ${Math.ceil(m.coolingMs / 1000)} s`
          : "ready";
      return `${m.model}: ${m.usedTokens}/${m.budget} tokens/min, ${state}`;
    })
    .join(" · ");
  return (
    <Tooltip label={`${ai.provider} · cache ${ai.cache} · ${detail}`}>
      <span className="flex items-center gap-2 text-sm whitespace-nowrap">
        <span className="hidden font-mono md:inline">
          {ai.provider} &middot; {wait > 0 ? "Waiting " + Math.ceil(wait / 1000) + "s " : ""}
          {active?.model.split("/").pop()}
        </span>
        <span className="hidden items-center gap-2 xl:flex">
          <span className="relative h-2 w-14 border border-on-bar-2" aria-hidden>
            <span
              className="absolute inset-y-0 left-0 bg-on-bar"
              style={{ width: `${Math.max(pct, 3)}%` }}
            />
          </span>
          <span className="tabular font-mono text-xs text-on-bar-2">
            {((active?.usedTokens ?? 0) / 1000).toFixed(1)}K/
            {((active?.budget ?? 0) / 1000).toFixed(0)}K TPM
          </span>
        </span>
      </span>
    </Tooltip>
  );
}
