/** What a typed command still needs. Found here, so that no request is spent on an incomplete one. */
import type { Action, MessageRequest } from "./contracts.js";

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
