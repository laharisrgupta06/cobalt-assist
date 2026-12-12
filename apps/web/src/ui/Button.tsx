/**
 * Text button. Primary is the navy fill used once per area; secondary is outlined; ghost is for quiet
 * toolbar actions. `loading` shows an inline spinner and marks the control busy.
 */
import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Spinner } from "./Feedback";

export type ButtonVariant = "primary" | "secondary" | "ghost";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: LucideIcon;
  loading?: boolean;
  children: ReactNode;
}

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-accent-fill text-on-accent enabled:hover:brightness-125",
  secondary: "border border-rule shadow-xs bg-surface text-ink enabled:hover:bg-accent-tint",
  ghost: "text-ink-2 enabled:hover:bg-accent-tint enabled:hover:text-ink",
};

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: Props) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex rounded-sm shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${size === "md" ? "h-8 px-3 text-sm" : "h-6 px-2 text-sm"} ${VARIANT[variant]} ${className}`}
      {...rest}
    >
      {loading ? <Spinner /> : Icon ? <Icon size={16} strokeWidth={1.75} aria-hidden /> : null}
      {children}
    </button>
  );
}
