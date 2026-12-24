/**
 * What this server can compile and run, why it is limited, and what still works. Text comes from the
 * execution state, which is derived only from what the server reports.
 */
import { Ban, CircleCheck, CircleHelp, ShieldAlert, type LucideIcon } from "lucide-react";
import type { Execution } from "../../ide/execution";

const TONE: Record<Execution["tone"], { cls: string; icon: LucideIcon }> = {
  ok: { cls: "text-ok", icon: CircleCheck },
  warn: { cls: "text-warn", icon: ShieldAlert },
  hazard: { cls: "text-hazard", icon: Ban },
  muted: { cls: "text-ink-3", icon: CircleHelp },
};

export function ExecutionCard({ x }: { x: Execution }) {
  const { cls, icon: Icon } = TONE[x.tone];
  return (
    <section aria-label="Execution on this server" className="space-y-2 px-3 pb-4 text-sm">
      <h3 className={`flex items-center gap-1.5 font-semibold ${cls}`}>
        <Icon size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />
        {x.label}
      </h3>
      <p className="text-ink-2">{x.why}</p>
      {x.detail ? (
        <p className="text-xs break-words text-ink-3">
          Server: <span className="font-mono">{x.detail}</span>
        </p>
      ) : null}
      <div>
        <h4 className="text-xs text-ink-3">Still available</h4>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-ink-2">
          {x.available.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
