/**
 * Modal overlays opened from the keyboard: Ctrl+P quick open (files by name, arrow keys, Enter) and the
 * Ctrl+/ shortcut sheet. Escape or a click outside closes them; focus returns to where it was.
 */
import { FileCode2, Keyboard } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { rankFiles, SHORTCUTS } from "../../ide/shortcuts";
import { Kbd } from "../../ui/Feedback";
import { useOverlayFocus } from "../../ui/useOverlayFocus";

export type Overlay = "quick" | "keys" | "projects" | null;

export function Modal(p: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useOverlayFocus(ref, true, p.onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[12vh]"
      onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={p.label}
        className="w-[min(36rem,calc(100%-2rem))] overflow-hidden rounded-lg border border-rule-strong bg-surface shadow-2xl"
      >
        {p.children}
      </div>
    </div>
  );
}

interface QuickProps {
  files: readonly string[];
  modified: ReadonlySet<string>;
  onOpen: (path: string) => void;
  onClose: () => void;
}

export function QuickOpen({ files, modified, onOpen, onClose }: QuickProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useMemo(() => rankFiles(query, files), [query, files]);
  const pick = (path: string | undefined) => {
    if (!path) return;
    onClose();
    onOpen(path);
  };
  return (
    <Modal label="Open a file" onClose={onClose}>
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, list.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter") pick(list[active]);
          else return;
          e.preventDefault();
        }}
        role="combobox"
        aria-expanded="true"
        aria-controls="quick-open-list"
        aria-activedescendant={list[active] ? `qo-${active}` : undefined}
        placeholder="Type a file name, e.g. taxcalc"
        className="w-full border-b border-rule bg-transparent px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink-3"
      />
      <ul id="quick-open-list" role="listbox" className="max-h-80 overflow-auto py-1">
        {list.length === 0 ? (
          <li className="px-3 py-2 text-sm text-ink-3">No file matches “{query}”.</li>
        ) : (
          list.map((path, i) => {
            const slash = path.lastIndexOf("/");
            return (
              <li key={path} id={`qo-${i}`} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(path)}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${i === active ? "bg-accent-tint" : ""}`}
                >
                  <FileCode2 size={14} aria-hidden className="shrink-0 text-ink-3" />
                  <span className="font-mono text-ink">{path.slice(slash + 1)}</span>
                  <span className="truncate text-xs text-ink-3">{path.slice(0, slash)}</span>
                  {modified.has(path) ? (
                    <span className="ml-auto text-xs text-warn">modified</span>
                  ) : null}
                </button>
              </li>
            );
          })
        )}
      </ul>
    </Modal>
  );
}

export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  return (
    <Modal label="Keyboard shortcuts" onClose={onClose}>
      <header className="flex items-center gap-2 border-b border-rule px-3 py-2.5">
        <Keyboard size={15} aria-hidden className="text-ink-2" />
        <h2 className="text-sm font-semibold text-ink">Keyboard shortcuts</h2>
        <span className="text-xs text-ink-3">On macOS, Cmd works in place of Ctrl.</span>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded px-2 py-0.5 text-xs text-ink-2 hover:bg-sunken"
        >
          Close
        </button>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 px-3 py-3 text-sm">
        {SHORTCUTS.map(([k, d]) => (
          <div key={k} className="contents">
            <dt>
              <Kbd>{k}</Kbd>
            </dt>
            <dd className="text-ink-2">{d}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
