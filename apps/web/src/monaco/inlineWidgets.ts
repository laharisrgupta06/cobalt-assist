/**
 * Monaco pieces for inline AI editing.
 * - `useLineWidget`: a DOM node anchored under a line (a content widget over a view zone that reserves
 *   its height), for React to portal into. Keys and clicks inside it do not reach the editor.
 * - `showPreview`: a proposal's changes drawn in place: removed lines struck through in red, added
 *   lines in green zones below them. Nothing is written to the model.
 */
import { useEffect, useState } from "react";
import type { MonacoEditorInstance as Ed } from "../components/Editor";
import type { Hunk } from "../ide/lineDiff";
import { monaco } from "./setup";

export function useLineWidget(editor: Ed | null, afterLine: number | null, id: string) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!editor || afterLine === null) return;
    const dom = document.createElement("div");
    dom.className = "cobalt-inline-widget";
    const stop = (e: Event) => e.stopPropagation();
    for (const ev of ["keydown", "keyup", "keypress", "mousedown", "pointerdown", "contextmenu"])
      dom.addEventListener(ev, stop);
    const zoneDom = document.createElement("div");
    const zone = { afterLineNumber: afterLine, heightInPx: 40, domNode: zoneDom };
    let zoneId = "";
    editor.changeViewZones((a) => {
      zoneId = a.addZone(zone);
    });
    const widget: monaco.editor.IContentWidget = {
      getId: () => id,
      getDomNode: () => dom,
      getPosition: () => ({
        position: { lineNumber: afterLine, column: 1 },
        preference: [monaco.editor.ContentWidgetPositionPreference.BELOW],
      }),
    };
    const width = () => {
      const l = editor.getLayoutInfo();
      dom.style.width = `${Math.max(280, Math.min(720, l.contentWidth - 24))}px`;
    };
    width();
    editor.addContentWidget(widget);
    const layout = editor.onDidLayoutChange(width);
    // Keep the reserved space equal to the widget's height as its content changes.
    const ro = new ResizeObserver(() => {
      const h = dom.offsetHeight + 6;
      if (h === zone.heightInPx) return;
      zone.heightInPx = h;
      editor.changeViewZones((a) => a.layoutZone(zoneId));
    });
    ro.observe(dom);
    setNode(dom);
    return () => {
      ro.disconnect();
      layout.dispose();
      editor.removeContentWidget(widget);
      editor.changeViewZones((a) => a.removeZone(zoneId));
      setNode(null);
    };
  }, [editor, afterLine, id]);
  return node;
}

/** Draws `hunks` (original → proposed) on the editor; returns a function that removes them. */
export function showPreview(editor: Ed, hunks: readonly Hunk[], proposed: readonly string[]) {
  const model = editor.getModel();
  if (!model) return () => undefined;
  const font = editor.getOption(monaco.editor.EditorOption.fontInfo);
  const lineHeight = editor.getOption(monaco.editor.EditorOption.lineHeight);
  const decorations = editor.createDecorationsCollection(
    hunks.flatMap((h) =>
      h.aEnd > h.aStart
        ? [
            {
              range: new monaco.Range(h.aStart + 1, 1, h.aEnd, 1),
              options: {
                isWholeLine: true,
                className: "deco-proposal-removed",
                linesDecorationsClassName: "deco-proposal-removed-bar",
                overviewRuler: {
                  color: "#c24b3f",
                  position: monaco.editor.OverviewRulerLane.Left,
                },
              },
            },
          ]
        : [],
    ),
  );
  const zones: string[] = [];
  editor.changeViewZones((a) => {
    for (const h of hunks) {
      if (h.bEnd <= h.bStart) continue;
      const lines = proposed.slice(h.bStart, h.bEnd);
      const dom = document.createElement("div");
      dom.className = "cobalt-zone-added";
      dom.style.fontFamily = font.fontFamily;
      dom.style.fontSize = `${font.fontSize}px`;
      dom.style.lineHeight = `${lineHeight}px`;
      // Plain text first; colorized once the tokenizer answers.
      dom.textContent = lines.join("\n");
      void monaco.editor
        .colorize(lines.join("\n"), model.getLanguageId(), {})
        .then((html) => {
          // colorize escapes the source text; the markup is Monaco's own token spans.
          dom.innerHTML = html;
        })
        .catch(() => undefined);
      zones.push(
        a.addZone({
          afterLineNumber: h.aEnd > h.aStart ? h.aEnd : h.aStart,
          heightInLines: lines.length,
          domNode: dom,
        }),
      );
    }
  });
  // Show the first change, and again once the proposal bar above the editor has resized it.
  const first = hunks[0];
  const reveal = () => {
    if (first) editor.revealLinesInCenterIfOutsideViewport(first.aStart + 1, first.aEnd + 1);
  };
  reveal();
  const relayout = editor.onDidLayoutChange(() => {
    relayout.dispose();
    reveal();
  });
  const stop = setTimeout(() => relayout.dispose(), 1000);
  return () => {
    clearTimeout(stop);
    relayout.dispose();
    decorations.clear();
    editor.changeViewZones((a) => zones.forEach((z) => a.removeZone(z)));
  };
}
