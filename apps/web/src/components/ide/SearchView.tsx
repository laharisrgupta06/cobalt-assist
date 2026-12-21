/**
 * Repository-wide search: symbols from the server's index (programs, paragraphs, data items, datasets) and
 * plain-text matches across the project's files, read from the working copies the user sees.
 */
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import type { FileEntry, SearchHit } from "../../api/types";
import { Spinner } from "../../ui/Feedback";
import { IconButton } from "../../ui/IconButton";
import { useDelayed } from "../../ui/useDelayed";
import { SidebarHeading } from "./FileTree";

interface TextHit {
  file: string;
  line: number;
  text: string;
}

interface Props {
  files: FileEntry[];
  /** Text of a file as the editor shows it (local edits included), loading it if needed. */
  read: (path: string) => Promise<string>;
  onOpen: (path: string, line?: number) => void;
  focusNonce: number;
}

const KIND: Record<string, string> = {
  program: "PGM",
  copybook: "CPY",
  paragraph: "PARA",
  data: "DATA",
  file: "FD",
  dataset: "DS",
};
const MAX_TEXT = 200;

export function SearchView({ files, read, onOpen, focusNonce }: Props) {
  const [q, setQ] = useState("");
  const [symbols, setSymbols] = useState<SearchHit[]>([]);
  const [text, setText] = useState<TextHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const spin = useDelayed(busy, 150);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, [focusNonce]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setSymbols([]);
      setText([]);
      setError(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      setBusy(true);
      const lower = term.toLowerCase();
      const textSearch = Promise.all(
        files.map(async (f) => {
          const lines = (await read(f.path)).split("\n");
          return lines.flatMap((l, i) =>
            l.toLowerCase().includes(lower) ? [{ file: f.path, line: i + 1, text: l.trim() }] : [],
          );
        }),
      ).then((r) => r.flat().slice(0, MAX_TEXT));
      Promise.all([api.search(term, 25), textSearch])
        .then(([s, t2]) => {
          if (!live) return;
          setSymbols(s);
          setText(t2);
          setError(null);
        })
        .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
        .finally(() => live && setBusy(false));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, files, read]);

  const row = "flex w-full items-baseline gap-2 px-3 py-1 text-left text-sm hover:bg-accent-tint";
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SidebarHeading>Search</SidebarHeading>
      <div className="px-3 pb-2">
        <div className="flex h-8 items-center gap-2 rounded-sm border border-rule-strong bg-surface px-2 focus-within:border-accent">
          <Search size={14} strokeWidth={1.75} aria-hidden className="text-ink-3" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search the project"
            placeholder="Symbol or text"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          {spin ? <Spinner label="Searching" /> : null}
          {q ? (
            <IconButton label="Clear search" icon={X} size={24} onClick={() => setQ("")} />
          ) : null}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-2">
        {error ? <p className="px-3 text-sm text-hazard">Search failed: {error}</p> : null}
        {symbols.length ? (
          <section aria-label="Symbols">
            <h3 className="px-3 pt-1 pb-1 text-xs text-ink-3">Symbols ({symbols.length})</h3>
            {symbols.map((h) => (
              <button
                key={h.id}
                type="button"
                className={row}
                disabled={!h.origin}
                onClick={() => h.origin && onOpen(h.origin.file, h.origin.line)}
              >
                <span className="w-9 shrink-0 font-mono text-[10px] text-ink-3">
                  {KIND[h.kind] ?? h.kind}
                </span>
                <span className="truncate font-mono text-ink">{h.label}</span>
                {h.origin ? (
                  <span className="ml-auto shrink-0 font-mono text-xs text-ink-3">
                    {h.origin.file.split("/").pop()}:{h.origin.line}
                  </span>
                ) : null}
              </button>
            ))}
          </section>
        ) : null}
        {text.length ? (
          <section aria-label="Text matches">
            <h3 className="px-3 pt-2 pb-1 text-xs text-ink-3">
              Text ({text.length}
              {text.length === MAX_TEXT ? "+" : ""})
            </h3>
            {text.map((h) => (
              <button
                key={`${h.file}:${h.line}`}
                type="button"
                className={row}
                onClick={() => onOpen(h.file, h.line)}
              >
                <span className="w-24 shrink-0 truncate font-mono text-xs text-ink-3">
                  {h.file.split("/").pop()}:{h.line}
                </span>
                <span className="truncate font-mono text-xs text-ink-2">{h.text}</span>
              </button>
            ))}
          </section>
        ) : null}
        {q.trim().length >= 2 && !busy && !error && !symbols.length && !text.length ? (
          <p className="px-3 text-sm text-ink-3">No matches for “{q.trim()}”.</p>
        ) : null}
      </div>
    </div>
  );
}
