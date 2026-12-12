/**
 * Visible label bound to its control, with an optional format hint. `inputClass` styles text inputs and
 * text areas the same way everywhere.
 */
import type { ReactNode } from "react";

export const inputClass =
  "w-full border border-rule-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3 hover:border-ink-2 focus-visible:border-accent";

interface Props {
  id: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}

export function Field({ id, label, hint, children }: Props) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="label-caps block text-ink">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-ink-3">{hint}</p> : null}
    </div>
  );
}
