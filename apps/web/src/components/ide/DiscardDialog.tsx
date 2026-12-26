/** Confirms discarding one file's unsaved edits. Escape, Cancel or a click outside keeps them. */
import { Button } from "../../ui/Button";
import { Modal } from "./Overlays";

interface Props {
  path: string;
  /** The file exists only as these edits, so discarding them removes it. */
  created: boolean;
  onDiscard: () => void;
  onCancel: () => void;
}

export function DiscardDialog({ path, created, onDiscard, onCancel }: Props) {
  const name = path.split("/").pop() ?? path;
  return (
    <Modal label={`Discard edits to ${name}?`} onClose={onCancel}>
      <div className="space-y-3 p-4 text-sm">
        <h2 className="font-semibold text-ink">Discard edits to {name}?</h2>
        <p className="text-ink-2">
          Your unsaved edits to <span className="font-mono break-all">{path}</span> will be lost.{" "}
          {created
            ? "This file was never saved, so it is removed."
            : "The file goes back to the last saved revision."}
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
