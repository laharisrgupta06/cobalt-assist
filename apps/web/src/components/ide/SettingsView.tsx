/**
 * Settings: appearance and the AI provider. The provider is shared with the user's explicit consent only;
 * this view shows where code goes and lets the user withdraw consent.
 */
import type { AiStatus } from "../../api/v1";
import type { DisplayPrefs, ThemePref } from "../../theme/prefs";
import { Button } from "../../ui/Button";
import { SidebarHeading } from "./FileTree";

interface Props {
  prefs: DisplayPrefs;
  onPrefs: (p: Partial<DisplayPrefs>) => void;
  ai: AiStatus | null;
  consented: boolean;
  onRevoke: () => void;
  cobc: string | null;
}

const THEMES: { id: ThemePref; label: string }[] = [
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "system", label: "System" },
];

export function SettingsView({ prefs, onPrefs, ai, consented, onRevoke, cobc }: Props) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <SidebarHeading>Settings</SidebarHeading>
      <section className="space-y-2 px-3 pb-4">
        <h3 className="text-xs font-semibold text-ink-2">Appearance</h3>
        <div role="radiogroup" aria-label="Theme" className="flex gap-1">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={prefs.theme === t.id}
              onClick={() => onPrefs({ theme: t.id })}
              className={`h-7 rounded-sm border px-3 text-sm ${
                prefs.theme === t.id
                  ? "border-accent bg-accent-tint text-ink"
                  : "border-rule text-ink-2 hover:bg-accent-tint"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={prefs.largeText}
            onChange={(e) => onPrefs({ largeText: e.target.checked })}
          />
          Large text (projector)
        </label>
      </section>
      <section className="space-y-1 px-3 pb-4 text-sm">
        <h3 className="text-xs font-semibold text-ink-2">AI provider</h3>
        {ai ? (
          <>
            <Row k="Provider" v={ai.provider} />
            <Row k="Sends code to" v={ai.destination} />
            <Row k="Models" v={ai.models.join(", ")} />
            <Row k="Configured" v={ai.configured ? "Yes" : "No API key"} />
            <Row k="Your consent" v={consented ? "Given" : "Not given"} />
            {consented ? (
              <Button size="sm" className="mt-2" onClick={onRevoke}>
                Withdraw consent
              </Button>
            ) : (
              <p className="pt-1 text-xs text-ink-3">You will be asked before any code is sent.</p>
            )}
          </>
        ) : (
          <p className="text-ink-3">AI status unavailable.</p>
        )}
      </section>
      <section className="space-y-1 px-3 pb-4 text-sm">
        <h3 className="text-xs font-semibold text-ink-2">Compiler</h3>
        <Row k="GnuCOBOL" v={cobc ?? "Unknown"} />
      </section>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <span className="w-28 shrink-0 text-ink-3">{k}</span>
      <span className="min-w-0 break-words text-ink">{v}</span>
    </div>
  );
}
