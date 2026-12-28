/**
 * Every chat command in every situation: each one works, or says what to do next. AI replies are scripted.
 * No answer may be a refusal of the request itself.
 */
import { edit, policyReply, reply, savingsRule, TEAM_PROMPT } from "./edits.js";
import { expect, test, type App } from "./app.js";

const F = "src/WITHDRAW.cbl";
const m1 = edit("M1");
const alert = (app: App) => app.chat.getByRole("alert").last();
const newFile = (app: App) =>
  app.page.getByRole("region", { name: "What should the new file be called?" });

/** Sends a command in a new conversation, so that only its own answer is on the page. */
async function fresh(app: App, text: string, ...replies: string[]) {
  const clear = app.button("New conversation");
  await expect(clear).toBeEnabled();
  await clear.click();
  await app.script(...replies.map((r) => ({ text: r })));
  await app.ask(text);
  await expect(app.button("Stop generating")).toHaveCount(0, { timeout: 30_000 });
  await expect(app.chat).toContainText(text);
  for (const refusal of ["can't be used as it is", "The request failed", "rejected the request"])
    await expect(app.chat).not.toContainText(refusal);
}
/** Sends each command and expects its answer. Counts that only those with a reply asked the AI. */
async function each(app: App, rows: [text: string, answer: string, ...replies: string[]][]) {
  for (const [text, answer, ...replies] of rows) {
    await test.step(text, async () => {
      const before = await app.aiCalls();
      await fresh(app, text, ...replies);
      await expect(app.chat).toContainText(answer, { timeout: 30_000 });
      expect((await app.aiCalls()) - before).toBe(replies.length);
    });
  }
}
/** Rejects the open change, so that the next command does not find it under review. */
async function reject(app: App) {
  await app.button("Reject", app.proposal).click();
  await expect(app.proposal).toHaveCount(0);
}

test("with nothing open, a command alone says what is missing", async ({ app }) => {
  await app.open("banking");
  await each(app, [
    ["/explain", "Open a file first, or name one in your message, such as /explain @src/NAME.cbl."],
    ["/edit", "Say what to change, such as /edit"],
    ["/refactor", "such as /refactor @src/NAME.cbl."],
    ["/generate", "Describe the new code, such as /generate"],
    ["/impact", "such as /impact @src/NAME.cbl."],
    ["/test", "such as /test @src/NAME.cbl."],
    ["/policy", "Describe the rule, such as /policy"],
    ["/fix", "No compile errors found. Describe what's wrong"],
  ]);
});

test("with nothing open, a described command works or asks for a file", async ({ app }) => {
  await app.open("banking");
  await each(app, [
    ["/explain What does WITHDRAW do?", "It takes money out", "It takes money out."],
    ["/edit Reject everything", "Open a file first, or name one"],
    ["/refactor Make it shorter", "Open a file first, or name one"],
    ["/generate A copybook with the fees", "What should the new file be called?"],
    ["/impact ACCT-BAL", "Affected programs"],
    ["/impact zebras", "Nothing in the code matches this."],
    ["/test ACCT-BAL at the limit", "These are ideas in words", "Try the exact balance."],
    ["/policy " + TEAM_PROMPT, "What is the business rule?", savingsRule()],
    ["/fix The total is wrong", "Open a file first, or name one"],
  ]);
});

test("with a file open", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await each(app, [
    ["/explain", "It takes money out", "It takes money out."],
    ["/edit", "Say what to change"],
    ["/generate A program that prints totals", "Add it to WITHDRAW.cbl instead"],
    ["/impact", "Affected programs"],
    ["/test", "These are ideas in words", "Try the exact balance."],
    ["/policy " + TEAM_PROMPT, "What is the business rule?", savingsRule()],
    ["/fix", "No compile errors found. Describe what's wrong"],
    ["/fix " + TEAM_PROMPT, "What should this edit change?", savingsRule()],
    ["/edit " + TEAM_PROMPT, "What should this edit change?", savingsRule()],
    ["/refactor " + m1.prompt, "Scripted: " + m1.title, reply(m1)],
  ]);
});

test("with lines selected, and with a file named in the text", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await app.editor.locator(".view-line").first().click();
  await app.page.keyboard.press("Control+a");
  await expect(app.chat).toContainText("lines 1–");
  await each(app, [
    ["/explain", "It takes money out", "It takes money out."],
    ["/generate A program that prints totals", "Add it to WITHDRAW.cbl instead"],
    ["/impact", "Affected programs"],
    ["/test", "These are ideas in words", "Try the exact balance."],
    ["/policy " + TEAM_PROMPT, "What is the business rule?", savingsRule()],
    ["/fix", "No compile errors found. Describe what's wrong"],
    ["/edit " + TEAM_PROMPT, "What should this edit change?", savingsRule()],
    ["/refactor " + m1.prompt, "Scripted: " + m1.title, reply(m1)],
  ]);
  await reject(app);
  await app.openFile("src/PROCESS.cbl");
  const at = ` @${F} `;
  await each(app, [
    ["/explain" + at, "It takes money out", "It takes money out."],
    ["/edit" + at, "Say what to change"],
    ["/edit" + at + TEAM_PROMPT, "What should this edit change?", savingsRule()],
    ["/impact" + at, "Affected programs"],
    ["/test" + at, "These are ideas in words", "Try the exact balance."],
    ["/policy" + at + TEAM_PROMPT, "What is the business rule?", savingsRule()],
    ["/generate" + at + "a check like M1", "Scripted: " + m1.title, reply(m1)],
  ]);
  await reject(app);
  await each(app, [["/refactor" + at + "x", "Scripted: " + m1.title, reply(m1)]]);
});

test("with unsaved edits, every command waits for Save all", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await app.type(1, " ");
  await expect(app.composer).toBeDisabled();
  await expect(app.composer).toHaveAttribute("placeholder", "Save your edits to ask");
  await expect(app.button("Send", app.chat)).toBeDisabled();
  await app.button("Save all", app.chat).click();
  await expect(app.composer).toBeEnabled({ timeout: 20_000 });
});

test("on an imported project", async ({ app }) => {
  const line = '           DISPLAY "Hello".';
  const text = [
    "       IDENTIFICATION DIVISION.",
    "       PROGRAM-ID. HELLO.",
    "       PROCEDURE DIVISION.",
    line,
    "           STOP RUN.",
    "",
  ].join("\n");
  const bye = JSON.stringify({
    summary: "Scripted: says goodbye",
    warnings: [],
    assumptions: [],
    edits: [
      {
        file: "HELLO.COB",
        startLine: 4,
        endLine: 4,
        originalText: line,
        replacement: line.replace("Hello", "Bye"),
        explanation: "Bye",
      },
    ],
  });
  await app.page.goto("/");
  await app.page
    .getByLabel("Import file")
    .setInputFiles({ name: "HELLO.COB", mimeType: "text/plain", buffer: Buffer.from(text) });
  await expect(app.status).toHaveText("Compile and run", { timeout: 30_000 });
  await app.openFile("HELLO.COB");
  // /policy is not offered here, because nothing can check a rule.
  await app.composer.fill("/");
  await expect(app.page.getByRole("listbox", { name: "Commands" }).getByRole("option")).toHaveText([
    /explain/,
    /edit/,
    /refactor/,
    /generate/,
    /impact/,
    /test/,
    /fix/,
  ]);
  await each(app, [
    ["/explain", "It greets you", "It greets you."],
    ["/generate A program that prints totals", "What should the new file be called?"],
    ["/impact", "Affected programs"],
    ["/test", "Compile and run shows what your programs really do.", "Try it."],
    ["/policy Say goodbye", "Business policies are not available for this project."],
    ["/policy", "Business policies are not available for this project."],
    ["/fix", "No compile errors found. Describe what's wrong"],
  ]);
  await expect(newFile(app)).toHaveCount(0);
  for (const command of ["/edit", "/refactor", "/fix"]) {
    await each(app, [[command + " Say goodbye", "Scripted: says goodbye", bye]]);
    await reject(app);
  }
});

test("/generate asks for a name, checks it, and writes only that file", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await app.ask("/generate A copybook with the fees");
  const name = newFile(app).getByLabel("Folder and file name");
  await expect(name).toHaveValue("copybooks/FEES.cpy");
  await name.fill("src/WITHDRAW.cbl");
  await app.button("Write this file", newFile(app)).click();
  await expect(alert(app)).toContainText("That file already exists.");
  await name.fill("src/FEES.cpy");
  await app.button("Write this file", newFile(app)).click();
  await expect(alert(app)).toContainText("Programs go in src, copybooks in copybooks.");
  expect(await app.aiCalls()).toBe(0);
  await name.fill("copybooks/RATES.cpy");
  await app.script({
    text: JSON.stringify({
      summary: "Scripted: the fees",
      warnings: [],
      assumptions: [],
      edits: [
        {
          file: "copybooks/RATES.cpy",
          startLine: 1,
          endLine: 0,
          originalText: "",
          replacement: "       01  FEE-AMOUNT PIC 9(3)V99 VALUE 5.00.",
          explanation: "Fee",
        },
      ],
    }),
  });
  await name.press("Enter");
  await expect(app.chat).toContainText("new: RATES.cpy");
  await expect(app.proposal).toContainText("RATES.cpy");
  await expect(app.proposal).toContainText("new file");
  // The open file was only background, so the change is not called incomplete.
  await expect(app.proposal).not.toContainText("Not changed, although");
});

test("/generate can add the code to the open file instead", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await app.ask("/generate " + TEAM_PROMPT);
  await app.script({ text: savingsRule() }, { text: reply(m1) });
  await app.button("Add it to WITHDRAW.cbl instead").click();
  await app.button("Confirm and write the change", app.ruleCard).click();
  await expect(app.proposal).toContainText("Scripted: " + m1.title);
});

test("/policy settles a rule without code, and writes the change only when asked", async ({
  app,
}) => {
  await app.open("banking");
  await app.openFile(F);
  await app.script({ text: savingsRule() });
  await app.ask("/policy " + TEAM_PROMPT);
  await expect(app.policyCard).toContainText("No code is written");
  for (const other of ["Skip", "Nothing should change", "Confirm and write the change"])
    await expect(app.button(other, app.policyCard)).toHaveCount(0);
  await app.button("Confirm this rule", app.policyCard).click();
  await expect(app.policyCard).toContainText("Rule confirmed. No code was written.");
  await expect(app.policyCard).toContainText("It may change only src/WITHDRAW.cbl.");
  await expect(app.policyCard.getByRole("textbox", { name: "Rule" })).toBeDisabled();
  await expect(app.proposal).toHaveCount(0);
  expect(await app.aiCalls()).toBe(1);
  await app.button("Change the rule", app.policyCard).click();
  await expect(app.policyCard.getByRole("textbox", { name: "Rule" })).toBeEnabled();
  await app.button("Confirm this rule", app.policyCard).click();
  await app.script({ text: reply(m1) });
  await app.button("Write the change with AI", app.policyCard).click();
  await expect(app.proposal).toContainText("Scripted: " + m1.title);
  await expect(app.chat).toContainText("with the confirmed rule");
  const run = await app.validate();
  expect([run.regression, run.business, run.verdict]).toEqual(["passed", "passed", "pass"]);
});

test("a corrected /policy rule is what the impact review shows", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await app.script({ text: policyReply(m1, await app.lists("banking")) });
  await app.ask("/policy ACCT-BAL: keep a minimum");
  await app.policyCard.getByRole("textbox", { name: "Rule" }).fill("Keep 1,000.00 in savings");
  await app.button("Review business impact").click();
  await expect(app.page.getByText("Business impact review").first()).toBeVisible();
  await expect(app.page.getByRole("main")).toContainText("Keep 1,000.00 in savings");
});

test("/test says that nothing was run, and opens the real tests", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await app.script({ text: "Try a withdrawal equal to the balance [[S1]]." });
  await app.ask("/test");
  await expect(app.chat).toContainText("These are ideas in words. Nothing was run.");
  await app.button("Open Test your edits", app.chat).click();
  await expect(
    app.page.getByRole("region", { name: "Test your edits", exact: true }),
  ).toBeVisible();
});
