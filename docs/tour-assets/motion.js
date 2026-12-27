/** Movement for the tour. Without this script, or with "reduce motion" on, every scene stays open and still. */
(() => {
  const { sheet, setIncome, cover, tear, strips, lens } = window.TOUR;
  const root = document.documentElement;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const $ = (id) => document.getElementById(id);
  const clamp = (n) => Math.min(1, Math.max(0, n));
  const make = (tag, className, ...children) => {
    const e = document.createElement(tag);
    e.className = className;
    e.append(...children);
    return e;
  };

  // Form 16 for E10016, torn down the middle. Both halves are the whole sheet, clipped along one torn line.
  function buildDoors() {
    const doors = ["left", "right"].map((side) => {
      const title = make("h3", "", "Form 16, the yearly tax statement");
      const by = make("p", "by", "E10016, calculated by FORM16");
      const lines = make("dl", "", ...sheet(3525000, 7, 8, true));
      const door = make("article", `printout door ${side}`, title, by, lines);
      door.setAttribute("aria-hidden", "true");
      $("cutaway").append(door);
      return door;
    });
    const cut = tear(...doors, 44, 5);
    doors[0].style.clipPath = cut.left;
    doors[1].style.clipPath = cut.right;
    [...$("slabs").children].forEach((li, i) => li.style.setProperty("--i", String(i)));
  }

  // The app screenshot, cut along the borders of its own panels.
  function buildPieces() {
    for (const name of ["top", "files", "assistant", "bottom", "editor"]) {
      const img = $("whole").querySelector("img").cloneNode();
      img.alt = "";
      const piece = make("span", `piece ${name}`, img);
      if (name === "editor")
        piece.insertAdjacentHTML(
          "beforeend",
          '<svg class="ring" viewBox="0 0 1760 1100"><rect x="462" y="811" width="733" height="59" pathLength="1" /></svg>',
        );
      piece.setAttribute("aria-hidden", "true");
      $("whole").append(piece);
    }
    // Guide lines at the corners of the editor and the assistant: left and top in %, and how far the layer lifts.
    for (const [x, y, lift] of [
      [20, 4.36, 0.24],
      [20, 97.45, 0.24],
      [68.07, 4.36, 0.24],
      [68.07, 97.45, 0.24],
      [100, 4.36, 0.42],
      [100, 97.45, 0.42],
    ]) {
      const guide = make("i", "guide");
      guide.style.cssText = `--x: ${x}%; --y: ${y}%; --lift: ${lift}`;
      guide.setAttribute("aria-hidden", "true");
      $("whole").append(guide);
    }
  }

  /** The program's counter runs through the tax table and stops after row 7. */
  function countRows(scene, p) {
    const at = Math.floor(clamp((p - 0.72) / 0.18) * 7.001);
    [...$("slabs").children].forEach((li, i) => {
      li.classList.toggle("read", i < at);
      li.classList.toggle("now", i === at - 1);
    });
    scene.classList.toggle("stopped", p > 0.93);
  }

  const moveLens = lens($("cut"), $("cutaway"));

  // Everything that follows the scroll position. `aim` gives the progress, 0 to 1, for a box on the screen.
  const pinned = (box) => clamp(-box.top / Math.max(1, box.height - innerHeight));
  const entering = (box) => clamp((innerHeight * 0.92 - box.top) / (innerHeight * 0.5));
  const items = [
    ...(cover ? [{ el: cover.el, aim: pinned, also: (_, p) => cover.turn(p) }] : []),
    {
      el: $("cut"),
      aim: pinned,
      also: (scene, p) => {
        countRows(scene, p);
        moveLens(p);
      },
    },
    { el: $("apart"), aim: pinned },
    ...[...document.querySelectorAll(".shot")].map((el) => ({
      el,
      aim: entering,
      also: (shot, p) => {
        shot.classList.toggle("open", p > 0.97);
        strips(shot.querySelector(".frame"), p);
      },
    })),
    {
      el: root,
      aim: () => clamp(scrollY / Math.max(1, root.scrollHeight - innerHeight)),
      name: "--read",
    },
  ].map((item) => ({ name: "--p", p: -1, ...item }));

  let frame = 0;
  function follow() {
    frame = 0;
    if (calm.matches) return;
    const aims = items.map((i) => i.aim(i.el.getBoundingClientRect()));
    items.forEach((item, n) => {
      const gap = aims[n] - item.p;
      if (!gap) return;
      // Glide to the new position, so that a mouse wheel's steps don't show.
      item.p = item.p < 0 || Math.abs(gap) < 0.002 ? aims[n] : item.p + gap * 0.22;
      item.el.style.setProperty(item.name, item.p.toFixed(4));
      item.also?.(item.el, item.p);
      if (item.p !== aims[n]) queue();
    });
  }
  const queue = () => {
    frame ||= requestAnimationFrame(follow);
  };

  /** A scene is held in place only when all of it fits on the screen. */
  function pin() {
    for (const scene of document.querySelectorAll(".scene")) {
      scene.classList.add("pinned");
      if (scene.querySelector(".head").offsetTop < 16) scene.classList.remove("pinned");
    }
    queue();
  }

  // Opening: the income grows until the two programs disagree.
  const FROM = 2000000;
  const TO = 3525000;
  let opening = 0;
  function stopOpening(keep = false) {
    if (!opening) return;
    cancelAnimationFrame(opening);
    opening = 0;
    $("gap").removeAttribute("aria-live");
    if (!keep) setIncome(TO);
  }
  function playOpening() {
    stopOpening(true);
    $("gap").setAttribute("aria-live", "off");
    let start = 0;
    const step = (now) => {
      start ||= now;
      const t = clamp((now - start - 350) / 2300);
      if (t === 1) return stopOpening();
      const eased = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
      setIncome(Math.round((FROM + (TO - FROM) * eased) / 5000) * 5000);
      opening = requestAnimationFrame(step);
    };
    setIncome(FROM);
    opening = requestAnimationFrame(step);
  }

  function start() {
    root.classList.add("motion");
    $("replay").hidden = false;
    cover?.hold(true);
    pin();
    if (!$("replay").dataset.played) setIncome(FROM);
  }
  function stop() {
    stopOpening(true);
    setIncome(TO);
    cover?.hold(false);
    root.classList.remove("motion");
    for (const frame of document.querySelectorAll(".frame")) frame.style.clipPath = "";
    $("replay").hidden = true;
  }

  // It plays the first time the slider comes into view.
  const arrive = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting || calm.matches) return;
      arrive.disconnect();
      $("replay").dataset.played = "yes";
      playOpening();
    },
    { threshold: 0.6 },
  );

  buildDoors();
  buildPieces();
  document.body.append(make("div", "progress"));
  const seen = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          e.target.closest("section").classList.add("seen");
          seen.unobserve(e.target);
        }
    },
    { threshold: 0.7 },
  );
  seen.observe($("datasets"));
  seen.observe($("scroller"));

  // Using anything in the first part stops the opening. Scrolling doesn't: the page may still be gliding.
  for (const type of ["pointerdown", "keydown"])
    document
      .querySelector(".hero")
      .addEventListener(type, (e) => stopOpening(e.target === $("income")), { capture: true });
  $("replay").addEventListener("click", playOpening);
  addEventListener("scroll", queue, { passive: true });
  let size = [innerWidth, innerHeight];
  addEventListener("resize", () => {
    // A phone's address bar changes the height a little while scrolling; that must not rebuild the page.
    if (innerWidth === size[0] && Math.abs(innerHeight - size[1]) < 120) return queue();
    size = [innerWidth, innerHeight];
    if (!calm.matches) pin();
  });
  calm.addEventListener("change", () => (calm.matches ? stop() : start()));
  if (!calm.matches) start();
  arrive.observe(document.querySelector(".controls"));
})();
