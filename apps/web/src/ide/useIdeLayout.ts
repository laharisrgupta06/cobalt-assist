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
