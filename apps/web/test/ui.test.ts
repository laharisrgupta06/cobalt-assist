/**
 * Pure UI helpers: pane sizing and COBOL column zones.
 */
import { describe, expect, it } from "vitest";
import type { ImpactResponse, RepoInfo } from "../src/api/types";
import { impactLines, isCobolFile, mapHighlight, seedIdFor } from "../src/impactView";
import { columnZone } from "../src/monaco/columns";
import { clampSize, keySize } from "../src/ui/split";

const B = { min: 200, max: 480 };

describe("pane sizing", () => {
  it("clamps and rounds sizes to the bounds", () => {
    expect(clampSize(100, B)).toBe(200);
    expect(clampSize(900, B)).toBe(480);
    expect(clampSize(250.6, B)).toBe(251);
  });

  it("steps with arrow keys, faster with Shift, and jumps with Home/End", () => {
    expect(keySize("ArrowRight", false, 300, B, "ArrowRight", "ArrowLeft")).toBe(316);
    expect(keySize("ArrowLeft", true, 300, B, "ArrowRight", "ArrowLeft")).toBe(236);
    expect(keySize("ArrowLeft", true, 210, B, "ArrowRight", "ArrowLeft")).toBe(200);
    expect(keySize("Home", false, 300, B, "ArrowRight", "ArrowLeft")).toBe(200);
    expect(keySize("End", false, 300, B, "ArrowRight", "ArrowLeft")).toBe(480);
    expect(keySize("Enter", false, 300, B, "ArrowRight", "ArrowLeft")).toBeNull();
  });

  it("lets a right-hand pane grow with ArrowLeft", () => {
    expect(keySize("ArrowLeft", false, 300, B, "ArrowLeft", "ArrowRight")).toBe(316);
  });
});

describe("COBOL column zones", () => {
  it.each([
    [1, "sequence"],
    [6, "sequence"],
    [7, "indicator"],
    [8, "area-a"],
    [11, "area-a"],
    [12, "area-b"],
    [72, "area-b"],
    [73, "identification"],
    [200, "identification"],
    [0, "sequence"],
  ])("column %i is %s", (col, zone) => {
    expect(columnZone(col).zone).toBe(zone);
  });
});

describe("impact projections", () => {
  const origin = (file: string, line: number) => ({ file, line, column: 1 });
  const impact = {
    seeds: ["copybook:TAXSLAB"],
    affected: {
      program: [
        {
          id: "program:FORM16",
          kind: "program",
          label: "FORM16",
          origin: origin("src/FORM16.cbl", 1),
          why: [],
        },
      ],
      data: [
        { id: "data:A", kind: "data", label: "A", origin: origin("src/FORM16.cbl", 73), why: [] },
        { id: "data:B", kind: "data", label: "B", origin: origin("src/FORM16.cbl", 55), why: [] },
        { id: "data:C", kind: "data", label: "C", origin: origin("src/TAXCALC.cbl", 9), why: [] },
      ],
    },
    hazards: [{ program: "FORM16" }],
  } as unknown as ImpactResponse;

  it("lists touched lines of the open file, sorted, without whole-unit rows", () => {
    expect(impactLines(impact, "src/FORM16.cbl")).toEqual([55, 73]);
    expect(impactLines(impact, null)).toEqual([]);
    expect(impactLines(null, "src/FORM16.cbl")).toEqual([]);
  });

  it("marks seeds, affected nodes and hazard programs for the map, or nothing when off", () => {
    const h = mapHighlight(impact, true);
    expect(h?.seeds.has("copybook:TAXSLAB")).toBe(true);
    expect(h?.affected.has("data:C")).toBe(true);
    expect(h?.hazards.has("program:FORM16")).toBe(true);
    expect(mapHighlight(impact, false)).toBeNull();
  });

  it("finds the graph id of the open program or copybook", () => {
    const repo = {
      programs: [{ id: "TAXCALC", file: "src/TAXCALC.cbl" }],
      copybooks: [{ name: "taxslab", file: "copybooks/TAXSLAB.cpy" }],
    } as unknown as RepoInfo;
    expect(seedIdFor(repo, "src/TAXCALC.cbl")).toBe("program:TAXCALC");
    expect(seedIdFor(repo, "copybooks/TAXSLAB.cpy")).toBe("copybook:TAXSLAB");
    expect(seedIdFor(repo, "README.md")).toBeNull();
    expect(isCobolFile("copybooks/TAXSLAB.cpy")).toBe(true);
    expect(isCobolFile("cobalt.json")).toBe(false);
  });
});
