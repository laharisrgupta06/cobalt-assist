import { describe, expect, it } from "vitest";
import {
  buildCopybookModel,
  decodeDisplayNumeric,
  decodePic,
  decodeRecord,
  findConstantTables,
  formatDisplayValue,
  initialImage,
  mapResolver,
  type DataItem,
} from "../src/index.js";
import { cobol } from "./helpers.js";

const model = (...lines: string[]) => buildCopybookModel("T.cpy", cobol(...lines), mapResolver({}));
const item = (items: DataItem[], name: string): DataItem => {
  const found = items.find((i) => i.name === name);
  if (!found) throw new Error(`no item ${name}`);
  return found;
};

describe("computeLayout", () => {
  const m = model(
    "01  REC.",
    "    05  A        PIC X(3).",
    "    05  B        OCCURS 2 TIMES.",
    "        10  B1   PIC 9(2).",
    "        10  B2   PIC X.",
    "    05  C        PIC 9(4).",
    "    05  C-X      REDEFINES C PIC X(4).",
    "    05  D        PIC S9(5) COMP-3.",
    "    05  E        PIC X(2).",
  );
  const items = m.data.items;

  it("assigns offsets and sizes with OCCURS, REDEFINES and COMP-3", () => {
    expect(item(items, "REC").size).toBe(3 + 2 * 3 + 4 + 3 + 2);
    expect(item(items, "B").offset).toBe(3);
    expect(item(items, "B").size).toBe(3);
    expect(item(items, "B2").offset).toBe(5);
    expect(item(items, "C").offset).toBe(9);
    expect(item(items, "C-X").offset).toBe(9);
    expect(item(items, "D").offset).toBe(13);
    expect(item(items, "D").size).toBe(3);
    expect(item(items, "E").offset).toBe(16);
  });

  it("decodes a record with subscripted paths and skips REDEFINES by default", () => {
    const fields = decodeRecord(m.data, m.data.recordIds[0] as string, "ABC12X34Y0042");
    expect(fields.map((f) => `${f.path}=${f.value}`).slice(0, 6)).toEqual([
      "A=ABC",
      "B(1).B1=12",
      "B(1).B2=X",
      "B(2).B1=34",
      "B(2).B2=Y",
      "C=42",
    ]);
    expect(fields.some((f) => f.name === "C-X")).toBe(false);
  });

  it("records 88-level conditions on their parent", () => {
    const c = model(
      "01  FLAG PIC X VALUE 'N'.",
      "    88  DONE VALUE 'Y'.",
      "    88  OK VALUES 'A' 'B' THRU 'D'.",
    );
    const flag = item(c.data.items, "FLAG");
    expect(flag.conditions.map((x) => x.name)).toEqual(["DONE", "OK"]);
    expect(flag.conditions[1]?.values).toEqual([
      { from: { kind: "string", text: "A" } },
      { from: { kind: "string", text: "B" }, thru: { kind: "string", text: "D" } },
    ]);
  });
});

describe("numeric DISPLAY encoding", () => {
  it("decodes implied decimals and trailing embedded signs", () => {
    expect(decodeDisplayNumeric("00012345", decodePic("9(6)V99"))).toBe("123.45");
    expect(decodeDisplayNumeric("0001234u", decodePic("S9(6)V99"))).toBe("-123.45");
    expect(decodeDisplayNumeric("0001234E", decodePic("S9(6)V99"))).toBe("123.45");
    expect(decodeDisplayNumeric("12 4", decodePic("9(4)"))).toBeNull();
  });

  it("formats VALUE literals into storage", () => {
    expect(formatDisplayValue({ kind: "numeric", text: "400000" }, decodePic("9(9)V99"), 11)).toBe(
      "00040000000",
    );
    expect(formatDisplayValue({ kind: "numeric", text: ".05" }, decodePic("V9(4)"), 4)).toBe(
      "0500",
    );
    expect(formatDisplayValue({ kind: "numeric", text: "-1.5" }, decodePic("S9(3)V9"), 4)).toBe(
      "001u",
    );
    expect(formatDisplayValue({ kind: "string", text: "AB" }, decodePic("X(4)"), 4)).toBe("AB  ");
    expect(formatDisplayValue({ kind: "figurative", text: "ZEROS" }, decodePic("X(3)"), 3)).toBe(
      "000",
    );
  });
});

describe("constant tables", () => {
  const m = model(
    "01  RATE-VALUES.",
    "    05  FILLER  PIC X(2)    VALUE 'MH'.",
    "    05  FILLER  PIC 9V99    VALUE 1.25.",
    "    05  FILLER  PIC X(2)    VALUE 'KA'.",
    "    05  FILLER  PIC 9V99    VALUE 2.",
    "01  RATE-TABLE REDEFINES RATE-VALUES.",
    "    05  RATE    OCCURS 2 TIMES INDEXED BY R-IX.",
    "        10  RATE-STATE  PIC X(2).",
    "        10  RATE-PCT    PIC 9V99.",
  );

  it("builds the initial image from VALUE clauses", () => {
    expect(initialImage(m.data, m.data.recordIds[0] as string)).toBe("MH125KA200");
  });

  it("decodes REDEFINES-over-VALUE tables into rows", () => {
    const [t] = findConstantTables(m.data);
    expect(t?.name).toBe("RATE");
    expect(t?.columns).toEqual(["RATE-STATE", "RATE-PCT"]);
    expect(t?.rows).toEqual([
      { "RATE-STATE": "MH", "RATE-PCT": "1.25" },
      { "RATE-STATE": "KA", "RATE-PCT": "2.00" },
    ]);
    expect(m.data.indexNames["R-IX"]).toBe(t?.itemId);
  });
});
