/**
 * The workbench's signature: results are issued as prepared charts. A chart header says what was prepared,
 * from what, by whom (analyser or model) and when; rows carry a fixed status cell. Status never relies on
 * colour alone: hazards are hatched, seeds are reversed, confirmations and misses carry words.
 */
import type { ReactNode } from "react";

export type StatusKind = "hazard" | "warn" | "seed" | "edge" | "ok" | "miss" | "pending";

const STATUS: Record<StatusKind, string> = {
  hazard: "hatch-hazard border-hazard text-hazard",
  warn: "border-warn bg-warn-tint text-warn",
  seed: "border-accent-fill bg-accent-fill text-on-accent",
  edge: "border-rule-strong bg-surface text-ink-2",
  ok: "border-ok bg-ok-tint text-ok",
  miss: "border-hazard bg-hazard-tint text-hazard",
  pending: "border-rule-strong bg-pending-tint text-ink-2",
};

export function StatusCell({ kind, children }: { kind: StatusKind; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-6 items-center border px-2 font-label text-xs font-semibold tracking-[0.06em] whitespace-nowrap uppercase ${STATUS[kind]}`}
    >
      {children}
    </span>
  );
}

export type Source = "analyser" | "model";

/** Provenance mark: a filled square for analyser facts, an outlined square for model text. */
export function Provenance({ source, children }: { source: Source; children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className={`inline-block size-3 border-2 ${source === "analyser" ? "border-current bg-current" : "border-current"}`}
      />
      {children ?? (source === "analyser" ? "Analyser" : "Model")}
    </span>
  );
}

export interface ChartField {
  label: string;
  value: ReactNode;
  tone?: "hazard" | "ok";
}

interface HeaderProps {
  title: string;
  subject: ReactNode;
  source: Source;
  preparedAt?: Date;
  fields: ChartField[];
}

/** 24-hour HH:MM, as on a railway chart. */
export const clock = (d: Date) =>
  d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

export function ChartHeader({ title, subject, source, preparedAt, fields }: HeaderProps) {
  return (
    <div className="border border-ink bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-ink px-3 py-2 text-paper">
        <span className="label-caps flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="whitespace-nowrap">{title}</span>
          <span className="wrap-anywhere font-mono text-sm font-normal tracking-normal normal-case">
            {subject}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs">
          <Provenance source={source} />
          {preparedAt ? <span className="tabular">{clock(preparedAt)}</span> : null}
        </span>
      </div>
      <dl className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(4.5rem, 1fr))" }}>
        {fields.map((f, i) => (
          <div key={f.label} className={`px-3 py-2 ${i ? "border-l border-rule" : ""}`}>
            <dt className="text-xs text-ink-3">{f.label}</dt>
            <dd
              className={`tabular font-mono text-base ${f.tone === "hazard" ? "text-hazard" : f.tone === "ok" ? "text-ok" : "text-ink"}`}
            >
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
