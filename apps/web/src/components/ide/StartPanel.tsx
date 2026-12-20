/**
 * Shown in the editor area when no tab is open: the project's programs to open, and the keyboard shortcuts
 * that work today. Compact on purpose: the editor is the focus.
 */
import { FileCode2, Waypoints } from "lucide-react";
import type { RepoInfo } from "../../api/types";
import { Kbd } from "../../ui/Feedback";
import { BrandMark } from "./TitleBar";

const KEYS: [string, string][] = [
  ["Ctrl+K", "Edit the selection with AI"],
  ["Alt+Enter / Esc", "Accept / reject an AI proposal"],
  ["Ctrl+L", "Focus the AI assistant"],
  ["Ctrl+Shift+E", "Explain the selection"],
  ["Ctrl+Shift+I", "Impact of the selected lines"],
  ["Ctrl+Shift+T", "Generate tests for the selection"],
  ["F12", "Go to definition"],
  ["Ctrl+Shift+F", "Search the project"],
  ["Ctrl+B", "Toggle the sidebar"],
  ["Ctrl+J", "Toggle the panel"],
];

interface Props {
  repo: RepoInfo | null;
  onOpen: (path: string) => void;
  onGraph: () => void;
}

export function StartPanel({ repo, onOpen, onGraph }: Props) {
  return (
    <div className="flex h-full items-start justify-center overflow-auto p-8">
      <div className="w-full max-w-xl space-y-6">
        <div className="flex items-center gap-3">
          <BrandMark className="size-8" />
          <div>
            <h1 className="text-lg font-semibold text-ink">{repo?.name ?? "CobaltAssist"}</h1>
            {repo ? (
              <p className="text-sm text-ink-3">
                {repo.programs.length} programs · {repo.copybooks.length} copybooks ·{" "}
                {repo.datasets.length} datasets
              </p>
            ) : null}
          </div>
        </div>
        {repo?.programs.length ? (
          <section>
            <h2 className="mb-1 text-xs font-semibold text-ink-3">Programs</h2>
            <ul className="grid grid-cols-2 gap-1">
              {repo.programs.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(p.file)}
                    className="flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-sm text-ink hover:bg-accent-tint"
                  >
                    <FileCode2 size={14} strokeWidth={1.75} aria-hidden className="text-program" />
                    <span className="font-mono">{p.id}</span>
                    <span className="ml-auto text-xs text-ink-3">{p.paragraphs} paragraphs</span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={onGraph}
              className="mt-2 flex items-center gap-2 px-2 text-sm text-accent hover:underline"
            >
              <Waypoints size={14} strokeWidth={1.75} aria-hidden /> Open the dependency graph
            </button>
          </section>
        ) : null}
        <section>
          <h2 className="mb-1 text-xs font-semibold text-ink-3">Keyboard</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {KEYS.map(([k, v]) => (
              <div key={k} className="contents">
                <dt>
                  <Kbd>{k}</Kbd>
                </dt>
                <dd className="text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
