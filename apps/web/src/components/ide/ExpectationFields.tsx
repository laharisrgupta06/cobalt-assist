/**
 * What a person expects their edits to change: nothing, or chosen outputs for every record or for the
 * records that meet one condition. Names and types come from the server's output catalogue.
 */
import { OPS, type Catalogue, type Expectation } from "../../ide/ownEdits";

interface Props {
  value: Expectation;
  catalogue: Catalogue;
  onChange: (x: Expectation) => void;
}

const control =
  "min-w-0 rounded border border-rule-strong bg-surface px-1.5 py-1 text-xs text-ink hover:border-ink-2 focus-visible:border-accent";

export function ExpectationFields({ value: x, catalogue, onChange }: Props) {
  const records = catalogue.filter((d) => !d.report && d.fields.length);
  const first = records[0];
  const toggle = (id: string, on: boolean) =>
    onChange({ ...x, outputs: on ? [...x.outputs, id] : x.outputs.filter((o) => o !== id) });
  const box = (id: string, label: string, title?: string) => (
    <label key={id} className="flex items-center gap-1.5 font-mono text-xs text-ink" title={title}>
      <input
        type="checkbox"
        checked={x.outputs.includes(id)}
        onChange={(e) => toggle(id, e.target.checked)}
      />
      <span className="truncate">{label}</span>
    </label>
  );
  return (
    <fieldset className="space-y-1.5 text-xs">
      <legend className="mb-1 font-semibold text-ink-2">What should these edits change?</legend>
      <label className="flex items-center gap-2 text-ink">
        <input
          type="radio"
          name="own-edits-expect"
          checked={x.kind === "nothing"}
          onChange={() => onChange({ ...x, kind: "nothing" })}
        />
        Nothing in the output
      </label>
      <label className="flex items-center gap-2 text-ink">
        <input
          type="radio"
          name="own-edits-expect"
          checked={x.kind === "some"}
          onChange={() => onChange({ ...x, kind: "some" })}
        />
        Only the outputs I choose
      </label>
      {x.kind === "some" ? (
        <div className="space-y-2 pl-5">
          <div className="max-h-48 space-y-2 overflow-auto rounded border border-rule bg-surface p-2">
            {catalogue.map((d) => (
              <div key={d.name} role="group" aria-label={d.name}>
                <p className="text-ink-3">{d.name}</p>
                {d.report
                  ? box(`${d.name}.*`, "Any line of this report")
                  : d.fields
                      .filter((f) => f.name !== d.key)
                      .map((f) => box(`${d.name}.${f.name}`, f.name, f.pic))}
              </div>
            ))}
          </div>
          {first ? (
            <label className="flex items-center gap-2 text-ink">
              <input
                type="checkbox"
                checked={!!x.where}
                onChange={(e) =>
                  onChange({
                    ...x,
                    where: e.target.checked
                      ? { dataset: first.name, field: "", op: ">", value: "" }
                      : null,
                  })
                }
              />
              Only for some records
            </label>
          ) : null}
          {x.where ? (
            <div className="flex flex-wrap gap-1.5">
              <select
                aria-label="Condition field"
                className={`${control} w-full`}
                value={x.where.field ? `${x.where.dataset}.${x.where.field}` : ""}
                onChange={(e) => {
                  const [dataset = "", field = ""] = e.target.value.split(".");
                  onChange({ ...x, where: { ...x.where!, dataset, field } });
                }}
              >
                <option value="" disabled>
                  Field before the change…
                </option>
                {records.map((d) => (
                  <optgroup key={d.name} label={d.name}>
                    {d.fields.map((f) => (
                      <option key={f.name} value={`${d.name}.${f.name}`}>
                        {f.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <select
                aria-label="Condition comparison"
                className={control}
                value={x.where.op}
                onChange={(e) =>
                  onChange({
                    ...x,
                    where: { ...x.where!, op: OPS.find((o) => o === e.target.value) ?? ">" },
                  })
                }
              >
                {OPS.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              <input
                aria-label="Condition value"
                className={`${control} flex-1 font-mono`}
                placeholder="3000000"
                value={x.where.value}
                onChange={(e) => onChange({ ...x, where: { ...x.where!, value: e.target.value } })}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}
