// Run only against a disposable demo instance. This approves the tested change and resets it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
const require = createRequire(import.meta.url);
const { chromium } = require("../.cobalt/browser/node_modules/playwright-core");
const base = "http://127.0.0.1:5174";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (let i = 1; i <= 2; i++) {
    const start = performance.now();
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(20000);
    const button = (name) => p.getByRole("button", { name, exact: true }).first();
    const click = (name) => button(name).click();
    async function step(name, path) {
      const [response] = await Promise.all([
        p.waitForResponse((r) => r.url() === base + "/api/" + path, { timeout: 120000 }),
        click(name),
      ]);
      assert.ok(response.ok(), path + " returned " + response.status());
      if (response.headers()["content-type"]?.includes("event-stream")) {
        const events = (await response.text()).split("\n\n");
        const done = events.find((e) => e.startsWith("event: done"));
        assert.ok(done, "No completion event for " + path);
        return JSON.parse(done.split("data: ")[1]);
      }
      return response.json();
    }
    const main = p.locator("main");
    const read = async (side, path) =>
      (await (await p.request.get(base + "/api/files/content", { params: { side, path } })).json())
        .content;
    await p.goto(base);
    await p.locator(".react-flow__node").first().waitFor();
    const files = ["copybooks/TAXSLAB.cpy", "src/FORM16.cbl"];
    for (const f of files) assert.equal(await read("working", f), await read("baseline", f));
    const answer = await step("How is monthly TDS computed?", "explain");
    assert.ok(
      answer.verification.verified && answer.verification.citations.length,
      "Check explanation citations",
    );
    console.log(
      "Run",
      i,
      "verified citations",
      answer.verification.citations.length,
      answer.meta.cached ? "cached" : "live",
    );
    await p.getByRole("tab", { name: /Data dictionary/i }).click();
    await p
      .getByRole("button", { name: /TAX-SLAB/ })
      .first()
      .click();
    const panel = p.locator('section[aria-label="Side panel"]');
    await panel.getByText("0.3000", { exact: true }).first().waitFor();
    assert.equal(await panel.locator("tbody tr").count(), 7);
    await click("Change");
    const intent = await step("Generate intent", "change/intent");
    assert.deepEqual(intent.issues, []);
    assert.ok(intent.intent.scope.some((x) => x.op === ">" && x.value === "3000000"));
    await click("Inspect TAXSLAB impact");
    for (const line of [55, 73])
      await panel
        .getByRole("button", { name: "FORM16.cbl:" + line, exact: true })
        .first()
        .waitFor();
    for (const program of ["TAXCALC", "FORM16", "PAYROLL", "PAYRPT"])
      await panel.getByText(program, { exact: true }).first().waitFor();
    await p.screenshot({ path: ".cobalt/impact-" + i + ".png" });
    await click("Load developer draft");
    await p.locator(".monaco-diff-editor").first().waitFor();
    const draft = await step("Validate", "change/validate");
    assert.equal(draft.result.verdict, "needs-review");
    assert.equal(draft.result.coverage.candidate.hit, 22);
    assert.equal(
      draft.result.characterization.datasets.find((d) => d.dataset === "FORM16OUT").counts
        .missingExpected,
      4,
    );
    await button("Approve").waitFor();
    assert.ok(await button("Approve").isDisabled());
    console.log("Draft", draft.result.verdict, "FORM16 missing 4, approval locked");
    const proposal = await step("Propose change", "change/propose");
    assert.deepEqual(Object.keys(proposal.changes).sort(), files);
    assert.ok(proposal.results.every((x) => x.status !== "rejected"));
    for (const f of files) await click(f);
    const out = await step("Validate", "change/validate");
    assert.equal(out.result.verdict, "pass");
    const counts = out.result.characterization.counts;
    assert.deepEqual(
      [counts.total, counts.expected, counts.unexpected, counts.missingExpected],
      [89, 9, 0, 0],
    );
    assert.deepEqual(out.result.coverage.candidate, { hit: 22, total: 22, missed: [] });
    assert.deepEqual(Object.keys(out.proposal.changes).sort(), files);
    await main.getByText(/Paragraph coverage/).waitFor();
    console.log(
      "Proposal",
      out.proposal.meta.model,
      out.proposal.meta.cached ? "cached" : "live",
      "89 compared, 9 expected, 0 unexpected, 0 missing",
      out.result.coverage.candidate,
    );
    await click("Approve");
    await p.getByText("Download evidence").waitFor();
    const text = await main.locator("pre").innerText();
    for (const section of [
      "## Impact",
      "## Paragraph coverage",
      "## Compilation",
      "## Characterization",
      "Model:",
    ])
      assert.ok(text.includes(section), section);
    for (const f of files) assert.equal(await read("working", f), out.proposal.changes[f]);
    p.once("dialog", (d) => d.accept());
    await Promise.all([p.waitForEvent("load"), click("Reset demo workspace")]);
    await button("Change").waitFor();
    for (const f of files) assert.equal(await read("working", f), await read("baseline", f));
    assert.deepEqual(errors, []);
    console.log(
      "Approved",
      out.result.runId,
      "and reset in",
      ((performance.now() - start) / 1000).toFixed(1),
      "s",
    );
    await p.close();
  }
} finally {
  await browser.close();
}
