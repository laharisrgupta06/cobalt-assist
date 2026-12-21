/**
 * Server readiness (GET /api/ai/v1/readiness: local checks, no inference): whether the server's working
 * copy still matches the indexed original, cobc availability and model status. Also the explicit reset of
 * the server's working copy, which never touches the browser's unsynced local edits.
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { v1, type Readiness } from "../api/v1";

export function useReadiness() {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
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
