/**
 * What the editor, graph and keyboard ask the IDE to do: explain a selection, run impact from lines or a
 * node, jump to a definition, focus the assistant. Every AI request goes through `ask`, which refuses
 * while there are unsaved edits (the server would refuse them too) and shows the assistant instead,
 * where the save prompt is.
 */
import { useState } from "react";
import type { GraphNode } from "../api/types";
import type { MessageContext } from "../chat/useChat";
import type { Selection } from "../chat/reducer";
import type { EditorAction } from "../components/Editor";
import type { ImpactSeed } from "../components/ImpactPanel";
import { lineLengthIn } from "./selection";

interface Deps {
  send: (text: string, ctx?: MessageContext) => void;
  unsaved: number;
  showAssistant: () => void;
  showGraphSidebar: () => void;
  value: (path: string) => string | undefined;
  range: Selection | null;
  showSymbol: (id: string) => void;
  open: (path: string, line?: number) => void;
}

export function useIdeActions(d: Deps) {
  const [chatFocus, setChatFocus] = useState(0);
  const [impactSeed, setImpactSeed] = useState<ImpactSeed | null>(null);

  const ask = (text: string, ctx?: MessageContext) => {
    d.showAssistant();
    if (!d.unsaved) d.send(text, ctx);
  };
  const focusChat = () => {
    d.showAssistant();
    setChatFocus(Date.now());
  };
  const runImpact = (label: string, request: ImpactSeed["request"]) => {
    d.showGraphSidebar();
    setImpactSeed({ label, request, nonce: Date.now() });
  };

  const onEditorAction = (a: EditorAction) => {
    if (a.kind === "explain") {
      const lineLength = lineLengthIn(d.value(a.file) ?? "");
      ask("/explain Explain the selected code.", {
        filePath: a.file,
        selection: d.range ?? {
          startLine: a.range.start,
          startColumn: 1,
          endLine: a.range.end,
          endColumn: lineLength(a.range.end) + 1,
        },
      });
    } else if (a.kind === "impact") {
      const lines = Array.from(
        { length: a.range.end - a.range.start + 1 },
        (_, i) => a.range.start + i,
      );
      runImpact(`${a.file.split("/").pop()}:${a.range.start}-${a.range.end}`, {
        file: a.file,
        lines,
      });
    } else if (a.kind === "symbol") d.showSymbol(a.id);
    else d.open(a.file, a.line);
  };
  const onGraphNode = (n: GraphNode) => {
    if (n.kind === "dataset") runImpact(n.label, { seeds: [n.id] });
    else if (n.origin) d.open(n.origin.file, n.origin.line);
  };

  return { ask, chatFocus, focusChat, impactSeed, runImpact, onEditorAction, onGraphNode };
}
