/** The JSON schema sent to a provider with a structured request. */
import { z } from "zod";
import type { allowed } from "./drafts.js";
import type { outputCatalogue } from "./tasks/change.js";

export function schema(
  name: string,
  zod: z.ZodType,
  catalogue?: ReturnType<typeof outputCatalogue>,
  limits?: ReturnType<typeof allowed>,
) {
  const schema = z.toJSONSchema(zod, {
    target: "draft-7",
    override: ({ jsonSchema }) => {
      // Keep wire schemas portable. Zod still enforces all bounds and patterns locally.
      for (const key of [
        "minimum",
        "maximum",
        "exclusiveMinimum",
        "exclusiveMaximum",
        "minItems",
        "maxItems",
        "minLength",
        "maxLength",
        "pattern",
      ])
        delete jsonSchema[key];
      if (jsonSchema.const !== undefined) {
        jsonSchema.enum = [jsonSchema.const];
        delete jsonSchema.const;
      }
      if (jsonSchema.oneOf) {
        jsonSchema.anyOf = jsonSchema.oneOf;
        delete jsonSchema.oneOf;
      }
    },
  });
  delete schema.$schema;
  if (catalogue?.length) {
    const datasets = catalogue.map((d) => d.name);
    const fields = [...new Set(catalogue.flatMap((d) => d.fields.map((f) => f.name)))];
    function constrain(node: unknown) {
      if (!node || typeof node !== "object") return;
      const obj = node as { properties?: Record<string, { enum?: string[] }> };
      if (obj.properties?.dataset) obj.properties.dataset.enum = datasets;
      if (obj.properties?.field && fields.length) obj.properties.field.enum = fields;
      for (const child of Object.values(node)) constrain(child);
    }
    constrain(schema);
  }
  if (limits) {
    const edit = (
      schema.properties?.edits as {
        items?: { properties?: Record<string, { enum?: Array<string | number> }> };
      }
    )?.items?.properties;
    if (edit?.file) edit.file.enum = [...new Set([...limits.scope, ...limits.newFiles])];
    const r = limits.selection;
    if (
      edit?.startLine &&
      edit.endLine &&
      r &&
      limits.scope.length === 1 &&
      limits.scope[0] === limits.filePath &&
      !limits.newFiles.length &&
      r.startLine === r.endLine
    ) {
      edit.startLine.enum = [r.startLine, r.startLine + 1];
      edit.endLine.enum = [r.startLine - 1, r.startLine];
    }
  }
  return { name, schema };
}
