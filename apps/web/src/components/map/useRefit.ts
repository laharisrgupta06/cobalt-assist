/** Fits a React Flow graph again when its box changes size (panels dragged, opened or closed). */
import { useEffect, type RefObject } from "react";

export function useRefit(
  box: RefObject<HTMLElement | null>,
  ready: boolean,
  refit: RefObject<() => void>,
) {
  useEffect(() => {
    if (!box.current || !ready) return;
    let timer: number | undefined;
    const observer = new ResizeObserver(([entry]) => {
      window.clearTimeout(timer);
      if (entry?.contentRect.width && entry.contentRect.height)
        timer = window.setTimeout(() => refit.current?.(), 90);
    });
    observer.observe(box.current);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [box, ready, refit]);
}
