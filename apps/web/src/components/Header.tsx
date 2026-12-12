/**
 * Header: repository name, real index counts, compiler and AI status (polled), projector-mode toggle.
 * Token figures are the governor's own per-model accounting; nothing here is estimated by the UI.
 */
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { AiStatus, Health, RepoInfo } from "../api/types";

interface Props {
  repo: RepoInfo | null;
  health: Health | null;
  contrast: boolean;
  onContrast: (on: boolean) => void;
}

export function Header({ repo, health, contrast, onContrast }: Props) {
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [aiError, setAiError] = useState(false);

  useEffect(() => {
    let live = true;
    const poll = () =>
      api
        .aiStatus()
        .then((s) => {
          if (!live) return;
          setAi(s);
          setAiError(false);
        })
        .catch(() => live && setAiError(true));
    void poll();
    const t = setInterval(poll, 4000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  const n = repo?.stats.nodes ?? {};
  const edges = repo ? Object.values(repo.stats.edges).reduce((a, b) => a + b, 0) : 0;
  const cobcOk = health ? !/unavailable/i.test(health.cobc) : null;

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-700/70 bg-slate-950 px-3 py-2">
      <div className="flex items-baseline gap-2">
        <span className="text-[15px] font-bold tracking-tight text-sky-300">CobaltAssist</span>
        <span className="text-[13px] text-slate-400">▸ {repo?.name ?? "…"}</span>
      </div>
      {repo ? (
        <div
          className="rounded border border-slate-700 px-2 py-0.5 text-[12px] text-slate-300"
          title={repo.description}
        >
          Index: {repo.programs.length} prog · {repo.copybooks.length} cpy · {n.paragraph ?? 0} para
          · {n.data ?? 0} fields · {edges} edges
          {repo.hazards.high ? (
            <span className="ml-1 text-red-400">· {repo.hazards.high} high hazards</span>
          ) : null}
        </div>
      ) : null}
      {health ? (
        <div
          className={`rounded border px-2 py-0.5 text-[12px] ${cobcOk ? "border-emerald-700 text-emerald-300" : "border-amber-700 text-amber-300"}`}
          title={health.cobc}
        >
          cobc: {cobcOk ? health.cobc.split("\n")[0] : "not available"}
        </div>
      ) : null}
      <div className="ml-auto flex items-center gap-3">
        <AiBadge ai={ai} error={aiError} />
        <label className="flex items-center gap-1 text-[12px] text-slate-300">
          <input
            type="checkbox"
            checked={contrast}
            onChange={(e) => onContrast(e.target.checked)}
          />
          Projector mode
        </label>
      </div>
    </header>
  );
}

function AiBadge({ ai, error }: { ai: AiStatus | null; error: boolean }) {
  if (error) return <span className="text-[12px] text-red-400">AI status unavailable</span>;
  if (!ai) return <span className="text-[12px] text-slate-500">AI: …</span>;
  if (!ai.configured)
    return (
      <span className="rounded border border-amber-700 px-2 py-0.5 text-[12px] text-amber-300">
        AI: not configured
      </span>
    );
  const active = ai.models.find((m) => !m.disabled && m.coolingMs === 0) ?? ai.models[0];
  return (
    <div
      className="flex items-center gap-2 text-[12px] text-slate-300"
      title={`cache ${ai.cache} · context ${ai.contextTokens} tokens`}
    >
      <span>
        AI: {ai.provider} <span className="font-mono">{active?.model.split("/").pop()}</span>
      </span>
      {ai.models.map((m) => {
        const pct = Math.min(100, Math.round((m.usedTokens / Math.max(1, m.budget)) * 100));
        const state = m.disabled
          ? "disabled"
          : m.coolingMs > 0
            ? `cooling ${(m.coolingMs / 1000).toFixed(0)} s`
            : "ready";
        return (
          <div
            key={m.model}
            className="flex items-center gap-1"
            title={`${m.model}: ${m.usedTokens}/${m.budget} TPM · ${m.requests} req/min · ${state}${m.disabled ? ` (${m.disabled})` : ""}${m.providerRemainingRequestsToday !== undefined ? ` · ${m.providerRemainingRequestsToday} req left today` : ""}`}
          >
            <div className="h-2 w-12 overflow-hidden rounded bg-slate-700">
              <div
                className={`h-full ${m.disabled ? "bg-slate-500" : m.coolingMs > 0 ? "bg-amber-500" : pct > 80 ? "bg-red-500" : "bg-emerald-500"}`}
                style={{ width: `${Math.max(pct, 2)}%` }}
              />
            </div>
          </div>
        );
      })}
      {active ? (
        <span className="font-mono text-[11px] text-slate-400">
          {(active.usedTokens / 1000).toFixed(1)}K/{(active.budget / 1000).toFixed(0)}K TPM
        </span>
      ) : null}
    </div>
  );
}
