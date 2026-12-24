/**
 * Left sidebar: the view for the active activity. Graph and dictionary reuse the analyser panels; test
 * suites wait for the test backend and say so rather than showing placeholders as data.
 */
import { Search } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import type { Activity } from "../../ide/useIdeLayout";
import { Button } from "../../ui/Button";
import { DataDictionary } from "../DataDictionary";
import { ImpactPanel } from "../ImpactPanel";
import { SidebarHeading } from "./FileTree";

interface Props {
  activity: Activity;
  explorer: ReactNode;
  search: ReactNode;
  changes: ReactNode;
  settings: ReactNode;
  /** What the server can run, and the reviewed sample change. */
  tests: ReactNode;
  impact: Parameters<typeof ImpactPanel>[0];
  dictionary: Parameters<typeof DataDictionary>[0];
  onOpenGraph: () => void;
}

export function Sidebar(p: Props) {
  // Views stay mounted so search text, impact results and the pinned dictionary entry survive switching.
  const view = (id: Activity, node: ReactNode) => (
    <div hidden={p.activity !== id} className="flex min-h-0 flex-1 flex-col">
      {node}
    </div>
  );
  return (
    <div className="flex h-full min-h-0 flex-col bg-sunken">
      {view("explorer", p.explorer)}
      {view("search", p.search)}
      {view(
        "graph",
        <>
          <SidebarHeading
            actions={
              <Button size="sm" variant="ghost" onClick={p.onOpenGraph}>
                Open graph
              </Button>
            }
          >
            Impact
          </SidebarHeading>
          <div className="min-h-0 flex-1 overflow-auto">
            <ImpactPanel {...p.impact} />
          </div>
        </>,
      )}
      {view("dictionary", <DictionaryView {...p.dictionary} />)}
      {view(
        "tests",
        <>
          <SidebarHeading>Execution and tests</SidebarHeading>
          <div className="min-h-0 flex-1 overflow-auto">
            {p.tests}
            <p className="border-t border-rule px-3 py-3 text-xs text-ink-3">
              Generated test suites will be listed here once the test generation service is
              connected.
            </p>
          </div>
        </>,
      )}
      {view("history", p.changes)}
      {view("settings", p.settings)}
    </div>
  );
}

function DictionaryView(d: Parameters<typeof DataDictionary>[0]) {
  const [name, setName] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) d.onLookup(name.trim().toUpperCase());
  };
  return (
    <>
      <SidebarHeading>Data dictionary</SidebarHeading>
      <form onSubmit={submit} className="px-3 pb-2">
        <div className="flex h-8 items-center gap-2 rounded-sm border border-rule-strong bg-surface px-2 focus-within:border-accent">
          <Search size={14} strokeWidth={1.75} aria-hidden className="text-ink-3" />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Look up a data item"
            placeholder="Data item name"
            className="min-w-0 flex-1 bg-transparent font-mono text-sm uppercase outline-none placeholder:font-sans placeholder:normal-case"
          />
        </div>
      </form>
      <div className="min-h-0 flex-1 overflow-auto">
        <DataDictionary {...d} />
      </div>
    </>
  );
}
