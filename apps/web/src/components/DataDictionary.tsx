/**
 * Data dictionary card for one data item: decoded PIC, origin, layout, 88-levels, readers and writers,
 * and the decoded constant table when the item belongs to one. All of it comes from the deterministic index.
 */
import type { ReactNode } from "react";
import type { Origin, SymbolInfo } from "../api/types";

interface Props {
  info: SymbolInfo | null;
  loading: boolean;
  error: string | null;
  onJump: (o: Origin) => void;
  onImpact: (id: string, label: string) => void;
}

export function DataDictionary({ info, loading, error, onJump, onImpact }: Props) {
  if (loading) return <p className="p-3 text-[13px] text-slate-400">Loading…</p>;
  if (error) return <p className="p-3 text-[13px] text-red-400">{error}</p>;
  if (!info)
    return (
      <p className="p-3 text-[13px] text-slate-400">
        Hover a field in the editor for a quick card, or right-click → “Show in data dictionary” (or
        pick a DATA result in the explorer search) to pin it here.
      </p>
    );
  const { node, item } = info;
  const loc = (o?: Origin) =>
    o ? (
      <button
        type="button"
        onClick={() => onJump(o)}
        className="font-mono text-sky-300 hover:underline"
      >
        {o.file}:{o.line}
      </button>
    ) : null;
  return (
    <div className="h-full space-y-3 overflow-y-auto p-3 text-[13px] text-slate-200">
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-mono text-base font-semibold text-slate-50">{node.label}</h3>
          <button
            type="button"
            onClick={() => onImpact(node.id, node.label)}
            className="rounded border border-sky-600/60 px-2 py-0.5 text-[11px] text-sky-200 hover:bg-sky-600/20"
          >
            Impact of this field
          </button>
        </div>
        <p className="text-[12px] text-slate-400">
          {node.kind}
          {node.program ? ` · as seen from ${node.program}` : ""} · {loc(node.origin)}
        </p>
      </div>
      {item ? (
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-slate-400">Level</dt>
          <dd>{item.level}</dd>
          <dt className="text-slate-400">PIC</dt>
          <dd className="font-mono">{item.pic ?? "—"}</dd>
          <dt className="text-slate-400">Meaning</dt>
          <dd>{item.description}</dd>
          <dt className="text-slate-400">Usage</dt>
          <dd>{item.usage}</dd>
          <dt className="text-slate-400">Path</dt>
          <dd className="font-mono break-all">{item.path.join(" › ")}</dd>
          <dt className="text-slate-400">Layout</dt>
          <dd>
            offset {item.offset}, {item.size} byte{item.size === 1 ? "" : "s"}
          </dd>
          {item.value ? (
            <>
              <dt className="text-slate-400">VALUE</dt>
              <dd className="font-mono">{item.value.text}</dd>
            </>
          ) : null}
          {item.occurs ? (
            <>
              <dt className="text-slate-400">OCCURS</dt>
              <dd>
                {item.occurs.max} times
                {item.occurs.indexedBy.length
                  ? `, indexed by ${item.occurs.indexedBy.join(", ")}`
                  : ""}
                {item.occurs.dependingOn ? `, depending on ${item.occurs.dependingOn}` : ""}
              </dd>
            </>
          ) : null}
          {item.redefines ? (
            <>
              <dt className="text-slate-400">REDEFINES</dt>
              <dd className="font-mono">{item.redefines}</dd>
            </>
          ) : null}
          <dt className="text-slate-400">Defined in</dt>
          <dd>
            {loc(item.origin)}
            {item.copybook ? (
              <span className="text-slate-400"> (copybook {item.copybook})</span>
            ) : null}
          </dd>
        </dl>
      ) : (
        <p className="text-[12px] text-slate-400">No data item details for this node kind.</p>
      )}
      {item?.conditions.length ? (
        <Block title="88-level conditions">
          {item.conditions.map((c) => (
            <li key={c.name} className="font-mono text-[12px]">
              {c.name} ={" "}
              {c.values
                .map((v) => (v.thru ? `${v.from.text} THRU ${v.thru.text}` : v.from.text))
                .join(", ")}
            </li>
          ))}
        </Block>
      ) : null}
      {info.readers || info.writers ? (
        <div className="grid grid-cols-2 gap-3">
          <Access title="Read by" list={info.readers ?? []} onJump={onJump} />
          <Access title="Written by" list={info.writers ?? []} onJump={onJump} />
        </div>
      ) : null}
      {info.table ? (
        <div>
          <h4 className="mb-1 text-[12px] font-semibold tracking-wide text-slate-300 uppercase">
            Decoded table {info.table.name} ({info.table.rows.length} rows)
          </h4>
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="text-left text-slate-400">
                <th className="border-b border-slate-700 px-2 py-1">#</th>
                {info.table.columns.map((c) => (
                  <th key={c} className="border-b border-slate-700 px-2 py-1 font-mono">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {info.table.rows.map((r, i) => (
                <tr key={i} className="odd:bg-slate-800/40">
                  <td className="px-2 py-0.5 text-slate-400">{i + 1}</td>
                  {info.table?.columns.map((c) => (
                    <td key={c} className="px-2 py-0.5 text-right font-mono">
                      {r[c]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-slate-500">
            Decoded from VALUE clauses by the analyser, not by AI.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="mb-1 text-[12px] font-semibold tracking-wide text-slate-300 uppercase">
        {title}
      </h4>
      <ul className="space-y-0.5">{children}</ul>
    </div>
  );
}

function Access({
  title,
  list,
  onJump,
}: {
  title: string;
  list: NonNullable<SymbolInfo["readers"]>;
  onJump: (o: Origin) => void;
}) {
  return (
    <Block title={`${title} (${list.length})`}>
      {list.length === 0 ? <li className="text-[12px] text-slate-500">none</li> : null}
      {list.map((a, i) => (
        <li key={i} className="text-[12px]">
          <button
            type="button"
            disabled={!a.origin}
            onClick={() => a.origin && onJump(a.origin)}
            className="font-mono text-sky-300 hover:underline disabled:text-slate-300"
          >
            {a.paragraph ?? "?"}
          </button>
          <span className="text-slate-400"> · {a.program}</span>
        </li>
      ))}
    </Block>
  );
}
