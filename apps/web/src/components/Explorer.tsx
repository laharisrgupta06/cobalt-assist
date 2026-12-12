/**
 * Explorer: programs, copybooks, datasets and other files, plus symbol search over the index.
 */
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { FileEntry, RepoInfo, SearchHit } from "../api/types";

interface Props {
  repo: RepoInfo;
  files: FileEntry[];
  current: string | null;
  onOpen: (path: string, line?: number) => void;
  onSymbol: (id: string) => void;
  onDataset: (name: string) => void;
}

const KIND_BADGE: Record<string, string> = {
  program: "PGM",
  copybook: "CPY",
  paragraph: "PARA",
  data: "DATA",
  file: "FD",
  dataset: "DS",
};

export function Explorer({ repo, files, current, onOpen, onSymbol, onDataset }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setHits(null);
      return;
    }
    const t = setTimeout(() => {
      api
        .search(text)
        .then((h) => {
          setHits(h);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, 200);
    return () => clearTimeout(t);
  }, [query]);

  const others = files.filter((f) => f.kind === "other");
  const item = (path: string, label: string, sub?: string) => (
    <button
      key={path}
      type="button"
      onClick={() => onOpen(path)}
      className={`flex w-full items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-[13px] hover:bg-slate-700/50 ${
        current === path ? "bg-sky-500/15 text-sky-200" : "text-slate-200"
      }`}
    >
      <span className="truncate font-mono">{label}</span>
      {sub ? <span className="shrink-0 text-[11px] text-slate-400">{sub}</span> : null}
    </button>
  );

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-700/70 p-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search symbols, paragraphs…"
          aria-label="Search symbols"
          className="w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {hits !== null ? (
          <Section title={`Results (${hits.length})`}>
            {error ? <p className="px-2 text-[12px] text-red-400">{error}</p> : null}
            {hits.length === 0 && !error ? (
              <p className="px-2 text-[12px] text-slate-400">No matches.</p>
            ) : null}
            {hits.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => {
                  if (h.origin) onOpen(h.origin.file, h.origin.line);
                  if (h.kind === "data") onSymbol(h.id);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[13px] text-slate-200 hover:bg-slate-700/50"
              >
                <span className="w-10 shrink-0 rounded bg-slate-700 px-1 text-center font-mono text-[10px] text-slate-300">
                  {KIND_BADGE[h.kind] ?? h.kind}
                </span>
                <span className="truncate font-mono">{h.label}</span>
                <span className="ml-auto shrink-0 text-[11px] text-slate-400">
                  {h.program ?? ""}
                </span>
              </button>
            ))}
          </Section>
        ) : (
          <>
            <Section title={`Programs (${repo.programs.length})`}>
              {repo.programs.map((p) => item(p.file, p.id, `${p.paragraphs} para`))}
            </Section>
            <Section title={`Copybooks (${repo.copybooks.length})`}>
              {repo.copybooks.map((c) =>
                item(c.file, c.name, c.tables.length ? `${c.tables.length} table` : undefined),
              )}
            </Section>
            <Section title={`Datasets (${repo.datasets.length})`}>
              {repo.datasets.map((d) => (
                <button
                  key={d.name}
                  type="button"
                  onClick={() => onDataset(d.name)}
                  title="Show impact of this dataset"
                  className="flex w-full items-baseline justify-between rounded px-2 py-1 text-left text-[13px] text-slate-200 hover:bg-slate-700/50"
                >
                  <span className="font-mono">{d.name}</span>
                  <span className="text-[11px] text-slate-400">{d.role}</span>
                </button>
              ))}
            </Section>
            {others.length ? (
              <Section title="Other files">{others.map((f) => item(f.path, f.path))}</Section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <h3 className="mb-1 px-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
        {title}
      </h3>
      {children}
    </div>
  );
}
