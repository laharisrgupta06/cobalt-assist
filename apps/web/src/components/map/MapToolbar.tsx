/**
 * Map controls: show or hide node kinds, keep only the selection and what it affects, and a large-text
 * (projector) mode. A slot on the right holds the field tracer.
 */
import { Eye, Type } from "lucide-react";
import type { ReactNode } from "react";
import { MAP_KINDS, type MapKind } from "./graphModel";

interface Props {
  kinds: ReadonlySet<MapKind>;
  onKind: (k: MapKind) => void;
  counts: Record<MapKind, number>;
  impact: boolean;
  onlyAffected: boolean;
  onOnlyAffected: (on: boolean) => void;
  large: boolean;
  onLarge: (on: boolean) => void;
  extra?: ReactNode;
}

const NAME: Record<MapKind, string> = {
  program: "Programs",
  copybook: "Copybooks",
  dataset: "Datasets",
};

const chip = (on: boolean) =>
  `inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs ${
    on ? "border-accent bg-accent-tint text-ink" : "border-rule text-ink-3 hover:text-ink"
  }`;

export function MapToolbar(p: Props) {
  return (
    <div
      role="toolbar"
      aria-label="Graph view options"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rule bg-surface px-3 py-1.5"
    >
      {MAP_KINDS.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={p.kinds.has(k)}
          onClick={() => p.onKind(k)}
          className={chip(p.kinds.has(k))}
        >
          {NAME[k]} <span className="font-mono">{p.counts[k]}</span>
        </button>
      ))}
      <span aria-hidden className="mx-1 h-5 w-px bg-rule" />
      <button
        type="button"
        aria-pressed={p.onlyAffected}
        disabled={!p.impact}
        title={p.impact ? undefined : "Run an impact analysis first"}
        onClick={() => p.onOnlyAffected(!p.onlyAffected)}
        className={`${chip(p.onlyAffected && p.impact)} disabled:opacity-50`}
      >
        <Eye size={13} aria-hidden /> Only affected
      </button>
      <button
        type="button"
        aria-pressed={p.large}
        onClick={() => p.onLarge(!p.large)}
        className={chip(p.large)}
      >
        <Type size={13} aria-hidden /> Large text
      </button>
      {p.extra ? <div className="ml-auto">{p.extra}</div> : null}
    </div>
  );
}
