/** Unsaved edits from an earlier revision: kept in this browser until downloaded or discarded. */
import { Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { download } from "../../ide/evidence";
import type { KeptEdits } from "../../ide/keptEdits";
import { Button } from "../../ui/Button";

export function KeptEditsNotice({
  kept,
  onDrop,
}: {
  kept: readonly KeptEdits[];
  onDrop: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!kept.length) return null;
  const files = [...new Set(kept.flatMap((k) => Object.keys(k.edits)))];
  const names = files.map((f) => f.split("/").pop()).join(", ");
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-2 border-b border-rule bg-warn-tint px-3 py-1 text-xs text-ink"
    >
      <span className="min-w-0 flex-1">
        {confirming
          ? `Discard the unsaved edits to ${names}? They cannot be recovered.`
          : `Unsaved edits to ${names} were made on an earlier revision, so they are not in the open files. They are kept in this browser.`}
      </span>
      {confirming ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Keep edits
          </Button>
          <Button size="sm" variant="primary" onClick={onDrop}>
            Discard edits
          </Button>
        </>
      ) : (
        <>
          <Button
            size="sm"
            variant="ghost"
            icon={Download}
            onClick={() =>
              download(
                "unsaved-edits.json",
                JSON.stringify(
                  kept.map(({ revision, edits }) => ({ revision, edits })),
                  null,
                  2,
                ),
                "application/json",
              )
            }
          >
            Download edits
          </Button>
          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirming(true)}>
            Discard…
          </Button>
        </>
      )}
    </div>
  );
}
