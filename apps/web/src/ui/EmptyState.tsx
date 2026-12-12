/**
 * Empty state that teaches the next step: what belongs here, why it is worth filling, and the action.
 */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface Props {
  icon?: LucideIcon;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}

export function EmptyState({ icon: Icon, title, children, actions }: Props) {
  return (
    <div className="max-w-[46ch] space-y-3">
      <div className="flex items-center gap-2">
        {Icon ? <Icon size={18} strokeWidth={1.75} className="text-accent" aria-hidden /> : null}
        <h3 className="label-caps text-ink">{title}</h3>
      </div>
      <div className="text-sm text-ink-2">{children}</div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
