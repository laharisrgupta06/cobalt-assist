/**
 * The Explorer's create, rename and delete, and new files that exist only as unsaved edits. Proposals and
 * projects here are hand-built test inputs, never shown in the UI.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FileEntry, GraphData, RepoInfo } from "../src/api/types";
import { newFileMentions } from "../src/chat/commands";
import { ChangesView } from "../src/components/ide/ChangesView";
import { DiscardDialog } from "../src/components/ide/DiscardDialog";
import { FileDialogs } from "../src/components/ide/FileDialogs";
import { FileTree, type FileActions } from "../src/components/ide/FileTree";
import {
  fileName,
  folderOf,
  joinPath,
  lockReason,
  nameProblem,
  starterText,
  usedBy,
  withUnsaved,
} from "../src/ide/fileOps";
import { closeMissing, retargetTabs } from "../src/ide/tabs";
import { viewOf } from "../src/ide/useBuffers";
import type { FileDialog, FileOperations } from "../src/ide/useFileOperations";
import type { WorkspaceSave } from "../src/ide/useWorkspaceSave";

const files: FileEntry[] = [
  { path: "src/PAYROLL.cbl", kind: "program" },
  { path: "src/TAXCALC.cbl", kind: "program" },
  { path: "copybooks/TAXSLAB.cpy", kind: "copybook" },
  { path: "data/EMPLOYEES.dat", kind: "other" },
];
const graph = {
  nodes: [
    { id: "program:PAYROLL", kind: "program", label: "PAYROLL", origin: at("src/PAYROLL.cbl") },
    { id: "program:TAXCALC", kind: "program", label: "TAXCALC", origin: at("src/TAXCALC.cbl") },
    { id: "copybook:TAXSLAB", kind: "copybook", label: "TAXSLAB", origin: at(files[2]!.path) },
  ],
  edges: [
    { from: "program:TAXCALC", to: "copybook:TAXSLAB", kind: "INCLUDES" },
    { from: "program:PAYROLL", to: "program:TAXCALC", kind: "CALLS" },
    { from: "program:PAYROLL", to: "copybook:TAXSLAB", kind: "READS_FILE" },
  ],
} as unknown as GraphData;
const repo = {
  folders: { program: ["src"], copybook: ["copybooks"] },
  required: ["src/PAYROLL.cbl"],
} as unknown as RepoInfo;
function at(file: string) {
  return { file, line: 1 };
}

describe("file names", () => {
  it("adds the usual ending only when none was typed", () => {
    expect(fileName(" RULES ", "copybook")).toBe("RULES.cpy");
    expect(fileName("RULES", "program")).toBe("RULES.cbl");
    expect(fileName("RULES.cob", "program")).toBe("RULES.cob");
    expect(fileName("  ", "program")).toBe("");
  });

  it("says why a name cannot be used", () => {
    const check = (name: string, kind: "program" | "copybook" = "program", self?: string) =>
      nameProblem(name, kind, kind === "program" ? "src" : "copybooks", files, self);
    expect(check("NEW.cbl")).toBeNull();
    expect(check("")).toContain("Enter");
    expect(check("NEW.txt")).toContain(".cbl or .cob");
    expect(check("NEW.cbl", "copybook")).toContain(".cpy");
    expect(check("A B.cbl")).toContain("letters");
    expect(check("../A.cbl")).toContain("letters");
    expect(check("payroll.CBL")).toContain("already exists");
    expect(check("taxslab.cpy", "copybook")).toContain("already exists");
    expect(nameProblem("TAXSLAB.cpy", "copybook", "other", files)).toContain("COPY finds");
    expect(check("TAXCALC.cbl", "program", "src/TAXCALC.cbl")).toContain("different");
    expect(check("taxcalc.cbl", "program", "src/TAXCALC.cbl")).toBeNull();
  });

  it("handles files in the project folder", () => {
    expect(folderOf("MAIN.cbl")).toBe(".");
    expect(joinPath(".", "MAIN.cbl")).toBe("MAIN.cbl");
    expect(joinPath(folderOf("a/b/C.cbl"), "D.cbl")).toBe("a/b/D.cbl");
  });

  it("starts a file in fixed format", () => {
    const text = starterText("tax-new.cbl", "program");
    expect(text).toContain("       PROGRAM-ID. TAX-NEW.\n");
    expect(text.split("\n").every((l) => l.length <= 72)).toBe(true);
    expect(starterText("rules.cpy", "copybook")).toBe("      * RULES\n");
  });
});

it("lists only what copies or calls a file", () => {
  expect(usedBy("copybooks/TAXSLAB.cpy", graph)).toEqual(["TAXCALC"]);
  expect(usedBy("src/TAXCALC.cbl", graph)).toEqual(["PAYROLL"]);
  expect(usedBy("src/PAYROLL.cbl", graph)).toEqual([]);
  expect(usedBy("src/PAYROLL.cbl", null)).toEqual([]);
});

it("keeps tabs in step with a renamed or deleted file", () => {
  const tabs = ["file:src/A.cbl", "graph", "diff:src/A.cbl", "file:src/B.cbl"];
  expect(retargetTabs(tabs, "diff:src/A.cbl", "src/A.cbl", "src/C.cbl")).toEqual({
    tabs: ["file:src/C.cbl", "graph", "diff:src/C.cbl", "file:src/B.cbl"],
    active: "diff:src/C.cbl",
  });
  expect(retargetTabs(tabs, "file:src/A.cbl", "src/A.cbl", null)).toEqual({
    tabs: ["graph", "file:src/B.cbl"],
    active: "graph",
  });
  expect(retargetTabs(["file:src/A.cbl"], "file:src/A.cbl", "src/A.cbl", null).active).toBeNull();
});

it("shows unsaved new files next to the saved ones", () => {
  const edits = { "src/PAYROLL.cbl": "x", "copybooks/NEW.cpy": "y", "src/NEW.cbl": "z" };
  expect(withUnsaved(files, edits).slice(files.length)).toEqual([
    { path: "copybooks/NEW.cpy", kind: "copybook" },
    { path: "src/NEW.cbl", kind: "program" },
  ]);
  expect(withUnsaved(files, { "src/PAYROLL.cbl": "x" })).toBe(files);
  expect(withUnsaved([], edits)).toEqual([]);
});

describe("new files named in a message", () => {
  const known = new Set(files.map((f) => f.path));
  const find = (text: string) => newFileMentions(text, known, repo.folders);
  it("offers only new source files in the right folders", () => {
    expect(find("Move it into @copybooks/RULES.cpy.")).toEqual({
      created: ["copybooks/RULES.cpy"],
      misplaced: [],
    });
    expect(find("use @src/PAYROLL.cbl and @copybooks/taxslab.cpy").created).toEqual([]);
    expect(find("add @src/RULES.cpy and @../X.cbl")).toEqual({
      created: [],
      misplaced: ["src/RULES.cpy", "../X.cbl"],
    });
    expect(find("mail me@copybooks/RULES.cpy or copybooks/RULES.cpy").created).toEqual([]);
    expect(find("@copybooks/A.cpy @copybooks/a.cpy").created).toEqual(["copybooks/A.cpy"]);
  });
  it("offers nothing for commands that write no code", () => {
    expect(find("/explain @copybooks/RULES.cpy").created).toEqual([]);
    expect(find("/generate a record in @copybooks/RULES.cpy").created).toHaveLength(1);
    expect(newFileMentions("@copybooks/RULES.cpy", known, undefined).created).toEqual([]);
  });
});

describe("Explorer actions", () => {
  const actions = (blocked: string | null): FileActions => ({
    folders: ["src", "copybooks"],
    blocked,
    lock: (p) => lockReason(p, repo),
    show: vi.fn(),
  });
  const tree = (a?: FileActions) =>
    renderToStaticMarkup(
      createElement(FileTree, {
        title: "demo",
        files,
        current: null,
        modified: new Set<string>(),
        onOpen: () => undefined,
        actions: a,
      }),
    );
  it("offers them for programs and copybooks, not for data files", () => {
    const html = tree(actions(null));
    expect(html).toContain('aria-label="New file"');
    expect(html).toContain("Rename or delete TAXCALC.cbl");
    expect(html).not.toContain("Rename or delete EMPLOYEES.dat");
    expect(tree()).not.toContain("New file");
  });
  it("says why nothing can be created now", () => {
    expect(tree(actions("Save first."))).toContain("New file: Save first.");
  });
  it("explains why a file in cobalt.json stays", () => {
    expect(lockReason("src/PAYROLL.cbl", repo)).toContain("cobalt.json");
    expect(lockReason("src/TAXCALC.cbl", repo)).toBeNull();
    expect(lockReason("src/PAYROLL.cbl", null)).toBeNull();
  });

  const dialog = (d: FileDialog, error: string | null = null) =>
    renderToStaticMarkup(
      createElement(FileDialogs, {
        ops: { dialog: d, show: vi.fn(), run: vi.fn(), working: false, error, blocked: null },
        files,
        repo,
        graph,
        added: ["copybooks/TAXSLAB.cpy"],
      } as unknown as { ops: FileOperations } & Parameters<typeof FileDialogs>[0]),
    );
  it("names the file and its users before renaming or deleting", () => {
    const del = dialog({ kind: "delete", path: "copybooks/TAXSLAB.cpy" });
    expect(del).toContain("Delete TAXSLAB.cpy?");
    expect(del).toContain("TAXCALC");
    expect(del).toContain("will not compile");
    expect(del).toContain("cannot be brought back");
    expect(dialog({ kind: "delete", path: "src/TAXCALC.cbl" })).toContain("Restore original");
    expect(dialog({ kind: "rename", path: "copybooks/TAXSLAB.cpy" })).toContain(
      "COPY statements are not changed",
    );
    expect(dialog({ kind: "delete", path: "src/PAYROLL.cbl" })).toContain("No program");
  });
  it("shows the server's refusal as it came", () => {
    expect(dialog({ kind: "create" }, "File exists")).toContain("File exists");
    expect(dialog({ kind: "create", folder: "copybooks" })).toContain("Create file");
  });
  it("says that discarding an unsaved new file removes it", () => {
    const html = renderToStaticMarkup(
      createElement(DiscardDialog, {
        path: "copybooks/NEW.cpy",
        created: true,
        onDiscard: () => undefined,
        onCancel: () => undefined,
      }),
    );
    expect(html).toContain("never saved");
  });
  it("lists deleted files in Changes", () => {
    const html = renderToStaticMarkup(
      createElement(ChangesView, {
        modified: new Set<string>(),
        local: new Set<string>(),
        onOpen: () => undefined,
        onCompare: () => undefined,
        onRevert: () => undefined,
        applied: [],
        onUndo: () => undefined,
        notice: null,
        workspace: {
          state: { kind: "idle" },
          removed: ["src/OLD.cbl"],
          modified: true,
        } as unknown as WorkspaceSave,
      }),
    );
    expect(html).toContain("src/OLD.cbl");
    expect(html).toContain("Restore original brings these back");
  });
});

it("closes the tabs of files that are gone, but not the review of a file the AI proposes", () => {
  const exists = (path: string) => path === "src/A.cbl";
  const tabs = ["file:src/A.cbl", "file:copybooks/N.cpy", "diff:copybooks/N.cpy", "graph"];
  expect(closeMissing(tabs, "file:copybooks/N.cpy", exists)).toEqual({
    tabs: ["file:src/A.cbl", "graph"],
    active: "graph",
  });
  const review = ["review:copybooks/N.cpy", "policy"];
  expect(closeMissing(review, "policy", exists)).toEqual({ tabs: review, active: "policy" });
});

it("shows a new unsaved file from its edit, whichever arrives first", () => {
  const none = { loaded: {}, edits: {}, errors: {}, unknown: {} };
  const unknown = { "copybooks/N.cpy": "No such file" };
  const edits = { "copybooks/N.cpy": "" };
  // The server's answer came before the stored edits were read.
  expect(viewOf("copybooks/N.cpy", { ...none, unknown }).error).toBe("No such file");
  // Its text may be empty while it is being written.
  expect(viewOf("copybooks/N.cpy", { ...none, unknown, edits })).toEqual({
    value: "",
    original: "",
    error: undefined,
  });
  // An unreachable server is still an error, for a new file too.
  expect(viewOf("copybooks/N.cpy", { ...none, edits, errors: unknown }).error).toBeTruthy();
  const loaded = { "src/A.cbl": { base: "saved", original: "first" } };
  expect(viewOf("src/A.cbl", { ...none, loaded, edits: { "src/A.cbl": "mine" } })).toEqual({
    value: "mine",
    original: "first",
    error: undefined,
  });
});
