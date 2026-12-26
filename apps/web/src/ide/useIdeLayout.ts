/**
 * IDE layout: active activity view, sidebar / assistant / bottom panel sizes and visibility. Sizes and
 * visibility persist; below 1280px the sidebar and assistant become overlays that start closed.
 */
import { useCallback, useState } from "react";
import { useMediaQuery } from "../ui/useMediaQuery";
import { isBoolean, isNumber, usePersistentState } from "../ui/usePersistentState";

export type Activity =
  "explorer" | "search" | "graph" | "dictionary" | "tests" | "history" | "settings";

export type BottomTab = "problems" | "compiler" | "run" | "tests" | "compare" | "validation";

const ACTIVITIES = new Set<string>([
  "explorer",
  "search",
  "graph",
  "dictionary",
  "tests",
  "history",
  "settings",
]);
const BOTTOM = new Set<string>(["problems", "compiler", "run", "tests", "compare", "validation"]);
const isActivity = (v: unknown): v is Activity => typeof v === "string" && ACTIVITIES.has(v);
const isBottom = (v: unknown): v is BottomTab => typeof v === "string" && BOTTOM.has(v);

export const SIDEBAR_BOUNDS = { min: 200, max: 480 };
export const ASSISTANT_BOUNDS = { min: 320, max: 720 };
export const BOTTOM_BOUNDS = { min: 120, max: 520 };

/** What the editor keeps however wide or tall the panels are dragged. */
const EDITOR_MIN = { w: 380, h: 200 };

/**
 * Panel sizes that fit the window: the assistant gives way first, then the sidebar, then the bottom panel,
 * each down to its minimum. The stored sizes are untouched, so a larger window brings them back. `max` is
 * how far each separator can go right now.
 */
export function fitPanels(
  room: { w: number; h: number },
  want: { sidebar: number; assistant: number; bottom: number },
  open: { sidebar: boolean; assistant: boolean },
) {
  const w = room.w - EDITOR_MIN.w;
  const least = open.sidebar ? SIDEBAR_BOUNDS.min : 0;
  const assistant = Math.max(ASSISTANT_BOUNDS.min, Math.min(want.assistant, w - least));
  const beside = open.assistant ? assistant : 0;
  const sidebar = Math.max(SIDEBAR_BOUNDS.min, Math.min(want.sidebar, w - beside));
  const upTo = (b: { min: number; max: number }, n: number) => Math.max(b.min, Math.min(b.max, n));
  const bottomMax = upTo(BOTTOM_BOUNDS, room.h - EDITOR_MIN.h);
  return {
    sidebar,
    assistant,
    bottom: Math.min(want.bottom, bottomMax),
    max: {
      sidebar: upTo(SIDEBAR_BOUNDS, w - beside),
      assistant: upTo(ASSISTANT_BOUNDS, w - (open.sidebar ? sidebar : 0)),
      bottom: bottomMax,
    },
  };
}

export function useIdeLayout() {
  const narrow = useMediaQuery("(max-width: 1279.98px)");
  const [activity, setActivity] = usePersistentState<Activity>(
    "ide.activity",
    "explorer",
    isActivity,
  );
  const [sidebarW, setSidebarW] = usePersistentState("ide.sidebarW", 264, isNumber);
  const [assistantW, setAssistantW] = usePersistentState("ide.assistantW", 400, isNumber);
  const [bottomH, setBottomH] = usePersistentState("ide.bottomH", 220, isNumber);
  const [wideSidebar, setWideSidebar] = usePersistentState("ide.sidebarOpen", true, isBoolean);
  const [wideAssistant, setWideAssistant] = usePersistentState(
    "ide.assistantOpen",
    true,
    isBoolean,
  );
  const [bottomOpen, setBottomOpen] = usePersistentState("ide.bottomOpen", false, isBoolean);
  const [bottomTab, setBottomTab] = usePersistentState<BottomTab>(
    "ide.bottomTab",
    "problems",
    isBottom,
  );
  const [narrowSidebar, setNarrowSidebar] = useState(false);
  const [narrowAssistant, setNarrowAssistant] = useState(false);

  const sidebarOpen = narrow ? narrowSidebar : wideSidebar;
  const setSidebar = useCallback(
    (open: boolean) => (narrow ? setNarrowSidebar(open) : setWideSidebar(open)),
    [narrow, setWideSidebar],
  );
  const setAssistant = useCallback(
    (open: boolean) => (narrow ? setNarrowAssistant(open) : setWideAssistant(open)),
    [narrow, setWideAssistant],
  );

  return {
    narrow,
    activity,
    /** Clicking the active activity again collapses the sidebar, as in VS Code. */
    selectActivity: (a: Activity) => {
      if (a === activity && sidebarOpen) setSidebar(false);
      else {
        setActivity(a);
        setSidebar(true);
      }
    },
    showActivity: (a: Activity) => {
      setActivity(a);
      setSidebar(true);
    },
    sidebarW,
    setSidebarW,
    assistantW,
    setAssistantW,
    bottomH,
    setBottomH,
    sidebarOpen,
    setSidebar,
    assistantOpen: narrow ? narrowAssistant : wideAssistant,
    setAssistant,
    bottomOpen,
    setBottomOpen,
    bottomTab,
    showBottom: (t: BottomTab) => {
      setBottomTab(t);
      setBottomOpen(true);
    },
    setBottomTab,
  };
}
