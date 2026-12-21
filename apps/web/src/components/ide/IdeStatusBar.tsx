/**
 * Status bar: workspace revision, modified-file count, cursor position with its fixed-format COBOL column
 * zone, the file's language, and the provenance legend (analyser fact vs model text).
 */
import { GitBranch } from "lucide-react";
import { columnZone } from "../../monaco/columns";
import { Provenance } from "../../ui/Chart";
import type { Cursor } from "../StatusBar";

interface Props {
  revision: string | null;
  modified: number;
  file: string | null;
  language: string | null;
  cursor: Cursor | null;
  onChanges: () => void;
  /** Files edited only in this browser. */
  unsynced: number;
  serverChanged: boolean;
}

export function IdeStatusBar({
  revision,
  modified,
  file,
  language,
  cursor,
  onChanges,
  unsynced,
  serverChanged,
}: Props) {
  const zone = cursor && language === "cobol" ? columnZone(cursor.column) : null;
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 overflow-hidden border-t border-rule bg-sunken px-3 text-xs whitespace-nowrap text-ink-2">
      <span className="flex items-center gap-1" title="Workspace revision">
        <GitBranch size={12} strokeWidth={1.75} aria-hidden />
        <span className="font-mono">{revision ? revision.slice(0, 8) : "—"}</span>
      </span>
      <button type="button" onClick={onChanges} className="hover:text-ink">
        {modified ? `${modified} modified` : "No changes"}
      </button>
      {unsynced ? (
        <button
          type="button"
          onClick={onChanges}
          className="text-warn hover:text-ink"
          title="Edited in this browser only. The AI and validation still use the server's copy of these files."
        >
          ● {unsynced} unsynced
        </button>
      ) : null}
      {serverChanged ? (
        <button
          type="button"
          onClick={onChanges}
          className="text-warn hover:text-ink"
          title="The server's working copy has accepted changes; AI requests are refused until it is reset."
        >
          AI paused: server copy changed
        </button>
      ) : null}
      <span className="ml-auto flex items-center gap-4">
        {cursor && file ? (
          <span className="tabular font-mono">
            Ln {cursor.line}, Col {cursor.column}
            {zone ? ` · ${zone.label}` : ""}
          </span>
        ) : null}
        {language ? <span>{language === "cobol" ? "COBOL (fixed format)" : language}</span> : null}
        <span className="hidden items-center gap-4 xl:flex" aria-label="Provenance legend">
          <Provenance source="analyser">Analyser fact</Provenance>
          <Provenance source="model">Model text</Provenance>
        </span>
      </span>
    </footer>
  );
}
