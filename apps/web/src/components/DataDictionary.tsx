/**
 * Data dictionary card for one data item: decoded PIC, origin, layout, 88-levels, readers and writers, and
 * the decoded constant table when the item belongs to one. All of it comes from the deterministic index.
 */
import { BookOpenText, Search, Waypoints } from "lucide-react";
import type { ReactNode } from "react";
import type { Origin, SymbolInfo } from "../api/types";
import { Button } from "../ui/Button";
import { ChartHeader, Provenance } from "../ui/Chart";
import { EmptyState } from "../ui/EmptyState";
import { Pending } from "../ui/Feedback";

interface Props {
  info: SymbolInfo | null;
  loading: boolean;
  error: string | null;
  onJump: (o: Origin) => void;
  onImpact: (id: string, label: string) => void;
  /** Looks a data name up in the index and pins it here (the empty state's action). */
  onLookup: (name: string) => void;
  /** A data name from the open project to offer in the empty state; none shows no button. */
  example?: string | null;
}

export function DataDictionary({
  info,
  loading,
  error,
  onJump,
  onImpact,
  onLookup,
  example = "TAX-SLAB",
}: Props) {
  if (loading)
    return (
      <div className="p-4">
        <Pending lines={6} label="Loading the dictionary entry" />
      </div>
    );
  if (error || !info)
    return (
      <div className="p-4">
        <EmptyState
          icon={BookOpenText}
          title={error ? "No entry for that word" : "Data dictionary"}
          actions={
            example ? (
              <Button variant="primary" icon={Search} onClick={() => onLookup(example)}>
                Look up {example}
              </Button>
            ) : undefined
          }
        >
          <p>
            {error
              ? `${error}. Pick a data item instead.`
              : "Every field's PIC, layout, readers and writers, decoded from the source."}
          </p>
          <p className="mt-2 text-ink-3">
            Hover a field in the editor for a quick card. Right-click it and choose “Show in data
            dictionary”, or pick a DATA result in the search, to pin it here.
          </p>
        </EmptyState>
      </div>
    );
  const { node, item } = info;
  const loc = (o?: Origin) =>
    o ? (
      <button
        type="button"
        onClick={() => onJump(o)}
        className="inline-flex min-h-6 max-w-full items-center text-left font-mono wrap-anywhere text-accent hover:underline"
      >
        {o.file}:{o.line}
      </button>
    ) : null;
  return (
    <div className="h-full space-y-4 overflow-y-auto p-4">
      <ChartHeader
        title="Field"
        subject={node.label}
        source="analyser"
        fields={
          item
            ? [
                { label: "Level", value: item.level },
                { label: "PIC", value: item.pic ?? "—" },
                { label: "Size", value: `${item.size} B @ ${item.offset}` },
              ]
            : [{ label: "Kind", value: node.kind }]
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Waypoints} onClick={() => onImpact(node.id, node.label)}>
          Show impact of {node.label}
        </Button>
        {node.program ? (
          <span className="text-sm text-ink-3">as seen from {node.program}</span>
        ) : null}
      </div>
      {item ? (
        <dl className="divide-y divide-rule border border-rule bg-surface text-sm">
          <Row term="Meaning">{item.description}</Row>
          <Row term="Usage">{item.usage}</Row>
          <Row term="Path">
            <span className="font-mono break-all">{item.path.join(" › ")}</span>
          </Row>
          {item.value ? (
            <Row term="VALUE">
              <span className="font-mono">{item.value.text}</span>
            </Row>
          ) : null}
          {item.occurs ? (
            <Row term="OCCURS">
              {item.occurs.max} times
              {item.occurs.indexedBy.length
                ? `, indexed by ${item.occurs.indexedBy.join(", ")}`
                : ""}
              {item.occurs.dependingOn ? `, depending on ${item.occurs.dependingOn}` : ""}
            </Row>
          ) : null}
          {item.redefines ? (
            <Row term="REDEFINES">
              <span className="font-mono">{item.redefines}</span>
            </Row>
          ) : null}
          <Row term="Defined in">
            {loc(item.origin)}
            {item.copybook ? <span className="text-ink-3"> (copybook {item.copybook})</span> : null}
          </Row>
        </dl>
      ) : null}
      {item?.conditions.length ? (
        <Block title="88-level conditions">
          {item.conditions.map((c) => (
            <li key={c.name} className="px-3 py-2 font-mono text-sm">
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
        <section className="space-y-1">
          <h3 className="label-caps text-ink">
            Decoded table {info.table.name}{" "}
            <span className="tabular font-mono text-xs font-normal text-ink-3">
              {info.table.rows.length} rows
            </span>
          </h3>
          <table className="tabular w-full border-collapse border border-ink bg-surface text-sm">
            <thead>
              <tr className="bg-ink text-paper">
                <th scope="col" className="label-caps px-2 py-1 text-right">
                  #
                </th>
                {info.table.columns.map((c) => (
                  <th key={c} scope="col" className="label-caps px-2 py-1 text-right">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {info.table.rows.map((r, i) => (
                <tr key={i}>
                  <td className="px-2 py-1 text-right text-ink-3">{i + 1}</td>
                  {info.table?.columns.map((c) => (
                    <td key={c} className="px-2 py-1 text-right font-mono">
                      {r[c]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-ink-3">
            <Provenance source="analyser">
              Decoded from VALUE clauses by the analyser, not by AI
            </Provenance>
          </p>
        </section>
      ) : null}
    </div>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-3 px-3 py-2">
      <dt className="text-ink-3">{term}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="label-caps text-ink">{title}</h3>
      <ul className="divide-y divide-rule border border-rule bg-surface">{children}</ul>
    </section>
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
      {list.length === 0 ? <li className="px-3 py-2 text-sm text-ink-3">None</li> : null}
      {list.map((a, i) => (
        <li key={i} className="px-3 py-2 text-sm">
          <button
            type="button"
            disabled={!a.origin}
            onClick={() => a.origin && onJump(a.origin)}
            className="inline-flex min-h-6 items-center font-mono text-accent enabled:hover:underline disabled:text-ink"
          >
            {a.paragraph ?? "?"}
          </button>
          <span className="text-ink-3"> · {a.program}</span>
        </li>
      ))}
    </Block>
  );
}
