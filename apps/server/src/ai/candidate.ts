/**
 * Mistakes in a proposed change that the analyser can prove before anything runs. The compiler accepts the
 * first one without a warning, and the program then stops with an invalid memory address.
 */
import { analyzeRepo, type Manifest, type RepoAnalysis } from "@cobalt/core";

type Files = Record<string, string>;

/** Code only, in upper case: no comment lines, no text in quotes. */
const codeOf = (text: string) =>
  text
    .split(/\r?\n/)
    .filter((l) => !/^.{6}[*/]/.test(l))
    .join("\n")
    .replace(/"[^"\n]*"|'[^'\n]*'/g, " ")
    .toUpperCase();

const uses = (code: string, name: string) =>
  new RegExp(`(^|[^A-Z0-9-])${name.replace(/[^A-Z0-9-]/g, "")}(?![A-Z0-9-])`).test(code);

/**
 * Why the change cannot work, or undefined. `previous` holds the texts of the proposal being revised or
 * repaired, to notice a declaration that the new answer left out while still using it.
 */
export function candidateProblem(
  before: RepoAnalysis,
  manifest: Manifest,
  changes: Files,
  previous?: Files,
): string | undefined {
  const files = { ...before.files, ...changes };
  const after = analyzeRepo(files, manifest);
  const earlier = previous && analyzeRepo({ ...before.files, ...previous }, manifest);
  for (const { model: m } of after.programs) {
    const code = codeOf(files[m.file] ?? "");
    const known = new Set(
      before.programs.find((p) => p.model.file === m.file)?.model.data.items.map((i) => i.id),
    );
    const passed = new Set(m.procedureUsing.map((n) => n.toUpperCase()));
    const unstored = m.data.items.find(
      (i) =>
        i.section === "linkage" &&
        i.value &&
        !known.has(i.id) &&
        !passed.has(i.path[0]!) &&
        !new RegExp(`ADDRESS\\s+OF\\s+${i.path[0]}(?![A-Z0-9-])`).test(code),
    );
    if (unstored)
      return `${unstored.name} has a VALUE but is in the LINKAGE SECTION of ${m.file}, where it gets no storage. Put it, or the COPY that brings it in, in the WORKING-STORAGE SECTION, and add that section before LINKAGE SECTION if there is none`;

    const names = new Set(m.data.items.map((i) => i.name));
    const lost = earlier?.programs
      .find((p) => p.model.file === m.file)
      ?.model.data.items.find(
        (i) => i.name !== "FILLER" && !names.has(i.name) && uses(code, i.name),
      );
    if (lost)
      return `${m.file} still uses ${lost.name}, but the earlier edit that declared it in ${lost.origin.file} is missing. Return every edit that is still needed, including new files and COPY lines`;
  }
}
