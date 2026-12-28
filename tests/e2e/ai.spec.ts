/** The assistant and the proposal under review, with scripted replies. */
import { edit, reply, TEAM_PROMPT } from "./edits.js";
import { expect, test, type App } from "./app.js";

const F = "src/WITHDRAW.cbl";
const m1 = edit("M1");
const consent = (app: App) =>
  app.page.getByRole("dialog", { name: "Share code with the AI provider?" });
const explained = "A withdrawal is accepted only when the balance covers it [[S1]].";

async function propose(app: App) {
  await app.open("banking");
  await app.openFile(F);
  await app.askEdit("/edit " + TEAM_PROMPT, [reply(m1)]);
  await expect(app.proposal).toContainText("Scripted: ");
}

test.describe("consent", () => {
  test("nothing is sent before it is given or after it is withdrawn", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.ask("/explain this", false);
    await expect(consent(app)).toContainText("Destination");
    await app.button("Cancel", consent(app)).click();
    await expect(consent(app)).toHaveCount(0);
    expect(await app.aiCalls()).toBe(0);
    await app.script({ text: explained });
    await app.ask("/explain this");
    await expect(app.chat).toContainText("the balance covers it");
    await app.activity("Settings");
    await app.button("Withdraw consent").click();
    await app.ask("/explain again", false);
    await expect(consent(app)).toBeVisible();
    expect(await app.aiCalls()).toBe(1);
  });
});

test.describe("commands", () => {
  test("/explain cites the source, and a citation opens it", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ text: explained });
    await app.ask("/explain How is a withdrawal checked?");
    await expect(app.chat).toContainText("test fixture, not AI");
    await app.chat
      .getByRole("button", { name: /^Citation/ })
      .first()
      .click();
    await expect(app.page.getByRole("contentinfo")).toContainText(/Ln \d+/);
  });
  test("/impact needs no consent and no AI", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.ask("/impact", false);
    await expect(app.chat).toContainText("Affected programs");
    await expect(app.chat).toContainText("analyser only (no AI)");
    expect(await app.aiCalls()).toBe(0);
  });
  test("/test designs tests", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ text: "Try a withdrawal equal to the balance [[S1]]." });
    await app.ask("/test");
    await expect(app.chat).toContainText("Try a withdrawal equal to the balance");
  });
  test("/refactor proposes a change that keeps behaviour", async ({ app }) => {
    const e = edit("E1");
    await app.open("payroll");
    await app.openFile(e.file);
    await app.script({ text: reply(e) });
    await app.ask("/refactor " + e.prompt);
    await expect(app.proposal).toContainText("Scripted: " + e.title);
  });
  test("/generate creates the copybook it names", async ({ app }) => {
    await app.open("banking");
    await app.script({
      text: JSON.stringify({
        summary: "New copybook",
        warnings: [],
        assumptions: [],
        edits: [
          {
            file: "copybooks/FEES.cpy",
            startLine: 1,
            endLine: 0,
            originalText: "",
            replacement: "       01  FEE-AMOUNT PIC 9(3)V99 VALUE 5.00.",
            explanation: "Fee",
          },
        ],
      }),
    });
    await app.ask("/generate a fee constant in @copybooks/FEES.cpy");
    await expect(app.proposal).toContainText("FEES.cpy");
    await expect(app.proposal).toContainText("new file");
  });
  test("an edit with no file open works when the message names the file", async ({ app }) => {
    await app.open("banking");
    await app.askEdit(`/edit @${F} ${TEAM_PROMPT}`, [reply(m1)]);
    await expect(app.proposal).toContainText("Scripted: ");
  });
  test("an edit with no file at all says what is missing", async ({ app }) => {
    await app.open("banking");
    await app.ask("/edit " + TEAM_PROMPT);
    await expect(app.chat.getByRole("alert")).toContainText(/file/i);
    expect(await app.aiCalls()).toBe(0);
  });
  test("/fix repairs a failed proposal from its evidence", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.askEdit("/edit " + TEAM_PROMPT, [reply(edit("W2"))]);
    await expect(app.proposal).toContainText("Scripted: ");
    await app.validate();
    await expect(app.proposal).toContainText("Needs review");
    await app.script({ text: reply(m1) });
    await app.button("Ask AI to repair", app.proposal).click();
    await expect(app.proposal).toContainText(m1.title);
    await expect(app.proposal).toContainText("Not validated yet");
  });
  test("the menu offers all eight commands", async ({ app }) => {
    await app.open("banking");
    await app.composer.fill("/");
    await expect(
      app.page.getByRole("listbox", { name: "Commands" }).getByRole("option"),
    ).toHaveText([/explain/, /edit/, /refactor/, /generate/, /impact/, /test/, /policy/, /fix/]);
  });
});

test.describe("conversations", () => {
  test("history opens an earlier conversation, and deletes it", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ text: explained });
    await app.ask("/explain first question");
    await expect(app.chat).toContainText("the balance covers it");
    await app.button("New conversation").click();
    await expect(app.chat).not.toContainText("the balance covers it");
    await app.button("Conversation history").click();
    await app.chat.getByRole("button", { name: /^\/explain first question/ }).click();
    await expect(app.chat).toContainText("the balance covers it");
    await app.button("Conversation history").click();
    await app.chat.getByText(/2 messages/).hover();
    await app.button(/^Delete conversation/).click();
    await expect(app.chat).toContainText("No saved conversations yet.");
  });
  test("Stop ends a request, and the next one works", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ text: explained, waitMs: 30_000 });
    await app.ask("/explain slowly");
    await app.button("Stop generating").click();
    await expect(app.chat).toContainText("Stopped.");
    await app.script({ text: explained }, { text: explained });
    await app.ask("/explain again");
    await expect(app.chat).toContainText("the balance covers it");
  });
  test("a provider failure is explained and can be retried", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ fail: "auth" });
    await app.ask("/explain now");
    const alert = app.chat.getByRole("alert");
    await expect(alert).toContainText("The AI key was rejected.");
    await expect(alert).toContainText("from .env. Check it, then restart the server.");
    await expect(app.button("Retry")).toBeEnabled();
  });
  test("a used-up limit says when to try again", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ fail: "rate_limit", retryMs: 7_200_000 });
    await app.ask("/explain now");
    await expect(app.chat.getByRole("alert")).toContainText("Try again in 2 hours.");
  });
  test("a reply outside the file it was given is refused", async ({ app }) => {
    const bad = JSON.parse(reply(m1)) as { edits: { file: string }[] };
    bad.edits[0]!.file = "src/PROCESS.cbl";
    await app.open("banking");
    await app.openFile(F);
    await app.askEdit("/edit " + TEAM_PROMPT, Array<string>(6).fill(JSON.stringify(bad)));
    await expect(app.chat.getByRole("alert")).toContainText(
      "The AI answered, but the change was refused:",
    );
    await expect(app.proposal).toHaveCount(0);
  });
});

test.describe("rate limit", () => {
  test.use({ setup: { perMinute: 1 } });
  test("shows that it is waiting for the next minute, and can be stopped", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ text: explained }, { text: explained });
    await app.ask("/explain first");
    await expect(app.chat).toContainText("the balance covers it");
    await app.ask("/explain second");
    await expect(app.chat).toContainText("Waiting for the provider's rate limit");
    expect(await app.aiCalls()).toBe(1);
    await app.button("Stop generating").click();
    await expect(app.chat).toContainText("Stopped.");
  });
});

test.describe("proposals", () => {
  test("cannot be accepted before a run passes, on the page or the server", async ({ app }) => {
    const sent = app.page.waitForResponse(
      (r) => r.url().includes("/messages") && !!r.request().postData()?.includes('"none"'),
    );
    await propose(app);
    await expect(app.button("Accept validated change")).toHaveCount(0);
    const stream = await (await sent).text();
    const id = /"proposalId":"([^"]+)"/.exec(stream)![1];
    const v1 = "/api/projects/banking/ai/v1";
    const { revision } = (await (await app.page.request.get(v1 + "/status")).json()) as {
      revision: string;
    };
    const r = await app.page.request.post(`${v1}/workspaces/banking/proposals/${id}/accept`, {
      data: { revision, confirmed: true, runId: "made-up" },
    });
    expect(r.status()).toBe(409);
  });
  test("shows the full diff, and Revise replaces it", async ({ app }) => {
    await propose(app);
    await app.button("Full diff", app.proposal).click();
    await expect(app.page.locator(".monaco-diff-editor").first()).toContainText("1000.00");
    await app.script({ text: reply(edit("W1")) });
    await app.button("Revise", app.proposal).click();
    await app.page.getByRole("textbox", { name: "How should the proposal change?" }).fill("Use <=");
    await app.button("Send", app.proposal).click();
    await expect(app.proposal).toContainText(edit("W1").title);
  });
  test("Reject drops it and changes nothing", async ({ app }) => {
    await propose(app);
    await app.button("Reject", app.proposal).click();
    await expect(app.proposal).toHaveCount(0);
    await expect(app.page.getByRole("contentinfo")).toContainText("No changes");
  });
  test("Alt+Enter applies it locally, and Undo takes it back", async ({ app }) => {
    await propose(app);
    await app.editor.getByText("SUBTRACT").first().click();
    await app.page.keyboard.press("Alt+Enter");
    await expect(app.page.getByRole("contentinfo")).toContainText("1 unsaved");
    await app.activity("Changes");
    await app.button(/^Undo AI edit/).click();
    await expect(app.page.getByRole("contentinfo")).not.toContainText("unsaved");
  });
  test("survives a reload, and must be validated again", async ({ app }) => {
    await propose(app);
    await app.page.reload();
    await expect(app.proposal).toContainText("Restored after the page reloaded", {
      timeout: 20_000,
    });
    await expect(app.button("Accept validated change")).toHaveCount(0);
  });
});

test("a question works while a data file is open, which the AI cannot read", async ({ app }) => {
  await app.open("banking");
  await app.openFile("data/ACCOUNTS.dat");
  await app.script({ text: explained });
  await app.ask("/explain How is a withdrawal checked?");
  await expect(app.chat).toContainText("the balance covers it");
});
