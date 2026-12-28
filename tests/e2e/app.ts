/** Page helpers for the browser tests: one fresh server state per test, and the steps people repeat. */
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import type { DatasetResult } from "@cobalt/core";
import { CHANGES_NOTHING } from "./edits.js";
import type { Scripted, Setup } from "./server.js";

const SERVER = `http://127.0.0.1:${process.env.E2E_PORT ?? 8797}`;

export interface Assessment {
  verdict: string;
  compiled: boolean;
  executed: boolean;
  regression: string;
  business: string;
  result: {
    runId: string;
    executionMode: string;
    changedFiles: string[];
    characterization?: {
      counts: {
        total: number;
        unchanged: number;
        expected: number;
        unexpected: number;
        missingExpected: number;
      };
      datasets: DatasetResult[];
    };
  };
}

async function control<T = unknown>(name: string, data: unknown = {}): Promise<T> {
  const r = await fetch(`${SERVER}/__test/${name}`, { method: "POST", body: JSON.stringify(data) });
  if (!r.ok) throw new Error(`${name}: ${await r.text()}`);
  return (await r.json()) as T;
}

export class App {
  /** Console messages and page errors that a test did not expect. */
  readonly problems: string[] = [];
  constructor(readonly page: Page) {
    page.on("pageerror", (e) => this.problems.push("page error: " + e.message));
    page.on("console", (m) => {
      // Chrome logs every refused request by itself; tests check those answers on the page.
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource"))
        this.problems.push("console: " + m.text());
    });
  }
  setup = (s: Setup) => control("reset", s);
  script = (...steps: Scripted[]) => control("script", steps);
  /** Requests that reached the (scripted) AI provider. */
  aiCalls = async () => (await control<{ calls: number }>("state")).calls;
  hold = () => control("hold");
  release = () => control("release");

  readonly button = (name: string | RegExp, within: Page | Locator = this.page) =>
    within.getByRole("button", { name, exact: typeof name === "string" });
  get status() {
    return this.page.getByRole("banner").getByRole("button", {
      name: /execution|samples only|unavailable|Runner|Analysis|unknown|Compile and run/i,
    });
  }
  get chat() {
    return this.page.getByRole("region", { name: "AI assistant", exact: true });
  }
  get composer() {
    return this.page.getByRole("textbox", { name: "Message the AI assistant" });
  }
  get proposal() {
    return this.page.getByRole("region", { name: "AI change proposal" });
  }
  get panel() {
    return this.page.getByRole("region", { name: "Panel", exact: true });
  }
  get editor() {
    return this.page.locator(".monaco-editor").first();
  }

  async open(project: string, isolated = true) {
    await this.page.goto(`/?project=${project}`);
    await expect(this.composer).toBeEnabled({ timeout: 20_000 });
    if (isolated) await expect(this.status).toHaveText("Isolated execution", { timeout: 30_000 });
  }
  async openFile(path: string) {
    await this.page.keyboard.press("Control+p");
    const dialog = this.page.getByRole("dialog", { name: "Open a file" });
    await dialog.getByRole("combobox").fill(path);
    await dialog.getByRole("option").first().click();
    await expect(this.tab(path)).toHaveAttribute("aria-selected", "true");
    await expect(this.editor).toBeVisible();
  }
  tab = (path: string) =>
    this.page
      .getByRole("tablist", { name: "Open editors" })
      .getByRole("tab")
      .filter({ hasText: path.split("/").pop()! })
      .first();
  activity = (name: string) =>
    this.page
      .getByRole("navigation", { name: "Activity bar" })
      .getByRole("button", { name })
      .click();
  /** Sends a message, and allows the provider the first time it asks. */
  async ask(text: string, allow = true) {
    await this.composer.fill(text);
    // After a lone /command or a trailing @file, Enter picks from the list instead of sending.
    if (await this.chat.getByRole("listbox").first().isVisible())
      await this.button("Send", this.chat).click();
    else await this.composer.press("Enter");
    if (!allow) return;
    const consent = this.page.getByRole("dialog", { name: "Share code with the AI provider?" });
    const stop = this.button("Stop generating");
    await expect(
      consent
        .or(stop)
        .or(this.composer.and(this.page.locator(":empty")))
        .first(),
    )
      .toBeVisible()
      .catch(() => undefined);
    if (await consent.isVisible()) await this.button("Allow for this project", consent).click();
  }
  get ruleCard() {
    return this.page.getByRole("region", { name: "What should this edit change?" });
  }
  /** The same card for a rule asked for with /policy. */
  get policyCard() {
    return this.page.getByRole("region", { name: "What is the business rule?" });
  }
  /** The outputs and inputs that the server offers for rules. */
  async lists(project: string) {
    const r = await this.page.request.get(`/api/projects/${project}/ai/v1/status`);
    return (await r.json()) as {
      catalogue: { name: string; report: boolean; fields: { name: string }[] }[];
    };
  }
  /** Asks for an edit whose rule card is answered with `choice`; `replies` are what the AI then writes. */
  async askEdit(text: string, replies: string[], choice = "Skip") {
    await this.script(...[CHANGES_NOTHING, ...replies].map((text) => ({ text })));
    await this.ask(text);
    await this.button(choice, this.ruleCard).click();
  }
  /** Validates the open proposal in Docker and returns what the server answered. */
  async validate(): Promise<Assessment> {
    const answer = this.page.waitForResponse(
      (r) => /\/proposals\/[^/]+\/validate/.test(r.url()) && r.request().method() === "POST",
      { timeout: 60_000 },
    );
    await this.button(/^Validate( again)?$/, this.proposal).click();
    const r = await answer;
    expect(r.status(), await r.text()).toBe(200);
    await expect(this.proposal.getByText("Waiting for the server")).toBeHidden();
    return (await r.json()) as Assessment;
  }
  /** Adds text at the end of a line. The indent that the editor gives a new line is replaced. */
  async type(line: number, text: string) {
    await this.editor.locator(".view-line").first().click();
    await this.page.keyboard.press("Control+Home");
    for (let i = 1; i < line; i++) await this.page.keyboard.press("ArrowDown");
    await this.page.keyboard.press("End");
    const [same, ...added] = text.split("\n");
    if (same) await this.page.keyboard.insertText(same);
    for (const line of added) {
      await this.page.keyboard.press("Enter");
      await this.page.keyboard.press("Shift+Home");
      await this.page.keyboard.insertText(line);
    }
  }
}

export const test = base.extend<{ app: App; setup: Setup }>({
  setup: [{}, { option: true }],
  app: async ({ page, setup }, use) => {
    const app = new App(page);
    await app.setup(setup);
    await use(app);
    await app.release();
    expect(app.problems, "errors in the browser console").toEqual([]);
  },
});
export { expect };
