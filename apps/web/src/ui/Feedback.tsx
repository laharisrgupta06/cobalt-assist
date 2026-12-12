/**
 * Small feedback pieces chosen by wait time: nothing under 100 ms, an inline spinner up to 1 s, skeleton
 * lines for longer content loads; plus keyboard hints.
 */
import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { useDelayed } from "./useDelayed";

export function Spinner({ label }: { label?: string }) {
  return (
    <LoaderCircle
      size={16}
      strokeWidth={1.75}
      className="shrink-0 animate-spin"
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
    />
  );
}

/** Placeholder lines with the geometry of the content that is loading. */
export function Skeleton({ lines = 3, label }: { lines?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          className="h-4 bg-pending-tint"
          style={{ width: `${92 - ((i * 17) % 40)}%` }}
        />
      ))}
    </div>
  );
}

/** Loader for a content area: nothing for 100 ms, then an inline status, then a skeleton after 1 s. */
export function Pending({ label, lines = 4 }: { label: string; lines?: number }) {
  const inline = useDelayed(true, 100);
  const long = useDelayed(true, 1000);
  if (long) return <Skeleton lines={lines} label={label} />;
  if (!inline) return null;
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-ink-2">
      <Spinner />
      {label}
    </p>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="border border-rule-strong bg-sunken px-1 font-mono text-xs text-ink-2">
      {children}
    </kbd>
  );
}
