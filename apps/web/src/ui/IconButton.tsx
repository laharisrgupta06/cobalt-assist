/**
 * Square icon-only button with a required label: the label is both the accessible name and the tooltip.
 */
import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { Tooltip } from "./Tooltip";

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  icon: LucideIcon;
  kbd?: string;
  pressed?: boolean;
  size?: 24 | 28 | 32;
  tone?: "default" | "bar";
}

export function IconButton({
  label,
  icon: Icon,
  kbd,
  pressed,
  size = 28,
  tone = "default",
  className = "",
  type = "button",
  ...rest
}: Props) {
  const toneCls =
    tone === "bar"
      ? "text-on-bar enabled:hover:bg-on-bar/15 aria-pressed:bg-on-bar/20"
      : "text-ink-2 enabled:hover:bg-accent-tint enabled:hover:text-ink aria-pressed:bg-accent-tint aria-pressed:text-ink";
  return (
    <Tooltip label={label} kbd={kbd} describes={false}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={pressed}
        style={{ width: size, height: size }}
        className={`inline-flex rounded-sm shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-50 ${toneCls} ${className}`}
        {...rest}
      >
        <Icon size={size >= 32 ? 18 : 16} strokeWidth={1.75} aria-hidden />
      </button>
    </Tooltip>
  );
}
