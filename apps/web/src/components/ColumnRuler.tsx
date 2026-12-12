/**
 * Fixed-format column ruler drawn above the editor and aligned to Monaco's character grid: sequence (1–6),
 * indicator (7), Area A (8–11), Area B (12–72) and identification (73–80). The zone under the cursor is
 * marked. Decorative: the status bar announces the zone in text.
 */
import { useEffect, useState } from "react";
import type * as Monaco from "monaco-editor";
import { ZONES, type ColumnZone } from "../monaco/columns";
import { monaco } from "../monaco/setup";

type Ed = Monaco.editor.IStandaloneCodeEditor;

/** Column ranges as printed on a COBOL coding form; the zone names go to the tooltip. */
const SHORT: Record<ColumnZone, string> = {
  sequence: "1–6",
  indicator: "7",
  "area-a": "8–11",
  "area-b": "12–72 · AREA B",
  identification: "73–80",
};
const NAME: Record<ColumnZone, string> = {
  sequence: "Sequence area",
  indicator: "Indicator",
  "area-a": "Area A",
  "area-b": "Area B",
  identification: "Identification area",
};

interface Geometry {
  left: number;
  char: number;
  scroll: number;
}

export function ColumnRuler({ editor, active }: { editor: Ed | null; active: ColumnZone | null }) {
  const [g, setG] = useState<Geometry | null>(null);

  useEffect(() => {
    if (!editor) return;
    const read = () =>
      setG({
        left: editor.getLayoutInfo().contentLeft,
        char: editor.getOption(monaco.editor.EditorOption.fontInfo).typicalHalfwidthCharacterWidth,
        scroll: editor.getScrollLeft(),
      });
    read();
    const subs = [
      editor.onDidLayoutChange(read),
      editor.onDidScrollChange(read),
      editor.onDidChangeConfiguration(read),
    ];
    return () => subs.forEach((s) => s.dispose());
  }, [editor]);

  return (
    <div
      aria-hidden
      className="relative h-6 shrink-0 overflow-hidden border-b border-rule bg-sunken"
    >
      {g
        ? ZONES.map((z) => {
            const to = Number.isFinite(z.to) ? z.to : 80;
            const x = g.left + (z.from - 1) * g.char - g.scroll;
            const w = (to - z.from + 1) * g.char;
            const on = active === z.zone;
            return (
              <span
                key={z.zone}
                className={`absolute inset-y-0 flex items-center justify-center overflow-hidden border-r border-rule font-mono text-xs whitespace-nowrap ${on ? "bg-accent-fill text-on-accent" : "text-ink-3"}`}
                style={{ left: x, width: w }}
                title={NAME[z.zone]}
              >
                {SHORT[z.zone]}
              </span>
            );
          })
        : null}
    </div>
  );
}
