/**
 * Dialogs for creating, renaming and deleting a source file. Renaming and deleting list what uses the file
 * first, because COPY and CALL statements are never rewritten. The server's refusal is shown as it came.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import type { FileEntry, GraphData, RepoInfo } from "../../api/types";
import {
  baseName,
  fileName,
  folderOf,
  joinPath,
  nameProblem,
  starterText,
  usedBy,
  type FileKind,
} from "../../ide/fileOps";
import type { FileOperations } from "../../ide/useFileOperations";
import { Button } from "../../ui/Button";
import { Field, inputClass } from "../../ui/Field";
import { Modal } from "./Overlays";

interface Props {
  ops: FileOperations;
  files: readonly FileEntry[];
  repo: RepoInfo | null;
  graph: GraphData | null;
  /** Files that the original project does not have. */
  added: readonly string[];
}

export function FileDialogs(p: Props) {
  const d = p.ops.dialog;
  if (!d) return null;
  if (d.kind === "create") return <CreateDialog {...p} folder={d.folder} />;
  return d.kind === "rename" ? (
    <RenameDialog {...p} path={d.path} />
  ) : (
    <DeleteDialog {...p} path={d.path} />
  );
}

function CreateDialog({ ops, files, repo, folder: start }: Props & { folder?: string }) {
  const folders = repo?.folders ?? { program: [], copybook: [] };
  const only = (k: FileKind) => start !== undefined && !folders[k].includes(start);
  const [kind, setKind] = useState<FileKind>(only("program") ? "copybook" : "program");
  const [picked, setPicked] = useState(start ?? "");
  const [typed, setTyped] = useState("");
  const [checked, setChecked] = useState(false);
  const folder = folders[kind].includes(picked) ? picked : (folders[kind][0] ?? ".");
  const name = fileName(typed, kind);
  const problem = nameProblem(name, kind, folder, files);
  const path = joinPath(folder, name);
  return (
    <Form
      title="Create a file"
      action="Create file"
      ops={ops}
      problem={checked ? problem : null}
      onSubmit={() => {
        setChecked(true);
        if (!problem) void ops.run({ type: "create", path, text: starterText(name, kind) });
      }}
    >
      <Field
        id="file-name"
        label="File name"
        hint={problem ? "For example TAXRULES. The ending is added for you." : `Creates ${path}`}
      >
        <NameInput value={typed} onChange={setTyped} onBlur={() => setChecked(!!typed)} />
      </Field>
      <fieldset className="flex gap-4">
        <legend className="label-caps mb-1 text-ink">Kind</legend>
        {(["program", "copybook"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1.5 text-ink">
            <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
            {k === "program" ? "Program" : "Copybook"}
          </label>
        ))}
      </fieldset>
      {folders[kind].length > 1 ? (
        <Field id="file-folder" label="Folder">
          <select
            id="file-folder"
            value={folder}
            onChange={(e) => setPicked(e.target.value)}
            className={inputClass}
          >
            {folders[kind].map((f) => (
              <option key={f} value={f}>
                {f === "." ? "Project folder" : f}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {kind === "program" ? (
        <p className="text-xs text-ink-3">
          The jobs run only the programs named in cobalt.json. A new program is analysed, but not
          run, unless one of them calls it and cobalt.json links it.
        </p>
      ) : null}
    </Form>
  );
}

function RenameDialog({ ops, files, graph, path }: Props & { path: string }) {
  const [typed, setTyped] = useState(baseName(path));
  const [checked, setChecked] = useState(false);
  const kind: FileKind =
    files.find((f) => f.path === path)?.kind === "copybook" ? "copybook" : "program";
  const folder = folderOf(path);
  const name = fileName(typed, kind);
  const problem = nameProblem(name, kind, folder, files, path);
  return (
    <Form
      title={`Rename ${baseName(path)}`}
      action="Rename file"
      ops={ops}
      problem={checked ? problem : null}
      onSubmit={() => {
        setChecked(true);
        if (!problem) void ops.run({ type: "rename", from: path, to: joinPath(folder, name) });
      }}
    >
      <Field id="file-name" label="New name">
        <NameInput
          value={typed}
          onChange={setTyped}
          onBlur={() => setChecked(typed !== baseName(path))}
        />
      </Field>
      <Users path={path} graph={graph}>
        {kind === "copybook"
          ? "The COPY statements are not changed, so the code will not compile until you edit them."
          : "CALL finds a program by its PROGRAM-ID, which this does not change."}
      </Users>
    </Form>
  );
}

function DeleteDialog({ ops, graph, files, added, path }: Props & { path: string }) {
  const name = baseName(path);
  const copybook = files.find((f) => f.path === path)?.kind === "copybook";
  return (
    <Form
      title={`Delete ${name}?`}
      action={`Delete ${name}`}
      ops={ops}
      problem={null}
      onSubmit={() => void ops.run({ type: "delete", path })}
    >
      <p className="text-ink-2">
        <span className="font-mono break-all">{path}</span>{" "}
        {added.includes(path)
          ? "was added after the import, so once deleted it cannot be brought back."
          : "is one of the original files. Restore original brings it back, but also undoes every other saved change."}
      </p>
      <Users path={path} graph={graph}>
        {copybook
          ? "The COPY statements stay, so the code will not compile until you edit them."
          : "The CALL statements stay, and fail when they run."}
      </Users>
    </Form>
  );
}

/** What COPYs or CALLs the file now. */
function Users(p: { path: string; graph: GraphData | null; children: ReactNode }) {
  const users = usedBy(p.path, p.graph);
  if (!users.length)
    return <p className="text-xs text-ink-3">No program in this project uses this file.</p>;
  return (
    <p className="border-l-2 border-warn pl-2 text-ink-2">
      Used by <span className="font-mono text-ink">{users.join(", ")}</span>. {p.children}
    </p>
  );
}

function NameInput(p: { value: string; onChange: (v: string) => void; onBlur: () => void }) {
  return (
    <input
      id="file-name"
      value={p.value}
      onChange={(e) => p.onChange(e.target.value)}
      onBlur={p.onBlur}
      autoComplete="off"
      spellCheck={false}
      className={`${inputClass} font-mono`}
    />
  );
}

function Form(p: {
  title: string;
  action: string;
  ops: FileOperations;
  problem: string | null;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const message = p.problem ?? p.ops.error;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    p.onSubmit();
  };
  const cancel = () => p.ops.show(null);
  return (
    <Modal label={p.title} onClose={cancel}>
      <form onSubmit={submit} className="space-y-3 p-4 text-sm">
        <h2 className="font-semibold break-all text-ink">{p.title}</h2>
        {p.children}
        {message ? (
          <p role="alert" className="text-hazard">
            {message}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={p.ops.working} onClick={cancel}>
            Cancel
          </Button>
          <Button size="sm" variant="primary" type="submit" loading={p.ops.working}>
            {p.action}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
