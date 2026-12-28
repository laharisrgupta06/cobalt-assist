/** Compiling and running in Docker, and what the page says when that is not possible. */
import { readFileSync } from "node:fs";
import { edit, reply, TEAM_PROMPT } from "./edits.js";
import { expect, test, type App } from "./app.js";

const F = "src/WITHDRAW.cbl";
const view = (app: App, name: string) => app.page.getByRole("region", { name, exact: true });
const readiness = "**/ai/v1/readiness";

test.describe("execution", () => {
  test("compiles the saved code", async ({ app }) => {
    await app.open("banking");
    await app.status.click();
    await app.button("Compile", view(app, "Compile saved code")).click();
    await expect(view(app, "Compile saved code")).toContainText("Compiled the 1 program", {
      timeout: 30_000,
    });
    await expect(app.panel.getByRole("tab", { name: "Compiler" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("tests own edits, fills all five result tabs and downloads evidence", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(9, "\n      *    A NOTE");
    await app.status.click();
    const own = view(app, "Test your edits");
    await expect(app.button("Test edits", own)).toBeDisabled();
    await own.getByRole("checkbox", { name: /I have reviewed/ }).check();
    await app.button("Test edits", own).click();
    await expect(own).toContainText("Passed", { timeout: 45_000 });
    await expect(own).toContainText("ran in Docker");
    const shown: [string, RegExp][] = [
      ["Compiler", /bank/],
      ["Execution", /exit 0/],
      ["Tests", /./],
      ["Comparison", /STATEMENTS/],
      ["Validation log", /Stages/],
    ];
    for (const [tab, text] of shown) {
      await app.panel.getByRole("tab", { name: tab }).click();
      await expect(app.panel.getByRole("tabpanel")).toContainText(text);
      await expect(app.panel.getByRole("tabpanel")).not.toContainText(/^No .* yet/);
    }
    const [file] = await Promise.all([
      app.page.waitForEvent("download"),
      app.button("Evidence (JSON)", app.panel).click(),
    ]);
    const evidence = JSON.parse(readFileSync(await file.path(), "utf8")) as {
      result: { verdict: string; executionMode: string };
    };
    expect(evidence.result).toMatchObject({ verdict: "pass", executionMode: "docker" });
  });

  test("limits savings changes to accepted savings records below 1000", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(11, '\n              AND (ACCT-KIND NOT = "S" OR ACCT-BAL - TX-AMT >= 1000)');
    await app.status.click();
    const own = view(app, "Test your edits");
    await own.getByLabel("Only the outputs I choose").check();
    for (const field of ["OUT-BAL", "OUT-STATUS"])
      await own.getByLabel(field, { exact: true }).check();
    await own.getByLabel("Only for some records").check();
    const add = app.button("Add condition", own);
    for (const [index, [field, op, value]] of (
      [
        ["OUT-KIND", "=", "S"],
        ["OUT-STATUS", "=", "ACCEPT"],
        ["OUT-BAL", "<", "1000.00"],
        ["OUT-BAL", ">=", "0"],
      ] as const
    ).entries()) {
      if (index) await add.click();
      const group = own.getByRole("group", { name: "Condition " + (index + 1) });
      await group.getByLabel("Condition field").selectOption("STATEMENTS." + field);
      await group.getByLabel("Condition comparison").selectOption(op);
      await group.getByLabel("Condition value").fill(value);
    }
    await expect(add).toBeDisabled();
    await app.button("Remove condition 4", own).click();
    await expect(add).toBeEnabled();
    await own.getByRole("checkbox", { name: /I have reviewed/ }).check();
    await app.button("Test edits", own).click();
    await expect(own).toContainText("Passed", { timeout: 45000 });
    await expect(own).toContainText("ran in Docker");
    await app.panel.getByRole("tab", { name: "Comparison" }).click();
    const panel = app.panel.getByRole("tabpanel");
    await expect(panel).toContainText("10 outputs compared · 8 unchanged · 2 expected");
    for (const key of ["0003", "0009"]) {
      const row = panel.getByRole("row").filter({ hasText: key });
      await expect(row).toContainText("OUT-STATUS ACCEPT → REJECT");
      await expect(row).toContainText("→ 2000.00");
    }
  });

  test("tests one program only, and says what was left out", async ({ app }) => {
    await app.open("payroll");
    await app.openFile("src/FORM16.cbl");
    await app.type(1, "\n      *    A NOTE");
    await app.status.click();
    const own = view(app, "Test your edits");
    await own.getByRole("combobox").first().selectOption("src/FORM16.cbl");
    await own.getByRole("checkbox", { name: /I have reviewed/ }).check();
    await app.button("Test edits", own).click();
    await expect(own).toContainText("Passed", { timeout: 45_000 });
    await expect(own).toContainText("This test covers only FORM16");
  });

  test("shows a compile error on its line, and never accepts it", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(10, "\n           MOVE NOWHERE TO NOTHING-HERE");
    await app.status.click();
    const own = view(app, "Test your edits");
    await own.getByRole("checkbox", { name: /I have reviewed/ }).check();
    await app.button("Test edits", own).click();
    await expect(own).toContainText("Compilation failed", { timeout: 45_000 });
    await app.panel.getByRole("tab", { name: /Problems/ }).click();
    await expect(app.panel).toContainText(/WITHDRAW\.cbl:11/);
  });

  test("stops an endless loop", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(9, "\n           PERFORM UNTIL 1 = 2 CONTINUE END-PERFORM");
    await app.status.click();
    const own = view(app, "Test your edits");
    await own.getByRole("checkbox", { name: /I have reviewed/ }).check();
    await app.button("Test edits", own).click();
    await expect(own).toContainText("Execution failed", { timeout: 50_000 });
  });
});

test.describe("reviewed sample", () => {
  // Reviewed code is the only code that may use the compiler on this computer.
  test.use({ setup: { native: true } });
  test("runs the reviewed sample, which shows the missed Form 16", async ({ app }) => {
    await app.open("payroll");
    await app.status.click();
    const sample = view(app, "Reviewed sample change");
    await app.button("Load sample change", sample).click();
    await app.button("Validate sample", sample).click();
    await expect(sample).toContainText("Needs review", { timeout: 45_000 });
    await expect(app.button("Approve and save", sample)).toBeDisabled();
  });
});

test.describe("when the runner is not ready", () => {
  test("a slow start is shown as starting, then recovers by itself", async ({ app }) => {
    let slow = 2;
    await app.page.route(readiness, async (route) => {
      const response = await route.fetch();
      const real = (await response.json()) as object;
      await route.fulfill({
        response,
        json:
          slow-- > 0
            ? {
                ...real,
                isolatedRunnerOperational: false,
                aiGeneratedExecution: false,
                standaloneCompilation: false,
                mode: "reviewed-only",
                reason: "runner_timeout",
              }
            : real,
      });
    });
    await app.open("banking", false);
    await expect(app.status).toHaveText("Runner starting", { timeout: 20_000 });
    await expect(app.status).toHaveText("Isolated execution", { timeout: 30_000 });
  });

  test("a busy runner asks to try again, and works once it is free", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.script({ text: reply(edit("M1")) });
    await app.ask("/edit " + TEAM_PROMPT);
    await expect(app.proposal).toContainText("Scripted: ");
    await app.hold();
    await app.button("Validate", app.proposal).click();
    await expect(app.proposal).toContainText("Not validated", { timeout: 20_000 });
    await expect(app.proposal).not.toContainText("Only reviewed sample patches");
    await expect(app.status).toHaveText("Runner busy", { timeout: 20_000 });
    await app.release();
    await expect(app.status).toHaveText("Isolated execution", { timeout: 40_000 });
    const a = await app.validate();
    expect(edit("M1").check(a.result.characterization!.datasets)).toEqual([]);
  });

  test("six pages opened together all see the isolated runner", async ({ app }) => {
    const answers = await Promise.all(
      Array.from({ length: 6 }, () =>
        app.page.request.get("/api/projects/banking/ai/v1/readiness"),
      ),
    );
    for (const r of answers)
      expect(await r.json()).toMatchObject({ mode: "isolated", reason: null });
  });
});

for (const [name, setup, label, native] of [
  ["Docker stopped", { docker: "down", native: true }, "Docker unavailable", true],
  ["the wrong image", { runner: "missing", native: true }, "Reviewed samples only", true],
  ["no image set", { runner: "off", native: true }, "Reviewed samples only", true],
  ["Docker stopped and no compiler", { docker: "down" }, /unavailable/i, false],
] as const)
  test.describe(name, () => {
    test.use({ setup });
    test("says so, keeps the AI usable and never runs AI code", async ({ app }) => {
      await app.open("banking", false);
      await expect(app.status).toHaveText(label, { timeout: 20_000 });
      await app.openFile(F);
      await app.script({ text: reply(edit("M1")) });
      await app.ask("/edit " + TEAM_PROMPT);
      await expect(app.proposal).toContainText("Scripted: ");
      const validate = app.button("Validate", app.proposal);
      if (await validate.isEnabled()) {
        await validate.click();
        await expect(app.proposal).toContainText("Not validated");
      } else await expect(app.proposal).toContainText(native ? /Docker/ : /./);
      await expect(app.button("Accept validated change")).toHaveCount(0);
    });
  });
