/**
 * Save/restore wording, proposal "Other files (n)" preview and the shortcut list. Proposals here are
 * hand-built test inputs for pure functions and static rendering, never shown in the UI.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api/client";
import type { ProposalV1 } from "../src/api/v1";
import { ProposalOtherFiles } from "../src/components/ide/ProposalOtherFiles";
import { previewLines } from "../src/ide/proposals";
import { SHORTCUTS } from "../src/ide/shortcuts";
import { validationError } from "../src/ide/useValidation";

const proposal = (changes: Record<string, string>, originals: Record<string, string>) =>
  ({
    id: "p1",
    summary: "test",
    instruction: "test",
    filePath: "src/A.cbl",
    changes,
    originals,
    diff: "",
    warnings: [],
    requiredValidation: [],
  }) as unknown as ProposalV1;

describe("proposal preview lines", () => {
  const p = proposal(
    { "src/B.cbl": "one\nTWO\nthree\nfour", "src/NEW.cpy": "01 X PIC 9.\n" },
    { "src/B.cbl": "one\ntwo\nthree" },
  );

  it("lists removed then added lines with their own line numbers", () => {
    const r = previewLines(p, "src/B.cbl");
    expect(r.isNew).toBe(false);
    expect(r.lines).toEqual([
      { kind: "del", line: 2, text: "two" },
      { kind: "add", line: 2, text: "TWO" },
      { kind: "add", line: 4, text: "four" },
    ]);
    expect(r.more).toBe(0);
  });

  it("caps the preview and counts the rest", () => {
    const r = previewLines(p, "src/B.cbl", 1);
    expect(r.lines).toHaveLength(1);
    expect(r.more).toBe(2);
  });

  it("marks files the proposal creates", () => {
    expect(previewLines(p, "src/NEW.cpy").isNew).toBe(true);
  });

  it("renders other files with counts, preview and actions (new files cannot be opened)", () => {
    const html = renderToStaticMarkup(
      createElement(ProposalOtherFiles, {
        proposal: p,
        files: ["src/B.cbl", "src/NEW.cpy"],
        others: false,
        onOpen: () => {},
        onDiff: () => {},
      }),
    );
    expect(html).toContain("Files (2)");
    expect(html).toContain("B.cbl");
    expect(html).toContain("+2");
    expect(html).toContain("−1");
    expect(html).toContain("TWO");
    expect(html).toContain("new file");
    expect(html).toContain("created when applied");
    expect(html.match(/Full diff/g)).toHaveLength(1);
  });

  it("starts collapsed when they are the other files of an open one", () => {
    const html = renderToStaticMarkup(
      createElement(ProposalOtherFiles, {
        proposal: p,
        files: ["src/B.cbl"],
        others: true,
        onOpen: () => {},
        onDiff: () => {},
      }),
    );
    expect(html).toContain("Other files (1)");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("TWO");
  });
});

describe("validation refusals", () => {
  it("explains the server's restriction and says nothing was compiled", () => {
    const m = validationError(
      new ApiError("Only reviewed sample patches can execute", 403, "restricted"),
    );
    expect(m).toMatch(/^Not run:/);
    expect(m).toContain("Nothing was compiled");
    expect(m).toContain("Only reviewed sample patches can execute");
  });

  it("asks to save first when edits are unsaved", () => {
    expect(validationError(new ApiError("x", 0, "unsaved"))).toContain("save all local edits");
  });

  it("passes other errors through unchanged", () => {
    expect(validationError(new Error("boom"))).toBe("boom");
  });
});

describe("shortcuts", () => {
  it("lists Ctrl+S save all", () => {
    expect(SHORTCUTS.some(([k, d]) => k === "Ctrl+S" && /save/i.test(d))).toBe(true);
  });
});
