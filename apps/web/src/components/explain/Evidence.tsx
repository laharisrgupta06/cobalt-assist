/**
 * What the server checked about an explanation (deterministic, so it is an analyser chart), where the text
 * came from (live or cached, with model and timestamp) and the context the model was given.
 */
import { ChevronRight } from "lucide-react";
import type { ExplainResult } from "../../api/types";
import { ChartHeader, StatusCell } from "../../ui/Chart";
import type { Citation } from "../Markdown";

interface Props {
  result: ExplainResult;
  onCite: (c: Citation) => void;
}

export function Evidence({ result, onCite }: Props) {
  const v = result.verification;
  const meta = result.meta;
  const bad = v.citations.filter((c) => !c.valid).length;
  const good = v.citations.length - bad;
  return (
    <div className="space-y-3">
      <ChartHeader
        title="Checks"
        subject="this answer"
        source="analyser"
        fields={[
          {
            label: "Citations confirmed",
            value: v.citations.length ? `${good}/${v.citations.length}` : "none given",
            tone: v.citations.length && bad === 0 ? "ok" : "hazard",
          },
          {
            label: "Unknown identifiers",
            value: v.unknownIdentifiers.length,
            tone: v.unknownIdentifiers.length ? "hazard" : "ok",
          },
          {
            label: "Verdict",
            value: v.verified ? "Confirmed" : "Not confirmed",
            tone: v.verified ? "ok" : "hazard",
          },
        ]}
      />
      {v.unknownIdentifiers.length ? (
        <p className="text-sm text-ink-2">
          Not found in the index:{" "}
          <span className="font-mono text-hazard">{v.unknownIdentifiers.join(", ")}</span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
        {meta.cached ? (
          <StatusCell kind="warn">Cached</StatusCell>
        ) : (
          <StatusCell kind="edge">Live</StatusCell>
        )}
        <span className="font-mono text-ink">{meta.model}</span>
        {meta.cached ? (
          <span className="tabular">
            cached {meta.cachedAt ? new Date(meta.cachedAt).toLocaleString() : "at an unknown time"}
          </span>
        ) : null}
        <span className="tabular">
          {meta.provider} · {(meta.durationMs / 1000).toFixed(1)} s
          {meta.usage
            ? ` · ${meta.usage.inputTokens} in / ${meta.usage.outputTokens} out tokens`
            : ""}
        </span>
      </div>
      {meta.attempts.length > 1 ? (
        <p className="text-xs text-ink-3">
          Attempts: {meta.attempts.map((a) => `${a.model} ${a.outcome}`).join(" → ")}
        </p>
      ) : null}
      <details className="group border-t border-rule pt-2">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-sm text-ink-2 hover:text-ink">
          <ChevronRight
            size={16}
            strokeWidth={1.75}
            className="transition-transform duration-150 group-open:rotate-90"
            aria-hidden
          />
          Context sent to the model: {result.pack.items.length} excerpts,{" "}
          <span className="tabular">
            {result.pack.totalTokens}/{result.pack.budget}
          </span>{" "}
          tokens
        </summary>
        <ul className="mt-2 divide-y divide-rule border border-rule bg-surface">
          {result.pack.items.map((it) => {
            const m = /^(.+):(\d+)-(\d+)$/.exec(it.ref);
            return (
              <li key={it.ref} className="flex items-baseline gap-2 px-2 py-2 text-sm">
                <button
                  type="button"
                  disabled={!m}
                  onClick={() =>
                    m && onCite({ file: m[1] ?? "", start: Number(m[2]), end: Number(m[3]) })
                  }
                  className="inline-flex min-h-6 items-center font-mono text-accent enabled:hover:underline disabled:text-ink-2"
                >
                  {it.ref}
                </button>
                <span className="truncate text-ink-2">{it.label}</span>
                <span className="tabular ml-auto shrink-0 text-xs text-ink-3">{it.tokens} tok</span>
              </li>
            );
          })}
          {result.pack.dropped.length ? (
            <li className="px-2 py-2 text-xs text-ink-3">
              Dropped for budget: {result.pack.dropped.map((d) => d.ref).join(", ")}
            </li>
          ) : null}
        </ul>
      </details>
    </div>
  );
}
