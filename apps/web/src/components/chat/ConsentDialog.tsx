/**
 * Provider consent: before the first request that shares code with the AI provider, say exactly where the
 * code goes and ask. The answer is remembered for this workspace and can be withdrawn in Settings.
 */
import { ShieldCheck } from "lucide-react";
import { projectMode } from "../../api/client";
import type { AiStatus } from "../../api/v1";
import { Button } from "../../ui/Button";

interface Props {
  status: AiStatus;
  onAllow: () => void;
  onCancel: () => void;
}

export function ConsentDialog({ status, onAllow, onCancel }: Props) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      className="m-3 rounded-sm border border-accent bg-surface p-3 text-sm shadow-lg"
    >
      <h3 id="consent-title" className="flex items-center gap-2 font-semibold text-ink">
        <ShieldCheck size={16} strokeWidth={1.75} aria-hidden className="text-accent" />
        Share code with the AI provider?
      </h3>
      <p className="mt-2 text-ink-2">
        To answer, CobaltAssist sends the relevant parts of this project (selected code, related
        paragraphs and copybooks) to:
      </p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-ink-3">Provider</dt>
        <dd className="font-mono text-ink">{status.provider}</dd>
        <dt className="text-ink-3">Destination</dt>
        <dd className="font-mono break-all text-ink">{status.destination}</dd>
        <dt className="text-ink-3">Models</dt>
        <dd className="font-mono break-all text-ink">{status.models.join(", ")}</dd>
      </dl>
      {projectMode === "analysis" ? (
        <p className="mt-2 text-xs text-warn">
          This is code you imported, not a bundled sample. Allow this only if you may share it with
          that provider. Data files are never sent. Suggested edits are compiled in Docker when it
          is available, and nothing runs until you press Run program.
        </p>
      ) : null}
      <p className="mt-2 text-xs text-ink-3">
        Impact analysis (/impact) never leaves this machine. You can withdraw consent in Settings.
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button autoFocus size="sm" variant="primary" onClick={onAllow}>
          Allow for this project
        </Button>
      </div>
    </div>
  );
}
