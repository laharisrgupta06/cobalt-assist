/**
 * Explorer: programs, copybooks, datasets and other files, plus search over the index. Arrow keys move from
 * the search field through the results.
 */
import { Braces, Database, FileCode2, FileText, Search, Waypoints, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api } from "../api/client";
import type { FileEntry, RepoInfo, SearchHit } from "../api/types";
import { Button } from "../ui/Button";
import { ErrorNote } from "../ui/ErrorNote";
import { Spinner } from "../ui/Feedback";
import { Field, inputClass } from "../ui/Field";
import { IconButton } from "../ui/IconButton";
import { useDelayed } from "../ui/useDelayed";

interface Props {
  repo: RepoInfo;
  files: FileEntry[];
  current: string | null;
  onOpen: (path: string, line?: number) => void;
  onSymbol: (id: string) => void;
  onDataset: (name: string) => void;
}

const KIND: Record<string, string> = {
  program: "PGM",
  copybook: "CPY",
  paragraph: "PARA",
  data: "DATA",
  file: "FD",
  dataset: "DS",
};

const rowCls = (on: boolean) =>
  `flex h-9 w-full rounded-sm items-center gap-2 px-2 text-left text-sm ${
    on ? "bg-accent-tint font-semibold text-accent" : "text-ink hover:bg-accent-tint"
  }`;

export function Explorer({ repo, files, current, onOpen, onSymbol, onDataset }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const spinning = useDelayed(busy, 100);
  const [error, setError] = useState<string | null>(null);
  const results = useRef<(HTMLButtonElement | null)[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setHits(null);
      setError(null);
      return;
    }
    const t = setTimeout(() => {
      setBusy(true);
      api
        .search(text)
        .then((h) => {
          setHits(h);
          setError(null);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
        .finally(() => setBusy(false));
    }, 200);
    return () => clearTimeout(t);
  }, [query]);

  const move = (e: KeyboardEvent, i: number) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const next = e.key === "ArrowDown" ? i + 1 : i - 1;
    if (next < 0) input.current?.focus();
    else results.current[Math.min(next, (hits?.length ?? 1) - 1)]?.focus();
  };

  const item = (path: string, label: string, icon: LucideIcon, sub?: string) => {
    const Icon = icon;
    const on = current === path;
    return (
      <button
        key={path}
        type="button"
        onClick={() => onOpen(path)}
        aria-current={on || undefined}
        className={rowCls(on)}
      >
        <Icon
          size={16}
          strokeWidth={1.75}
          className={
            on
              ? "text-accent"
              : icon === Braces
                ? "text-copybook"
                : icon === FileCode2
                  ? "text-program"
                  : "text-ink-3"
          }
          aria-hidden
        />
        <span className="truncate font-mono">{label}</span>
        {sub ? (
          <span className={`ml-auto shrink-0 text-xs ${on ? "text-accent" : "text-ink-3"}`}>
            {sub}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-rule p-3">
        <Field id="explorer-search" label="Search the index">
          <div className="relative">
            <Search
              size={16}
              strokeWidth={1.75}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3"
              aria-hidden
            />
            <input
              ref={input}
              id="explorer-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => move(e, -1)}
              placeholder="File or symbol"
              autoComplete="off"
              spellCheck={false}
              className={`${inputClass} pr-9 pl-8 font-mono`}
            />
            <span className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center">
              {spinning ? <Spinner label="Searching" /> : null}
              {query && !spinning ? (
                <IconButton icon={X} label="Clear search" size={24} onClick={() => setQuery("")} />
              ) : null}
            </span>
          </div>
        </Field>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {hits !== null || error ? (
          <Section title="Results" count={hits?.length}>
            {error ? (
              <ErrorNote
                title="Search did not run."
                recovery="Check that the server is running, then type again."
                detail={error}
              />
            ) : null}
            {hits?.length === 0 && !error ? (
              <div className="space-y-2 px-2 py-1 text-sm text-ink-2">
                <p>No symbols, paragraphs or files match “{query.trim()}”.</p>
                <Button size="sm" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              </div>
            ) : null}
            {hits?.map((h, i) => (
              <button
                key={h.id}
                ref={(el) => {
                  results.current[i] = el;
                }}
                type="button"
                onKeyDown={(e) => move(e, i)}
                onClick={() => {
                  if (h.origin) onOpen(h.origin.file, h.origin.line);
                  if (h.kind === "data") onSymbol(h.id);
                }}
                className={rowCls(false)}
              >
                <span className="w-10 shrink-0 font-label text-xs font-semibold tracking-[0.06em] text-ink-3">
                  {KIND[h.kind] ?? h.kind}
                </span>
                <span className="truncate font-mono">{h.label}</span>
                <span className="ml-auto shrink-0 text-xs text-ink-3">{h.program ?? ""}</span>
              </button>
            ))}
          </Section>
        ) : (
          <>
            <Section title="Programs" count={repo.programs.length}>
              {repo.programs.map((p) => item(p.file, p.id, FileCode2, `${p.paragraphs} para`))}
            </Section>
            <Section title="Copybooks" count={repo.copybooks.length}>
              {repo.copybooks.map((c) =>
                item(
                  c.file,
                  c.name,
                  Braces,
                  c.tables.length ? `${c.tables.length} table` : undefined,
                ),
              )}
            </Section>
            <Section title="Datasets" count={repo.datasets.length}>
              {repo.datasets.map((d) => (
                <button
                  key={d.name}
                  type="button"
                  onClick={() => onDataset(d.name)}
                  aria-label={`Show impact of dataset ${d.name}`}
                  className={rowCls(false)}
                >
                  <Database size={16} strokeWidth={1.75} className="text-dataset" aria-hidden />
                  <span className="font-mono">{d.name}</span>
                  <span className="text-xs text-ink-3">{d.role}</span>
                  <Waypoints
                    size={16}
                    strokeWidth={1.75}
                    className="ml-auto text-accent"
                    aria-hidden
                  />
                </button>
              ))}
            </Section>
            {files.some((f) => f.kind === "other") ? (
              <Section title="Other files">
                {files.filter((f) => f.kind === "other").map((f) => item(f.path, f.path, FileText))}
              </Section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section className="mb-4">
      <h2 className="label-caps mb-1 flex items-baseline justify-between px-2 text-ink-3">
        {title}
        {count !== undefined ? (
          <span className="tabular font-mono text-xs font-normal">{count}</span>
        ) : null}
      </h2>
      <div className="space-y-0">{children}</div>
    </section>
  );
}
