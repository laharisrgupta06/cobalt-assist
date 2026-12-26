/**
 * The IDE's left sidebar wiring: explorer, search, changes (with save and restore), settings, impact and
 * the data dictionary, each fed from the IDE's state. Layout and switching live in Sidebar.
 */
import type { ComponentProps } from "react";
import type { FileEntry, RepoInfo } from "../../api/types";
import type { AiStatus } from "../../api/v1";
import type { AppliedProposal } from "../../ide/proposals";
import type { WorkspaceSave } from "../../ide/useWorkspaceSave";
import type { DisplayPrefs } from "../../theme/prefs";
import { ChangesView } from "./ChangesView";
import { FileTree, type FileActions } from "./FileTree";
import { SearchView } from "./SearchView";
import { SettingsView } from "./SettingsView";
import { Sidebar } from "./Sidebar";

type SidebarProps = ComponentProps<typeof Sidebar>;

interface Props {
  activity: SidebarProps["activity"];
  repo: RepoInfo | null;
  files: FileEntry[];
  fileActions?: FileActions;
  current: string | null;
  modified: ReadonlySet<string>;
  local: ReadonlySet<string>;
  open: (path: string, line?: number, end?: number) => void;
  read: (path: string) => Promise<string>;
  searchFocus: number;
  onCompare: (path: string) => void;
  onRevert: (path: string) => void;
  applied: readonly AppliedProposal[];
  onUndo: (id: string) => void;
  notice: string | null;
  workspace: WorkspaceSave;
  prefs: DisplayPrefs;
  onPrefs: (p: Partial<DisplayPrefs>) => void;
  ai: AiStatus | null;
  consented: boolean;
  onRevoke: () => void;
  cobc: string | null;
  impact: SidebarProps["impact"];
  dictionary: SidebarProps["dictionary"];
  tests: SidebarProps["tests"];
  onOpenGraph: () => void;
}

export function IdeSidebar(p: Props) {
  return (
    <Sidebar
      activity={p.activity}
      explorer={
        <FileTree
          title={p.repo?.name ?? "Explorer"}
          files={p.files}
          current={p.current}
          modified={p.modified}
          onOpen={(f) => p.open(f)}
          actions={p.fileActions}
        />
      }
      search={
        <SearchView files={p.files} read={p.read} onOpen={p.open} focusNonce={p.searchFocus} />
      }
      changes={
        <ChangesView
          modified={p.modified}
          local={p.local}
          onOpen={(f) => p.open(f)}
          onCompare={p.onCompare}
          onRevert={p.onRevert}
          applied={p.applied}
          onUndo={p.onUndo}
          notice={p.notice}
          workspace={p.workspace}
        />
      }
      settings={
        <SettingsView
          prefs={p.prefs}
          onPrefs={p.onPrefs}
          ai={p.ai}
          consented={p.consented}
          onRevoke={p.onRevoke}
          cobc={p.cobc}
        />
      }
      tests={p.tests}
      impact={p.impact}
      dictionary={p.dictionary}
      onOpenGraph={p.onOpenGraph}
    />
  );
}
