/** The cover's movement, and the questions that jump through the banking recording. motion.js calls hold, release and turn. */
(() => {
  const $ = (id) => document.getElementById(id);
  const cover = $("top");
  const next = $("next");
  const sheets = [...cover.querySelectorAll(".sheet")];
  const STEPS = sheets.length; // Every sheet folds away sideways, except the last, which tears.
  const LABELS = [
    "Start",
    "Next question",
    "Next question",
    "Show the answers",
    "See it find a bug",
  ];
  const clamp = (n) => Math.min(1, Math.max(0, n));

  // The last sheet is there twice, each copy clipped to its own side of one torn line.
  function tearLast() {
    const sheet = sheets[STEPS - 1];
    const line = Array.from({ length: 41 }, (_, i) => {
      const x = i % 2 ? "- 8px" : "+ 8px";
      return `calc(50% ${x}) ${(i * 2.5).toFixed(1)}%`;
    });
    const copy = sheet.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    for (const e of copy.querySelectorAll("[id]")) e.removeAttribute("id");
    sheet.after(copy);
    sheet.classList.add("half", "left");
    copy.classList.add("half", "right");
    sheet.dataset.cut = `polygon(0 0, ${line.join(", ")}, 0 100%)`;
    copy.dataset.cut = `polygon(100% 0, ${line.join(", ")}, 100% 100%)`;
    return copy;
  }
  const copy = tearLast();

  /** Puts the sheets where they belong for progress p, 0 to 1. Each step rests, moves and rests again. */
  function turn(p) {
    const step = Math.min(STEPS - 1, Math.floor(p * STEPS));
    const t = clamp((p * STEPS - step - 0.12) / 0.76);
    const moved = t * t * (3 - 2 * t);
    const tearing = step === STEPS - 1;
    const at = tearing ? step : step + moved;
    const fold = Math.sin(Math.PI * (at % 1));
    [...sheets, copy].forEach((sheet, i) => {
      const d = Math.min(i, STEPS - 1) - at;
      sheet.style.setProperty("--d", String(Math.max(-1.01, Math.min(1.01, d)).toFixed(4)));
      sheet.style.setProperty("--turn", (d < 0 ? -fold : fold).toFixed(4));
      const right = d < 0 || (tearing && sheet === copy);
      sheet.style.setProperty("--hinge", right ? "right" : "left");
    });
    cover.style.setProperty("--tear", (tearing ? moved : 0).toFixed(4));
    const label = LABELS[Math.round(p * STEPS)];
    if (next.textContent !== label) next.textContent = label;
    next.nextElementSibling.hidden = label === LABELS[STEPS];
  }

  // Next and the arrow keys. `goal` counts quick presses made while the page is still on its way.
  let goal = null;
  let timer = 0;
  const length = () => cover.offsetHeight - innerHeight;
  const here = () => goal ?? Math.round(clamp((scrollY - cover.offsetTop) / length()) * STEPS);
  function go(step) {
    goal = Math.max(0, step);
    clearTimeout(timer);
    timer = setTimeout(() => (goal = null), 900);
    const top =
      goal > STEPS
        ? $("tour").offsetTop
        : cover.offsetTop + (length() * Math.min(goal, STEPS)) / STEPS;
    scrollTo({ top, behavior: "smooth" });
  }
  next.addEventListener("click", () => go(here() + 1));
  addEventListener("keydown", (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const onCover = cover.getBoundingClientRect().bottom > innerHeight / 2;
    if (!by || !onCover || !cover.classList.contains("held")) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    go(here() + by);
  });

  function hold(on) {
    cover.classList.toggle("held", on);
    copy.hidden = !on;
    $("turner").hidden = !on;
    for (const half of [sheets[STEPS - 1], copy]) half.style.clipPath = on ? half.dataset.cut : "";
  }
  hold(false);
  window.TOUR.cover = { el: cover, hold, turn };

  // The banking recording
  const video = $("walk");
  const asks = [...$("asks").querySelectorAll("button")];
  const mark = () => {
    const now = asks.findLast((b) => video.currentTime >= Number(b.dataset.at) - 0.05);
    for (const b of asks)
      b.setAttribute("aria-current", String(b === now && !!video.played.length));
  };
  for (const b of asks)
    b.addEventListener("click", () => {
      const jump = () => {
        video.currentTime = Number(b.dataset.at) + 0.05;
        video.play().catch(() => {});
      };
      if (video.readyState) return jump();
      video.addEventListener("loadedmetadata", jump, { once: true });
      video.load();
    });
  for (const type of ["timeupdate", "seeked"]) video.addEventListener(type, mark);
})();
