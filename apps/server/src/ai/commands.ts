/** What a typed command still needs. Found here, so that no request is spent on an incomplete one. */
import { basename, extname } from "node:path";
import type { Action, MessageRequest } from "./contracts.js";
import { book } from "../workspace/import.js";
import { newSourceProblem, sourceFolders } from "../workspace/source-paths.js";
import type { Services } from "../services.js";

/** Commands that mean nothing without a description, and what to type. */
const DESCRIBE: Partial<Record<Action, string>> = {
  edit: "Say what to change, such as /edit Round the interest up.",
  generate: "Describe the new code, such as /generate A copybook with the fee limits.",
  assertions: "Describe the rule, such as /policy Savings accounts must keep at least 1000.00.",
};
/** Commands that work on a file, so an open one is enough. */
const FROM_FILE: Action[] = ["explain", "impact", "test", "refactor"];

/** The text after the command, without the files it names. */
const described = (instruction: string) =>
  instruction
    .replace(/^\/\S+/, "")
    .replace(/(^|\s)@\S+/g, " ")
    .trim();

/** What to add to a command that says too little, or undefined if it can go on. */
export function missing(m: MessageRequest, action: Action): string | undefined {
  if (!m.instruction.startsWith("/") || described(m.instruction)) return;
  if (DESCRIBE[action]) return DESCRIBE[action];
  if (!FROM_FILE.includes(action) || m.filePath || m.scope?.length) return;
  const command = m.instruction.split(/\s/, 1)[0]!.toLowerCase();
  return `Open a file first, or name one in your message, such as ${command} @src/NAME.cbl.`;
}

export interface NewFile {
  /** A free path in a folder where the project keeps such files. */
  suggested: string;
  /** Sent again with the chosen name as `newFiles`. */
  request: Pick<MessageRequest, "instruction" | "filePath" | "selection">;
}

/** Words that say nothing about what the new code is for. */
const FILLER = new Set(
  (
    "A AN THE AND OR OF FOR TO IN ON WITH WITHOUT THAT THIS WHICH FROM INTO AS IS ARE BE BY IT ITS ALL EACH " +
    "ANY SOME USING USE PLEASE GENERATE CREATE WRITE MAKE ADD BUILD NEW FILE CODE COBOL PROGRAM SUBPROGRAM " +
    "COPYBOOK COPY BOOK RECORD LAYOUT MODULE ROUTINE NAMED CALLED SMALL SIMPLE STANDALONE ME WE OUR MY " +
    "PRINT PRINTS SHOW SHOWS USES READ READS WRITES LIST LISTS HOLD HOLDS HAS HAVE CONTAINS CALCULATE " +
    "CALCULATES COMPUTE COMPUTES CHECK CHECKS VALIDATE VALIDATES CALL CALLS ONE TWO WHEN IF"
  ).split(" "),
);
const IS_BOOK = /\b(copy ?books?|cpy|records?|layouts?|constants?|tables?)\b/i;
const IS_PROGRAM = /\b(sub)?(programs?|modules?|routines?)\b/i;

/** Whether /generate must ask for a file name. A message that names an existing file means that file. */
export const asksForName = (m: MessageRequest) =>
  !m.newFiles?.length &&
  !m.scope?.length &&
  !m.targets &&
  (/^\/generate\b/i.test(m.instruction) || !m.filePath);

/** A free path for the new file, from what was asked for. */
export function suggestName(instruction: string, s: Pick<Services, "repo">): string {
  const { workspace: ws, analysis } = s.repo;
  const existing = Object.keys(analysis.files);
  // A path that could not be used as typed still gives the name.
  const typed = /(?:^|\s)@([\w./-]+)/.exec(instruction)?.[1] ?? "";
  const text = instruction.replace(/^\/\S+/, "").replace(/(^|\s)@\S+/g, " ");
  const copybook = typed ? book.test(typed) : IS_BOOK.test(text) && !IS_PROGRAM.test(text);
  const named = /\b(?:named|called)\s+["']?([A-Za-z][\w-]*)/i.exec(text)?.[1];
  const word = (text.toUpperCase().match(/[A-Z][A-Z0-9]+/g) ?? []).find((w) => !FILLER.has(w));
  const given = basename(typed, extname(typed)) || named;
  // Mainframe files have at most eight letters. A name that was asked for is kept whole.
  const longest = given ? 30 : 8;
  const stem = (given || word || "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, longest)
    .replace(/^-+|-+$/g, "");
  const folders = sourceFolders(ws.manifest)[copybook ? "copybook" : "program"];
  const folder = folders[0] ?? ".";
  // Follow the project: some keep their programs in .cob files.
  const usual = existing.find((f) => /\.(cbl|cob)$/i.test(f));
  const end = copybook ? ".cpy" : usual ? extname(usual) : ".cbl";
  const at = (name: string) => (folder === "." ? "" : folder + "/") + name + end;
  const base = stem || (copybook ? "NEWBOOK" : "NEWPROG");
  for (let i = 1; i < 100; i++) {
    const path = at(i === 1 ? base : base.slice(0, longest - String(i).length) + i);
    if (!newSourceProblem(path, ws.manifest, existing, [ws.baseline, ws.working])) return path;
  }
  return at(base);
}
