/**
 * Open a project: the bundled samples and imported projects from GET /api/projects, and an import of
 * single files, a ZIP or a folder (POST /api/projects), which opens at once. A project opens in this tab via `?project=`, which
 * every API request then uses. What each kind of project allows is the server's rule, stated here as such.
 */
import { FolderOpen, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { api, currentProject } from "../../api/client";
import { Button } from "../../ui/Button";
import { Spinner } from "../../ui/Feedback";
import { Modal } from "./Overlays";

const LIMIT_BYTES = 20 * 1024 * 1024;
const LIMIT_FILES = 1000;

const SAMPLES: Record<string, string> = {
  payroll: "Payroll (sample)",
  banking: "Banking (sample)",
};

function describe(id: string, isolated: boolean) {
  const name = SAMPLES[id];
  if (!name)
    return {
      name: `Imported ${id.slice(0, 8)}`,
      note: `AI can explain and suggest, if you allow it · ${
        isolated ? "compiles and runs in Docker" : "compiles and runs only with Docker"
      }`,
    };
  return {
    name,
    note: isolated
      ? "AI available · changes compile and run in isolation"
      : "AI available · only its bundled reviewed patches compile",
  };
}

interface Props {
  isolated: boolean;
  onClose: () => void;
}

export function ProjectsDialog({ isolated, onClose }: Props) {
  const [list, setList] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const here = currentProject ?? "payroll";

  const refresh = () =>
    api
      .projects()
      .then(setList)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Modal label="Open a project" onClose={onClose}>
      <div className="border-b border-rule px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">Open a project</h2>
        <p className="mt-0.5 text-xs text-ink-3">
          Opens in this tab. Save or download local edits first: they stay with the project they
          were made in.
        </p>
      </div>
      <ul className="max-h-72 overflow-auto py-1" aria-label="Projects">
        {error ? (
          <li className="px-4 py-2 text-sm text-hazard">Could not list projects: {error}</li>
        ) : !list ? (
          <li className="px-4 py-2">
            <Spinner label="Loading projects" />
          </li>
        ) : (
          list.map((id) => {
            const d = describe(id, isolated);
            const active = id === here;
            return (
              <li key={id}>
                <button
                  type="button"
                  disabled={active}
                  onClick={() => location.assign(projectLink(id))}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left enabled:hover:bg-accent-tint disabled:cursor-default"
                >
                  <FolderOpen size={15} strokeWidth={1.75} aria-hidden className="text-ink-3" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-ink">{d.name}</span>
                    <span className="block text-xs text-ink-3">{d.note}</span>
                  </span>
                  {active ? <span className="text-xs text-ink-3">Open now</span> : null}
                </button>
              </li>
            );
          })
        )}
      </ul>
      <div className="border-t border-rule px-4 py-3">
        <p className="text-xs text-ink-2">
          Import COBOL sources and copybooks. Text datasets and a cobalt.json can come with them.
          Use a clean folder without secrets or build output. The code stays on this server and is
          compiled and run only in Docker. Parts of it go to the AI provider only after you allow
          that for the project.
        </p>
        <ProjectImports onImported={(id) => location.assign(projectLink(id))} />
        <div className="mt-3 flex justify-end">
          <Button size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ImportButton(p: {
  label: string;
  disabled: boolean;
  accept?: string;
  folder?: boolean;
  /** Several files at once, such as a program with its copybooks. */
  several?: boolean;
  onFiles: (f: FileList | null) => void;
}) {
  return (
    <label
      className={`inline-flex h-7 cursor-pointer items-center gap-1.5 focus-within:outline focus-within:outline-accent rounded-sm border border-rule bg-surface px-2.5 text-xs text-ink hover:bg-accent-tint ${p.disabled ? "pointer-events-none opacity-50" : ""}`}
    >
      <Upload size={13} strokeWidth={1.75} aria-hidden />
      {p.label}
      <input
        type="file"
        className="sr-only"
        accept={p.accept}
        disabled={p.disabled}
        multiple={p.folder || p.several}
        {...(p.folder ? { webkitdirectory: "" } : {})}
        onChange={(e) => {
          p.onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </label>
  );
}

export const projectLink = (id: string) => "/?project=" + encodeURIComponent(id);

export function ProjectImports({
  onImported,
}: {
  onImported: (id: string) => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const upload = async (files: FileList | null, zip: boolean) => {
    if (!files?.length) return;
    setBusy(true);
    setNote(null);
    try {
      const all = Array.from(files);
      const size = all.reduce((n, f) => n + f.size, 0);
      if (size > LIMIT_BYTES || all.length > LIMIT_FILES)
        throw new Error("Use up to 20 MiB and 1,000 files.");
      let body: Blob | Record<string, string>;
      if (zip) body = all[0]!;
      else {
        const texts: Record<string, string> = {};
        for (const f of all) texts[f.webkitRelativePath || f.name] = await f.text();
        body = texts;
      }
      const { id } = await api.importProject(body);
      await onImported(id);
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ImportButton
          label="Import file"
          disabled={busy}
          accept=".cob,.cbl,.cobol,.cpy,.copy"
          several
          onFiles={(f) => upload(f, false)}
        />
        <ImportButton
          label="Import ZIP"
          disabled={busy}
          accept=".zip"
          onFiles={(f) => upload(f, true)}
        />
        <ImportButton
          label="Import folder"
          disabled={busy}
          folder
          onFiles={(f) => upload(f, false)}
        />
        {busy ? <Spinner label="Importing" /> : null}
      </div>
      {note ? (
        <p role="status" className="mt-2 text-xs text-ink-2">
          {note}
        </p>
      ) : null}
    </>
  );
}
