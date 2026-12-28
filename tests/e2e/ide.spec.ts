/** Projects, exploring, analysis, editing and the interface: everything that needs neither AI nor Docker. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { expect, test, type App } from "./app.js";

const bank = join(import.meta.dirname, "..", "..", "examples", "banking-system");
const bankFiles = ["src", "copybooks", "data"]
  .flatMap((d) => readdirSync(join(bank, d)).map((f) => d + "/" + f))
  .concat("cobalt.json");

/** An uncompressed ZIP. */
function zip(files: [name: string, data: Buffer][]): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, data] of files) {
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(at, 42);
    local.push(head, Buffer.from(name), data);
    central.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, directory, end]);
}
const projects = (app: App) => app.page.getByRole("dialog", { name: "Open a project" });
const content = async (app: App, path: string, project = "banking") => {
  const r = await app.page.request.get(`/api/projects/${project}/files/content?path=${path}`);
  return r.ok() ? ((await r.json()) as { content: string }).content : null;
};
const save = async (app: App) => {
  await app.page.keyboard.press("Control+s");
  await expect(app.page.getByText(/^Save all \(/)).toHaveCount(0);
  await expect(app.composer).toBeEnabled({ timeout: 20_000 });
};

test.describe("projects", () => {
  // Even with a compiler on this machine, imported code never compiles or runs without Docker.
  test.use({ setup: { docker: "down", native: true } });
  test("switches between the two samples", async ({ app }) => {
    await app.open("payroll", false);
    await app.page.getByRole("banner").getByRole("button").first().click();
    await app.button(/^Banking \(sample\)/, projects(app)).click();
    await expect(app.page).toHaveURL(/project=banking/);
    await expect(app.page.getByRole("tree")).toContainText("WITHDRAW.cbl");
  });

  async function onlyAnalysed(app: App) {
    await expect(app.page).toHaveURL(/project=[0-9a-f-]{36}/);
    await expect(app.page.getByRole("tree")).toContainText("WITHDRAW.cbl", { timeout: 20_000 });
    await expect(app.status).toHaveText("Analysis only", { timeout: 20_000 });
    await app.status.click();
    await expect(app.button("Test edits")).toHaveCount(0);
    await expect(app.button("Run program")).toHaveCount(0);
    await expect(app.button("Compile")).toHaveCount(0);
    const id = new URL(app.page.url()).searchParams.get("project")!;
    const status = await app.page.request.get(`/api/projects/${id}/ai/v1/status`);
    const { revision } = (await status.json()) as { revision: string };
    for (const [route, refused] of [
      ["compile", 503],
      ["run", 503],
      ["validate", 403],
    ] as const) {
      const r = await app.page.request.post(`/api/projects/${id}/execution/${route}`, {
        data: { revision, confirmed: true, program: "src/PROCESS.cbl" },
      });
      expect(r.status(), route).toBe(refused);
    }
  }
  test("imports a ZIP, for analysis only", async ({ app }) => {
    await app.open("payroll", false);
    await app.page.getByRole("banner").getByRole("button").first().click();
    await projects(app)
      .getByLabel("Import ZIP")
      .setInputFiles({
        name: "bank.zip",
        mimeType: "application/zip",
        buffer: zip(bankFiles.map((f) => [f, readFileSync(join(bank, f))])),
      });
    await onlyAnalysed(app);
  });
  test("imports a folder, for analysis only", async ({ app }, info) => {
    const dir = info.outputPath("bank");
    for (const f of bankFiles) {
      mkdirSync(join(dir, f, ".."), { recursive: true });
      writeFileSync(join(dir, f), readFileSync(join(bank, f)));
    }
    await app.open("payroll", false);
    await app.page.getByRole("banner").getByRole("button").first().click();
    await projects(app).getByLabel("Import folder").setInputFiles(dir);
    await onlyAnalysed(app);
  });
  test("refuses a file that is not a ZIP", async ({ app }) => {
    await app.open("payroll", false);
    await app.page.getByRole("banner").getByRole("button").first().click();
    await projects(app)
      .getByLabel("Import ZIP")
      .setInputFiles({ name: "x.zip", mimeType: "application/zip", buffer: Buffer.from("no") });
    await expect(projects(app).getByRole("status").last()).toContainText(/zip|central directory/i);
    await expect(app.page).toHaveURL(/project=payroll/);
    await expect(app.button(/^Imported /, projects(app))).toHaveCount(0);
  });
});

test.describe("explore", () => {
  test("opens files from the tree in tabs, and closes them", async ({ app }) => {
    await app.open("banking");
    const tree = app.page.getByRole("tree", { name: "Project files" });
    for (const f of ["src/WITHDRAW.cbl", "copybooks/ACCOUNT.cpy"]) await tree.getByTitle(f).click();
    await expect(app.tab("ACCOUNT.cpy")).toHaveAttribute("aria-selected", "true");
    await app.tab("WITHDRAW.cbl").click();
    await expect(app.editor).toContainText("100-WITHDRAW");
    await app.button("Close WITHDRAW.cbl").click();
    await expect(app.tab("WITHDRAW.cbl")).toHaveCount(0);
    await tree.getByRole("button", { name: "src", exact: true }).click();
    await expect(tree.getByTitle("src/WITHDRAW.cbl")).toHaveCount(0);
  });
  test("finds symbols and text", async ({ app }) => {
    await app.open("banking");
    await app.page.keyboard.press("Control+Shift+f");
    const box = app.page.getByRole("textbox", { name: "Search the project" });
    await box.fill("ACCT-BAL");
    const symbols = app.page.getByRole("region", { name: "Symbols" });
    await expect(symbols).toContainText("ACCT-BAL");
    await app.page
      .getByRole("region", { name: "Text matches" })
      .getByRole("button", { name: /INTEREST\.cbl:10/ })
      .click();
    await expect(app.tab("INTEREST.cbl")).toHaveAttribute("aria-selected", "true");
    await expect(app.page.getByRole("contentinfo")).toContainText("Ln 10");
    await box.fill("NO-SUCH-THING");
    await expect(app.page.getByText("No matches for “NO-SUCH-THING”.")).toBeVisible();
  });
  test("goes to a definition and shows the data dictionary", async ({ app }) => {
    await app.open("banking");
    await app.openFile("src/INTEREST.cbl");
    await app.editor.getByText("ACCT-KIND").first().click();
    await app.page.keyboard.press("F12");
    await expect(app.tab("ACCOUNT.cpy")).toHaveAttribute("aria-selected", "true");
    await app.activity("Data dictionary");
    const box = app.page.getByRole("textbox", { name: "Look up a data item" });
    await box.fill("acct-bal");
    await box.press("Enter");
    const side = app.page.getByRole("complementary", { name: "Sidebar" });
    await expect(side).toContainText("9(7)V99");
    await expect(side).toContainText("copybook ACCOUNT");
    await box.fill("nothing-here");
    await box.press("Enter");
    await expect(side).toContainText("No entry for that word");
  });
});

test.describe("analysis", () => {
  test("shows the dependency graph and traces a field", async ({ app }) => {
    await app.open("payroll");
    await app.activity("Dependency graph and impact");
    await app.button("Open graph").click();
    await expect(app.page.locator(".react-flow__node").first()).toBeVisible();
    const box = app.page.getByPlaceholder("Trace a field by name");
    await box.fill("SLAB-RATE");
    await app.page.locator("#field-trace-hits").getByRole("button").first().click();
    const lineage = app.page.getByRole("region", { name: /^Lineage of/ });
    await expect(lineage.locator(".react-flow__node").first()).toBeVisible();
    await expect(app.button("Only affected")).toBeEnabled();
    await app.button("Close field lineage").click();
    await expect(lineage).toHaveCount(0);
  });
  test("lists what a change affects, with the hidden loop limit in Form 16", async ({ app }) => {
    await app.open("payroll");
    await app.openFile("copybooks/TAXSLAB.cpy");
    await app.activity("Dependency graph and impact");
    await app.button("Analyse TAXSLAB.cpy").click();
    const side = app.page.getByRole("complementary", { name: "Sidebar" });
    for (const name of ["TAXCALC", "FORM16", "PAYROLL"]) await expect(side).toContainText(name);
    await expect(side.getByRole("region", { name: "Hazards" })).toContainText("FORM16");
    // The same facts are in the Problems tab and lead to the line.
    await app.page.keyboard.press("Control+j");
    await app.panel
      .getByRole("button", { name: /FORM16\.cbl:55/ })
      .first()
      .click();
    await expect(app.tab("FORM16.cbl")).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("editing", () => {
  const F = "src/WITHDRAW.cbl";
  test("edits, compares, saves and restores", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(9, "\n      *    MY NOTE");
    await expect(app.page.getByRole("contentinfo")).toContainText("1 unsaved");
    await expect(app.composer).toBeDisabled();
    await app.button("Compare with original").click();
    await expect(app.page.locator(".monaco-diff-editor").first()).toContainText("MY NOTE");
    expect(await content(app, F)).not.toContain("MY NOTE");
    await save(app);
    expect(await content(app, F)).toContain("MY NOTE");
    await app.activity("Changes");
    await app.button("Restore original…").click();
    await Promise.all([app.page.waitForEvent("load"), app.button("Restore original").click()]);
    await expect(app.composer).toBeEnabled({ timeout: 20_000 });
    expect(await content(app, F)).not.toContain("MY NOTE");
  });
  test("undoes typing, and discards edits after asking", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(9, "X");
    await expect(app.page.getByRole("contentinfo")).toContainText("1 unsaved");
    await app.page.keyboard.press("ControlOrMeta+z");
    await expect(app.page.getByRole("contentinfo")).not.toContainText("unsaved");
    await app.type(9, "Y");
    await app.activity("Changes");
    await app.button(`Discard local edits to ${F}`).click();
    await app.button("Keep edits").click();
    await expect(app.page.getByRole("contentinfo")).toContainText("1 unsaved");
    await app.button(`Discard local edits to ${F}`).click();
    await app.button("Discard edits").click();
    await expect(app.page.getByRole("contentinfo")).not.toContainText("unsaved");
  });
  test("keeps a draft when the page reloads", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(9, "\n      *    DRAFT");
    await expect(app.page.getByRole("contentinfo")).toContainText("1 unsaved");
    await app.page.reload();
    await expect(app.page.getByRole("contentinfo")).toContainText("1 unsaved", { timeout: 20_000 });
    await app.openFile(F);
    await expect(app.editor).toContainText("DRAFT");
  });
  test("creates, renames and deletes files", async ({ app }) => {
    const { page } = app;
    await app.open("banking");
    const tree = page.getByRole("tree", { name: "Project files" });
    const settled = async () => {
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(app.composer).toBeEnabled({ timeout: 20_000 });
    };
    await app.button("New file").click();
    await page.getByRole("radio", { name: "Copybook" }).check();
    await page.locator("#file-name").fill("LIMITS");
    await app.button("Create file").click();
    await settled();
    await expect(tree.getByTitle("copybooks/LIMITS.cpy")).toBeVisible();
    await tree.getByTitle("copybooks/LIMITS.cpy").click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Rename/ }).click();
    await page.locator("#file-name").fill("BOUNDS");
    await app.button("Rename file").click();
    await settled();
    await expect(tree.getByTitle("copybooks/BOUNDS.cpy")).toBeVisible();
    await tree.getByTitle("copybooks/BOUNDS.cpy").click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Delete/ }).click();
    await app.button("Delete BOUNDS.cpy").click();
    await settled();
    await expect(tree.getByTitle("copybooks/BOUNDS.cpy")).toHaveCount(0);
    expect(await content(app, "copybooks/BOUNDS.cpy")).toBeNull();
    // A main program of the job cannot be deleted: the menu says why.
    await tree.getByTitle("src/PROCESS.cbl").click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: /^Delete/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
  test("does not overwrite a revision saved in another tab", async ({ app }) => {
    await app.open("banking");
    await app.openFile(F);
    await app.type(9, "\n      *    MINE");
    const { revision } = (await (
      await app.page.request.get("/api/projects/banking/ai/v1/status")
    ).json()) as { revision: string };
    const original = (await content(app, F))!;
    const other = await app.page.request.put("/api/projects/banking/workspace/files", {
      data: { revision, changes: { [F]: original.replace("GOBACK.", "GOBACK.\n      *  THEIRS") } },
    });
    expect(other.ok()).toBe(true);
    await app.page.keyboard.press("Control+s");
    await expect(app.button("Download edits").first()).toBeVisible();
    const now = await content(app, F);
    expect(now).toContain("THEIRS");
    expect(now).not.toContain("MINE");
  });
});

test.describe("interface", () => {
  test("every listed shortcut works", async ({ app }) => {
    const { page } = app;
    const key = (k: string) => page.keyboard.press(k);
    await app.open("banking");
    const side = page.getByRole("complementary", { name: "Sidebar" });
    await key("Control+b");
    await expect(side).toHaveCount(0);
    await key("Control+b");
    await expect(side).toBeVisible();
    await key("Control+j");
    await expect(app.panel).toBeVisible();
    await key("Control+j");
    await expect(app.panel).toHaveCount(0);
    await key("Control+/");
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(sheet.locator("dt")).toHaveCount(13);
    await key("Escape");
    await expect(sheet).toHaveCount(0);
    await key("Control+l");
    await expect(app.composer).toBeFocused();
    await key("Control+Shift+f");
    await expect(page.getByRole("textbox", { name: "Search the project" })).toBeFocused();
    await app.openFile("src/WITHDRAW.cbl"); // Ctrl+P
    await app.editor.getByText("SUBTRACT").first().click();
    await key("Control+k");
    const inline = page.getByRole("textbox", { name: "Describe the change" });
    await expect(inline).toBeFocused();
    await key("Escape");
    await expect(inline).toHaveCount(0);
    await app.editor.getByText("SUBTRACT").first().click();
    await key("Control+Shift+i");
    await expect(side).toContainText("Impact chart");
    // Explain and Tests ask the AI, so they ask for consent first.
    const consent = page.getByRole("dialog", { name: "Share code with the AI provider?" });
    for (const k of ["Control+Shift+e", "Control+Shift+t"]) {
      await app.editor.getByText("SUBTRACT").first().click();
      await key(k);
      await expect(consent).toBeVisible();
      await app.button("Cancel", consent).click();
    }
    expect(await app.aiCalls()).toBe(0);
  });
  test("remembers the light and dark themes", async ({ app }) => {
    await app.open("banking");
    await app.activity("Settings");
    for (const theme of ["Dark", "Light"]) {
      await app.page.getByRole("radio", { name: theme }).click();
      await expect(app.page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
      await app.page.reload();
      await expect(app.page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
      await expect(app.composer).toBeEnabled({ timeout: 20_000 });
    }
  });
  test("fits a narrow window", async ({ app }) => {
    await app.page.setViewportSize({ width: 800, height: 700 });
    await app.page.goto("/?project=banking");
    await app.button("Show AI assistant").click();
    await expect(app.composer).toBeEnabled({ timeout: 20_000 });
    const overflow = await app.page.evaluate("document.documentElement.scrollWidth - innerWidth");
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("welcome", () => {
  test.use({ setup: { native: true } });
  test("keeps pre-welcome payroll tabs when opening an explicit project link", async ({ app }) => {
    const { page } = app;
    await page.goto("/");
    await page.evaluate(() => {
      const file = "file:src/FORM16.cbl";
      localStorage.setItem("ide.tabs", JSON.stringify([file]));
      localStorage.setItem("ide.activeTab", JSON.stringify(file));
    });
    await page.goto("/?project=payroll");
    await expect(page.getByRole("tab", { name: /FORM16.cbl/ }).first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("heading", { name: "Welcome to CobaltAssist" })).toHaveCount(0);
  });
  test("uses real guide images, supports themes and opens both samples from the keyboard", async ({
    app,
  }) => {
    const { page } = app;
    await page.goto("/");
    for (const width of [390, 1366]) {
      await page.setViewportSize({ width, height: 820 });
      for (const theme of ["light", "dark"]) {
        await app.button(theme === "light" ? "Light theme" : "Dark theme").press("Enter");
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect
          .poll(() =>
            page
              .locator("main img")
              .evaluateAll(
                (imgs) =>
                  imgs.filter((i) => (i as { naturalWidth: number }).naturalWidth > 0).length,
              ),
          )
          .toBe(3);
        // Every picture follows the theme, not only the first.
        for (const picture of await page.locator("main img").all())
          await expect(picture).toHaveAttribute("src", new RegExp(`-${theme}\\b`));
        expect(
          await page
            .locator("html")
            .evaluate((el, width) => (el as { scrollWidth: number }).scrollWidth <= width, width),
        ).toBe(true);
      }
    }
    await expect(app.button("Check again")).toBeEnabled();
    await app.button("Check again").click();
    await expect(page.getByRole("region", { name: "Setup" })).toContainText("GnuCOBOL");
    for (const name of ["Payroll", "Banking"]) {
      await page
        .getByRole("link", { name: new RegExp(name + " sample", "i") })
        .first()
        .press("Enter");
      await expect(page).toHaveURL(new RegExp("project=" + name.toLowerCase()));
      await expect(page.getByRole("tree")).toContainText(
        name === "Payroll" ? "TAXSLAB.cpy" : "WITHDRAW.cbl",
      );
      await page.getByRole("link", { name: "CobaltAssist welcome" }).click();
    }
    const recent = page.getByRole("region", { name: "Recent" }).getByRole("link");
    await expect(recent).toHaveCount(2);
    await expect(recent.first()).toHaveAttribute("href", "/?project=banking");
    await recent.first().click();
    await expect(page).toHaveURL(/project=banking/);
  });
  test("opens impact, the banking assistant and the comparison panel without sending a prompt", async ({
    app,
  }) => {
    const { page } = app;
    await page.goto("/");
    await page.getByRole("link", { name: /Trace a change/ }).click();
    await expect(page.getByRole("region", { name: "Hazards" })).toContainText("FORM16");
    await page.goto("/");
    await page.getByRole("link", { name: /Ask for an edit/ }).click();
    await expect(app.composer).toBeVisible();
    await expect(page.getByRole("tab", { name: /WITHDRAW.cbl/ }).first()).toBeVisible();
    await page.goto("/");
    await page.getByRole("link", { name: /Compare results/ }).click();
    await expect(app.panel.getByRole("tab", { name: "Comparison" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("region", { name: "Reviewed sample change" })).toBeVisible();
    expect(await app.aiCalls()).toBe(0);
  });
  test("every control works with the keyboard and the mouse, at both widths and in both themes", async ({
    app,
  }) => {
    test.slow();
    const { page } = app;
    // A project in the Recent list, so that its link is there too.
    await page.goto("/?project=banking");
    await expect(page.getByRole("tree")).toContainText("WITHDRAW.cbl");
    const targets: [region: string, name: RegExp, lands: RegExp][] = [
      ["Start", /Payroll sample/, /project=payroll$/],
      ["Start", /Banking sample/, /project=banking$/],
      ["Get started", /Trace a change/, /start=impact/],
      ["Get started", /Ask for an edit/, /start=ask/],
      ["Get started", /Compare results/, /start=compare/],
      ["Recent", /bank/i, /project=banking$/],
    ];
    for (const [width, theme] of [
      [390, "dark"],
      [1366, "light"],
    ] as const) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto("/");
      if ((await page.locator("html").getAttribute("data-theme")) !== theme)
        await app.button(theme === "dark" ? "Dark theme" : "Light theme").click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.reload(); // Tab starts at the top of a fresh page, and the theme stays.
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(app.button("Check again")).toBeEnabled();
      await expect(page.getByRole("region", { name: "Recent" }).getByRole("link")).not.toHaveCount(
        0,
      );

      // Tab reaches every control, and each shows where the focus is.
      const all = await page.locator("a:visible, button:visible, input").count();
      const seen = new Set<string>();
      for (let i = 0; i < all; i++) {
        await page.keyboard.press("Tab");
        const at = await page.evaluate<{ name: string; outline: string }>(`(() => {
          const el = document.activeElement;
          const box = el.matches("input") ? el.closest("label") : el;
          return { name: el.outerHTML.slice(0, 200), outline: getComputedStyle(box).outlineStyle };
        })()`);
        expect(at.outline, at.name).not.toBe("none");
        seen.add(at.name);
      }
      expect(seen.size).toBe(all);

      for (const kind of ["file", "ZIP", "folder"]) {
        const input = page.getByLabel("Import " + kind);
        const byKey = page.waitForEvent("filechooser");
        await input.press("Enter");
        await byKey;
        const byMouse = page.waitForEvent("filechooser");
        await page.locator("label", { hasText: "Import " + kind }).click();
        await byMouse;
      }
      const asked = () => page.waitForResponse((r) => r.url().endsWith("/readiness"));
      for (const act of ["press", "click"] as const) {
        const answer = asked();
        await (act === "press"
          ? app.button("Check again").press("Enter")
          : app.button("Check again").click());
        await answer;
        await expect(app.button("Check again")).toBeEnabled();
      }
      for (const [region, name, lands] of targets)
        for (const act of ["press", "click"] as const) {
          await page.goto("/");
          const link = page.getByRole("region", { name: region }).getByRole("link", { name });
          // The page drops "start" from its address once it has used it, so look at what is asked for.
          const asksFor = page.waitForRequest((r) => r.isNavigationRequest());
          await (act === "press" ? link.press("Enter") : link.click());
          const address = (await asksFor).url();
          expect(address).toMatch(lands);
          await expect(page.getByRole("navigation", { name: "Activity bar" })).toBeVisible();
          expect(page.url()).toContain(/project=\w+/.exec(address)![0]);
        }
    }
  });
  test("imports ZIP and folder projects, and opens them", async ({ app }, info) => {
    const { page } = app;
    for (const kind of ["ZIP", "folder"]) {
      await page.goto("/");
      const file = page.getByLabel("Import " + kind);
      if (kind === "ZIP")
        await file.setInputFiles({
          name: "bank.zip",
          mimeType: "application/zip",
          buffer: zip(bankFiles.map((f) => [f, readFileSync(join(bank, f))])),
        });
      else {
        const dir = info.outputPath("sources");
        for (const f of bankFiles) {
          mkdirSync(join(dir, f, ".."), { recursive: true });
          writeFileSync(join(dir, f), readFileSync(join(bank, f)));
        }
        await file.setInputFiles(dir);
      }
      await expect(page).toHaveURL(/project=[0-9a-f-]{36}/);
      await expect(page.getByRole("tree")).toContainText("WITHDRAW.cbl");
      await expect(app.status).toHaveText("Compile and run", { timeout: 30_000 });
    }
  });
});
