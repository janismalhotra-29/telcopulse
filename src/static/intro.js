"use strict";
// The opening film. It starts low beside the tower, rises over the network and settles above the customer groups.
// "Open the dashboard" shrinks the same scene into the dashboard. It plays once per browser session, and "Watch intro" plays it again.
let introAgain = false;
const INTRO_KEY = "telcopulse-intro";
function introWanted() {
  if (introAgain) { introAgain = false; return true; }
  if (location.search || location.pathname !== "/") return false;
  try { return !sessionStorage.getItem(INTRO_KEY); } catch { return true; }
}
// One row per moment: seconds, turn, height, distance, aim, dusk, focus on the red buildings, and how far from the resting view.
const SHOTS = [[0, -.95, .05, 27, 3.3, 1, 0, 1], [4.5, -.5, .085, 21, 3, 1, 0, 1], [9, -.12, .28, 24, 1.8, 1, 0, 1], [13, .12, .58, 25, 1.1, .3, 1, 1], [17, 0, .72, 25, 1.1, 0, .35, 0]];
const LAST = SHOTS[SHOTS.length - 1][0], SCENES = [0, 4.6, 9.4, 13.8];
function shotAt(time) {
  const t = Math.min(LAST, time), i = Math.min(SHOTS.length - 2, SHOTS.findLastIndex(s => s[0] <= t)), a = SHOTS[i], b = SHOTS[i + 1], k = (t - a[0]) / (b[0] - a[0]);
  const at = c => {  // A smooth curve through the rows, so the camera never stops between them.
    const p = SHOTS[i - 1] || a, n = SHOTS[i + 2] || b, w = b[0] - a[0], m0 = i ? (b[c] - p[c]) / (b[0] - p[0]) * w : 0, m1 = SHOTS[i + 2] ? (n[c] - a[c]) / (n[0] - a[0]) * w : 0, k2 = k * k, k3 = k2 * k;
    return (2 * k3 - 3 * k2 + 1) * a[c] + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * b[c] + (k3 - k2) * m1;
  }, unit = v => Math.max(0, Math.min(1, v));
  return { yaw: at(1), tilt: at(2), far: at(3), aim: at(4), dark: unit(at(5)), focus: unit(at(6)), film: unit(at(7)), time };
}

function openIntro() {
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches, stage = h("div", { class: "intro-stage" }), text = h("div", { class: "intro-text", "aria-live": "polite" }), steps = h("div", { class: "intro-steps" }), hint = h("span", {}, "Scroll to explore"), labels = h("div", { class: "net-labels" });
  const enter = h("button", { class: "btn hero-main", type: "button", onclick: () => finish(true) }, "Open the dashboard"), logo = h("div", { class: "logo intro-logo" }, bars(), h("span", {}, "TelcoPulse", h("small", {}, "Customer retention")));
  const box = h("div", { class: "intro", role: "dialog", "aria-modal": "true", "aria-label": "Introduction to TelcoPulse" }, stage, logo, h("div", { class: "intro-words" }, text, h("div", { class: "row intro-go" }, enter, h("div", { class: "intro-nav" }, h("div", { class: "intro-scroll", "aria-hidden": "true" }, h("i"), hint), steps)))), rest = ["bar", "top", "main"].map(id => document.getElementById(id));
  let auto = !still, goal = 0, clock = 0, push = 0, lastPush = 0, touch = null, ended = 0, S = null, time = 0, last = 0, frame = 0, done = null, now = -1, over = false, timed = 0, slow = 0, tags = [], target = null, words = [];
  document.body.append(box); document.documentElement.classList.add("intro-on"); rest.forEach(e => { e.inert = true; }); enter.focus({ preventScroll: true });
  const key = e => { if (e.key === "Escape") return finish(true);
    if (!S || over || (e.key === " " && e.target.closest?.("button"))) return;
    const way = ["ArrowDown", "PageDown", "ArrowRight", " "].includes(e.key) ? 1 : ["ArrowUp", "PageUp", "ArrowLeft"].includes(e.key) ? -1 : 0; if (!way) return;
    e.preventDefault(); if (way > 0 && now === SCENES.length - 1) return finish(true); glide(Math.max(0, now + way));
  }, resize = () => { if (S && !over) { if (S.size(innerWidth, innerHeight)) refill(); paint(0); } };
  /* Scrolling moves the camera along its path. A second push at the end goes inside. */
  const wheel = e => { e.preventDefault(); roll(e.deltaY * (e.deltaMode === 1 ? 32 : 1)); };
  const down = e => { if (!e.target.closest("button")) touch = e.touches[0].clientY; }, move = e => { if (touch === null) return; e.preventDefault(); const y = e.touches[0].clientY; roll((touch - y) * 2.6); touch = y; }, lift = () => { touch = null; };
  function roll(d) {
    if (!S || over || !d) return; const t = performance.now(); if (t - lastPush > 260) push = 0; lastPush = t;
    if (d > 0 && time > LAST - .15) { if (!ended) ended = t; if (t - ended > 500) { push += d; if (push > 220) finish(true); } return; }
    if (d < 0) ended = 0;
    if (auto) { auto = false; goal = time; }
    goal = Math.max(0, Math.min(LAST, goal + Math.max(-240, Math.min(240, d)) * .0085)); if (frozen()) { time = goal; paint(.001); } else wake();
  }
  const frozen = () => still || (timed >= 24 && slow > 3600);
  let refill = () => {};
  function close() { if (over === "closed") return; over = "closed"; cancelAnimationFrame(frame); removeEventListener("keydown", key); removeEventListener("resize", resize); removeEventListener("popstate", close); box.remove(); document.documentElement.classList.remove("intro-on"); rest.forEach(e => { e.inert = false; }); try { sessionStorage.setItem(INTRO_KEY, "1"); } catch { /* Private window. */ } done?.(false); done = null; }
  const side = () => innerWidth > 1000 ? innerWidth * .38 : 0;
  function say(i) {
    if (i === now) return; now = i;
    hint.textContent = i === SCENES.length - 1 ? "Scroll once more to go inside" : "Scroll to explore"; text.replaceChildren(h("h1", {}, words[i][0]), h("p", {}, words[i][1]));
    [...steps.children].forEach((b, k) => { b.setAttribute("aria-current", String(k === i)); b.classList.toggle("past", k < i); });
  }
  function paint(step) {
    S.film(shotAt(time)); S.draw(clock, step, side(), false); say(SCENES.findLastIndex(s => s <= time));
    const show = Math.max(0, Math.min(1, (time - 10.5) / 1.2)); labels.style.opacity = show;
    if (show) for (const { el, p } of tags) { const s = S.screen(p); el.style.transform = `translate(${Math.min(innerWidth - el.offsetWidth / 2 - 8, Math.max(el.offsetWidth / 2 + 8, s.x))}px,${s.y}px) translate(-50%,-100%)`; }
  }
  function tick(t) {
    frame = 0; if (over) return;
    if (last && t - last < 14) { frame = requestAnimationFrame(tick); return; }
    const gap = last ? t - last : 0; last = document.hidden ? 0 : t; const step = Math.min(.08, gap / 1000); clock += step; time = auto ? Math.min(LAST, time + step) : time + (goal - time) * Math.min(1, step * 4.5); if (Math.abs(time - LAST) < .02) time = LAST;
    if (gap && timed++ < 24) slow += Math.min(400, gap);
    if (timed === 24 && slow > 3600) { time = LAST; S.finish(); }  // Too slow for a film on this computer, so it goes straight to the last view.
    paint(step); if (!frozen()) frame = requestAnimationFrame(tick);
  }
  const wake = () => { last = 0; if (!frame) frame = requestAnimationFrame(tick); };
  function glide(i) { auto = false; ended = 0; goal = i === SCENES.length - 1 ? LAST : SCENES[i] + (i ? 1.6 : 0); if (frozen()) { time = goal; paint(.001); } else wake(); }
  function finish() {
    if (over) return; if (!done) { enter.disabled = true; early = true; return; }
    over = true; cancelAnimationFrame(frame); paint(.001);
    // A picture of the last moment stays on top while the live scene moves into the dashboard.
    const c = S.canvas, copy = h("canvas", { width: c.width, height: c.height, class: "intro-still" }); copy.getContext("2d").drawImage(c, 0, 0); stage.replaceChildren(copy);
    done(true); done = null;
  }
  let early = false;
  addEventListener("keydown", key); addEventListener("resize", resize); addEventListener("popstate", close); box.addEventListener("wheel", wheel, { passive: false }); box.addEventListener("touchstart", down, { passive: true }); box.addEventListener("touchmove", move, { passive: false }); box.addEventListener("touchend", lift);
  return { close,
    /* Resolves with true when the person goes in, or false when this browser cannot show it. */
    async play(d, getTarget) {
      if (over) return false; target = getTarget;
      try { scene3d = scene3d || await buildScene(); } catch { close(); return false; }
      if (over || !box.isConnected) return false;
      S = scene3d; const N = d.network, top = [...N.groups].sort((a, b) => b.at_risk - a.at_risk)[0];
      words = [["See who is about to leave", "TelcoPulse reads a telecom company's customer list and finds the people it is about to lose."],
        [`Every building is ${plural(N.per_block, "customer")}`, "They stand around the tower by contract and internet service. Taller means more likely to leave."],
        ["The red ones are at high risk", `Of ${n0(top.customers)} ${groupName(top).replace("Month", "month").replace(",", "")} customers, ${n0(top.at_risk)} may leave.`],
        [`${money(d.expected_loss)} a year is at stake`, `${n0(d.at_risk)} of ${plural(d.customers, "customer")} may leave. Go inside to see why, and what to offer each one.`]];
      steps.replaceChildren(...words.map((w, i) => h("button", { type: "button", "aria-label": `Part ${i + 1}: ${w[0]}`, onclick: () => glide(i) })));
      stage.append(S.canvas, labels); S.canvas.onpointerdown = S.canvas.onpointermove = S.canvas.onpointerup = null; S.canvas.style.cursor = "default"; S.size(innerWidth, innerHeight);
      refill = () => { S.film(shotAt(time)); S.populate(N.groups, d.cuts, !still && time < 5); tags = S.places().filter(p => p.g.at_risk).map(p => ({ p, el: h("span", { class: "net-tag" }, h("span", {}, groupName(p.g)), h("b", { class: tone(p.g) }, `${n0(p.g.at_risk)} at risk`)) })); labels.replaceChildren(...tags.map(t => t.el)); };
      if (still) time = LAST; refill(); if (still) S.finish(); paint(.001); box.classList.add("ready"); if (!still) wake();
      return new Promise(r => { done = r; if (early) finish(); });
    },
    /* The full screen closes down onto the panel that now holds the live scene. */
    leave() {
      const r = target().closest(".hero").getBoundingClientRect(); if (still || !r.width) return close();
      box.classList.add("leaving"); const to = `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 20px)`;
      const a = box.animate([{ clipPath: "inset(0 0 0 0 round 0px)", opacity: 1 }, { clipPath: to, opacity: 1, offset: .7 }, { clipPath: to, opacity: 0 }], { duration: 950, easing: "cubic-bezier(.6,0,.2,1)", fill: "forwards" }); a.onfinish = close; setTimeout(close, 1500);
    } };
}
