/**
 * Tooltip shown on hover (after a short delay) and immediately on keyboard focus; Esc hides it.
 * Rendered in a portal with fixed positioning so scroll containers never clip it.
 */
import {
  cloneElement,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Kbd } from "./Feedback";

interface Props {
  label: ReactNode;
  kbd?: string;
  /** Set when the trigger already carries the same text as its accessible name. */
  describes?: boolean;
  side?: "top" | "bottom";
  /** Classes for the wrapper that receives hover and focus; it is the flex item in the parent. */
  className?: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
}

interface Pos {
  x: number;
  y: number;
  side: "top" | "bottom";
}

export function Tooltip({
  label,
  kbd,
  describes = true,
  side = "bottom",
  className = "inline-flex",
  children,
}: Props) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [pos, setPos] = useState<Pos | null>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [dx, setDx] = useState(0);

  // Keep the tooltip inside the viewport: measure once it is placed and nudge it horizontally.
  useLayoutEffect(() => {
    if (!pos || !tip.current) return setDx(0);
    const r = tip.current.getBoundingClientRect();
    const margin = 8;
    if (r.right > window.innerWidth - margin) setDx(window.innerWidth - margin - r.right);
    else if (r.left < margin) setDx(margin - r.left);
    else setDx(0);
  }, [pos]);

  const show = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const below = side === "bottom" ? r.bottom + 128 < window.innerHeight : r.top < 64;
      setPos({
        x: r.left + r.width / 2,
        y: below ? r.bottom + 6 : r.top - 6,
        side: below ? "bottom" : "top",
      });
    }, delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setPos(null);
  };

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
    };
  }, [pos]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const trigger =
    describes && isValidElement(children)
      ? cloneElement(children, { "aria-describedby": pos ? id : undefined })
      : children;

  return (
    <span
      ref={ref}
      className={className}
      onMouseEnter={() => show(350)}
      onMouseLeave={hide}
      onFocus={(e) => (e.target as HTMLElement).matches(":focus-visible") && show(0)}
      onBlur={hide}
    >
      {trigger}
      {pos
        ? createPortal(
            <span
              ref={tip}
              id={id}
              role="tooltip"
              className="pointer-events-none fixed z-50 flex w-max max-w-xs items-center gap-2 border border-rule-strong bg-surface px-2 py-1 text-xs text-ink"
              style={{
                left: pos.x + dx,
                top: pos.y,
                transform: `translate(-50%, ${pos.side === "top" ? "-100%" : "0"})`,
              }}
            >
              <span>{label}</span>
              {kbd ? <Kbd>{kbd}</Kbd> : null}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
