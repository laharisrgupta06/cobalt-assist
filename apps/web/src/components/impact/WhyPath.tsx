/**
 * Why an item is affected: the chain from the seed through each edge (INCLUDES, CALLS, DATAFLOW, …) to the
 * item. Long chains collapse to the first and last step with a control to show the whole path.
 */
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import type { LabelledStep, Origin } from "../../api/types";

interface Props {
  steps: LabelledStep[];
  onJump: (o: Origin) => void;
}

export function WhyPath({ steps, onJump }: Props) {
  const [open, setOpen] = useState(false);
  const real = steps.filter((s) => s.kind !== "SEED");
  if (real.length === 0) return <span className="text-xs text-ink-3">Seed of this analysis</span>;
  const collapsed = !open && real.length > 3;
  const shown = collapsed ? [real[0], real.at(-1)] : real;
  return (
    <span className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-ink-2">
      <span className="font-mono text-ink">{real[0]?.fromLabel}</span>
      {shown.map((s, i) =>
        s ? (
          <span key={i} className="inline-flex items-center gap-1">
            {collapsed && i === 1 ? (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="inline-flex min-h-6 items-center px-1 text-accent hover:underline"
              >
                … {real.length - 2} more
              </button>
            ) : null}
            <ArrowRight size={12} strokeWidth={1.75} aria-hidden className="text-ink-3" />
            <button
              type="button"
              disabled={!s.origin}
              onClick={() => s.origin && onJump(s.origin)}
              aria-label={`${s.kind}${s.origin ? `, open ${s.origin.file}:${s.origin.line}` : ""}`}
              className="inline-flex min-h-6 items-center font-label font-semibold tracking-[0.06em] text-accent enabled:hover:underline disabled:text-ink-3"
            >
              {s.kind}
            </button>
            <ArrowRight size={12} strokeWidth={1.75} aria-hidden className="text-ink-3" />
            <span className="font-mono text-ink">{s.toLabel}</span>
          </span>
        ) : null,
      )}
    </span>
  );
}
