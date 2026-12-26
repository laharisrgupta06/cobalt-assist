/**
 * IDE logic: file tree, tabs, chat commands and the streaming chat reducer.
 */
import { describe, expect, it } from "vitest";
import type { AiEvent, Answer } from "../src/api/v1";
import {
  commandOf,
  commandsFor,
  matchCommands,
  needsModel,
  referencedFiles,
} from "../src/chat/commands";
import {
  applyEvent,
  citationState,
  interrupted,
  itemsFrom,
  pendingAssistant,
} from "../src/chat/reducer";
import { closeTab, openTab, parseTabId, tabId, tabTitle } from "../src/ide/tabs";
import { buildTree, foldersOf, languageOf } from "../src/ide/tree";

describe("file tree", () => {
  const tree = buildTree([
    { path: "src/PAYROLL.cbl", kind: "program" },
    { path: "copybooks/TAXSLAB.cpy", kind: "copybook" },
    { path: "cobalt.json", kind: "other" },
    { path: "src/A.cbl", kind: "program" },
  ]);

  it("puts folders first, sorted, with nested files", () => {
    expect(tree.children.map((c) => c.name)).toEqual(["copybooks", "src", "cobalt.json"]);
    const src = tree.children[1];
    expect(src?.type === "folder" && src.children.map((c) => c.name)).toEqual([
      "A.cbl",
      "PAYROLL.cbl",
    ]);
  });

  it("marks parent folders of modified files", () => {
    expect([...foldersOf(["a/b/c.cbl", "d.cbl"])]).toEqual(["a", "a/b"]);
  });

  it("detects languages", () => {
    expect(languageOf("x/Y.CPY")).toBe("cobol");
    expect(languageOf("cobalt.json")).toBe("json");
    expect(languageOf("data/x.dat")).toBe("plaintext");
  });
});

describe("tabs", () => {
  it("round-trips ids", () => {
    expect(parseTabId(tabId({ kind: "file", path: "src/a:b.cbl" }))).toEqual({
      kind: "file",
      path: "src/a:b.cbl",
    });
    expect(parseTabId("graph")).toEqual({ kind: "graph" });
    expect(parseTabId("nonsense")).toBeNull();
  });

  it("names compare tabs apart from file tabs", () => {
    expect(tabTitle({ kind: "file", path: "src/A.cbl" })).toBe("A.cbl");
    expect(tabTitle({ kind: "diff", path: "src/A.cbl" })).toBe("A.cbl ↔ original");
  });

  it("opens after the active tab and never duplicates", () => {
    const t = openTab(["file:a", "file:c"], "file:a", { kind: "file", path: "b" });
    expect(t).toEqual(["file:a", "file:b", "file:c"]);
    expect(openTab(t, "file:a", { kind: "file", path: "c" })).toEqual(t);
  });

  it("activates the right neighbour when closing the active tab", () => {
    expect(closeTab(["file:a", "file:b", "file:c"], "file:b", "file:b")).toEqual({
      tabs: ["file:a", "file:c"],
      active: "file:c",
    });
    expect(closeTab(["file:a", "file:b"], "file:b", "file:b").active).toBe("file:a");
    expect(closeTab(["file:a"], "file:a", "file:a").active).toBeNull();
  });
});

describe("chat commands", () => {
  it("recognises commands and partial input", () => {
    expect(commandOf("/explain why")?.name).toBe("/explain");
    expect(commandOf("explain why")).toBeUndefined();
    expect(matchCommands("/re").map((c) => c.name)).toEqual(["/refactor"]);
    expect(matchCommands("/edit now")).toEqual([]);
  });

  it("leaves out commands that need a run when the project cannot run", () => {
    const left = commandsFor(true).filter((c) => !commandsFor(false).includes(c));
    expect(left.map((c) => c.name)).toEqual(["/policy", "/fix"]);
    expect(matchCommands("/p", commandsFor(false))).toEqual([]);
    expect(matchCommands("/p").map((c) => c.name)).toEqual(["/policy"]);
  });

  it("only /impact avoids the model", () => {
    expect(needsModel("/impact x")).toBe(false);
    expect(needsModel("/explain x")).toBe(true);
    expect(needsModel("plain question")).toBe(true);
  });

  it("keeps only known @file references", () => {
    const known = new Set(["src/A.cbl", "copybooks/T.cpy"]);
    expect(referencedFiles("use @src/A.cbl and @copybooks/T.cpy, not @nope.cbl", known)).toEqual([
      "src/A.cbl",
      "copybooks/T.cpy",
    ]);
  });
});

describe("chat reducer", () => {
  const answer = {
    role: "assistant",
    text: "Final [[src/A.cbl:3-4]]",
    action: "explain",
    citations: [
      {
        text: "[[src/A.cbl:3-4]]",
        file: "src/A.cbl",
        start: 3,
        end: 4,
        valid: true,
        revision: "R",
      },
      {
        text: "[[src/B.cbl:9-9]]",
        file: "src/B.cbl",
        start: 9,
        end: 9,
        valid: false,
        reason: "out of range",
        revision: "R",
      },
    ],
    warnings: [],
  } as Answer;
  const run = (events: AiEvent[]) => events.reduce(applyEvent, pendingAssistant("x"));

  it("replaces provisional tokens with the completed text", () => {
    const a = run([
      { event: "retrieving_context", data: { action: "explain" } },
      { event: "token", data: { text: "Provi" } },
      { event: "token", data: { text: "sional" } },
    ]);
    expect(a.phase).toBe("generating");
    expect(a.text).toBe("Provisional");
    const done = applyEvent(a, { event: "completed", data: answer });
    expect(done.phase).toBe("done");
    expect(done.text).toBe("Final [[src/A.cbl:3-4]]");
  });

  it("discards tokens on error or cancel", () => {
    const a = run([
      { event: "token", data: { text: "half" } },
      { event: "error", data: { code: "unavailable", error: "down" } },
    ]);
    expect(a).toMatchObject({ phase: "error", text: "", error: { code: "unavailable" } });
    expect(
      run([{ event: "cancelled", data: { code: "cancelled", error: "Cancelled" } }]).phase,
    ).toBe("cancelled");
  });

  it("marks a stream that ends early as an error", () => {
    expect(interrupted(run([{ event: "token", data: { text: "x" } }]), "closed").phase).toBe(
      "error",
    );
    expect(interrupted(run([{ event: "completed", data: answer }]), "closed").phase).toBe("done");
  });

  it("lets only valid citations from a completed answer open", () => {
    const streaming = run([{ event: "token", data: { text: "x" } }]);
    expect(citationState(streaming, { file: "src/A.cbl", start: 3, end: 4 })).toMatchObject({
      status: "pending",
      clickable: false,
    });
    const done = applyEvent(streaming, { event: "completed", data: answer });
    expect(citationState(done, { file: "src/A.cbl", start: 3, end: 4 })).toMatchObject({
      status: "verified",
      clickable: true,
    });
    expect(citationState(done, { file: "src/B.cbl", start: 9, end: 9 })).toMatchObject({
      status: "unverified",
      clickable: false,
    });
    expect(citationState(done, { file: "src/C.cbl", start: 1, end: 1 }).clickable).toBe(false);
  });

  it("rebuilds items from a saved conversation", () => {
    const items = itemsFrom({
      id: "C",
      workspaceId: "demo",
      revision: "R",
      title: "t",
      createdAt: "",
      updatedAt: "",
      summary: "",
      proposals: [],
      messages: [
        { role: "user", text: "q", action: "question", citations: [], warnings: [] },
        answer,
      ],
    });
    expect(items.map((i) => i.kind)).toEqual(["user", "assistant"]);
    expect(items[0]).toMatchObject({ text: "q", action: "question" });
  });
});
