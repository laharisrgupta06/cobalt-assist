/**
 * Error message in three parts: what happened, the step that recovers, and the technical detail behind a
 * "Copy error details" action instead of in the main text.
 */
import { Check, Copy, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "./Button";

interface Props {
  title: string;
  recovery: ReactNode;
  detail?: string;
  action?: ReactNode;
}

export function ErrorNote({ title, recovery, detail, action }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (!detail) return;
    void navigator.clipboard.writeText(detail).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <div role="alert" className="space-y-2 border border-hazard bg-hazard-tint p-3">
      <p className="flex items-start gap-2 text-sm font-semibold text-hazard">
        <TriangleAlert size={16} strokeWidth={1.75} className="mt-1 shrink-0" aria-hidden />
        {title}
      </p>
      <div className="text-sm text-ink">{recovery}</div>
      {action || detail ? (
        <div className="flex flex-wrap gap-2">
          {action}
          {detail ? (
            <Button size="sm" variant="ghost" icon={copied ? Check : Copy} onClick={copy}>
              {copied ? "Copied" : "Copy error details"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
