/**
 * AI on an imported project: it may explain and suggest, only with the user's consent, and nothing about it
 * is cached. Without Docker, as here, its code is never compiled or run, and it can never be accepted. The project imported here is a copy of
 * the bundled Banking sample, and the answers come from a scripted provider, never from a model.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../src/config.js";
import { withoutMargins } from "../src/ai/anchors.js";
import { route } from "../src/ai/sessions.js";
import { projectApp } from "../src/workspace/projects.js";
import { FakeProvider, type Step } from "./fake-provider.js";
import { testEnv } from "./helpers.js";

const bank = join(REPO_ROOT, "examples/banking-system");
// A fresh copy on Windows has \r\n line ends, which would end up between the code and its tags.
const read = (path: string) => readFileSync(join(bank, path), "utf8").replace(/\r\n/g, "\n");
const bankFiles = () =>
  Object.fromEntries(
    ["src", "copybooks", "data"]
      .flatMap((d) => readdirSync(join(bank, d)).map((f) => d + "/" + f))
      .concat("cobalt.json")
      .map((path) => [path, read(path)]),
  );
const interest = "src/INTEREST.cbl";
const rate = "               COMPUTE ACCT-BAL ROUNDED = ACCT-BAL * 1.02";
const suggestion = (originalText = rate, replacement = rate + "5", line = 10): Step => ({
  text: JSON.stringify({
    summary: "Raises the savings rate.",
    warnings: [],
    assumptions: [],
    edits: [
      {
        file: interest,
        startLine: line,
        endLine: line,
        originalText,
        replacement,
        explanation: "Rate",
      },
    ],
  }),
});

async function imported(steps: Step[], files: Record<string, string> = bankFiles()) {
  const { cfg } = testEnv();
  const fake = new FakeProvider(steps);
  // Three scripted attempts should not consume a real 60-second model window.
  const api = request(
    projectApp(
      { ...cfg, COBALT_RUNNER_IMAGE: undefined, LLM_MODELS: ["fake1", "fake2", "fake3"] },
      fake,
    ),
  );
  const { id } = (await api.post("/api/projects").send({ files }).expect(201)).body;
  const project = "/api/projects/" + id;
  const status = (await api.get(project + "/ai/v1/status").expect(200)).body;
  const { revision, workspaceId } = status;
  const v1 = `${project}/ai/v1/workspaces/${workspaceId}`;
  const chat = (
    await api
      .post(v1 + "/conversations")
      .send({ title: "T", revision })
      .expect(201)
  ).body;
  const send = (instruction: string, extra: Record<string, unknown> = {}) =>
    api
      .post(`${v1}/conversations/${chat.id}/messages`)
      .send({ instruction, provider: "fake", revision, ...extra });
  return { api, cfg, fake, id, project, v1, status, revision, send };
}

describe("AI on an imported project", () => {
  it("sends nothing until the request names the provider the user agreed to", async () => {
    const w = await imported([{ text: "Interest is 2% [[S1]]." }]);
    expect(w.status).toMatchObject({ configured: true, provider: "fake", catalogue: [] });
    for (const provider of [undefined, "none", "other"]) {
      const { body } = await w.send("How is interest calculated?", { provider }).expect(403);
      expect(body.code).toBe("consent");
    }
    await w.send("/edit raise the rate", { provider: undefined, scope: [interest] }).expect(403);
    await w.send("/impact ACCT-BAL", { provider: undefined }).expect(200);
    expect(w.fake.calls).toHaveLength(0);

    const { body } = await w.send("How is interest calculated?", { filePath: interest });
    expect(body.text).toContain("Interest is 2%");
    expect(body.citations.length).toBeGreaterThan(0);
    expect(w.fake.calls).toHaveLength(1);
  });

  it("sends only COBOL sources, and caches nothing", async () => {
    const w = await imported([{ text: "One [[S1]]." }, { text: "Two [[S1]]." }]);
    const ask = () => w.send("What does WITHDRAW check?", { filePath: "src/WITHDRAW.cbl" });
    expect((await ask()).body.meta.cached).toBe(false);
    expect((await ask()).body.meta.cached).toBe(false);
    expect(existsSync(join(w.cfg.COBALT_HOME, "projects/workspaces", w.id, "ai-cache"))).toBe(
      false,
    );
    const sent = JSON.stringify(w.fake.calls.map((c) => c.req.messages));
    for (const line of read("data/ACCOUNTS.dat").split("\n").filter(Boolean))
      expect(sent).not.toContain(line.trim());
  });

  it("suggests a change that is never compiled or run without Docker, and never accepted", async () => {
    const w = await imported([suggestion()]);
    const { body } = await w.send("/edit make it 2.5%", { scope: [interest] }).expect(200);
    const { id, changes, compiled, warnings } = body.proposal;
    expect(changes[interest]).toContain("ACCT-BAL * 1.025");
    expect(compiled).toBe("unchecked");
    expect(warnings[0]).toBe("Not compiled: the isolated runner is not set up.");

    const proposal = `${w.v1}/proposals/${id}`;
    for (let i = 0; i < 2; i++) {
      const refused = await w.api
        .post(proposal + "/validate")
        .send({ revision: w.revision })
        .expect(403);
      expect(refused.body.code).toBe("restricted");
    }
    await w.api
      .post(proposal + "/accept")
      .send({ revision: w.revision, runId: "RUN", confirmed: true })
      .expect(409);
    const { revision } = w;
    const intent = { kind: "refactor", description: "Mine", scope: [], expectChange: [] };
    await w.api
      .post(w.project + "/execution/compile")
      .send({ revision })
      .expect(403);
    await w.api
      .post(w.project + "/execution/run")
      .send({ revision, program: "src/PROCESS.cbl", confirmed: true })
      .expect(403);
    await w.api
      .post(w.project + "/execution/validate")
      .send({ revision, changes, intent, confirmed: true })
      .expect(403);
    for (const old of ["/explain", "/change/propose", "/change/validate", "/change/approve"])
      await w.api
        .post(w.project + old)
        .send({})
        .expect(403);
    const readiness = (await w.api.get(w.project + "/ai/v1/readiness").expect(200)).body;
    expect(readiness).toMatchObject({ mode: "analysis", configured: true });
    expect(existsSync(join(w.cfg.COBALT_HOME, "projects/runs"))).toBe(false);
    const { modified } = (await w.api.get(w.project + "/workspace").expect(200)).body;
    expect(modified).toBe(false);
  });

  it("refuses an edit that adds a system call, whether or not Docker is there", async () => {
    const unsafe = suggestion(rate, rate + '\n               CALL "SYSTEM" USING "id"');
    const w = await imported([unsafe, unsafe, unsafe]);
    const { body } = await w.send("/edit make it 2.5%", { scope: [interest] }).expect(422);
    expect(body.error).toContain('CALL "SYSTEM" is not allowed');
  });

  it("explains that a policy has no outputs to check, without asking the AI", async () => {
    const w = await imported([{ text: "Accounts keep 1000 [[S1]]." }]);
    const { body } = await w.send("Raise the minimum", { action: "assertions" }).expect(409);
    expect(body).toMatchObject({ code: "no_outputs" });
    expect(body.error).toContain("ask a question or ask for a change");
    expect(w.fake.calls).toHaveLength(0);
    // The same words in an ordinary question are still a question.
    const asked = await w.send("Which business rules does WITHDRAW apply?").expect(200);
    expect(asked.body.action).toBe("question");
    expect(route({ instruction: "Draft business rules", revision: "R" })).toBe("assertions");
  });

  it("works without cobalt.json", async () => {
    const files = { "INTEREST.cbl": read(interest), "ACCOUNT.cpy": read("copybooks/ACCOUNT.cpy") };
    const w = await imported([{ text: "Interest [[S1]]." }], files);
    await w.send("Explain BANKINT").expect(200);
  });
});

describe("a source with tags outside the code columns", () => {
  const tagged = read(interest)
    .split("\n")
    .map((l, i) => (l ? `CR0${100 + i}${l.slice(6).padEnd(66)}BANK${1000 + i}` : l));
  const file = tagged[9]!;
  const suggest = async (steps: Step[]) => {
    const book = "copybooks/ACCOUNT.cpy";
    const w = await imported(steps, { [interest]: tagged.join("\n"), [book]: read(book) });
    return { w, answer: await w.send("/edit make it 2.5%", { scope: [interest] }) };
  };

  it("shows the model only code, and accepts its exact quote of that code", async () => {
    const { w, answer } = await suggest([suggestion()]);
    expect(answer.status, answer.text).toBe(200);
    const sent = JSON.stringify(w.fake.calls[0]!.req.messages);
    expect(sent).toContain("10|" + rate);
    expect(sent).not.toMatch(/CR0109|BANK1009/);
    const { changes, edits, warnings } = answer.body.proposal;
    const after = changes[interest].split("\n");
    expect([after[8], after[9], after[10]]).toEqual([tagged[8], rate + "5", tagged[10]]);
    expect(after).toHaveLength(tagged.length);
    expect(edits[0].originalText).toBe(file);
    expect(warnings.join()).toContain("Changed lines lose their tags");
  });

  it("accepts a quote with the tags, and still refuses one with other code", async () => {
    const whole = await suggest([suggestion(file, file.replace("1.02 ", "1.025"))]);
    expect(whole.answer.body.proposal.changes[interest].split("\n")[9]).toBe(rate + "5");
    const wrong = suggestion(rate.replace("1.02", "1.03"));
    const { answer } = await suggest([wrong, wrong, wrong]);
    expect(answer.status).toBe(422);
    expect(answer.body.error).toContain("Anchor mismatch");
  });
});

describe("text outside the code columns", () => {
  const file = ["CR0001 PROCEDURE DIVISION.".padEnd(72) + "PAYR0010", "       100-A.", "000300 X."];
  const code = "     MOVE 1 TO WS-A.";
  it("is dropped only where it looks like the file's own", () => {
    for (const l of ["CR0002" + code.padEnd(66) + "PAYR0015", "000200" + code, "      " + code])
      expect(withoutMargins(file, l)).toBe("      " + code);
    for (const l of [`           DISPLAY "${"X".repeat(60)}"`, "FIX" + code, "MOVE A TO B."])
      expect(withoutMargins(file, l)).toBe(l);
  });
  it("is left alone in files that are clean or not in fixed format", () => {
    const line = "CR0002" + code;
    expect(withoutMargins(["       100-A."], line)).toBe(line);
    expect(withoutMargins(["PROCEDURE DIVISION.", "CR0001 X"], line)).toBe(line);
    expect(withoutMargins(["05 AMT PIC 9."], "05 AMT PIC 99.")).toBe("05 AMT PIC 99.");
    // Code that runs past column 72 is not a tag, so the model still sees it.
    const long = "           MOVE " + "A".repeat(60);
    expect(withoutMargins([long], long)).toBe(long);
  });
});
