/** The interactive tour. Amounts follow demo-repo/src/TAXCALC.cbl and FORM16.cbl; results come from data.js. */
(() => {
  const { runs, impact } = window.TOUR;
  const $ = (id) => document.getElementById(id);
  const rupees = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
  const amount = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2 });
  const el = (tag, props = {}, ...children) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
  };

  // The tax table: lower limit in rupees and rate. The eighth row is the requested change.
  const TABLE = [
    [0, 0],
    [400000, 5],
    [800000, 10],
    [1200000, 15],
    [1600000, 20],
    [2000000, 25],
    [2400000, 30],
    [3000000, 35],
  ];
  const round2 = (n) => Math.round(n * 100 + 1e-6) / 100;

  /** Yearly tax on `income` when a program reads the first `rows` rows of the table. */
  function tax(income, rows) {
    let sum = 0;
    for (let i = 0; i < rows && income > TABLE[i][0]; i++) {
      const upper = i + 1 < rows ? Math.min(income, TABLE[i + 1][0]) : income;
      sum += round2(((upper - TABLE[i][0]) * TABLE[i][1]) / 100);
    }
    if (income <= 1200000) sum = 0; // rebate
    const cess = round2(sum * 0.04);
    return { sum: round2(sum), cess, total: round2(sum + cess) };
  }

  const MAX = Number($("income").max);
  const state = { income: 3525000, table: true, form: false, picked: null, file: "TAXSLAB" };

  function drawRuler() {
    const rows = TABLE.slice(0, state.table ? 8 : 7);
    $("ruler").replaceChildren(
      ...rows.map(([from, rate], i) => {
        const size = (rows[i + 1]?.[0] ?? MAX) - from;
        const span = el("span", { textContent: rate + "%" });
        span.style.flex = String(size);
        span.style.setProperty("--depth", rate * 1.3 + "%");
        if (size > 500000) span.classList.add("wide");
        if (i === 7) span.classList.add("new");
        return span;
      }),
    );
  }

  /** The lines of one printed tax document. `before`: earlier values, to mark the lines that changed. */
  function sheet(income, rows, total, wrong, before = []) {
    const t = tax(income, rows);
    const lines = [
      ["TAXABLE INCOME", amount(income)],
      ["TABLE ROWS READ", `${rows} of ${total}`, wrong && rows < total],
      ["TAX", amount(t.sum)],
      ["CESS 4%", amount(t.cess)],
      ["TOTAL FOR YEAR", amount(t.total), wrong, true],
    ];
    return lines.map(([name, value, bad, strong], i) => {
      const changed = before[i] !== undefined && before[i] !== value;
      return el(
        "div",
        { className: `${bad ? "wrong" : ""} ${strong ? "total" : ""} ${changed ? "changed" : ""}` },
        el("dt", { textContent: name }),
        el("dd", { textContent: value }),
      );
    });
  }

  function printout(id, rows, wrong, mark) {
    const before = mark ? [...$(id).children].map((line) => line.lastChild.textContent) : [];
    $(id).replaceChildren(...sheet(state.income, rows, state.table ? 8 : 7, wrong, before));
    return tax(state.income, rows).total;
  }

  function drawHero(mark = false) {
    $("income").value = String(state.income);
    $("income").setAttribute("aria-valuetext", rupees(state.income));
    $("income-text").textContent = rupees(state.income);
    for (const b of $("people").children)
      b.setAttribute("aria-pressed", String(Number(b.dataset.income) === state.income));
    drawRuler();
    const slipRows = state.table ? 8 : 7;
    const formRows = state.table && state.form ? 8 : 7;
    const differ = tax(state.income, slipRows).total !== tax(state.income, formRows).total;
    const gap = printout("slip", slipRows, false, mark) - printout("form", formRows, differ, mark);
    const text = $("gap");
    text.className = "gap " + (gap ? "bad" : "good");
    if (gap) text.textContent = `Form 16 is ${rupees(gap)} short. The compiler said nothing.`;
    else if (state.table && !state.form)
      text.textContent = "The two agree at this income. Go above ₹30,00,000.";
    else text.textContent = "The two agree at every income.";
  }

  const runName = () =>
    state.table ? (state.form ? "both" : "copybook") : state.form ? "form16" : null;
  const LABEL = {
    unchanged: "Same as before",
    expected: "Changed, as requested",
    missing: "Should have changed, did not",
  };

  function drawRecord(dataset, r) {
    const kind = r.key.startsWith("E") ? "Employee" : r.key.startsWith("B") ? "Test input" : "";
    const box = $("record");
    box.replaceChildren(
      el("h3", { textContent: r.key }),
      el("p", {
        textContent:
          (kind ? `${kind} in ${dataset}, taxable income ${rupees(r.income)}. ` : `${dataset}. `) +
          LABEL[r.state] +
          ".",
      }),
    );
    if (r.diffs) {
      const head = ["Field", "Before", "After"].map((t) =>
        el("th", { textContent: t, scope: "col" }),
      );
      const body = r.diffs.map(([f, a, b]) =>
        el(
          "tr",
          {},
          el("th", { textContent: f, scope: "row" }),
          el("td", { textContent: amount(a) }),
          el("td", { textContent: amount(b) }),
        ),
      );
      box.append(el("table", {}, el("thead", {}, el("tr", {}, ...head)), el("tbody", {}, ...body)));
    } else if (r.state === "missing") {
      box.append(
        el("p", {
          textContent: `This income is above ₹30,00,000, so the request should change this record in ${dataset}. No field changed.`,
        }),
      );
    }
  }

  function drawComparison() {
    $("edit-table").checked = state.table;
    $("edit-form").checked = state.form;
    $("switch-table").setAttribute("aria-pressed", String(state.table));
    $("switch-form").setAttribute("aria-pressed", String(state.form));
    const run = runs[runName()];
    const verdict = $("verdict");
    if (!run) {
      verdict.className = "verdict";
      verdict.textContent = "No edit is on, so there is nothing to compare.";
      $("datasets").replaceChildren();
      $("record").replaceChildren(el("p", { textContent: "Turn on an edit first." }));
      return;
    }
    verdict.className = "verdict " + (run.missing ? "bad" : "good");
    const text = run.missing
      ? `Needs review: ${run.missing} of ${run.compared} records should have changed and did not.`
      : `Pass: ${run.expected} of ${run.compared} records changed, and all of them were meant to.`;
    verdict.replaceChildren(el("span", { textContent: text }));
    let first = null;
    let place = 0;
    $("datasets").replaceChildren(
      ...run.datasets.map((d) => {
        const squares = d.records.map((r) => {
          const b = el("button", { type: "button", className: `sq ${r.state}`, title: r.key });
          b.setAttribute("aria-label", `${r.key}: ${LABEL[r.state]}`);
          b.setAttribute("aria-pressed", "false");
          b.style.setProperty("--i", String(place++));
          const pick = () => {
            document
              .querySelector(".squares [aria-pressed=true]")
              ?.setAttribute("aria-pressed", "false");
            b.setAttribute("aria-pressed", "true");
            state.picked = [d.name, r.key];
            drawRecord(d.name, r);
          };
          b.addEventListener("click", pick);
          if (state.picked?.[0] === d.name && state.picked[1] === r.key) first = pick;
          else if (!first && r.state === (run.missing ? "missing" : "expected")) first = pick;
          return b;
        });
        const title = `${d.name}, ${d.records.length} ${d.records.length === 1 ? "report" : "records"}`;
        return el(
          "div",
          { className: "dataset" },
          el("h3", { textContent: title }),
          el("div", { className: "squares" }, ...squares),
        );
      }),
    );
    first?.();
  }

  // Map: column and row of each file, in the reading order of the app's own map.
  const NODES = {
    EMPLOYEES: ["dataset", 0, 1.65],
    PAYROLL: ["program", 1, 0.5],
    FORM16: ["program", 1, 2.6],
    PAYSLIPS: ["dataset", 2, 0],
    TAXCALC: ["program", 2, 1.3],
    EMPREC: ["copybook", 2, 2.92],
    FORM16OUT: ["dataset", 2, 3.7],
    PAYRPT: ["program", 3, 0],
    PAYREC: ["copybook", 3, 0.95],
    TAXSLAB: ["copybook", 3, 1.9],
    DEPTRPT: ["dataset", 4, 0],
  };
  const EDGES =
    "EMPLOYEES>PAYROLL EMPLOYEES>FORM16 PAYROLL>PAYSLIPS PAYROLL>TAXCALC PAYROLL>EMPREC PAYROLL>PAYREC PAYSLIPS>PAYRPT PAYRPT>DEPTRPT PAYRPT>PAYREC TAXCALC>TAXSLAB FORM16>TAXSLAB FORM16>EMPREC FORM16>FORM16OUT"
      .split(" ")
      .map((e) => e.split(">"));
  const KIND = { dataset: "Data file", program: "Program", copybook: "Copybook" };
  const px = (n) => 9.5 + (NODES[n][1] / 4) * 81;
  const py = (n) => 10 + (NODES[n][2] / 3.7) * 80;

  function buildMap() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    for (const [a, b] of EDGES) {
      const p = document.createElementNS(ns, "path");
      const [x1, y1, x2, y2] = [px(a), py(a), px(b), py(b)];
      const mid = (x1 + x2) / 2;
      p.setAttribute(
        "d",
        x1 === x2
          ? `M${x1} ${y1}L${x2} ${y2}`
          : `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`,
      );
      p.setAttribute("vector-effect", "non-scaling-stroke");
      p.dataset.edge = `${a}>${b}`;
      svg.append(p);
    }
    const nodes = Object.entries(NODES).map(([name, [kind]]) => {
      const b = el("button", { type: "button", className: "node" });
      b.append(el("small", { textContent: KIND[kind] }), name);
      b.dataset.file = name;
      b.style.cssText = `left:${px(name)}%;top:${py(name)}%;--kind:var(--${kind})`;
      b.addEventListener("click", () => {
        state.file = name;
        drawMap();
      });
      return b;
    });
    $("map").append(svg, ...nodes);
  }

  const list = (names) => new Intl.ListFormat("en").format(names);

  function drawMap() {
    const { direct, further, high } = impact[state.file];
    const lit = new Set([state.file, ...direct, ...further]);
    const step = (f) => (f === state.file ? 0 : direct.includes(f) ? 1 : 2);
    for (const n of document.querySelectorAll(".node")) {
      const f = n.dataset.file;
      const role = direct.includes(f) ? "direct" : further.includes(f) ? "further" : "dim";
      n.className = `node ${f === state.file ? "" : role}`;
      n.setAttribute("aria-pressed", String(f === state.file));
      n.style.setProperty("--step", String(step(f)));
    }
    for (const p of document.querySelectorAll(".map path")) {
      const [a, b] = p.dataset.edge.split(">");
      const on = lit.has(a) && lit.has(b) && lit.size > 1;
      p.setAttribute("class", on ? "on" : "dim");
      p.style.setProperty("--step", String(Math.max(step(a), step(b))));
    }
    const lines = [];
    if (!direct.length) lines.push(`Nothing in this project uses ${state.file} further.`);
    else {
      lines.push(`A change to ${state.file} directly reaches ${list(direct)}.`);
      if (further.length) lines.push(`From there it reaches ${list(further)}.`);
    }
    if (high.length)
      lines.push(`High hazards: a table limit is typed in as the number 7 at ${list(high)}.`);
    $("reach").replaceChildren(...lines.map((t) => el("p", { textContent: t })));
    // Start the spread again for the new file.
    $("map").classList.remove("spread");
    void $("map").offsetWidth;
    $("map").classList.add("spread");
  }

  function setEdits(table, form) {
    Object.assign(state, { table, form });
    drawHero(true);
    drawComparison();
  }

  for (const key of ["E10007", "E10015", "E10016", "E10017", "E10018"]) {
    const { income } = runs.both.datasets[0].records.find((r) => r.key === key);
    const b = el("button", { type: "button", textContent: `${key}: ${rupees(income)}` });
    b.dataset.income = String(income);
    b.addEventListener("click", () => {
      state.income = income;
      drawHero();
    });
    $("people").append(b);
  }
  $("income").addEventListener("input", (e) => {
    state.income = Number(e.target.value);
    drawHero();
  });
  $("edit-table").addEventListener("change", (e) => setEdits(e.target.checked, state.form));
  $("edit-form").addEventListener("change", (e) => setEdits(state.table, e.target.checked));
  $("switch-table").addEventListener("click", () => setEdits(!state.table, state.form));
  $("switch-form").addEventListener("click", () => setEdits(state.table, !state.form));
  $("copy").addEventListener("click", async () => {
    const text = $("command").textContent.replace(/\s+/g, " ").trim();
    try {
      await navigator.clipboard.writeText(text);
      $("copy").textContent = "Copied";
    } catch {
      getSelection().selectAllChildren($("command"));
      $("copy").textContent = "Selected, press Ctrl+C";
    }
  });

  // For motion.js.
  const setIncome = (income) => {
    state.income = income;
    drawHero();
  };
  Object.assign(window.TOUR, { tax, sheet, setIncome });

  buildMap();
  setEdits(true, false);
  drawMap();
  const box = $("scroller");
  box.scrollLeft = box.scrollWidth * 0.45;
})();
