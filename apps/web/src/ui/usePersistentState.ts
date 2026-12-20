/**
 * useState backed by localStorage (JSON). Falls back to the initial value when nothing valid is stored.
 */
import { useCallback, useEffect, useState } from "react";

export function usePersistentState<T>(
  key: string,
  initial: T,
  valid: (v: unknown) => v is T,
): [T, (v: T | ((prev: T) => T)) => void] {
  const read = (k: string): T => {
    try {
      const raw = localStorage.getItem(k);
      const parsed: unknown = raw === null ? undefined : JSON.parse(raw);
      return valid(parsed) ? parsed : initial;
    } catch {
      return initial;
    }
  };
  // The value is stored with its key, so a key change reads the new key instead of writing the old
  // value under it.
  const [state, setState] = useState(() => ({ key, value: read(key) }));
  let current = state;
  if (state.key !== key) {
    current = { key, value: read(key) };
    setState(current);
  }
  useEffect(() => {
    localStorage.setItem(state.key, JSON.stringify(state.value));
  }, [state]);
  const set = useCallback(
    (v: T | ((prev: T) => T)) =>
      setState((s) => ({
        ...s,
        value: typeof v === "function" ? (v as (prev: T) => T)(s.value) : v,
      })),
    [],
  );
  return [current.value, set];
}

export const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
export const isString = (v: unknown): v is string => typeof v === "string";
