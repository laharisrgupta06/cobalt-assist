import type { IntentSpec } from "@cobalt/core";
import { Button } from "../ui/Button";

export function IntentCard({
  intent,
  onChange,
}: {
  intent: IntentSpec;
  onChange: (i: IntentSpec) => void;
}) {
  const { scope, expectChange } = intent;
  const field = "min-w-0 border border-rule bg-paper px-2 py-1 font-mono text-xs";
  return (
    <section className="space-y-2 border border-rule bg-surface p-3">
      <h2 className="label-caps">Declared intent</h2>
      <textarea
        className="w-full border border-rule bg-paper p-2"
        aria-label="Intent description"
        value={intent.description}
        onChange={(e) => onChange({ ...intent, description: e.target.value })}
      />
      <p>Scope · all conditions must match</p>
      {scope.map((p, i) => {
        const update = (patch: Partial<typeof p>) =>
          onChange({ ...intent, scope: scope.map((x, j) => (i === j ? { ...x, ...patch } : x)) });
        return (
          <div key={i} className="flex flex-wrap gap-1">
            <input
              aria-label="Scope dataset"
              className={field + " w-28 grow"}
              value={p.dataset}
              onChange={(e) => update({ dataset: e.target.value })}
            />
            <input
              aria-label="Scope field"
              className={field + " w-36 grow"}
              value={p.field}
              onChange={(e) => update({ field: e.target.value })}
            />
            <select
              aria-label="Operator"
              className={field}
              value={p.op}
              onChange={(e) => update({ op: e.target.value as typeof p.op })}
            >
              {[">", ">=", "<", "<=", "=", "!="].map((op) => (
                <option key={op}>{op}</option>
              ))}
            </select>
            <input
              aria-label="Threshold"
              className={field + " w-24"}
              value={p.value}
              onChange={(e) => update({ value: e.target.value })}
            />
            <Button
              size="sm"
              aria-label="Remove condition"
              onClick={() => onChange({ ...intent, scope: scope.filter((_, j) => i !== j) })}
            >
              ×
            </Button>
          </div>
        );
      })}
      <Button
        size="sm"
        onClick={() =>
          onChange({ ...intent, scope: [...scope, { dataset: "", field: "", op: ">", value: "" }] })
        }
      >
        + Condition
      </Button>
      <p>Expected changes · everything else stays unchanged</p>
      {expectChange.map((x, i) => {
        const update = (patch: Partial<typeof x>) =>
          onChange({
            ...intent,
            expectChange: expectChange.map((y, j) => (i === j ? { ...y, ...patch } : y)),
          });
        return (
          <div key={i} className="flex items-start gap-1">
            <input
              aria-label="Output dataset"
              className={field + " w-28"}
              value={x.dataset}
              onChange={(e) => update({ dataset: e.target.value })}
            />
            <textarea
              aria-label="Expected fields, comma separated"
              className={field + " flex-1"}
              value={x.fields.join(",")}
              onChange={(e) => update({ fields: e.target.value.split(",") })}
            />
            <Button
              size="sm"
              aria-label="Remove dataset"
              onClick={() =>
                onChange({ ...intent, expectChange: expectChange.filter((_, j) => i !== j) })
              }
            >
              ×
            </Button>
          </div>
        );
      })}
      <Button
        size="sm"
        onClick={() =>
          onChange({ ...intent, expectChange: [...expectChange, { dataset: "", fields: [] }] })
        }
      >
        + Dataset
      </Button>
    </section>
  );
}
