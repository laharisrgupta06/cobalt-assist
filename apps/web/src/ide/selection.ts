/** Selection helpers shared by the editor, inline AI editing and the assistant's selection chip. */
import type { Selection } from "../chat/reducer";
import { splitLines } from "./lineDiff";

/**
 * Whole-line selections (drag down the gutter, Shift+Down) end at column 1 of the next line, which is not
 * part of the selection. Trim them to the end of the last selected line. `lineLength` is 0-based-column
 * length of a 1-based line.
 */
export function trimSelection(s: Selection, lineLength: (line: number) => number): Selection {
  if (s.endColumn !== 1 || s.endLine <= s.startLine) return s;
  const endLine = s.endLine - 1;
  return { ...s, endLine, endColumn: lineLength(endLine) + 1 };
}

/**
 * The length of a line of `text`, as the editor and the server count it. A file saved on Windows ends its
 * lines with \r\n, and counting the \r would give a column that the server refuses.
 */
export function lineLengthIn(text: string): (line: number) => number {
  const lines = splitLines(text);
  return (line) => lines[line - 1]?.length ?? 0;
}
