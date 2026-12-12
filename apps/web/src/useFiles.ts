/**
 * Open editor files: tabs, the current file, loaded contents, the line to reveal, the selection and the
 * last open error.
 */
import { useCallback, useRef, useState } from "react";
import { api } from "./api/client";
import type { LineRange } from "./components/Editor";

export interface Reveal extends LineRange {
  file: string;
  nonce: number;
}

export interface FileError {
  path: string;
  message: string;
}

export function useFiles(onOpened: () => void) {
  const [tabs, setTabs] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [contents, setContents] = useState<Record<string, string>>({});
  const [fileError, setFileError] = useState<FileError | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [selection, setSelection] = useState<LineRange | null>(null);
  const loaded = useRef(contents);
  loaded.current = contents;
  const after = useRef(onOpened);
  after.current = onOpened;

  const open = useCallback(async (path: string, line?: number, end?: number) => {
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setCurrent(path);
    setSelection(null);
    setFileError(null);
    after.current();
    if (line) setReveal({ file: path, start: line, end: end ?? line, nonce: Date.now() });
    if (loaded.current[path] !== undefined) return;
    try {
      const f = await api.file(path);
      setContents((c) => ({ ...c, [path]: f.content }));
    } catch (e) {
      setFileError({ path, message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  const closeTab = (path: string) => {
    const next = tabs.filter((p) => p !== path);
    setTabs(next);
    if (current === path) setCurrent(next.at(-1) ?? null);
  };

  return {
    apply: (changes: Record<string, string>) => setContents((old) => ({ ...old, ...changes })),
    tabs,
    current,
    setCurrent,
    content: current ? contents[current] : undefined,
    fileError,
    reveal: reveal && reveal.file === current ? reveal : null,
    selection,
    setSelection,
    open,
    closeTab,
  };
}
