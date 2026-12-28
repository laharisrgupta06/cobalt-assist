/** Imported COBOL with real Docker: opened, compiled, run, stopped, refused and edited by a scripted AI. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type App } from "./app.js";

const hello = readFileSync(join(import.meta.dirname, "../../examples/tiny/HELLO.COB"), "utf8");
const code = (id: string, ...body: string[]) =>
  [
    "       IDENTIFICATION DIVISION.",
    `       PROGRAM-ID. ${id}.`,
    "       PROCEDURE DIVISION.",
    ...body.map((l) => "           " + l),
    "           STOP RUN.",
    "",
  ].join("\n");
const withBook = (text: string, book: string) =>
  text.replace(
    "       PROCEDURE",
    `       DATA DIVISION.\n       WORKING-STORAGE SECTION.\n       COPY ${book}.\n       PROCEDURE`,
  );

/** Imports files with the welcome page's Import file, and waits until the project is open and ready. */
async function importFiles(app: App, files: Record<string, string>) {
  await app.page.goto("/");
  await app.page.getByLabel("Import file").setInputFiles(
    Object.entries(files).map(([name, text]) => ({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(text),
    })),
  );
  await expect(app.page).toHaveURL(/project=[0-9a-f-]{36}/);
  await expect(app.status).toHaveText("Compile and run", { timeout: 30_000 });
  await app.status.click();
}
const view = (app: App, name: string) => app.page.getByRole("region", { name, exact: true });
const run = async (app: App, program?: string) => {
  const box = view(app, "Run a program");
  if (program) await box.getByLabel("Program").selectOption(program);
  await app.button("Run program", box).click();
  await expect(app.button("Run program", box)).toBeEnabled({ timeout: 30_000 });
};
const compile = async (app: App) => {
  const box = view(app, "Compile saved code");
  await app.button(/^Compile( again)?$/, box).click();
  await expect(box.getByText(/^(Compiled|Checked|Compilation failed)/)).toBeVisible({
    timeout: 30_000,
  });
  return box;
};
/** The line that the editor's cursor is on, from the status bar. */
const cursor = (app: App) => app.page.getByRole("contentinfo").getByText(/^Ln \d+/);

test("a single file opens, compiles and runs", async ({ app }) => {
  await importFiles(app, { "HELLO.COB": hello });
  await expect(view(app, "Execution on this server")).toContainText("only in Docker");
  const box = await compile(app);
  await expect(box).toContainText("Compiled the 1 program");
  await expect(app.panel).toContainText("1/1 compiled");
  await run(app);
  await expect(app.panel.getByRole("tab", { name: "Execution" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(app.panel).toContainText("Hello from a new project");
  await expect(app.panel).toContainText("Finished with exit code 0.");
  // No reference results exist, so nothing here offers a comparison.
  await expect(app.button("Test edits")).toHaveCount(0);
  await app.panel.getByRole("tab", { name: "Comparison" }).click();
  await expect(app.panel).toContainText("no reference results to compare with");
});

test("a program that needs a caller is checked, but cannot be run", async ({ app }) => {
  const sub = hello.replace("PROCEDURE DIVISION", "PROCEDURE DIVISION USING A");
  const data =
    "       DATA DIVISION.\n       LINKAGE SECTION.\n       01 A PIC X.\n       PROCEDURE";
  await importFiles(app, { "SUB.cbl": sub.replace("       PROCEDURE", data) });
  await expect(await compile(app)).toContainText("Checked 1 program: no errors");
  await expect(app.button("Run program")).toHaveCount(0);
});

test("in a narrow window the side panel makes room for the output", async ({ app }) => {
  await app.page.setViewportSize({ width: 1100, height: 800 });
  await app.page.goto("/");
  await app.page
    .getByLabel("Import file")
    .setInputFiles({ name: "HELLO.COB", mimeType: "text/plain", buffer: Buffer.from(hello) });
  await expect(app.page).toHaveURL(/project=[0-9a-f-]{36}/);
  await app.activity("Execution and tests");
  const box = view(app, "Compile saved code");
  await app.button("Compile", box).click({ timeout: 30_000 });
  await app.button("Show compiler output", box).click({ timeout: 30_000 });
  await expect(box).toHaveCount(0);
  await expect(app.panel).toContainText("1/1 compiled");
  await app.activity("Execution and tests");
  await app.button("Run program", view(app, "Run a program")).click();
  await expect(app.panel).toContainText("Hello from a new project", { timeout: 30_000 });
  await expect(view(app, "Run a program")).toHaveCount(0);
});

test("a compile error opens its line, in a program and in a copybook", async ({ app }) => {
  await importFiles(app, {
    "BAD.cbl": hello.replace("HELLO", "BAD").replace("DISPLAY", "DISPLAI"),
    "USES.cbl": withBook(code("USES", 'DISPLAY "x".'), "MONEY"),
    "Money.cpy": "       01 GOOD PIC 9.\n       01 WRONG PIK 9.\n",
  });
  await expect(await compile(app)).toContainText("Compilation failed");
  await app.panel.getByRole("button", { name: /^error BAD\.cbl:4 / }).click();
  await expect(app.tab("BAD.cbl")).toHaveAttribute("aria-selected", "true");
  await expect(cursor(app)).toContainText("Ln 4");
  await app.panel.getByRole("button", { name: /^error Money\.cpy:2 / }).click();
  await expect(app.tab("Money.cpy")).toHaveAttribute("aria-selected", "true");
  await expect(cursor(app)).toContainText("Ln 2");
  // Running it says the same instead of failing without a reason.
  await run(app, "BAD.cbl");
  await expect(app.panel).toContainText("Not run: it does not compile.");
  await expect(app.panel.getByRole("button", { name: /^error BAD\.cbl:4 / })).toBeVisible();
});

test("a loop is stopped, a crash and a refused call show their line", async ({ app }) => {
  test.slow();
  await importFiles(app, {
    // T has no storage, so writing to it stops the program.
    "CRASH.cbl": code("CRASH", 'DISPLAY "before".', 'MOVE "x" TO T.').replace(
      "       PROCEDURE",
      "       DATA DIVISION.\n       LINKAGE SECTION.\n       01 T PIC X(9).\n       PROCEDURE",
    ),
    "CODE7.cbl": code("CODE7", "MOVE 7 TO RETURN-CODE."),
    "EVIL.cbl": code("EVIL", 'CALL "SYSTEM" USING "id".'),
    "LOOPER.cbl": code("LOOPER", 'DISPLAY "started".', "PERFORM FOREVER CONTINUE END-PERFORM."),
  });
  await run(app, "LOOPER.cbl");
  await expect(app.panel).toContainText("Stopped: it was still running at the time limit.");
  await expect(app.panel).toContainText("started");
  await run(app, "EVIL.cbl");
  await expect(app.panel).toContainText("Not run: this code must be changed first.");
  await app.panel.getByRole("button", { name: /EVIL\.cbl:4 CALL "SYSTEM" is not allowed/ }).click();
  await expect(app.tab("EVIL.cbl")).toHaveAttribute("aria-selected", "true");
  await expect(cursor(app)).toContainText("Ln 4");
  await run(app, "CODE7.cbl");
  await expect(app.panel).toContainText("Finished with exit code 7.");
  await run(app, "CRASH.cbl");
  await expect(app.panel).toContainText("before");
  await expect(app.panel).toContainText("Crashed with exit code 139.");
  await app.panel.getByRole("button", { name: /^error CRASH\.cbl:8 / }).click();
  await expect(app.tab("CRASH.cbl")).toHaveAttribute("aria-selected", "true");
  await expect(cursor(app)).toContainText("Ln 8");
});

test("an AI edit is compiled, applied, saved and run", async ({ app }) => {
  await importFiles(app, { "HELLO.COB": hello });
  await app.openFile("HELLO.COB");
  const line = '           DISPLAY "Hello from a new project".';
  const reply = {
    summary: "Says goodbye.",
    warnings: [],
    assumptions: [],
    edits: [
      {
        file: "HELLO.COB",
        startLine: 4,
        endLine: 4,
        originalText: line,
        replacement: '           DISPLAY "Goodbye".',
        explanation: "Text",
      },
    ],
  };
  await app.script({ text: JSON.stringify(reply) });
  await app.ask("/edit Say goodbye instead");
  await expect(app.proposal).toContainText("Compiled in Docker. Its results were not compared.", {
    timeout: 30_000,
  });
  await expect(app.button("Validate", app.proposal)).toHaveCount(0);
  await app
    .button(/^Apply/, app.proposal)
    .first()
    .click();
  await app.status.click();
  await expect(app.button("Run program")).toBeDisabled();
  await app.page.keyboard.press("Control+s");
  await expect(app.button("Run program")).toBeEnabled({ timeout: 20_000 });
  await run(app);
  await expect(app.panel).toContainText("Goodbye");
});

test.describe("without Docker", () => {
  test.use({ setup: { docker: "down", native: true } });
  test("says why nothing can be compiled or run", async ({ app }) => {
    await app.page.goto("/");
    await app.page
      .getByLabel("Import file")
      .setInputFiles({ name: "HELLO.COB", mimeType: "text/plain", buffer: Buffer.from(hello) });
    await expect(app.status).toHaveText("Analysis only", { timeout: 30_000 });
    await app.status.click();
    const card = view(app, "Execution on this server");
    await expect(card).toContainText("never compiled or run without Docker");
    await expect(card).toContainText(/Docker/);
    await expect(app.button("Check again", card)).toBeVisible();
    await expect(app.button("Compile")).toHaveCount(0);
    await expect(app.button("Run program")).toHaveCount(0);
  });
});
