import { describe, expect, it } from "vitest";
import type { RepoInfo } from "../src/api/types";
import { cardPlace } from "../src/components/map/graphModel";
import { fitPanels } from "../src/ide/useIdeLayout";
import { wholeProgram } from "../src/impactView";

const both = { sidebar: true, assistant: true };

describe("fitPanels", () => {
  it("keeps the chosen sizes when they fit", () => {
    const f = fitPanels({ w: 1392, h: 836 }, { sidebar: 264, assistant: 400, bottom: 220 }, both);
    expect([f.sidebar, f.assistant, f.bottom]).toEqual([264, 400, 220]);
  });

  it("leaves the editor room when every panel is dragged to its limit", () => {
    for (const [w, h] of [
      [1392, 836],
      [1252, 636],
      [1232, 500],
    ] as const) {
      const f = fitPanels({ w, h }, { sidebar: 480, assistant: 720, bottom: 520 }, both);
      expect(w - f.sidebar - f.assistant).toBeGreaterThanOrEqual(380);
      expect(h - f.bottom).toBeGreaterThanOrEqual(200);
      expect(f.sidebar).toBeLessThanOrEqual(f.max.sidebar);
      expect(f.assistant).toBeLessThanOrEqual(f.max.assistant);
    }
  });

  it("ignores a closed panel", () => {
    const f = fitPanels(
      { w: 1252, h: 636 },
      { sidebar: 480, assistant: 720, bottom: 220 },
      { sidebar: false, assistant: true },
    );
    expect(f.assistant).toBe(720);
  });
});

describe("cardPlace", () => {
  const view = { w: 650, h: 300 };
  it("goes to the corner away from the clicked box", () => {
    expect(cardPlace({ x: 20, y: 20, w: 90, h: 40 }, view)).toMatchObject({
      side: "right",
      edge: "bottom",
    });
    expect(cardPlace({ x: 500, y: 240, w: 90, h: 40 }, view)).toMatchObject({
      side: "left",
      edge: "top",
    });
  });

  it("never covers the middle of the box, where a double-click lands", () => {
    for (let x = 0; x <= view.w - 90; x += 10)
      for (let y = 0; y <= view.h - 40; y += 10) {
        const p = cardPlace({ x, y, w: 90, h: 40 }, view);
        const left = p.side === "left" ? 12 : view.w - 56 - p.width;
        const top = p.edge === "top" ? 12 : view.h - 12 - p.maxHeight;
        const [cx, cy] = [x + 45, y + 20];
        const inside = cx > left && cx < left + p.width && cy > top && cy < top + p.maxHeight;
        expect(inside, `box at ${x},${y}`).toBe(false);
      }
  });
});

describe("wholeProgram", () => {
  const repo = { programs: [{ id: "TAXCALC", file: "src/TAXCALC.cbl" }] } as unknown as RepoInfo;
  const read = async () => "A\nB\nC";

  it("asks about every line of the program", async () => {
    expect(await wholeProgram({ seeds: ["program:TAXCALC"] }, repo, read)).toEqual({
      seeds: ["program:TAXCALC"],
      file: "src/TAXCALC.cbl",
      lines: [1, 2, 3],
    });
  });

  it("leaves other requests alone, and a program whose source cannot be read", async () => {
    for (const r of [
      { seeds: ["copybook:TAXSLAB"] },
      { seeds: ["program:OTHER"] },
      { file: "src/TAXCALC.cbl", lines: [2] },
    ])
      expect(await wholeProgram(r, repo, read)).toEqual(r);
    const fails = () => Promise.reject(new Error("gone"));
    const seed = { seeds: ["program:TAXCALC"] };
    expect(await wholeProgram(seed, repo, fails)).toEqual(seed);
  });
});
