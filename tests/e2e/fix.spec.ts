/** Typed /fix with real Docker and scripted AI replies: broken saved code, an AI change, or a description. */
import { edit, reply, TEAM_PROMPT } from "./edits.js";
import { expect, test, type App } from "./app.js";

const F = "src/WITHDRAW.cbl";
const view = (app: App, name: string) => app.page.getByRole("region", { name, exact: true });
const alert = (app: App) => app.chat.getByRole("alert");

const change = (file: string, line: number, originalText: string, replacement: string) => ({
  text: JSON.stringify({
    summary: "Scripted: the word was misspelled.",
    warnings: [],
    assumptions: [],
    edits: [
      { file, startLine: line, endLine: line, originalText, replacement, explanation: "Typo" },
    ],
  }),
});

/** Saves WITHDRAW.cbl with `text` at the end of line 12, which holds the subtraction. */
async function saveBroken(app: App, text = "S") {
  await app.open("banking");
  await app.openFile(F);
  await app.type(12, text);
  await expect(app.composer).toHaveAttribute("placeholder", "Save your edits to ask");
  await expect(app.composer).toBeDisabled();
  await app.page.keyboard.press("Control+s");
  await expect(app.page.getByText(/^Save all \(/)).toHaveCount(0);
  await expect(app.composer).toBeEnabled({ timeout: 20_000 });
}
const subtract = "               SUBTRACT TX-AMT FROM ACCT-BAL";

test("repairs saved code that does not compile, and the earlier results come back", async ({
  app,
}) => {
  await saveBroken(app);
  await app.status.click();
  await app.button("Compile", view(app, "Compile saved code")).click();
  await expect(view(app, "Compile saved code")).toContainText("Compilation failed", {
    timeout: 30_000,
  });
  await app.script(change(F, 12, subtract + "S", subtract));
  await app.ask("/fix");
  await expect(app.proposal).toContainText("Scripted: the word was misspelled.", {
    timeout: 30_000,
  });
  await expect(app.proposal).not.toContainText("does not compile");
  const run = await app.validate();
  expect(run.verdict).toBe("pass");
  expect(run.result.characterization?.counts).toMatchObject({ total: 10, unchanged: 10 });
  await expect(app.proposal).toContainText("compared the change with the original project");
  await app.button("Accept validated change", app.proposal).click();
  await app.button("Accept change", app.proposal).click();
  await expect(app.page.getByRole("contentinfo")).toContainText("No changes", { timeout: 30_000 });
  await app.status.click();
  await app.button("Compile", view(app, "Compile saved code")).click();
  await expect(view(app, "Compile saved code")).toContainText("Compiled the 1 program", {
    timeout: 30_000,
  });
});

test("asks what is wrong when the code compiles, and then handles it as a change", async ({
  app,
}) => {
  await app.open("banking");
  await app.openFile(F);
  await app.ask("/fix");
  await expect(alert(app)).toContainText("One more thing is needed.", { timeout: 30_000 });
  await expect(alert(app)).toContainText("No compile errors found. Describe what's wrong");
  expect(await app.aiCalls()).toBe(0);
  await app.askEdit("/fix " + TEAM_PROMPT, [reply(edit("M1"))]);
  await expect(app.proposal).toContainText(edit("M1").title);
});

test("repairs the change under review, also from another conversation", async ({ app }) => {
  await app.open("banking");
  await app.openFile(F);
  await app.askEdit("/edit " + TEAM_PROMPT, [reply(edit("W2"))]);
  await expect(app.proposal).toContainText("Scripted: ");
  await app.ask("/fix");
  await expect(alert(app)).toContainText("Validate this change first");
  await app.validate();
  await expect(app.proposal).toContainText("Needs review");
  await app.button("New conversation").click();
  await app.script({ text: reply(edit("M1")) });
  await app.ask("/fix Current accounts must stay as they are");
  await expect(app.proposal).toContainText(edit("M1").title);
  await expect(app.proposal).toContainText("Not validated yet");
  // It went to the conversation that the change came from.
  await expect(app.chat).toContainText("/edit " + TEAM_PROMPT);
  await expect(app.chat).toContainText("replaced by a revision");
});

test("asks for another repair of the saved code with Regenerate", async ({ app }) => {
  await saveBroken(app);
  await app.script(
    change(F, 12, subtract + "S", subtract),
    change(F, 12, subtract + "S", subtract + " "),
  );
  await app.ask("/fix");
  await expect(app.proposal).toContainText("Scripted: ", { timeout: 30_000 });
  await app.button("Regenerate", app.chat).click();
  await expect.poll(app.aiCalls, { timeout: 30_000 }).toBe(2);
  await expect(alert(app)).toHaveCount(0);
});

test("repairs an imported program", async ({ app }) => {
  const line = '           DISPLAI "Hello".';
  const text = [
    "       IDENTIFICATION DIVISION.",
    "       PROGRAM-ID. HELLO.",
    "       PROCEDURE DIVISION.",
    line,
    "           STOP RUN.",
    "",
  ].join("\n");
  await app.page.goto("/");
  await app.page
    .getByLabel("Import file")
    .setInputFiles({ name: "HELLO.COB", mimeType: "text/plain", buffer: Buffer.from(text) });
  await expect(app.status).toHaveText("Compile and run", { timeout: 30_000 });
  await app.script(change("HELLO.COB", 4, line, line.replace("DISPLAI", "DISPLAY")));
  await app.composer.fill("/");
  await expect(
    app.page.getByRole("listbox", { name: "Commands" }).getByRole("option", { name: /^\/fix/ }),
  ).toBeVisible();
  await app.ask("/fix");
  await expect(app.proposal).toContainText("Compiled in Docker. Its results were not compared.", {
    timeout: 30_000,
  });
  await app.ask("/fix");
  await expect(alert(app)).toContainText("no results to compare it with. Describe what's wrong");
});

test.describe("without Docker", () => {
  test.use({ setup: { docker: "down" } });
  test("says why it cannot look for compile errors", async ({ app }) => {
    await app.open("banking", false);
    await app.openFile(F);
    await app.ask("/fix");
    await expect(alert(app)).toContainText("The saved code was not compiled:", { timeout: 40_000 });
    await expect(alert(app)).toContainText("Describe what's wrong");
  });
});
