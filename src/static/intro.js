"use strict";
// The opening film. It plays each time TelcoPulse is opened. The camera follows the scroll position: the page scrolls slowly by itself
// until you scroll, and then it is yours. The end of the scroll opens the dashboard. "Start page" in the menu, or the logo, brings it back.
let introAgain = false, introSeen = false;
function introWanted() {
  if (introAgain) { introAgain = false; return true; }
  return !introSeen && !location.search && location.pathname === "/";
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
  introSeen = true;
  const stage = h("div", { class: "intro-stage" }), text = h("div", { class: "intro-text", "aria-live": "polite" }), tag = h("div", { class: "net-tag", hidden: true }), hint = h("p", { class: "intro-hint" }, "Scroll down");
  const enter = h("button", { class: "btn light", type: "button", onclick: () => finish() }, "Open the dashboard"), logo = h("div", { class: "logo intro-logo" }, bars(), h("span", {}, "TelcoPulse", h("small", {}, "Customer retention")));
  const pin = h("div", { class: "intro-pin" }, stage, tag, logo, h("div", { class: "intro-words" }, text, enter, hint)), box = h("div", { class: "intro", role: "dialog", "aria-modal": "true", "aria-label": "Introduction to TelcoPulse", tabindex: 0 }, h("div", { class: "intro-track" }, pin));
  const rest = ["bar", "top", "main"].map(id => document.getElementById(id));
  let S = null, time = 0, goal = 0, last = 0, frame = 0, clock = 0, now = -1, over = false, early = false, done = null, words = [], late = 0, W = 0, H = 0, refill = () => {}, auto = !calmMotion, rolled = 0, begun = 0;
  document.body.append(box); document.documentElement.classList.add("intro-on"); rest.forEach(e => { e.inert = true; }); box.focus({ preventScroll: true });
  const key = e => { if (e.key === "Escape") finish(); }, side = () => W > 1000 ? W * .38 : 0;
  const resize = () => { if (!S || over) return; W = pin.clientWidth; H = pin.clientHeight; if (S.size(W, H)) refill(); wake(); };
  function close() { if (over === "closed") return; over = "closed"; cancelAnimationFrame(frame); removeEventListener("keydown", key); removeEventListener("resize", resize); removeEventListener("popstate", close); box.remove(); document.documentElement.classList.remove("intro-on"); rest.forEach(e => { e.inert = false; }); done?.(false); done = null; }
  function say(i) { if (i === now) return; now = i; hint.textContent = i === SCENES.length - 1 ? "Keep scrolling to go inside" : "Scroll down"; text.replaceChildren(h("h1", {}, words[i][0]), h("p", {}, words[i][1])); }
  function paint(step) {
    S.film(shotAt(time)); S.draw(clock, step, side(), false); say(SCENES.findLastIndex(s => s <= time));
    const p = time > 10.5 && S.places()[0]; tag.hidden = !p;
    if (p) { const s = S.screen(p); tag.textContent = `${groupName(p.g)}: ${n0(p.g.at_risk)} at risk`; tag.style.transform = `translate(${Math.min(W - tag.offsetWidth / 2 - 8, Math.max(tag.offsetWidth / 2 + 8, s.x))}px,${s.y}px) translate(-50%,-100%)`; }
  }
  function tick(t) {
    frame = 0; if (over) return;
    const gap = last ? t - last : 0, step = Math.min(.05, gap / 1000); last = t; clock += step;
    if (gap > 34) late++; else if (gap && late) late -= .5;
    if (late > 7) { late = 0; S.ease(); }
    if (auto && (begun += step) > 1.6) {  // The film scrolls the page for you, slowly at first.
      const end = (box.scrollHeight - box.clientHeight) * .88; rolled = Math.min(end, rolled + end / 15 * step * Math.min(1, (begun - 1.6) / 1.5)); box.scrollTop = rolled; if (rolled >= end) auto = false;
    }
    time += (goal - time) * (calmMotion ? 1 : Math.min(1, Math.max(.016, step) * 11)); if (Math.abs(goal - time) < .004) time = goal;
    paint(step); if (auto || time !== goal || S.growing) frame = requestAnimationFrame(tick); else last = 0;
  }
  function wake() { if (!frame && !over && S) frame = requestAnimationFrame(tick); }
  box.addEventListener("scroll", () => { const most = box.scrollHeight - box.clientHeight, y = box.scrollTop; if (most <= 0) return; goal = Math.min(LAST, y / (most * .88) * LAST); wake(); if (y >= most - 2) finish(); }, { passive: true });
  const mine = e => { if (e.type !== "keydown" || ["ArrowDown", "ArrowUp", "PageDown", "PageUp", " ", "Home", "End"].includes(e.key)) auto = false; };
  for (const k of ["wheel", "touchstart", "pointerdown", "keydown"]) box.addEventListener(k, mine, { passive: true });
  function finish() {
    if (over) return; if (!done) { early = true; return; }
    over = true; cancelAnimationFrame(frame);
    // A picture of the last moment stays on top while the live scene moves into the dashboard.
    paint(.001); const c = S.canvas, copy = h("canvas", { width: c.width, height: c.height }); copy.getContext("2d").drawImage(c, 0, 0); stage.replaceChildren(copy);
    done(true); done = null;
  }
  addEventListener("keydown", key); addEventListener("resize", resize); addEventListener("popstate", close);
  return { close,
    /* Resolves with true when the person goes in, or false when this browser cannot show it. */
    async play(d) {
      if (over) return false;
      try { scene3d = scene3d || await buildScene(); } catch { close(); return false; }
      if (over || !box.isConnected) return false;
      S = scene3d; const N = d.network, top = [...N.groups].sort((a, b) => b.at_risk - a.at_risk)[0];
      words = [["See who is about to leave", "TelcoPulse reads a telecom company's customer list and finds the people it is about to lose."],
        [`Every building is ${plural(N.per_block, "customer")}`, "They stand around the tower by contract and internet service. Taller means more likely to leave."],
        ["The red ones are at high risk", `Of ${n0(top.customers)} ${groupName(top).replace("Month", "month").replace(",", "")} customers, ${n0(top.at_risk)} may leave.`],
        [`${money(d.expected_loss)} a year is at stake`, `${n0(d.at_risk)} of ${plural(d.customers, "customer")} may leave. Go inside to see why, and what to offer them.`]];
      stage.append(S.canvas); S.canvas.onpointerdown = S.canvas.onpointermove = S.canvas.onpointerup = S.canvas.onpointerleave = null; S.canvas.style.cursor = ""; W = pin.clientWidth; H = pin.clientHeight; S.size(W, H);
      refill = () => { S.film(shotAt(time)); S.populate(N.groups, d.cuts, !calmMotion && time < 4); };
      refill(); paint(.001); box.classList.add("ready"); wake();
      return new Promise(r => { done = r; if (early) finish(); });
    },
    leave() { if (calmMotion) return close(); box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: "ease-out", fill: "forwards" }).onfinish = close; setTimeout(close, 700); } };
}
