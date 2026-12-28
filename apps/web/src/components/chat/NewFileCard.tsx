/**
 * /generate without a file name: asks what the new file should be called, with a suggestion. The AI may
 * create only the file that is named here. No code has been written yet.
 */
import { FilePlus2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { NewFile } from "../../api/v1";
import { newFileProblem } from "../../chat/commands";
import type { MessageContext } from "../../chat/useChat";
import { Button } from "../../ui/Button";

interface Props {
  ask: NewFile;
  files: readonly string[];
  folders: { program: string[]; copybook: string[] } | undefined;
  /** Only the newest card can be answered. */
  open: boolean;
  busy: boolean;
  onSend: (text: string, ctx: MessageContext) => void;
}

export function NewFileCard({ ask, files, folders, open, busy, onSend }: Props) {
  const [path, setPath] = useState(ask.suggested);
  const [problem, setProblem] = useState<string | null>(null);
  const known = useMemo(() => new Set(files), [files]);
  const id = useId();
  const { instruction, filePath, selection } = ask.request;
  if (!open)
    return (
      <p className="flex items-center gap-2 rounded-sm border border-rule bg-surface px-3 py-2 text-xs text-ink-2">
        <FilePlus2 size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
        Asked what the new file should be called.
      </p>
    );
  return (
    <section
      aria-labelledby={id + "title"}
      className="rounded-sm border border-accent/40 bg-surface text-sm"
    >
      <header className="flex min-h-8 items-center gap-2 border-b border-rule px-3 py-1.5">
        <FilePlus2 size={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-accent" />
        <h3 id={id + "title"} className="text-xs font-semibold text-ink-2">
          What should the new file be called?
        </h3>
        <span className="ml-auto text-xs text-ink-3">No code written yet</span>
      </header>
      <form
        className="space-y-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const name = path.trim().replace(/^@/, "");
          const wrong = newFileProblem(name, known, folders);
          setProblem(wrong);
          if (!wrong)
            onSend(instruction, {
              action: "generate",
              newFiles: [name],
              ...(filePath ? { filePath } : {}),
            });
        }}
      >
        <label htmlFor={id} className="block text-xs text-ink-2">
          Folder and file name
        </label>
        <input
          id={id}
          value={path}
          spellCheck={false}
          onChange={(e) => {
            setPath(e.target.value);
            setProblem(null);
          }}
          className="block w-full rounded-sm border border-rule-strong bg-surface px-2 py-1 font-mono text-xs text-ink hover:border-ink-2 focus-visible:border-accent"
        />
        {problem ? (
          <p role="alert" className="text-xs text-hazard">
            {problem}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" size="sm" disabled={busy}>
            Write this file
          </Button>
          {filePath ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                onSend("/edit " + instruction.replace(/^\/generate\s+/i, ""), {
                  filePath,
                  ...(selection ? { selection } : {}),
                  expectation: "ask",
                })
              }
            >
              Add it to {filePath.split("/").pop()} instead
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-ink-3">
          Next time, name it in your message, such as @{ask.suggested}.
        </p>
      </form>
    </section>
  );
}
