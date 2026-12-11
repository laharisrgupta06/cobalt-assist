/**
 * Program-local symbol table: data items, 88-level condition names, index names and file names.
 */
import type { Origin } from "../types.js";
import type { DataItem } from "./parse-data.js";
import type { ProgramModel } from "./program.js";

export type SymKind = "data" | "index" | "condition" | "file";

export interface SymRef {
  name: string;
  /** Data item id; for conditions the parent item; for indexes `<program>::index:<NAME>`; for files `file:<program>:<NAME>`. */
  itemId: string;
  kind: SymKind;
  origin: Origin;
  /** Condition-name text when kind is "condition". */
  condition?: string;
  /** For index names: id of the OCCURS table they index. */
  tableId?: string;
}

export class SymbolTable {
  readonly program: string;
  readonly items = new Map<string, DataItem>();
  private readonly byName = new Map<string, DataItem[]>();
  private readonly conditions = new Map<string, { item: DataItem; name: string }[]>();
  private readonly indexes = new Map<string, string>();
  private readonly files = new Set<string>();

  constructor(model: ProgramModel) {
    this.program = model.programId;
    for (const item of model.data.items) {
      this.items.set(item.id, item);
      const list = this.byName.get(item.name) ?? [];
      list.push(item);
      this.byName.set(item.name, list);
      for (const c of item.conditions) {
        const cl = this.conditions.get(c.name) ?? [];
        cl.push({ item, name: c.name });
        this.conditions.set(c.name, cl);
      }
    }
    for (const [ix, tableId] of Object.entries(model.data.indexNames))
      this.indexes.set(ix, tableId);
    for (const s of model.selects) this.files.add(s.name);
    for (const f of model.data.fds) this.files.add(f.name);
  }

  indexId(name: string): string {
    return `${this.program}::index:${name}`;
  }

  fileId(name: string): string {
    return `file:${this.program}:${name}`;
  }

  /** Resolve a (possibly qualified) name. Returns undefined for words that are not program symbols. */
  resolve(name: string, qualifiers: string[], origin: Origin): SymRef | undefined {
    const upper = name.toUpperCase();
    const items = (this.byName.get(upper) ?? []).filter((i) =>
      qualifiers.every((q) => i.path.slice(0, -1).includes(q)),
    );
    if (items[0]) return { name: upper, itemId: items[0].id, kind: "data", origin };
    const cond = (this.conditions.get(upper) ?? []).filter((c) =>
      qualifiers.every((q) => c.item.path.includes(q)),
    );
    if (cond[0])
      return { name: upper, itemId: cond[0].item.id, kind: "condition", origin, condition: upper };
    const table = this.indexes.get(upper);
    if (table)
      return { name: upper, itemId: this.indexId(upper), kind: "index", origin, tableId: table };
    if (this.files.has(upper))
      return { name: upper, itemId: this.fileId(upper), kind: "file", origin };
    return undefined;
  }

  item(id: string): DataItem | undefined {
    return this.items.get(id);
  }

  /** Records (01 items) of an FD. */
  fdRecords(model: ProgramModel, fileName: string): DataItem[] {
    const fd = model.data.fds.find((f) => f.name === fileName);
    return (fd?.recordIds ?? [])
      .map((id) => this.items.get(id))
      .filter((x): x is DataItem => x !== undefined);
  }
}
