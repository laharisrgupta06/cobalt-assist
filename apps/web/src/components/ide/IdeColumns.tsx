/**
 * The IDE's resizable columns: activity bar, sidebar, editor with the bottom panel, and the AI assistant.
 * On narrow screens the sidebar and the assistant become overlays that trap focus and close on Escape.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ASSISTANT_BOUNDS,
  BOTTOM_BOUNDS,
  SIDEBAR_BOUNDS,
  fitPanels,
  type useIdeLayout,
} from "../../ide/useIdeLayout";
import { Splitter } from "../../ui/Splitter";
import { useOverlayFocus } from "../../ui/useOverlayFocus";

/** The activity bar (w-12). */
const ACTIVITY_W = 48;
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
  // The space beside the activity bar, so dragged panels never squeeze the editor away.
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: window.innerWidth - ACTIVITY_W, h: window.innerHeight });
  useLayoutEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([e]) => {
      if (e) setRoom({ w: e.contentRect.width - ACTIVITY_W, h: e.contentRect.height });
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const fit = fitPanels(
    room,
    { sidebar: L.sidebarW, assistant: L.assistantW, bottom: L.bottomH },
    { sidebar: L.sidebarOpen, assistant: L.assistantOpen },
  );
  return (
    <div ref={box} className="relative flex min-h-0 flex-1">
      {p.activityBar}
      {L.sidebarOpen ? (
        <aside
          ref={sidebarRef}
          aria-label="Sidebar"
          className={
            L.narrow ? `${OVERLAY} left-12 w-[min(320px,80vw)] border-r` : "flex shrink-0 flex-col"
          }
          style={L.narrow ? undefined : { width: fit.sidebar }}
        >
          {p.sidebar}
        </aside>
      ) : null}
      {L.sidebarOpen && !L.narrow ? (
        <Splitter
          label="Resize sidebar"
          edge="right"
          size={fit.sidebar}
          bounds={{ ...SIDEBAR_BOUNDS, max: fit.max.sidebar }}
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
              size={fit.bottom}
              bounds={{ ...BOTTOM_BOUNDS, max: fit.max.bottom }}
              onSize={L.setBottomH}
            />
            <div style={{ height: fit.bottom }} className="shrink-0 border-t border-rule">
              {p.panel}
            </div>
          </>
        ) : null}
      </main>
      {L.assistantOpen && !L.narrow ? (
        <Splitter
          label="Resize AI assistant"
          edge="left"
          size={fit.assistant}
          bounds={{ ...ASSISTANT_BOUNDS, max: fit.max.assistant }}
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
        style={L.narrow ? undefined : { width: fit.assistant }}
      >
        {p.assistant}
      </aside>
    </div>
  );
}
