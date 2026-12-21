/**
 * The IDE's resizable columns: activity bar, sidebar, editor with the bottom panel, and the AI assistant.
 * On narrow screens the sidebar and the assistant become overlays that trap focus and close on Escape.
 */
import { useRef, type ReactNode } from "react";
import {
  ASSISTANT_BOUNDS,
  BOTTOM_BOUNDS,
  SIDEBAR_BOUNDS,
  type useIdeLayout,
} from "../../ide/useIdeLayout";
import { Splitter } from "../../ui/Splitter";
import { useOverlayFocus } from "../../ui/useOverlayFocus";

const OVERLAY = "absolute inset-y-0 z-30 flex flex-col border-rule shadow-xl";

interface Props {
  layout: ReturnType<typeof useIdeLayout>;
  activityBar: ReactNode;
  sidebar: ReactNode;
  editor: ReactNode;
  panel: ReactNode;
  assistant: ReactNode;
}

export function IdeColumns({ layout: L, ...p }: Props) {
  const sidebarRef = useRef<HTMLElement>(null);
  const assistantRef = useRef<HTMLElement>(null);
  useOverlayFocus(sidebarRef, L.narrow && L.sidebarOpen, () => L.setSidebar(false));
  useOverlayFocus(assistantRef, L.narrow && L.assistantOpen, () => L.setAssistant(false));
  return (
    <div className="relative flex min-h-0 flex-1">
      {p.activityBar}
      {L.sidebarOpen ? (
        <aside
          ref={sidebarRef}
          aria-label="Sidebar"
          className={
            L.narrow ? `${OVERLAY} left-12 w-[min(320px,80vw)] border-r` : "flex shrink-0 flex-col"
          }
          style={L.narrow ? undefined : { width: L.sidebarW }}
        >
          {p.sidebar}
        </aside>
      ) : null}
      {L.sidebarOpen && !L.narrow ? (
        <Splitter
          label="Resize sidebar"
          edge="right"
          size={L.sidebarW}
          bounds={SIDEBAR_BOUNDS}
          onSize={L.setSidebarW}
        />
      ) : null}
      <main className="flex min-w-0 flex-1 flex-col border-l border-rule">
        {p.editor}
        {L.bottomOpen ? (
          <>
            <Splitter
              label="Resize panel"
              edge="top"
              size={L.bottomH}
              bounds={BOTTOM_BOUNDS}
              onSize={L.setBottomH}
            />
            <div style={{ height: L.bottomH }} className="shrink-0 border-t border-rule">
              {p.panel}
            </div>
          </>
        ) : null}
      </main>
      {L.assistantOpen && !L.narrow ? (
        <Splitter
          label="Resize AI assistant"
          edge="left"
          size={L.assistantW}
          bounds={ASSISTANT_BOUNDS}
          onSize={L.setAssistantW}
        />
      ) : null}
      <aside
        ref={assistantRef}
        hidden={!L.assistantOpen}
        aria-label="AI assistant panel"
        className={
          L.narrow
            ? `${OVERLAY} right-0 w-[min(420px,100%)] border-l`
            : "flex shrink-0 flex-col border-l border-rule"
        }
        style={L.narrow ? undefined : { width: L.assistantW }}
      >
        {p.assistant}
      </aside>
    </div>
  );
}
