/** The card behind /generate. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newFileProblem } from "../src/chat/commands";
import { NewFileCard } from "../src/components/chat/NewFileCard";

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
