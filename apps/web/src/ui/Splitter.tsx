/**
 * Draggable, keyboard-operable separator between two panes (role="separator"). Arrow keys resize by 16px
 * (64px with Shift); Home/End jump to the bounds.
 */
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { clampSize, keySize, type SizeBounds } from "./split";

interface Props {
  label: string;
  /** Which edge of the controlled pane this separator sits on. */
  edge: "right" | "left" | "top";
  size: number;
  bounds: SizeBounds;
  onSize: (size: number) => void;
}

const KEYS: Record<Props["edge"], [grow: string, shrink: string]> = {
  right: ["ArrowRight", "ArrowLeft"],
  left: ["ArrowLeft", "ArrowRight"],
  top: ["ArrowUp", "ArrowDown"],
};

export function Splitter({ label, edge, size, bounds, onSize }: Props) {
  const start = useRef<{ pos: number; size: number } | null>(null);
  const vertical = edge !== "top";

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { pos: vertical ? e.clientX : e.clientY, size };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = start.current;
    if (!s) return;
    const delta = (vertical ? e.clientX : e.clientY) - s.pos;
    const signed = edge === "right" ? delta : -delta;
    onSize(clampSize(s.size + signed, bounds));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const [grow, shrink] = KEYS[edge];
    const next = keySize(e.key, e.shiftKey, size, bounds, grow, shrink);
    if (next === null) return;
    e.preventDefault();
    onSize(next);
  };

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuenow={size}
      aria-valuemin={bounds.min}
      aria-valuemax={bounds.max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (start.current = null)}
      onKeyDown={onKeyDown}
      className={`group relative z-10 shrink-0 touch-none ${vertical ? "-mx-1 w-2 cursor-col-resize" : "-my-1 h-2 cursor-row-resize"}`}
    >
      <span
        aria-hidden
        className={`absolute bg-rule group-hover:bg-accent group-focus-visible:bg-accent ${vertical ? "inset-y-0 left-1/2 w-px" : "inset-x-0 top-1/2 h-px"}`}
      />
    </div>
  );
}
