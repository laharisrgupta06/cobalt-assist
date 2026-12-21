/**
 * The Ctrl+K prompt, shown under the selection inside the editor. Enter asks for a change, Esc closes it
 * (and stops a running request). Progress and failures show in place.
 */
import { CircleAlert, Sparkles, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Spinner } from "../../ui/Feedback";

interface Props {
  file: string;
  startLine: number;
  endLine: number;
  /** Phase label while the request runs. */
  running: string | null;
  error: string | null;
  /** The file has local edits the AI will not see. */
  localEdits: boolean;
  disabled: string | null;
  onSubmit: (instruction: string) => void;
  onStop: () => void;
  onClose: () => void;
}

export function InlinePrompt(p: Props) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  // Monaco takes focus back after running a keybinding; focus on the next frame.
  useEffect(() => {
    const t = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(t);
  }, []);
  const lines =
    p.startLine === p.endLine ? `line ${p.startLine}` : `lines ${p.startLine}–${p.endLine}`;
  return (
    <div
      role="dialog"
      aria-label={`Edit ${lines} of ${p.file} with AI`}
      className="rounded-sm border border-accent bg-surface p-2 font-sans text-sm text-ink shadow-lg"
    >
      <div className="flex items-start gap-2">
        <Sparkles
          size={14}
          strokeWidth={1.75}
          aria-hidden
          className="mt-1.5 shrink-0 text-accent"
        />
        <textarea
          ref={input}
          value={text}
          rows={1}
          // Read-only while running, so it keeps focus and Esc still stops the request.
          readOnly={!!p.running}
          disabled={!!p.disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (text.trim() && !p.running) p.onSubmit(text.trim());
            } else if (e.key === "Escape") {
              e.preventDefault();
              if (p.running) p.onStop();
              p.onClose();
            }
          }}
          aria-label="Describe the change"
          placeholder={p.disabled ?? `Describe the change to ${lines}`}
          style={{ outline: "none" }}
          className="min-w-0 flex-1 resize-none bg-transparent py-1 text-sm placeholder:text-ink-3"
        />
        {p.running ? (
          <button
            type="button"
            onClick={p.onStop}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs text-ink-2 hover:bg-accent-tint"
          >
            <Square size={11} strokeWidth={2} aria-hidden /> Stop
          </button>
        ) : null}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-xs text-ink-3">
        {p.running ? (
          <span className="flex items-center gap-1.5" role="status">
            <Spinner /> {p.running}…
          </span>
        ) : (
          <span>
            Enter to ask · Esc to close · {p.file.split("/").pop()}, {lines}
          </span>
        )}
        {p.localEdits && !p.running ? (
          <span className="text-warn">
            This file has local edits. The AI reads the saved version, so its change may not apply.
          </span>
        ) : null}
      </div>
      {p.error ? (
        <p role="alert" className="mt-1 flex items-start gap-1.5 pl-6 text-xs text-hazard">
          <CircleAlert size={13} strokeWidth={1.75} aria-hidden className="mt-px shrink-0" />
          {p.error}
        </p>
      ) : null}
    </div>
  );
}
