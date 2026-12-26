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
  /** The server compiles and runs changes in its isolated runner. */
  isolated: boolean;
  onOpen: (path: string) => void;
  onClose: () => void;
}

export function IdeOverlay({ overlay, files, modified, isolated, onOpen, onClose }: Props) {
  if (overlay === "quick")
    return <QuickOpen files={files} modified={modified} onOpen={onOpen} onClose={onClose} />;
  if (overlay === "keys") return <ShortcutSheet onClose={onClose} />;
  if (overlay === "projects") return <ProjectsDialog isolated={isolated} onClose={onClose} />;
  return null;
}
