/** The cards behind /generate, /policy and /test. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AiStatus, RuleDraft } from "../src/api/v1";
import { newFileProblem } from "../src/chat/commands";
import { writableFiles } from "../src/chat/ruleCard";
import { TestIdeas } from "../src/components/chat/AnswerExtras";
import { NewFileCard } from "../src/components/chat/NewFileCard";
import { RuleCard } from "../src/components/chat/RuleCard";

const folders = { program: ["src"], copybook: ["copybooks"] };
const known = new Set(["src/WITHDRAW.cbl"]);

describe("the name of a new file", () => {
  it("must be free, in the right folder and of a known kind", () => {
    const problem = (path: string) => newFileProblem(path, known, folders);
    expect(problem("copybooks/FEES.cpy")).toBeNull();
    expect(problem("src/FEES.cbl")).toBeNull();
    expect(problem("src/withdraw.CBL")).toContain("already exists");
    expect(problem("src/FEES.cpy")).toBe("Programs go in src, copybooks in copybooks.");
    expect(problem("../FEES.cbl")).toContain("Programs go in src");
    for (const bad of ["", "FEES", "copybooks/FEES.txt", "copybooks/my fees.cpy", "src/.cbl"])
      expect(problem(bad), bad).toContain("end the name with .cbl, .cob or .cpy");
    expect(newFileProblem("FEES.cob", new Set(), { program: ["."], copybook: ["."] })).toBeNull();
  });
  const card = (filePath?: string, open = true) =>
    renderToStaticMarkup(
      createElement(NewFileCard, {
        ask: { suggested: "copybooks/FEES.cpy", request: { instruction: "/generate x", filePath } },
        files: [...known],
        folders,
        open,
        busy: false,
        onSend: () => undefined,
      }),
    );
  it("is suggested, and an open file is offered instead", () => {
    expect(card()).toContain('value="copybooks/FEES.cpy"');
    expect(card()).not.toContain("instead");
    expect(card("src/WITHDRAW.cbl")).toContain("Add it to WITHDRAW.cbl instead");
    expect(card(undefined, false)).not.toContain("Write this file");
  });
});

describe("a rule asked for with /policy", () => {
  const status = { catalogue: [], inputs: [] } as unknown as AiStatus;
  const card = (draft: Partial<RuleDraft>) =>
    renderToStaticMarkup(
      createElement(RuleCard, {
        draft: { expects: "unclear", request: { instruction: "/edit Reject" }, ...draft },
        status,
        open: true,
        busy: false,
        files: [],
        onChoose: () => Promise.resolve(undefined),
        onWrite: () => undefined,
      }),
    );
  it("is only confirmed, and never offers to write code first", () => {
    const html = card({ policy: true });
    expect(html).toContain("What is the business rule?");
    expect(html).toContain("Confirm this rule");
    for (const other of ["Confirm and write the change", "Skip", "Nothing should change"]) {
      expect(html).not.toContain(other);
      expect(card({})).toContain(other);
    }
    expect(card({ policy: true, expects: "nothing" })).toContain("there is no rule to check");
  });
  it("lets a change touch only the files that the developer pointed at", () => {
    // The scope of the request also lists the copybooks that were read for the rule.
    const scope = ["src/WITHDRAW.cbl", "copybooks/ACCOUNT.cpy"];
    const request = { instruction: "/edit x", filePath: "src/WITHDRAW.cbl", scope };
    expect(writableFiles({ request }, { filePath: "src/WITHDRAW.cbl" })).toEqual([scope[0]]);
    expect(writableFiles({ request }, { scope: ["src/A.cbl"] })).toEqual(["src/A.cbl"]);
    expect(writableFiles({ request })).toEqual([scope[0]]);
    expect(writableFiles({ request: { instruction: "/edit x" } })).toEqual([]);
  });
});

it("says that test ideas are only words, and leads to the real tests", () => {
  const html = renderToStaticMarkup(createElement(TestIdeas, { onOpen: () => undefined }));
  expect(html).toContain("Nothing was run.");
  expect(html).toContain("Open Test your edits");
});
