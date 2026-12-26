/**
 * The file a question is about when the developer names a program or copybook without attaching it ("how
 * does TAXCALC work?"). The server looks closely only at an attached file or a full file name, so without
 * this it can answer from another program. Applies to questions only: an attached file also limits what an
 * edit may change, so change requests are sent exactly as written.
 */
import type { RepoInfo } from "../api/types";
import type { MessageContext } from "../chat/useChat";

const QUESTION =
  /^(how|what|what's|why|where|which|when|who|does|do|is|are|can|could|explain|describe|summari[sz]e|tell|show|walk|give)\b|\?\s*$/i;
/** Words the server reads as a request for new code, even inside a question. */
const CHANGE = /\b(refactor|restructure|repair|fix|revise|rework|generate|create|write)\b/i;

export function namedFile(
  text: string,
  ctx: Pick<MessageContext, "action" | "filePath" | "selection">,
  repo: Pick<RepoInfo, "programs" | "copybooks"> | null,
): string | undefined {
  if (!repo || ctx.action || ctx.selection) return undefined;
  const explain = /^\/explain\b/i.test(text);
  if (!explain && (text.startsWith("/") || !QUESTION.test(text) || CHANGE.test(text)))
    return undefined;

  const programs = new Map(repo.programs.map((p) => [p.id.toUpperCase(), p.file]));
  const books = new Map(repo.copybooks.map((c) => [c.name.toUpperCase(), c.file]));
  const found: string[] = [];
  for (const word of text.match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) ?? []) {
    const name = word.toUpperCase();
    // Names such as ACCOUNT are also ordinary words: in small letters they count only for a program, and
    // only when nothing else is attached.
    const file =
      word === name
        ? (programs.get(name) ?? books.get(name))
        : ctx.filePath
          ? undefined
          : programs.get(name);
    if (file) found.push(file);
  }
  if (ctx.filePath && found.includes(ctx.filePath)) return undefined;
  return found[0];
}
