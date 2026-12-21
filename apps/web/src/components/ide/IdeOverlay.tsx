/**
 * The one modal overlay open at a time: Ctrl+P quick open, the Ctrl+/ shortcut sheet or the project
 * picker.
 */
import { QuickOpen, ShortcutSheet, type Overlay } from "./Overlays";
import { ProjectsDialog } from "./ProjectsDialog";

interface Props {
  overlay: Overlay;
  files: readonly string[];
  modified: ReadonlySet<string>;
  onOpen: (path: string) => void;
  onClose: () => void;
}

export function IdeOverlay({ overlay, files, modified, onOpen, onClose }: Props) {
  if (overlay === "quick")
    return <QuickOpen files={files} modified={modified} onOpen={onOpen} onClose={onClose} />;
  if (overlay === "keys") return <ShortcutSheet onClose={onClose} />;
  if (overlay === "projects") return <ProjectsDialog onClose={onClose} />;
  return null;
}
