/**
 * Workbench pane layout: sizes and open state persist for wide screens; below 1280px (the wide token) the side panes become
 * overlays that start closed.
 */
import { useCallback, useState } from "react";
import { useMediaQuery } from "./ui/useMediaQuery";
import { isBoolean, isNumber, usePersistentState } from "./ui/usePersistentState";

export const EXPLORER_BOUNDS = { min: 200, max: 420 };
export const PANEL_BOUNDS = { min: 360, max: 760 };
export const MAP_BOUNDS = { min: 200, max: 600 };

export function useLayout() {
  const narrow = useMediaQuery("(max-width: 1279.98px)");
  const [explorerW, setExplorerW] = usePersistentState("cobalt.explorerWidth", 248, isNumber);
  const [panelW, setPanelW] = usePersistentState("cobalt.panelWidth", 452, isNumber);
  const [mapH, setMapH] = usePersistentState("cobalt.mapHeight", 300, isNumber);
  const [mapOpen, setMapOpen] = usePersistentState("cobalt.mapOpen", true, isBoolean);
  const [wideExplorer, setWideExplorer] = usePersistentState(
    "cobalt.explorerOpen",
    true,
    isBoolean,
  );
  const [widePanel, setWidePanel] = usePersistentState("cobalt.panelOpen", true, isBoolean);
  const [narrowExplorer, setNarrowExplorer] = useState(false);
  const [narrowPanel, setNarrowPanel] = useState(false);
  const dismissExplorer = useCallback(() => setNarrowExplorer(false), []);
  const dismissPanel = useCallback(() => setNarrowPanel(false), []);

  return {
    narrow,
    explorerW,
    setExplorerW,
    panelW,
    setPanelW,
    mapH,
    setMapH,
    mapOpen,
    toggleMap: () => setMapOpen((o) => !o),
    explorerOpen: narrow ? narrowExplorer : wideExplorer,
    panelOpen: narrow ? narrowPanel : widePanel,
    toggleExplorer: () => (narrow ? setNarrowExplorer((o) => !o) : setWideExplorer((o) => !o)),
    togglePanel: () => (narrow ? setNarrowPanel((o) => !o) : setWidePanel((o) => !o)),
    openPanel: () => (narrow ? setNarrowPanel(true) : setWidePanel(true)),
    /** Overlays close themselves after use; docked panes stay as they are. */
    dismissExplorer,
    dismissPanel,
  };
}
