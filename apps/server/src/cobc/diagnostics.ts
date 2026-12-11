/**
 * Parse GnuCOBOL diagnostics, e.g.
 *   src/TAXCALC.cbl: in paragraph '2100-TAX-ONE-SLAB':
 *   src/TAXCALC.cbl:45: error: 'WS-X' is not defined
 */
export interface CobcDiagnostic {
  severity: "error" | "warning" | "note";
  message: string;
  file?: string;
  line?: number;
  context?: string;
}

const LOCATED = /^(.+?):(\d+): (error|warning|note): (.*)$/;
const CONTEXT = /^(.+?): in (paragraph|section|program) '([^']+)':$/;
const GENERAL = /^cobc: (error|warning): (.*)$/;

export function parseDiagnostics(output: string): CobcDiagnostic[] {
  const out: CobcDiagnostic[] = [];
  let context: string | undefined;
  for (const line of output.split(/\r?\n/)) {
    const c = CONTEXT.exec(line);
    if (c) {
      context = `${c[2]} ${c[3]}`;
      continue;
    }
    const m = LOCATED.exec(line);
    if (m) {
      out.push({
        severity: m[3] as CobcDiagnostic["severity"],
        message: m[4] ?? "",
        file: m[1],
        line: Number(m[2]),
        ...(context ? { context } : {}),
      });
      continue;
    }
    const g = GENERAL.exec(line);
    if (g) out.push({ severity: g[1] as "error" | "warning", message: g[2] ?? "" });
  }
  return out;
}
