/** The rule card: what an `/edit` should change is settled first, and the run is checked against it. */
import {
  BAD_RENAME,
  BREAKS_SAVINGS_RULE,
  CHANGES_NOTHING,
  edit,
  reply,
  savingsRule,
  TEAM_PROMPT,
  type Edit,
} from "./edits.js";
import { expect, test, type App } from "./app.js";

const m1 = edit("M1");
const CONFIRM = "Confirm and write the change";

async function draft(app: App, rule: string, code: Edit = m1, prompt = TEAM_PROMPT) {
  await app.open("banking");
  await app.openFile(code.file);
  await app.script({ text: rule }, { text: reply(code) });
  await app.ask("/edit " + prompt);
  await expect(app.ruleCard).toBeVisible();
}
const part = (app: App, name: string) => app.ruleCard.getByRole("group", { name, exact: true });
const written = (app: App, code: Edit) =>
  expect(app.proposal).toContainText("Scripted: " + code.title);
const accept = (app: App) => app.button("Accept validated change", app.proposal);

test("the savings rule is shown before any code, and the right change passes", async ({ app }) => {
  await draft(app, savingsRule());
  await expect(app.proposal).toHaveCount(0);
  expect(await app.aiCalls()).toBe(1);
  await expect(app.ruleCard.getByRole("textbox", { name: "Rule" })).toHaveValue(
    "Reject savings withdrawals that leave less than 1000.00",
  );
  const shown = [
    ["STATEMENTS.OUT-KIND", "=", "S"],
    ["TRANSACTIONS.TX-KIND", "=", "W"],
    ["STATEMENTS.OUT-STATUS", "=", "ACCEPT"],
    ["STATEMENTS.OUT-BAL", "<", "1000.00"],
  ];
  for (const [i, [field, op, value]] of shown.entries()) {
    const row = part(app, `Condition ${i + 1}`);
    await expect(row.getByLabel("Field")).toHaveValue(field!);
    await expect(row.getByLabel("Comparison")).toHaveValue(op!);
    await expect(row.getByLabel("Value")).toHaveValue(value!);
  }
  // Four conditions are the limit.
  await expect(app.button("Add a condition", app.ruleCard)).toHaveCount(0);
  await expect(part(app, "Check 1").getByLabel("Value")).toHaveValue("REJECT");
  await expect(part(app, "Check 2").getByLabel("Original field")).toHaveValue("ACCOUNTS.ACCT-BAL");
  await expect(part(app, "What may change").getByRole("listitem")).toHaveText([
    "OUT-STATUS",
    "OUT-BAL",
  ]);

  await app.button(CONFIRM, app.ruleCard).click();
  await written(app, m1);
  await expect(app.chat).toContainText("with the confirmed rule");
  await expect(app.chat).toContainText("Confirmed rule: Reject savings withdrawals");
  const a = await app.validate();
  expect(m1.check(a.result.characterization!.datasets)).toEqual([]);
  expect(a.result.characterization!.counts).toMatchObject({
    total: 10,
    unchanged: 8,
    expected: 2,
    unexpected: 0,
    missingExpected: 0,
  });
  expect([a.regression, a.business, a.verdict]).toEqual(["passed", "passed", "pass"]);
  await expect(accept(app)).toBeEnabled();
});

for (const e of BREAKS_SAVINGS_RULE)
  test(`the savings rule fails ${e.title}`, async ({ app }) => {
    await draft(app, savingsRule(), e);
    await app.button(CONFIRM, app.ruleCard).click();
    await written(app, e);
    const a = await app.validate();
    expect([a.compiled, a.executed]).toEqual([true, true]);
    expect(e.check(a.result.characterization!.datasets)).not.toEqual([]);
    expect([a.regression, a.business]).toContain("failed");
    expect(a.verdict).not.toBe("pass");
    await expect(accept(app)).toHaveCount(0);
  });

test("a wrong draft can be corrected, and the corrected rule is what counts", async ({ app }) => {
  await draft(app, savingsRule("1500.00"));
  await part(app, "Condition 4").getByLabel("Value").fill("low");
  await app.button(CONFIRM, app.ruleCard).click();
  await expect(app.ruleCard.getByRole("alert")).toContainText("OUT-BAL is a number");
  expect(await app.aiCalls()).toBe(1);
  await part(app, "Condition 4").getByLabel("Value").fill("1,000.00");
  await app.button(CONFIRM, app.ruleCard).click();
  await written(app, m1);
  expect((await app.validate()).verdict).toBe("pass");
});

test("a rename that changes a result fails", async ({ app }) => {
  await draft(app, CHANGES_NOTHING, BAD_RENAME, BAD_RENAME.prompt);
  await expect(app.ruleCard).toContainText("changes no result");
  await expect(app.button(CONFIRM, app.ruleCard)).toHaveCount(0);
  await app.button("Nothing should change", app.ruleCard).click();
  await written(app, BAD_RENAME);
  const a = await app.validate();
  expect(BAD_RENAME.check(a.result.characterization!.datasets)).not.toEqual([]);
  expect(a.regression).toBe("failed");
  expect(a.verdict).not.toBe("pass");
  await expect(accept(app)).toHaveCount(0);
});

test("an edit that changes nothing passes when nothing should change", async ({ app }) => {
  const e = edit("E2");
  await draft(app, CHANGES_NOTHING, e, e.prompt);
  await app.button("Nothing should change", app.ruleCard).click();
  await written(app, e);
  expect((await app.validate()).verdict).toBe("pass");
  await expect(accept(app)).toBeEnabled();
});

test("a question from the AI leaves a card that can be filled in", async ({ app }) => {
  const asks = JSON.stringify({
    ...(JSON.parse(CHANGES_NOTHING) as object),
    clarification: "Does this apply to current accounts?",
  });
  await draft(app, asks);
  await expect(app.ruleCard).toContainText("Does this apply to current accounts?");
  await app.button(CONFIRM, app.ruleCard).click();
  await expect(app.ruleCard.getByRole("alert")).toContainText("Choose a field for each condition");
  const first = part(app, "Condition 1");
  await first.getByLabel("Field").selectOption("STATEMENTS.OUT-KIND");
  await first.getByLabel("Value").fill("S");
  await app.button("Add a condition", app.ruleCard).click();
  const second = part(app, "Condition 2");
  await second.getByLabel("Field").selectOption("STATEMENTS.OUT-BAL");
  await second.getByLabel("Comparison").selectOption("<");
  await second.getByLabel("Value").fill("1000");
  const check = part(app, "Check 1");
  await check.getByLabel("Field").selectOption("STATEMENTS.OUT-STATUS");
  await check.getByLabel("Value").fill("REJECT");
  await part(app, "What may change")
    .getByLabel("Let another field change")
    .selectOption("STATEMENTS.OUT-BAL");
  await expect(app.ruleCard).toContainText("No check covers OUT-BAL");
  await app.button(CONFIRM, app.ruleCard).click();
  await written(app, m1);
  const a = await app.validate();
  expect([a.business, a.verdict]).toEqual(["passed", "pass"]);
});

test("the card is still there after a reload", async ({ app }) => {
  await draft(app, savingsRule());
  await app.page.reload();
  await expect(app.ruleCard).toBeVisible({ timeout: 20_000 });
  await app.button(CONFIRM, app.ruleCard).click();
  await written(app, m1);
});

test("Ctrl+K and /refactor write the change without a card", async ({ app }) => {
  await app.open("banking");
  await app.openFile(m1.file);
  await app.script({ text: reply(edit("E2")) });
  await app.ask("/refactor Add a comment");
  await written(app, edit("E2"));
  await app.button("Reject", app.proposal).click();
  await app.editor.locator(".view-line").nth(8).click();
  await app.page.keyboard.press("Control+k");
  await app.script({ text: reply(edit("E2")) });
  const prompt = app.page.getByRole("textbox", { name: "Describe the change" });
  await prompt.fill("Add a comment");
  await prompt.press("Enter");
  await written(app, edit("E2"));
  await expect(app.ruleCard).toHaveCount(0);
});
