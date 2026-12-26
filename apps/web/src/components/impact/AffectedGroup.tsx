import { ChevronRight } from "lucide-react";
import type { LabelledEntry, Origin } from "../../api/types";
import { StatusCell } from "../../ui/Chart";
import { ChartTable, place, row } from "./ChartTable";
import { WhyPath } from "./WhyPath";
export function Group({
  hazardous,
  title,
  list,
  onJump,
  open,
}: {
  hazardous: Set<string>;
  title: string;
  list: LabelledEntry[];
  onJump: (o: Origin) => void;
  open: boolean;
}) {
  return (
    <details open={open} className="group">
      <summary className="label-caps mb-1 flex cursor-pointer list-none items-center gap-1 text-ink hover:text-accent">
        <ChevronRight
          size={16}
          strokeWidth={1.75}
          className="transition-transform duration-150 group-open:rotate-90"
          aria-hidden
        />
        {title}
        <span className="tabular font-mono text-xs font-normal text-ink-3">{list.length}</span>
      </summary>
      <ChartTable>
        {list.map((e) => {
          const first = e.why.find((w) => w.kind !== "SEED");
          const danger = e.kind === "program" && hazardous.has(e.label);
          const isSeed = e.why.every((w) => w.kind === "SEED");
          return (
            <li key={e.id} className={row}>
              <span>
                <StatusCell kind={danger ? "hazard" : isSeed ? "seed" : "edge"}>
                  {danger ? "Hazard" : isSeed ? "Seed" : (first?.kind ?? "—")}
                </StatusCell>
              </span>

              <span className="min-w-0 font-mono text-sm wrap-anywhere text-ink">
                {e.label}
                {e.program && e.kind !== "program" ? (
                  <span className="text-ink-3"> · {e.program}</span>
                ) : null}
              </span>
              {e.origin ? (
                <button
                  type="button"
                  onClick={() => e.origin && onJump(e.origin)}
                  className={`inline-flex min-h-6 items-center font-mono text-xs text-accent hover:underline ${place}`}
                >
                  {e.origin.file.split("/").pop()}:{e.origin.line}
                </button>
              ) : null}
              {isSeed ? null : (
                <div className="col-span-full">
                  <WhyPath steps={e.why} onJump={onJump} />
                </div>
              )}
            </li>
          );
        })}
      </ChartTable>
    </details>
  );
}
