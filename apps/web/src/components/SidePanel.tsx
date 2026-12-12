/**
 * Right-hand panel: Explain, Impact and Data dictionary tabs. All three stay mounted so an answer or a
 * chart survives switching tabs.
 */
import type { SymbolInfo } from "../api/types";
import { tabPanelProps, Tabs } from "../ui/Tabs";
import { DataDictionary } from "./DataDictionary";
import { ExplainPanel } from "./ExplainPanel";
import { ImpactPanel } from "./ImpactPanel";

export type PanelTab = "explain" | "impact" | "symbol";

const TABS = [
  { id: "explain", label: "Explain" },
  { id: "impact", label: "Impact" },
  { id: "symbol", label: "Data dictionary" },
] as const;

export interface SymbolState {
  info: SymbolInfo | null;
  loading: boolean;
  error: string | null;
}

interface Props {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  explain: Parameters<typeof ExplainPanel>[0];
  impact: Parameters<typeof ImpactPanel>[0];
  symbol: Parameters<typeof DataDictionary>[0];
}

export function SidePanel({ tab, onTab, explain, impact, symbol }: Props) {
  return (
    <>
      <Tabs idBase="panel" label="Side panel" items={TABS} value={tab} onChange={onTab} />
      <div className="min-h-0 flex-1">
        <div {...tabPanelProps("panel", "explain", tab === "explain")} className="h-full">
          <ExplainPanel {...explain} />
        </div>
        <div {...tabPanelProps("panel", "impact", tab === "impact")} className="h-full">
          <ImpactPanel {...impact} />
        </div>
        <div {...tabPanelProps("panel", "symbol", tab === "symbol")} className="h-full">
          <DataDictionary {...symbol} />
        </div>
      </div>
    </>
  );
}
