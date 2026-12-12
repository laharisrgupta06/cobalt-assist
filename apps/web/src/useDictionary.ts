/**
 * Data dictionary state: which entry is pinned, loading and errors; `show` pins an index id, `lookup` finds a
 * data name through search first (and opens its definition).
 */
import { useState } from "react";
import { api } from "./api/client";
import type { SymbolState } from "./components/SidePanel";
import type { SymbolIndex } from "./symbols";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useDictionary(
  symbols: SymbolIndex | null,
  open: (file: string, line?: number) => Promise<void>,
  onShow: () => void,
) {
  const [symbol, setSymbol] = useState<SymbolState>({ info: null, loading: false, error: null });

  const show = (id: string) => {
    onShow();
    setSymbol({ info: null, loading: true, error: null });
    if (!symbols) return;
    symbols
      .load(id)
      .then((info) =>
        setSymbol({
          info: info ?? null,
          loading: false,
          error: info ? null : `No dictionary entry for ${id}`,
        }),
      )
      .catch((e: unknown) => setSymbol({ info: null, loading: false, error: errText(e) }));
  };

  const lookup = async (name: string) => {
    try {
      const hits = (await api.search(name)).filter((h) => h.kind === "data");
      const hit = hits.find((h) => h.label === name) ?? hits[0];
      if (!hit)
        return setSymbol({ info: null, loading: false, error: `No data item named ${name}` });
      if (hit.origin) void open(hit.origin.file, hit.origin.line);
      show(hit.id);
    } catch (e) {
      setSymbol({ info: null, loading: false, error: errText(e) });
    }
  };

  return { symbol, show, lookup };
}
