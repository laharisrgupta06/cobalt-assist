/**
 * True once `active` has stayed true for `ms`; false again as soon as it turns false. Keeps loaders from
 * flashing for work that finishes quickly.
 */
import { useEffect, useState } from "react";

export function useDelayed(active: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const t = window.setTimeout(() => setShown(true), ms);
    return () => window.clearTimeout(t);
  }, [active, ms]);
  return shown;
}
