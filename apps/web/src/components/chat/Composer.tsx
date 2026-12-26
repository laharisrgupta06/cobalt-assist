/**
 * Message composer: slash-command menu, `@file` references, and context chips for the current file and the
 * editor selection (attached by default, removable). Enter sends, Shift+Enter adds a line.
 */
import { ArrowUp, FileCode2, FilePlus2, Square, TextSelect, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { projectMode } from "../../api/client";
import {
  commandOf,
  commandsFor,
  matchCommands,
  newFileMentions,
  referencedFiles,
  type Command,
} from "../../chat/commands";
import type { Selection } from "../../chat/reducer";
import type { MessageContext } from "../../chat/useChat";
import { IconButton } from "../../ui/IconButton";

interface Props {
  files: string[];
  /** Where new files may go; a message that names one lets the AI create it. */
  folders?: { program: string[]; copybook: string[] };
  currentFile: string | null;
  selection: Selection | null;
  busy: boolean;
  disabled: boolean;
  /** Shown in the empty message box while disabled. */
  disabledReason?: string;
  focusNonce: number;
  prefill: { text: string; nonce: number } | null;
  onSend: (text: string, ctx: MessageContext) => void;
  onStop: () => void;
}

const OFFERED = commandsFor(projectMode !== "analysis");

type Menu = { kind: "command"; items: Command[] } | { kind: "file"; items: string[]; at: number };

export function Composer(p: Props) {
  const [text, setText] = useState("");
  const [useFile, setUseFile] = useState(true);
  const [useSel, setUseSel] = useState(true);
  const [pick, setPick] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const known = useMemo(() => new Set(p.files), [p.files]);

  useEffect(() => {
    area.current?.focus();
  }, [p.focusNonce]);
  useEffect(() => setUseSel(true), [p.selection]);
  useEffect(() => setUseFile(true), [p.currentFile]);
  useEffect(() => {
    if (!p.prefill) return;
    setText(p.prefill.text);
    area.current?.focus();
  }, [p.prefill]);
  // Grow with the text, and fit again when the panel is shown or resized: a hidden box measures as zero.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    let width = 0;
    const fit = () => {
      if (!el.clientWidth || el.clientWidth === width) return;
      width = el.clientWidth;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);

  const menu: Menu | null = useMemo(() => {
    const cmds = matchCommands(text, OFFERED);
    if (cmds.length) return { kind: "command", items: cmds };
    const caret = area.current?.selectionStart ?? text.length;
    const m = /(^|\s)@([\w./-]*)$/.exec(text.slice(0, caret));
    if (!m) return null;
    const q = (m[2] ?? "").toLowerCase();
    const items = p.files.filter((f) => f.toLowerCase().includes(q)).slice(0, 8);
    return items.length ? { kind: "file", items, at: caret - (m[2] ?? "").length - 1 } : null;
  }, [text, p.files]);
  useEffect(() => setPick(0), [menu?.kind, menu?.items.length]);

  const choose = (i: number) => {
    if (!menu) return;
    if (menu.kind === "command") {
      const c = menu.items[i];
      if (c) setText(`${c.name} `);
    } else {
      const f = menu.items[i];
      if (f)
        setText(
          `${text.slice(0, menu.at)}@${f} ${text.slice(area.current?.selectionStart ?? text.length)}`,
        );
    }
    area.current?.focus();
  };

  const file = useFile ? p.currentFile : null;
  const selection = file && useSel ? p.selection : null;

  const fresh = useMemo(() => newFileMentions(text, known, p.folders), [text, known, p.folders]);

  const send = () => {
    const t = text.trim();
    if (!t || p.busy || p.disabled) return;
    const mentioned = referencedFiles(t, known);
    const scope = mentioned.length ? [...new Set([...(file ? [file] : []), ...mentioned])] : [];
    p.onSend(t, {
      ...(file ? { filePath: file } : {}),
      ...(selection ? { selection } : {}),
      ...(scope.length ? { scope } : {}),
      ...(fresh.created.length ? { newFiles: fresh.created } : {}),
      // Naming a file to create asks for a change, however the rest is worded.
      ...(fresh.created.length && !commandOf(t) ? { action: file ? "edit" : "generate" } : {}),
    });
    setText("");
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const n = menu.items.length;
      setPick((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (
      menu &&
      (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && menu.kind === "file"))
    ) {
      e.preventDefault();
      choose(pick);
    } else if (
      menu?.kind === "command" &&
      e.key === "Enter" &&
      !e.shiftKey &&
      !text.includes(" ")
    ) {
      e.preventDefault();
      choose(pick);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    } else if (e.key === "Escape" && text) {
      e.stopPropagation();
      setText("");
    }
  };

  return (
    <div className="relative border-t border-rule p-2">
      {menu ? (
        <ul
          role="listbox"
          aria-label={menu.kind === "command" ? "Commands" : "Files"}
          className="absolute inset-x-2 bottom-full mb-1 max-h-64 overflow-auto rounded-sm border border-rule-strong bg-surface py-1 shadow-lg"
        >
          {menu.kind === "command"
            ? menu.items.map((c, i) => (
                <li key={c.name} role="option" aria-selected={i === pick}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                    className={`flex w-full items-baseline gap-3 px-3 py-1 text-left text-sm ${i === pick ? "bg-accent-tint" : ""}`}
                  >
                    <span className="w-20 font-mono text-ink">{c.name}</span>
                    <span className="truncate text-xs text-ink-3">{c.hint}</span>
                  </button>
                </li>
              ))
            : menu.items.map((f, i) => (
                <li key={f} role="option" aria-selected={i === pick}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                    className={`flex w-full items-center gap-2 px-3 py-1 text-left font-mono text-xs ${i === pick ? "bg-accent-tint" : ""}`}
                  >
                    <FileCode2 size={12} strokeWidth={1.75} aria-hidden /> {f}
                  </button>
                </li>
              ))}
        </ul>
      ) : null}
      <div className="rounded-sm border border-rule-strong bg-surface focus-within:border-accent">
        {p.currentFile ? (
          <div className="flex flex-wrap gap-1 px-2 pt-2">
            {file ? (
              <Chip
                icon={FileCode2}
                label={`Current file ${file}`}
                onRemove={() => setUseFile(false)}
              >
                {file.split("/").pop()}
              </Chip>
            ) : (
              <button
                type="button"
                onClick={() => setUseFile(true)}
                className="h-5 rounded-sm border border-dashed border-rule px-1.5 text-[11px] text-ink-3 hover:text-ink"
              >
                + current file
              </button>
            )}
            {selection ? (
              <Chip
                icon={TextSelect}
                label={`Selection, lines ${selection.startLine} to ${selection.endLine}`}
                onRemove={() => setUseSel(false)}
              >
                lines {selection.startLine}–{selection.endLine}
              </Chip>
            ) : null}
          </div>
        ) : null}
        {fresh.created.length ? (
          <p className="flex items-center gap-1 px-2 pt-2 text-[11px] text-ink-2">
            <FilePlus2 size={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
            The AI may create {fresh.created.join(", ")}
          </p>
        ) : null}
        {fresh.misplaced.length && p.folders ? (
          <p className="px-2 pt-2 text-[11px] text-warn">
            {fresh.misplaced.join(", ")} cannot be created there. Programs go in{" "}
            {p.folders.program.join(" or ")}, copybooks in {p.folders.copybook.join(" or ")}.
          </p>
        ) : null}
        <textarea
          ref={area}
          value={text}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          disabled={p.disabled}
          aria-label="Message the AI assistant"
          // The surrounding box shows focus with its accent border; one ring is enough.
          style={{ outline: "none" }}
          placeholder={
            p.disabled
              ? (p.disabledReason ?? "AI assistant unavailable")
              : "Ask about the code, or type / for commands and @ for files"
          }
          className="block w-full resize-none bg-transparent px-2 py-2 text-sm text-ink outline-none placeholder:text-ink-3"
        />
        <div className="flex items-center gap-1 px-1 pb-1">
          <span className="truncate pl-1 text-[11px] text-ink-3">
            {OFFERED.map((c) => c.name).join(" ")}
          </span>
          {p.busy ? (
            <IconButton
              label="Stop generating"
              icon={Square}
              className="ml-auto"
              onClick={p.onStop}
            />
          ) : (
            <IconButton
              label="Send"
              kbd="Enter"
              icon={ArrowUp}
              className="ml-auto"
              disabled={!text.trim() || p.disabled}
              onClick={send}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function Chip({
  icon: Icon,
  label,
  onRemove,
  children,
}: {
  icon: typeof X;
  label: string;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex h-5 items-center gap-1 rounded-sm border border-rule bg-sunken pl-1.5 font-mono text-[11px] text-ink-2">
      <Icon size={11} strokeWidth={1.75} aria-hidden />
      {children}
      <button
        type="button"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
        className="flex size-4 items-center justify-center rounded-sm hover:bg-accent-tint"
      >
        <X size={10} strokeWidth={2} aria-hidden />
      </button>
    </span>
  );
}
