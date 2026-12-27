/** Parts for taking things apart: torn edges, the logo's planes, the picture strips and the lens. */
(() => {
  const TOUR = window.TOUR;
  const clamp = (n) => Math.min(1, Math.max(0, n));
  const make = (tag, className, html = "") => {
    const e = document.createElement(tag);
    e.className = className;
    e.innerHTML = html;
    e.setAttribute("aria-hidden", "true");
    return e;
  };

  /** Clips two copies of a sheet along one torn line, and gives each copy a lighter torn edge. */
  TOUR.tear = (left, right, teeth, size) => {
    const rough = (i) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; // The same tear every time.
    const line = (shift) =>
      Array.from({ length: teeth + 1 }, (_, i) => {
        const tooth = (i % 2 ? -size : size) * (0.25 + rough(i)) + Math.sin(i / 5) * size;
        const x = tooth + shift * (0.6 + rough(i + 99));
        return `calc(50% + ${x.toFixed(1)}px) ${((i / teeth) * 100).toFixed(2)}%`;
      });
    const edge = (sheet, shift) => {
      const fibre = make("i", "fibre");
      fibre.style.clipPath = `polygon(${[...line(0), ...line(shift).reverse()].join(", ")})`;
      sheet.append(fibre);
    };
    edge(left, -size * 1.4);
    edge(right, size * 1.4);
    const cut = line(0).join(", ");
    return { left: `polygon(0 0, ${cut}, 0 100%)`, right: `polygon(100% 0, ${cut}, 100% 100%)` };
  };

  // The logo again, one part on each of three planes.
  const logo = document.querySelector(".name h1 svg");
  const depths = [0.14, -0.17, 0];
  const parts = [...logo.children].map(
    (path, i) => `<svg viewBox="0 0 32 34" style="--z: ${depths[i]}">${path.outerHTML}</svg>`,
  );
  logo.after(make("span", "planes", `<span>${parts.join("")}</span>`));

  /** Five strips of a picture, out of line at first, widen into the whole picture. The middle one goes first. */
  const WIDTH = [0.2, 0.3, 0.42, 0.3, 0.2];
  TOUR.strips = (frame, p) => {
    if (p > 0.995) return void (frame.style.clipPath = "");
    const right = [];
    const left = [];
    WIDTH.forEach((width, i) => {
      const t = clamp((p - Math.abs(i - 2) * 0.1) / 0.8);
      const eased = t * t * (3 - 2 * t);
      const middle = 0.5 + (i - 2) * 0.13;
      const edges = [
        (middle - width / 2) * (1 - eased),
        1 - (1 - middle - width / 2) * (1 - eased),
      ];
      for (const y of [i * 20, i * 20 + 20]) {
        left.unshift(`${(edges[0] * 100).toFixed(2)}% ${y}%`);
        right.push(`${(edges[1] * 100).toFixed(2)}% ${y}%`);
      }
    });
    frame.style.clipPath = `polygon(${[...right, ...left].join(", ")})`;
  };

  // Lines 46 to 66 of demo-repo/src/FORM16.cbl, with the bug in the middle.
  const CODE = `EMP-LOOP.
    COMPUTE WS-GROSS-ANN =
        (EMP-BASIC-MON + EMP-HRA-MON + EMP-SPL-MON) * 12
    MOVE ZERO TO WS-TAXABLE
    IF WS-GROSS-ANN &gt; TAX-STD-DEDUCTION
        COMPUTE WS-TAXABLE = WS-GROSS-ANN - TAX-STD-DEDUCTION
    END-IF
    MOVE ZERO TO WS-TAX
    PERFORM SLAB-CALC
        VARYING SLAB-IX FROM 1 BY 1 <b>UNTIL SLAB-IX &gt; 7</b>
    MOVE EMP-ID              TO F16-EMP-ID
    MOVE EMP-PAN             TO F16-PAN
    MOVE WS-GROSS-ANN        TO F16-GROSS-ANN
    MOVE WS-TAXABLE          TO F16-TAXABLE-ANN
    MOVE WS-TAX              TO F16-TAX-ON-INCOME
    MOVE ZERO                TO F16-REBATE-87A
    IF WS-TAXABLE NOT &gt; TAX-REBATE-LIMIT
        MOVE WS-TAX TO F16-REBATE-87A
    END-IF
    COMPUTE F16-CESS ROUNDED =
        (WS-TAX - F16-REBATE-87A) * TAX-CESS-RATE`;

  /** The lens passes over the closed sheet while the page scrolls, and ends on the bug. A mouse can take it over. */
  TOUR.lens = (scene, sheet) => {
    const xray = make(
      "div",
      "xray",
      CODE.split("\n")
        .map((l) => `<div>${l}</div>`)
        .join(""),
    );
    const ring = make("i", "lens");
    const hint = make("p", "hint", "Move the lens over the sheet to see the program behind it.");
    sheet.querySelector(".inside").after(xray);
    sheet.append(ring, hint);
    let p = 0;
    let mouse = null;
    let at = null;
    let frame = 0;
    const goal = () => {
      if (mouse) return mouse;
      const bug = xray.querySelector("b");
      const end = [bug.offsetLeft + bug.offsetWidth * 0.5, bug.offsetTop + bug.offsetHeight / 2];
      const start = [sheet.clientWidth * 0.22, sheet.clientHeight * 0.76];
      const t = clamp(p / 0.15);
      const eased = t * t * (3 - 2 * t);
      return end.map((n, i) => start[i] + (n - start[i]) * eased);
    };
    const draw = () => {
      frame = 0;
      const to = goal();
      at = at?.map((n, i) => (Math.abs(to[i] - n) < 0.4 ? to[i] : n + (to[i] - n) * 0.24)) ?? to;
      const open = clamp((0.2 - p) / 0.03); // 1 while scanning, 0 once the paper starts to tear
      scene.classList.toggle("scanning", open > 0);
      scene.style.setProperty("--scan", String(open));
      sheet.style.setProperty("--lx", `${at[0].toFixed(1)}px`);
      sheet.style.setProperty("--ly", `${at[1].toFixed(1)}px`);
      const full = Math.min(104, sheet.clientWidth * 0.2);
      sheet.style.setProperty("--r", `${(full * open).toFixed(1)}px`);
      if (open && (at[0] !== to[0] || at[1] !== to[1])) queue();
    };
    const queue = () => {
      frame ||= requestAnimationFrame(draw);
    };
    sheet.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const box = sheet.getBoundingClientRect();
      mouse = [e.clientX - box.left, e.clientY - box.top];
      queue();
    });
    sheet.addEventListener("pointerleave", () => {
      mouse = null;
      queue();
    });
    return (now) => {
      p = now;
      queue();
    };
  };
})();
