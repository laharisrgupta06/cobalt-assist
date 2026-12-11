/** Shared core types. */

/** A physical source position: the program or copybook file and its 1-based line number. */
export interface Origin {
  file: string;
  line: number;
}

export type Severity = "error" | "warning" | "info";

export interface Diagnostic {
  severity: Severity;
  message: string;
  origin: Origin;
}
