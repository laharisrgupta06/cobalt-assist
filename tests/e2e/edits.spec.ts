/** Every scripted edit, from the prompt to the results of a real run in Docker. */
import { edit, EDITS, policyReply, reply, TEAM_PROMPT, WRONG, type Edit } from "./edits.js";
import { expect, test, type App } from "./app.js";

async function propose(app: App, e: Edit) {
  await app.open(e.project);
  await app.openFile(e.file);
  await app.askEdit("/edit " + e.prompt, [reply(e)]);
  await expect(app.proposal).toContainText("Scripted: " + e.title);
}

test.describe("asked with /edit, without a rule", () => {
  for (const e of EDITS)
    test(`${e.id} ${e.level}: ${e.title}`, async ({ app }) => {
      await propose(app, e);
      const a = await app.validate();
      expect(a.result.executionMode).toBe("docker");
      expect([a.compiled, a.executed]).toEqual([true, true]);
      expect(e.check(a.result.characterization!.datasets)).toEqual([]);
      const accept = app.button("Accept validated change", app.proposal);
      // Without an agreed policy a run expects no change, so a new rule is held for review.
      if (a.result.characterization!.counts.unexpected) {
        expect(a.verdict).toBe("needs-review");
        await expect(app.proposal).toContainText("Needs review");
        await expect(app.proposal).toContainText("these differences may be correct");
        await expect(accept).toHaveCount(0);
      } else {
        expect(a.verdict).toBe("pass");
        await expect(app.proposal).toContainText("Passed");
        await expect(accept).toBeEnabled();
      }
    });
});

/** Agrees the policy on the page, then asks for the change under it. */
async function proposeWithPolicy(app: App, e: Edit) {
  await app.open(e.project);
  await app.openFile(e.file);
  await app.script({ text: policyReply(e, await app.lists(e.project)) }, { text: reply(e) });
  // The impact review needs the COBOL field that drives the policy.
  const field = e.project === "banking" ? "ACCT-BAL" : "SLAB-RATE";
  await app.ask(`/policy ${field}: ${e.title}`);
  await app.button("Review business impact").click();
  // Fields that the analysis found and the policy leaves out: each needs a decision and a reason.
  const undecided = app.page.getByRole("row").filter({ hasText: "Not decided" });
  while (await undecided.count()) await app.button("Exclude", undecided.first()).click();
  for (const reason of await app.page.getByPlaceholder("Reason (required)").all())
    await reason.fill("Must not change");
  await app.button("Build reviewed policy").click();
  await app.button("Confirm this policy").click();
  await expect(app.page.getByText("Confirmed. Policy")).toBeVisible();
  const files = new Set(e.hunks.map((h) => h.file));
  for (const f of files)
    await app.page.locator("label").filter({ hasText: f }).getByRole("checkbox").check();
  await app.button("Ask AI for the change").click();
  await expect(app.proposal).toContainText("Scripted: " + e.title);
}

test.describe("asked under an agreed policy", () => {
  // H3 creates a file, which the policy page does not offer.
  for (const e of EDITS.filter((x) => x.policy && !x.newFiles))
    test(`${e.id} ${e.level} passes: ${e.title}`, async ({ app }) => {
      await proposeWithPolicy(app, e);
      const a = await app.validate();
      expect(e.check(a.result.characterization!.datasets)).toEqual([]);
      expect(a.result.characterization!.counts).toMatchObject({
        unexpected: 0,
        missingExpected: 0,
      });
      if (e.id === "H1")
        expect(a.result.characterization!.counts).toMatchObject({ total: 89, expected: 9 });
      expect([a.regression, a.business, a.verdict]).toEqual(["passed", "passed", "pass"]);
      await expect(app.button("Accept validated change", app.proposal)).toBeEnabled();
    });
  for (const e of WRONG)
    test(`${e.id} must not pass: ${e.title}`, async ({ app }) => {
      await proposeWithPolicy(app, e);
      const a = await app.validate();
      expect([a.compiled, a.executed]).toEqual([true, true]);
      expect(e.check(a.result.characterization!.datasets)).not.toEqual([]);
      expect(a.verdict).not.toBe("pass");
      await expect(app.button("Accept validated change", app.proposal)).toHaveCount(0);
    });
});

test("an accepted change is saved, and Restore original undoes it", async ({ app }) => {
  const e = edit("M1");
  await proposeWithPolicy(app, e);
  await app.validate();
  await app.button("Accept validated change", app.proposal).click();
  await Promise.all([
    app.page.waitForEvent("load"),
    app.button("Accept change", app.proposal).click(),
  ]);
  await expect(app.composer).toBeEnabled({ timeout: 20_000 });
  const saved = async () =>
    (
      (await (
        await app.page.request.get("/api/projects/banking/files/content?path=src/WITHDRAW.cbl")
      ).json()) as { content: string }
    ).content;
  expect(await saved()).toContain("ACCT-BAL - TX-AMT < 1000.00");
  await app.activity("Changes");
  await app.button("Restore original…").click();
  await Promise.all([app.page.waitForEvent("load"), app.button("Restore original").click()]);
  await expect(app.composer).toBeEnabled({ timeout: 20_000 });
  expect(await saved()).not.toContain("1000.00");
});

test("H3 saves its new copybook when accepted", async ({ app }) => {
  // Its rule is new, so a plain /edit is held for review: apply it locally and save, as the page says.
  await propose(app, edit("H3"));
  await app.button("Other files (1)", app.proposal).click();
  await expect(app.proposal).toContainText("LIMITS.cpy");
  await expect(app.proposal).toContainText("new file");
  await app.button(/^Apply locally/, app.proposal).click();
  await app.page.keyboard.press("Control+s");
  await expect(app.page.getByText("Save all (")).toHaveCount(0);
  const r = await app.page.request.get(
    "/api/projects/banking/files/content?path=copybooks/LIMITS.cpy",
  );
  expect(((await r.json()) as { content: string }).content).toContain("SAVINGS-MINIMUM");
});

test("a policy request without a COBOL field gets its rule, without the impact review", async ({
  app,
}) => {
  await app.open("banking");
  await app.openFile("src/WITHDRAW.cbl");
  await app.script({ text: policyReply(edit("M1"), await app.lists("banking")) });
  await app.ask("/policy " + TEAM_PROMPT);
  await expect(app.policyCard).toBeVisible();
  await expect(app.button("Review business impact")).toHaveCount(0);
  await expect(app.button("Confirm this rule", app.policyCard)).toBeEnabled();
});
