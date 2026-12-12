/**
 * Status bar: current file, cursor line and column with its COBOL column zone, the read-only notice and the
 * provenance legend that every panel uses (analyser fact vs model text).
 */
import { Lock } from "lucide-react";
import { columnZone } from "../monaco/columns";
import { Provenance } from "../ui/Chart";

export interface Cursor {
  line: number;
  column: number;
}

interface Props {
  file: string | null;
  cursor: Cursor | null;
  cobol: boolean;
  changing: boolean;
}

export function StatusBar({ file, cursor, cobol, changing }: Props) {
  const zone = cursor && cobol ? columnZone(cursor.column) : null;
  return (
    <footer className="flex h-8 shrink-0 items-center gap-4 overflow-hidden border-t border-rule bg-sunken px-3 text-xs whitespace-nowrap text-ink-2">
      {changing ? (
        <span>Change review</span>
      ) : file ? (
        <span className="font-mono text-ink">{file}</span>
      ) : (
        <span>No file open</span>
      )}
      {!changing && cursor ? (
        <span className="tabular font-mono">
          Ln {cursor.line}, Col {cursor.column}
          {zone
            ? ` · ${zone.label} (${zone.from === zone.to ? zone.from : `${zone.from}–${Number.isFinite(zone.to) ? zone.to : "80"}`})`
            : ""}
        </span>
      ) : null}
      {!changing && file ? (
        <span className="hidden items-center gap-1 md:flex">
          <Lock size={12} strokeWidth={1.75} aria-hidden />
          Read-only view. Edit in Change.
        </span>
      ) : null}
      <span className="ml-auto hidden items-center gap-4 xl:flex" aria-label="Provenance legend">
        <Provenance source="analyser">Analyser fact</Provenance>
        <Provenance source="model">Model text, checked against the code</Provenance>
      </span>
    </footer>
  );
}
