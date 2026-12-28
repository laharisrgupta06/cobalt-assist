import { AsyncLocalStorage } from "node:async_hooks";
export function newTrace() {
  return {
    queue: 0,
    governor: 0,
    rateLimit: 0,
    retrieval: 0,
    prompt: 0,
    schema: 0,
    provider: 0,
    firstToken: undefined as number | undefined,
    generation: 0,
    parse: 0,
    validation: 0,
    retries: 0,
    total: 0,
    attempts: [] as Record<string, unknown>[],
  };
}
export type Trace = ReturnType<typeof newTrace>;
export const traces = new AsyncLocalStorage<Trace>();
export function measure<T>(key: "schema" | "retrieval" | "parse" | "validation", fn: () => T) {
  const t = performance.now();
  try {
    return fn();
  } finally {
    const trace = traces.getStore();
    if (trace) trace[key] += performance.now() - t;
  }
}
export function auditSchema(root: Record<string, unknown>) {
  let count = 0;
  function walk(value: unknown, path: string, depth: number) {
    if (!value || typeof value !== "object" || depth > 8 || ++count > 150)
      throw Error("Invalid schema or complexity at " + path);
    const node = value as Record<string, unknown>;
    for (const k of Object.keys(node))
      if (
        ![
          "type",
          "properties",
          "required",
          "additionalProperties",
          "items",
          "enum",
          "description",
          "anyOf",
        ].includes(k)
      )
        throw Error("Unsupported schema keyword " + k + " at " + path);
    if (Array.isArray(node.anyOf)) {
      if (!depth || !node.anyOf.length) throw Error("Invalid union");
      node.anyOf.forEach((v) => walk(v, path, depth + 1));
      return;
    }
    if (
      !["object", "string", "integer", "number", "boolean", "array", "null"].includes(
        String(node.type),
      ) ||
      Array.isArray(node.type)
    )
      throw Error("Invalid schema type at " + path);
    if (node.enum && (!Array.isArray(node.enum) || !node.enum.length || node.enum.length > 500))
      throw Error("Invalid enum at " + path);
    if (node.type === "array") walk(node.items, path + "[]", depth + 1);
    if (node.type === "object") {
      const props = Object.entries(node.properties ?? {});
      const req = node.required;
      if (
        node.additionalProperties !== false ||
        !Array.isArray(req) ||
        props.length !== req.length ||
        props.some(([k]) => !req.includes(k))
      )
        throw Error("Require all fields and additionalProperties false at " + path);
      for (const [k, v] of props) walk(v, path + "." + k, depth + 1);
    }
  }
  if (root.type !== "object") throw Error("Root must be object");
  walk(root, "root", 0);
}
export function classifyError(message: string, status?: number) {
  if (status === 429) return "rate_limit";
  if (/timeout|timed out/i.test(message)) return "timeout";
  // OpenRouter: the model exists, but the account's or the request's privacy rules exclude its hosts.
  if (/data policy|privacy settings|guardrail/i.test(message)) return "no_host";
  if (
    /context.length|too many tokens|token limit|tokens.*exceed|request too large/i.test(message) ||
    status === 413
  )
    return "provider_tokens";
  if (/failed_generation|json_validate_failed|failed to generate|failed to validate/i.test(message))
    return "generation_failed";
  if (/schema/i.test(message)) return "invalid_schema";
  if (/model.*(not found|exist|decommission)/i.test(message) || status === 404)
    return "invalid_model";
  if (/unsupported|parameter|not supported/i.test(message)) return "unsupported_parameter";
  return status ? "http_" + status : "network";
}
/** The model wrote something that the service itself could not read. Groq words these errors in several ways. */
const UNREADABLE = /^(output_parse_failed|json_validate_failed|tool_use_failed)$/;
export function sanitized(err: {
  message: string;
  status?: number;
  code?: unknown;
  param?: unknown;
  type?: unknown;
  headers?: { get?: (s: string) => string | null };
}) {
  const tag = (x: unknown) =>
    typeof x === "string" && /^[a-z_][a-z0-9_.]{0,60}$/.test(x) ? x : undefined;
  const id = err.headers?.get?.("x-request-id");
  const category = UNREADABLE.test(String(err.code))
    ? "generation_failed"
    : classifyError(err.message, err.status);
  return {
    category,
    status: err.status,
    code: tag(err.code),
    parameter: tag(err.param),
    type: tag(err.type),
    requestId: id && /^(req_|[0-9a-f]{8}-)[a-zA-Z0-9_-]{1,80}$/.test(id) ? id : undefined,
    message: "Provider " + category,
  };
}
