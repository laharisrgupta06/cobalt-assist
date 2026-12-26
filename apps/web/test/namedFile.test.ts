import { describe, expect, it } from "vitest";
import type { RepoInfo } from "../src/api/types";
import { namedFile } from "../src/ide/namedFile";

const repo = {
  programs: [
    { id: "TAXCALC", file: "src/TAXCALC.cbl" },
    { id: "FORM16", file: "src/FORM16.cbl" },
    { id: "BANKINT", file: "src/INTEREST.cbl" },
  ],
  copybooks: [{ name: "ACCOUNT", file: "copybooks/ACCOUNT.cpy" }],
} as unknown as Pick<RepoInfo, "programs" | "copybooks">;
const at = (text: string, ctx: Parameters<typeof namedFile>[1] = {}) => namedFile(text, ctx, repo);

describe("the file a question names", () => {
  it("is found by program or copybook name, also when the file is called something else", () => {
    expect(at("How does TAXCALC work?")).toBe("src/TAXCALC.cbl");
    expect(at("/explain taxcalc.cbl step by step")).toBe("src/TAXCALC.cbl");
    expect(at("What does BANKINT compute")).toBe("src/INTEREST.cbl");
    expect(at("Who uses ACCOUNT?")).toBe("copybooks/ACCOUNT.cpy");
  });

  it("replaces another open file, but not the one asked about or a selection", () => {
    const form16 = { filePath: "src/FORM16.cbl" };
    expect(at("How does TAXCALC work?", form16)).toBe("src/TAXCALC.cbl");
    expect(at("How do FORM16 and TAXCALC differ?", form16)).toBeUndefined();
    const selection = { startLine: 1, startColumn: 1, endLine: 2, endColumn: 1 };
    expect(at("How does TAXCALC do this?", { ...form16, selection })).toBeUndefined();
  });

  it("does not mistake ordinary words for names", () => {
    expect(at("What does this account hold?")).toBeUndefined();
    expect(at("How is the tax worked out?")).toBeUndefined();
  });

  it("leaves change requests, other commands and set actions as written", () => {
    for (const text of [
      "Change this to round like TAXCALC",
      "Can you fix this like TAXCALC?",
      "/edit use the TAXCALC rounding",
      "/impact What would a change to TAXCALC affect?",
    ])
      expect(at(text, { filePath: "src/FORM16.cbl" }), text).toBeUndefined();
    expect(at("How does TAXCALC work?", { action: "edit" })).toBeUndefined();
  });
});
