/**
 * Bundle Monaco locally (no CDN) and register the COBOL language and theme once.
 */
import { loader } from "@monaco-editor/react";
// editor.main registers every editor contribution (hover, context menu, find…); the API object is shared.
import "monaco-editor/editor/editor.main";
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { registerCobol } from "./cobol-language";

declare global {
  interface Window {
    MonacoEnvironment?: { getWorker: (id: string, label: string) => Worker };
  }
}

window.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });
// Only the plain editor worker is bundled. The JSON services need their own and would throw on cobalt.json,
// so JSON files get colours only.
monaco.json.jsonDefaults.setModeConfiguration({ tokens: true });
registerCobol(monaco);

export { monaco };
export type Monaco = typeof monaco;

// Monaco measures glyph widths at mount; re-measure once the self-hosted fonts have loaded.
void document.fonts.ready.then(() => monaco.editor.remeasureFonts());
