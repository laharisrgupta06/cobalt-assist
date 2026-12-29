<div align="center">

<img src="docs/images/logo.svg" alt="" width="72">

# CobaltAssist

**See what a COBOL change touches, make it with AI, and test it on the real programs before you accept it.**

[Interactive tour](https://laharisrgupta06.github.io/cobalt-assist/) · [Watch it work](#watch-it-work) · [Screenshots](#screenshots) · [Find the bug](#find-the-bug) · [Click through the app](#click-through-the-app) · [How it works](#how-it-works) · [Run it](#run-it) · [Limits](#limits)

</div>

## Watch it work

![Six real screens: the dependency map, the reach of the tax table, a cited answer, an AI edit as a diff, its Docker validation, and a change that compiles but misses four records](docs/images/demo.gif)

CobaltAssist is a browser IDE for COBOL projects. It reads the programs, copybooks and data files, draws how they
connect, answers questions with links to the source lines, and proposes edits as diffs. Then it compiles the old and the
new version, runs both on the same data and compares every output field. A person makes the final decision.

### Pick a starting point

| You want to | Go to |
| --- | --- |
| Try the idea without installing anything | [Find the bug](#find-the-bug), a one-minute puzzle on this page |
| Play with the change yourself | The [interactive tour](https://laharisrgupta06.github.io/cobalt-assist/), which runs in your browser |
| See the screens | [Screenshots](#screenshots), or [click through the app](#click-through-the-app) with notes |
| Understand the design | [How it works](#how-it-works) |
| Start it on your machine | [Run it](#run-it) |
| Read the details | [Documentation index](docs/README.md) |

## Screenshots

Real screens from 26 and 29 December 2026. Click one to see it full size.

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/welcome-page-dark.png"><img src="docs/images/welcome-page-dark.png" alt="The welcome page with the two samples, the import buttons, a short guide and the state of the setup"></a><br>
      <b>Welcome page:</b> open a sample, or import your own code
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/rule-card.png"><img src="docs/images/rule-card.png" alt="A card next to WITHDRAW.cbl that asks which records an edit should change and what they must become"></a><br>
      <b>Rule card:</b> agree on the result before any code is written
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/rule-validate.png"><img src="docs/images/rule-validate.png" alt="A passed validation of the savings rule: 10 outputs compared, 8 unchanged and 2 expected"></a><br>
      <b>Checked against the rule:</b> only the two agreed records changed
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/import-run.png"><img src="docs/images/import-run.png" alt="An imported program that was compiled and run in Docker, with its output"></a><br>
      <b>Import and run:</b> your own program, compiled and run in Docker
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/impact-dark.png"><img src="docs/images/impact-dark.png" alt="Impact of the TAXSLAB copybook shown on the dependency map, with two high hazards in FORM16"></a><br>
      <b>Impact:</b> everything the tax table reaches
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/trace.png"><img src="docs/images/trace.png" alt="The monthly basic salary traced through FORM16 to the total tax on Form 16"></a><br>
      <b>Field trace:</b> where one salary field ends up
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/explain.png"><img src="docs/images/explain.png" alt="An answer about the rebate rule in TAXCALC next to the source code"></a><br>
      <b>Explain:</b> an AI answer with a checked source link
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/edit.png"><img src="docs/images/edit.png" alt="An AI proposal shown as a red and a green line inside TAXCALC"></a><br>
      <b>Edit:</b> an AI change as a diff inside the editor
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/validate.png"><img src="docs/images/validate.png" alt="A passed validation of the AI proposal that ran in Docker"></a><br>
      <b>Validate:</b> 83 outputs compared in Docker, none changed
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/missing.png"><img src="docs/images/missing.png" alt="The comparison lists four FORM16OUT records as missing-expected"></a><br>
      <b>Compare:</b> four Form 16 records that should have changed
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/test-edits.png"><img src="docs/images/test-edits.png" alt="A hand-made change to the rebate limit tested on PAYROLL only: 44 outputs compared, 4 unexpected"></a><br>
      <b>Test your own edit:</b> one program, before you save
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/dictionary.png"><img src="docs/images/dictionary.png" alt="Dictionary entry for LK-TAX-ANN with the paragraphs that read and write it"></a><br>
      <b>Data dictionary:</b> size, meaning, readers and writers of a field
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/search.png"><img src="docs/images/search.png" alt="Search results for REBATE with the matching paragraph open in the editor"></a><br>
      <b>Search:</b> names and text across the project
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/projects.png"><img src="docs/images/projects.png" alt="The project window with the payroll and banking samples and the import buttons"></a><br>
      <b>Projects:</b> two samples, or import your own
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/images/banking.png"><img src="docs/images/banking.png" alt="Dependency map of the banking sample"></a><br>
      <b>Banking sample:</b> a second system to explore
    </td>
    <td width="50%" valign="top">
      <a href="docs/images/impact-light.png"><img src="docs/images/impact-light.png" alt="The impact view in the light theme"></a><br>
      <b>Light theme:</b> the same map for a bright room
    </td>
  </tr>
</table>

## Find the bug

The bundled sample is a payroll system. One copybook, `TAXSLAB`, holds the income tax table. The request is short:

> Add a new 35% tax slab for annual taxable income above ₹30,00,000. Nothing else changes.

```mermaid
flowchart LR
    EMP[("EMPLOYEES")] --> PAYROLL["PAYROLL"]
    EMP --> FORM16["FORM16"]
    PAYROLL -->|calls| TAXCALC["TAXCALC"]
    PAYROLL --> SLIPS[("PAYSLIPS")]
    SLIPS --> PAYRPT["PAYRPT"] --> DEPT[("DEPTRPT")]
    FORM16 --> F16[("FORM16OUT")]
    TAXCALC -.->|copies| TAXSLAB{{"TAXSLAB: the tax table"}}
    FORM16 -.->|copies| TAXSLAB

    classDef program fill:#dfe9ff,stroke:#2858ce,color:#14223b
    classDef data fill:#dcf1ee,stroke:#007266,color:#14223b
    classDef copy fill:#f7ecd4,stroke:#7a5418,color:#14223b
    class PAYROLL,TAXCALC,PAYRPT,FORM16 program
    class EMP,SLIPS,DEPT,F16 data
    class TAXSLAB copy
```

A developer adds the row to `TAXSLAB` and raises its row count from 7 to 8. All four programs compile without an error.

**Is the change finished? Open the answer you would give.**

<details>
<summary>Yes. The table is shared, so every program gets the new slab.</summary>

<br>

That is what the compiler suggests too. The payslips do change correctly for everyone above ₹30,00,000. The
yearly tax statement, Form 16, does not change for any of them. Try another answer.

</details>

<details>
<summary>No. TAXCALC still calculates the old tax.</summary>

<br>

`TAXCALC` is fine. It loops until `TAX-SLAB-COUNT`, which the developer updated:

```cobol
PERFORM 2100-TAX-ONE-SLAB
    VARYING SLAB-IX FROM 1 BY 1
    UNTIL SLAB-IX > TAX-SLAB-COUNT
```

Try the other program that copies the table.

</details>

<details>
<summary>No. FORM16 has its own copy of the calculation.</summary>

<br>

Correct. `FORM16` repeats the slab loop with the number 7 typed in, at
[lines 55 and 73](demo-repo/src/FORM16.cbl#L54-L55):

```cobol
PERFORM SLAB-CALC
    VARYING SLAB-IX FROM 1 BY 1 UNTIL SLAB-IX > 7
```

It never reaches row 8. Employee `E10016` should owe ₹6,90,300 for the year, and Form 16 still says ₹6,63,000.

</details>

<details>
<summary><b>Show what CobaltAssist reports</b></summary>

<br>

CobaltAssist finds this twice. Before the edit, the impact view marks both lines in `FORM16` as high hazards. After the
edit, the comparison reports the records that should have changed and did not:

| Version of the change | Compiles | Outputs compared | Expected changes | Missing changes | Verdict |
| --- | --- | ---: | ---: | ---: | --- |
| Tax table only | yes | 89 | 5 | **4** | Needs review |
| Tax table and `FORM16` | yes | 89 | 9 | 0 | Pass |

Both versions are hand-written test patches, not AI output. Run `pnpm demo:verify` to get the same numbers on your machine.
The tax rules are simplified, the budget is hypothetical and the employees are fictional.

</details>

## Click through the app

The same screens one at a time, with notes on how each one works. Open the ones you want.

<details>
<summary><b>Welcome page:</b> where do I start?</summary>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/welcome-page-dark.png">
  <img src="docs/images/welcome-page-light.png" alt="The welcome page: two samples, three import buttons, recent projects, a guide in three steps, and the state of the AI, Docker and GnuCOBOL">
</picture>

Open the payroll or banking sample, import your own COBOL, or follow the three steps under **Get started**. **Setup** shows
whether the AI key, the Docker runner and GnuCOBOL are ready.

</details>

<details open>
<summary><b>Impact:</b> what does this copybook reach?</summary>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/impact-dark.png">
  <img src="docs/images/impact-light.png" alt="Impact of TAXSLAB: 135 affected items, 4 programs, 11 hazards of which 2 are high, shown on the dependency map">
</picture>

Filled is what you picked, a solid border is a direct link, a dashed border is further away and hatching is a hazard. The
list on the left gives the path to each item. No AI is involved, so the same code always gives the same answer.

</details>

<details>
<summary><b>Trace a field:</b> where does this value go?</summary>

<br>

![EMP-BASIC-MON traced through FORM16 to twelve other fields, ending at the total tax on Form 16](docs/images/trace.png)

Type a field name above the map. Here the monthly basic salary reaches twelve other fields, and one of them is the total
tax on Form 16. Click a field or an arrow to open its source line. A dashed arrow is a possible effect, for example
through an `IF`. No AI is involved here either.

</details>

<details>
<summary><b>Explain:</b> ask in plain English and check the source</summary>

<br>

![An answer about the rebate rule in TAXCALC with a green, checked link to TAXSLAB.cpy lines 1 to 29](docs/images/explain.png)

The app checks each file and line range that the AI cites. A green link opens the lines. An answer without a source that
passes the check is labelled "sources unverified". The footer names the model, and says if an answer came from the cache.

</details>

<details>
<summary><b>Edit:</b> review the change as a diff</summary>

<br>

![An AI proposal shown as a red and a green line inside TAXCALC, with Reject, Revise and Validate buttons](docs/images/edit.png)

Ask in the chat, or select lines and press <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>Cmd</kbd>+<kbd>K</kbd> on a Mac). An edit has to quote the exact lines it
replaces, and the app keeps COBOL's fixed columns intact. Your files stay as they are until you decide.

</details>

<details>
<summary><b>Rule card:</b> say what should change before any code is written</summary>

<br>

![The rule card for a savings limit: account kind S, transaction W and a balance below 1000.00 must become REJECT with the original balance](docs/images/rule-card.png)

This is the banking sample, asked to reject savings withdrawals that would leave less than 1000.00. The AI first turns the
request into a rule: which records it covers, what each field must become, and which fields may change. Correct it if
needed, then choose **Confirm and write the change**. For a rename or a similar edit, choose **Nothing should change**.

![The AI edit for the confirmed rule, shown as a diff in WITHDRAW.cbl](docs/images/rule-edit.png)

The rule and the edit are real answers from `openai/gpt-oss-120b`. They were saved earlier that day and replayed for these
pictures, which is why the footer says "cached".

</details>

<details>
<summary><b>Validate:</b> run the old and the new programs side by side</summary>

<br>

![A passed validation that ran in Docker: 83 outputs compared, 83 unchanged](docs/images/validate.png)

Both versions run in separate Docker containers on the same inputs, including generated values around the limits in the
code. This edit only rewrote a condition, so all 83 outputs had to stay the same, and they did. "Accept validated change"
appears after a passing run. If a run fails, the AI can try a repair, at most twice.

![The savings rule passes: 10 outputs compared, 8 unchanged, 2 expected and none unexpected](docs/images/rule-validate.png)

When a result is meant to change, the run is checked against the rule you confirmed. Here accounts 0003 and 0009 had to
become `REJECT` and keep their 2,000.00, and the other eight had to stay the same. Any other change, or an agreed change
that is missing, fails the run.

</details>

<details>
<summary><b>Compare:</b> find what should have changed and did not</summary>

<br>

![The comparison lists four FORM16OUT records as missing-expected](docs/images/missing.png)

This is the bug from the puzzle. A normal test looks for unexpected differences. This one also knows which records the
request should affect, and reports the four that stayed the same.

</details>

<details>
<summary><b>Test your own edit:</b> no AI needed</summary>

<br>

![The rebate limit raised to 1300000 in TAXSLAB, tested on PAYROLL only: 44 outputs compared and 4 unexpected changes](docs/images/test-edits.png)

Edit a file, say what should change, and run the old and the new version before you save. In this run the rebate limit went
from ₹12,00,000 to ₹13,00,000 while the test said "nothing in the output" should change. It reports the four payslips that
did. You can test the whole project or one program, and the result names the programs that were left out.

</details>

<details>
<summary><b>Look things up:</b> data dictionary and search</summary>

<br>

![Dictionary entry for LK-TAX-ANN: 9 integer and 2 decimal digits, 11 bytes, two readers and two writers](docs/images/dictionary.png)

The dictionary turns a `PIC` clause into plain words and lists the paragraphs that read and write the field.

![Search results for REBATE: five symbols and eighteen text matches](docs/images/search.png)

Search finds paragraphs, fields and plain text. <kbd>Ctrl</kbd>+<kbd>P</kbd> opens a file by name.

</details>

<details>
<summary><b>Another project:</b> the banking sample, or your own code</summary>

<br>

![Dependency map of the banking sample with four programs, three copybooks and three datasets](docs/images/banking.png)

![The project window with both samples, Import file, Import ZIP and Import folder](docs/images/projects.png)

Import a ZIP or a folder to get the map, impact, data dictionary and editor on your own fixed-format COBOL. The AI can
explain it and suggest edits after you allow it for that project.

**Import file** takes one program, or a program with its copybooks. With the isolated runner on (`pnpm setup:runner`),
**Compile** checks the saved code and **Run program** runs one of its programs, both in the **Execution and tests** view.
Imported code is compiled and run only in Docker, without network access. It gets no data files and no typed input, and
its results are not compared. Without Docker you can still explore and edit it. To try it, import
`examples/tiny/HELLO.COB`:

![HELLO.COB after an import: compiled, run in Docker, and its output "Hello from a new project"](docs/images/import-run.png)

A program stops after 10 seconds. One that makes system calls, or picks a program or file name while it runs, is refused
with the line that does it.

</details>

<details>
<summary><b>Fix:</b> repair code that does not compile</summary>

<br>

Type `/fix` in the chat. What it does depends on what is open:

| Situation | What `/fix` does |
| --- | --- |
| The saved code does not compile | Sends the compiler's errors and the lines that changed, and compiles the repair before you see it |
| A change is under review | Repairs that change, using the test results |
| The code compiles | Treats the problem you describe as an edit, with its rule card. Asks what is wrong if you typed nothing |

**Validate** compares a repair of broken code with your last saved version that did compile.

</details>

<details>
<summary><b>Chat commands</b></summary>

<br>

| Command | What it does | Uses AI |
| --- | --- | --- |
| `/explain` | Explains code or behaviour, with sources | yes |
| `/edit` | Shows what should change for you to confirm, then changes the selected code or files | yes |
| `/refactor` | Restructures code without changing what it does | yes |
| `/generate` | Writes a new file such as `@copybooks/NAME.cpy`. Asks for a name if you give none | yes |
| `/impact` | Lists what a change would affect | no |
| `/test` | Suggests tests in words. **Test your edits** is what runs | yes |
| `/policy` | Turns a business rule into a rule card that you approve. Writes code only when you ask | yes |
| `/fix` | Repairs saved code that does not compile, a failed proposal, or a problem you describe | yes |

Type `@` to attach a file. A message without a command works too. If a command needs a file or a description, the chat says
what is missing and sends nothing to the AI.

</details>

## How it works

One rule decides the design: **the AI writes text, and ordinary programs establish the facts.**

| Question | Answered by |
| --- | --- |
| Which programs use this field? | The parser and the dependency graph |
| What does this paragraph do? | AI, with source lines that the app checks |
| What should the change do? | You, on a rule card that the AI drafts |
| How should the code change? | AI, as a diff |
| Does it compile? | GnuCOBOL 3.2 |
| Did the results change, and were they meant to? | The old and new programs, compared field by field |
| Do we keep it? | You |

### The path of a change

```mermaid
flowchart TD
    A["You describe a change"] --> B["Find the related code<br/>in the dependency graph"]
    B --> C{"AI allowed for<br/>this project?"}
    C -->|no| X["Nothing is sent"]
    C -->|yes| L["AI drafts a rule:<br/>what should change"]
    L --> M["You correct and<br/>confirm the rule"]
    M --> D["AI proposes edits"]
    D --> E{"Quoted lines match<br/>the real source?"}
    E -->|no| R["Refused with a reason"]
    E -->|yes| P{"Compiles<br/>in Docker?"}
    P -->|"no, try again"| D
    P -->|yes| F["You review the diff"]
    F --> G["Compile and run<br/>old and new in Docker"]
    G --> H{"Results as<br/>expected?"}
    H -->|no| I["Repair, revise or reject"]
    I --> F
    H -->|yes| J["You accept it"]
    J --> K["Saved as a new revision<br/>with an evidence report"]

    classDef ai fill:#f7ecd4,stroke:#7a5000,color:#14223b
    classDef person fill:#dfe9ff,stroke:#2858ce,color:#14223b
    classDef check fill:#e3f0e6,stroke:#2b6a3c,color:#14223b
    classDef stop fill:#f8e8e6,stroke:#8c2a2a,color:#14223b
    class D,L ai
    class A,F,I,J,M person
    class B,C,E,P,G,H,K check
    class X,R stop
```

Blue steps are yours, green steps are ordinary programs, and yellow steps are the AI. If the last try still does not
compile, the app shows it with a warning. `/refactor` has no rule card, because no result may change.

Edits to imported code have no rule card either. They are compiled in Docker, but their results are not compared, so there
is no Accept button. You apply them to your own copy, save, and run the program.

<details>
<summary><b>Architecture</b></summary>

<br>

```mermaid
flowchart LR
    subgraph browser["Browser"]
        WEB["apps/web<br/>React, Monaco, React Flow"]
    end
    subgraph local["Your computer, 127.0.0.1 only"]
        API["apps/server<br/>Express, workspaces, evidence"]
        CORE["packages/core<br/>parser, graph, impact, diff"]
        AI["AI layer<br/>limits, cache, answer checks"]
        RUN["runner<br/>GnuCOBOL in Docker, no network"]
    end
    LLM["Groq or OpenRouter"]
    WEB <--> API
    API --> CORE
    API --> AI
    API --> RUN
    AI -->|only after you allow it| LLM

    classDef box fill:#dfe9ff,stroke:#2858ce,color:#14223b
    classDef out fill:#f7ecd4,stroke:#7a5000,color:#14223b
    class WEB,API,CORE,AI,RUN box
    class LLM out
    style browser fill:none,stroke:#78869d
    style local fill:none,stroke:#78869d
```

| Part | Built with |
| --- | --- |
| Interface | React 18, Vite, Tailwind, Monaco, React Flow |
| Server | Node 22, Express 5, server-sent events, zod |
| Analysis | Strict TypeScript without network or file access, MiniSearch |
| Compiler | GnuCOBOL 3.2 |
| Models | `openai/gpt-oss-120b` on Groq, with `qwen/qwen3.8-27b` and `openai/gpt-oss-20b` as backups, or `z-ai/glm-5.3:free` on OpenRouter |
| Tests | Vitest, and Playwright in a real browser |

There is no vector database. Related code comes from the dependency graph and a word search, because COBOL names such as
`TAX-SLAB-COUNT` match exactly.

</details>

<details>
<summary><b>One AI edit, message by message</b></summary>

<br>

```mermaid
sequenceDiagram
    actor You
    participant App as Server
    participant AI as AI service
    participant Run as Docker

    You->>App: Change the rebate test
    App->>App: Pick the related code
    App-->>You: May I send it to the AI service? (once per project)
    You->>App: Allow
    App->>AI: Request and selected source lines
    AI-->>App: A rule: what should change
    App-->>You: Rule card
    You->>App: Confirm the rule
    App->>AI: Request, rule and source lines
    AI-->>App: Edits that quote the original lines
    App->>App: Check quotes, names and columns
    App->>Run: Compile the edit
    App-->>You: Diff
    You->>App: Validate
    App->>Run: Old programs and inputs
    App->>Run: New programs and inputs
    Run-->>App: Compiler messages and output files
    App-->>You: Field-by-field comparison
    You->>App: Accept
```

</details>

<details>
<summary><b>What the Docker runner blocks</b></summary>

<br>

Each version runs in its own container, which is removed afterwards. It has no network, no files from the host, a
read-only system, an unprivileged user, no extra Linux capabilities, one CPU, 512 MB of memory and 64 processes. Job steps
stop after 30 seconds. API keys never enter it.

Docker shares the host's kernel, so this limits damage but does not make hostile code safe. Read
[Isolated execution](docs/ISOLATED_EXECUTION.md) before you change these settings.

</details>

## Run it

You need [Node 22](https://nodejs.org) or later, pnpm 11 and GnuCOBOL 3.2 (`brew install gnucobol` on a Mac). A free
[Groq key](https://console.groq.com/keys) or [OpenRouter key](https://openrouter.ai/keys) adds the AI features, and Docker
adds validation of AI edits.

**1. Install**

```bash
git clone https://github.com/laharisrgupta06/cobalt-assist.git
cd cobalt-assist
pnpm install
cp .env.example .env
pnpm check:env
```

**2. Add the AI key (optional).** Put it in `.env` as `GROQ_API_KEY` or `OPENROUTER_API_KEY`, and name the service in
`LLM_PROVIDER` (`groq` or `openrouter`). To switch later, change that one line and restart the server. The file is ignored
by Git, and the browser never receives a key.

**3. Start it**

```bash
pnpm dev:server
```

```bash
pnpm dev:web
```

Open <http://localhost:5173> for the welcome page, <http://localhost:5173/?project=payroll> for payroll, or <http://localhost:5173/?project=banking> for the banking sample.

<details>
<summary><b>Turn on validation in Docker</b></summary>

<br>

Start Docker, then run this from the repository root.

```bash
pnpm setup:runner
```

The command builds the local runner and sets only `COBALT_RUNNER_IMAGE` in `.env`. Restart the server. The title bar then shows "Isolated
execution". Without it, only the bundled sample changes can run. AI edits cannot be validated or accepted, and imported
programs cannot be compiled or run.

</details>

<details>
<summary><b>What works without each tool</b></summary>

<br>

| Missing | Still works | Stops working |
| --- | --- | --- |
| AI key | Map, impact, lineage, data dictionary, search, editing | Explanations and AI edits |
| GnuCOBOL | Everything that only reads code | The bundled sample change and `demo:verify` |
| Docker | Everything above and the bundled sample change | Validating and accepting AI edits, and running imported programs |

</details>

<details>
<summary><b>Commands for development</b></summary>

<br>

| Command | What it does |
| --- | --- |
| `pnpm test` | Unit and integration tests, without network access |
| `pnpm test:e2e` | Browser tests with prepared AI replies. Needs Chrome, Docker and the runner |
| `pnpm typecheck` | TypeScript checks for all packages |
| `pnpm build:web` | Builds the interface, which the server then also serves on port 8787 |
| `pnpm demo:verify` | Compiles and runs the tax change from [Find the bug](#find-the-bug) |
| `pnpm ai:check` | Checks the key, models and limits with small requests |
| `pnpm ai:live` | Runs one full AI change and uses your AI allowance |

</details>

> [!TIP]
> Groq's free plan allows 8,000 tokens a minute, and one AI edit uses most of that. If you ask for another edit straight
> away, the app waits up to a minute for the main model and shows a countdown. OpenRouter's free models have no such token
> limit, but allow only 50 requests a day, or 1,000 once you have bought 10 credits.

## AI accuracy

We sent the same eight change requests for the payroll sample to the live models three times:

| Run | Correct | What went wrong |
| --- | ---: | --- |
| 26 December, 20 seconds apart | 5 of 8 | All three mistakes came from the backup model |
| 26 December, a minute apart | 7 of 8 | One edit did not compile |
| 27 December, a minute apart | 8 of 8 | Nothing. Two edits needed a second try |

Two changes came between the last two runs: the app now compiles an edit before showing it, and it waits for the main
model instead of switching to the backup.

Validation stopped all four wrong edits.

On 28 December we also ran the savings limit from the [rule card](#click-through-the-app) live, five times per version of
the app, from the request to the finished validation:

| Version | Passed |
| --- | ---: |
| First version of the rule card | 0 of 5 |
| Versions in between | 1 to 3 of 5 |
| Latest version tested | 4 of 5 |

In the last round the fifth edit did not compile, and the app said so. No wrong result was marked as passed in any round.
Harder edits are less reliable: in a separate run that day the AI got all three of our hard requests wrong, such as adding
a tax slab in two files.

These are small samples, so read the diff and the comparison every time. [Frontend status](docs/FRONTEND_STATUS.md) and
[End-to-end verification](docs/E2E_VERIFICATION.md) record the live checks, including the ones that failed.

## Limits

- **COBOL dialect:** fixed-format source, `LINE SEQUENTIAL` files and `DISPLAY` numbers. `COMP-3` fields are not decoded in
  comparisons. `EXEC SQL` and CICS are not supported.
- **Jobs:** the order of the programs comes from `cobalt.json`. JCL is not read.
- **Languages:** COBOL only. FORTRAN is an idea for later.
- **Evidence:** a pass covers the inputs that were run and nothing else.
- **Imported projects:** a program gets no data files and no typed input, and its results are not compared.
- **Users:** one trusted person on one computer. The server only listens on `127.0.0.1`, so do not put it online.

> [!IMPORTANT]
> The AI features send parts of your source code to the service in `LLM_PROVIDER`. The app asks once per project before the
> first request. On OpenRouter it uses only hosts that do not store or train on what they receive. `/impact`, the map and
> the data dictionary stay on your computer.

## Repository layout

```text
apps/web          the IDE in the browser
apps/server       API, workspaces, compiler, AI layer, evidence reports
packages/core     COBOL parser, dependency graph, impact, comparison
runner            the Docker image that compiles and runs programs
demo-repo         payroll sample, with the tax change as a test scenario
examples          banking sample and a tiny program to import
evaluations       AI evaluation cases and recorded results
scripts, tests    environment checks, demo checks, sample tests
docs              documentation, screenshots and the interactive tour
```

## Team

Built by Team DoomBots for CODE RED '26, Track 01, Unisys problem statement PS02.
