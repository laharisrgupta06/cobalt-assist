/** Selection helpers shared by the editor, inline AI editing and the assistant's selection chip. */
import type { Selection } from "../chat/reducer";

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
