/**
 * Server readiness (GET /api/ai/v1/readiness: local checks, no inference): whether the server's working
 * copy still matches the indexed original, cobc availability and model status. Also the explicit reset of
 * the server's working copy, which never touches the browser's unsynced local edits.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { v1, type Readiness } from "../api/v1";
import { recheckDelay } from "./execution";

/** Returning to the window asks again, but not more often than this: each check starts a container. */
const FOCUS_MS = 10000;

export function useReadiness() {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);
  const attempt = useRef(0);
  const refresh = useCallback(async () => {
    asked.current = Date.now();
    try {
      setReadiness(await v1.readiness());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // One slow or busy moment must not leave the page saying that nothing can run.
  useEffect(() => {
    const delay = recheckDelay(readiness, attempt.current);
    if (delay === null) {
      if (readiness?.aiGeneratedExecution || readiness?.programRun) attempt.current = 0;
      return;
    }
    const timer = setTimeout(() => {
      attempt.current += 1;
      void refresh();
    }, delay);
    return () => clearTimeout(timer);
  }, [readiness, refresh]);
  // Someone who started Docker in another window sees it here on return.
  const limited = !!readiness && !readiness.aiGeneratedExecution && !readiness.programRun;
  useEffect(() => {
    if (!limited) return;
    const onFocus = () => {
      if (Date.now() - asked.current < FOCUS_MS) return;
      attempt.current = 0;
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [limited, refresh]);

  const reset = useCallback(async () => {
    await api.resetWorkspace();
    await refresh();
  }, [refresh]);

  return {
    readiness,
    error,
    refresh,
    reset,
    /** The server's working copy differs from the indexed original (AI v1 answers 409 until reset). */
    serverChanged: readiness ? !readiness.workspace : false,
  };
}
