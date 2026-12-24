/** Confirms discarding one file's unsaved edits. Escape, Cancel or a click outside keeps them. */
import { Button } from "../../ui/Button";
import { Modal } from "./Overlays";

interface Props {
  path: string;
  onDiscard: () => void;
  onCancel: () => void;
}

export function DiscardDialog({ path, onDiscard, onCancel }: Props) {
  const name = path.split("/").pop() ?? path;
  return (
    <Modal label={`Discard edits to ${name}?`} onClose={onCancel}>
      <div className="space-y-3 p-4 text-sm">
        <h2 className="font-semibold text-ink">Discard edits to {name}?</h2>
        <p className="text-ink-2">
          Your unsaved edits to <span className="font-mono break-all">{path}</span> will be lost.
          The file goes back to the last saved revision.
        </p>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Keep edits
          </Button>
          <Button size="sm" variant="primary" onClick={onDiscard}>
            Discard edits
          </Button>
        </div>
      </div>
    </Modal>
  );
}
