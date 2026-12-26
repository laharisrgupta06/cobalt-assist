/**
 * The Explorer's menu for one file or folder, opened by right-click or by the row's "…" button. Actions
 * that cannot run stay visible with the reason. Escape, a click outside or scrolling closes it.
 */
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useOverlayFocus } from "../../ui/useOverlayFocus";

export interface MenuItem {
  label: string;
  icon: LucideIcon;
  /** Why it cannot run now. */
  reason?: string | null;
  danger?: boolean;
  onSelect: () => void;
}

interface Props {
  label: string;
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}

const WIDTH = 240;

export function FileMenu({ label, x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useOverlayFocus(ref, true, onClose);
  useEffect(() => {
    const dismiss = () => close.current();
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) dismiss();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", dismiss);
    };
  }, []);

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const list = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
  };

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        width: WIDTH,
        left: Math.max(4, Math.min(x, window.innerWidth - WIDTH - 4)),
        top: Math.max(4, Math.min(y, window.innerHeight - 52 * items.length - 12)),
      }}
      className="fixed z-50 rounded-sm border border-rule-strong bg-surface py-1 shadow-lg"
    >
      {items.map(({ label: text, icon: Icon, reason, danger, onSelect }) => (
        <button
          key={text}
          type="button"
          role="menuitem"
          aria-disabled={!!reason}
          onClick={() => {
            if (reason) return;
            onClose();
            onSelect();
          }}
          className={`flex w-full items-start gap-2 px-3 py-1.5 text-left text-sm ${
            reason
              ? "cursor-not-allowed text-ink-3"
              : `hover:bg-accent-tint ${danger ? "text-hazard" : "text-ink"}`
          }`}
        >
          <Icon size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            {text}
            {reason ? <span className="block text-xs">{reason}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}
