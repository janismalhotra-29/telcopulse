"use strict";
// The opening film. It plays each time TelcoPulse is opened. The camera follows the scroll position: the page scrolls slowly by itself
// until you scroll, and then it is yours. The end of the scroll opens the dashboard. "Start page" in the menu, or the logo, brings it back.
let introAgain = false, introSeen = false;
function introWanted() {
  if (introAgain) { introAgain = false; return true; }
  return !introSeen && !location.search && location.pathname === "/";
}
// One row per moment: seconds, turn, height, distance, aim, dusk, focus on the red buildings, how far from the resting view, and how close to the first customer.
const SHOTS = [[0, -.4, .06, 25, 3.2, 1, 0, 1, 0], [5, .75, .1, 13, 2.3, 1, 0, 1, 1], [9.5, -.12, .28, 24, 1.8, 1, .3, 1, 0], [13, .12, .58, 25, 1.1, .3, 1, 1, 0], [17, 0, .72, 25, 1.1, 0, .35, 0, 0]];
const LAST = SHOTS[SHOTS.length - 1][0], SCENES = [0, 3.2, 7.8, 13.6];
function shotAt(time, star) {
  const t = Math.min(LAST, time), i = Math.min(SHOTS.length - 2, SHOTS.findLastIndex(s => s[0] <= t)), a = SHOTS[i], b = SHOTS[i + 1], k = (t - a[0]) / (b[0] - a[0]);
  const at = c => {  // A smooth curve through the rows, so the camera never stops between them.
    const p = SHOTS[i - 1] || a, n = SHOTS[i + 2] || b, w = b[0] - a[0], m0 = i ? (b[c] - p[c]) / (b[0] - p[0]) * w : 0, m1 = SHOTS[i + 2] ? (n[c] - a[c]) / (n[0] - a[0]) * w : 0, k2 = k * k, k3 = k2 * k;
    return (2 * k3 - 3 * k2 + 1) * a[c] + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * b[c] + (k3 - k2) * m1;
  }, unit = v => Math.max(0, Math.min(1, v));
  return { yaw: at(1), tilt: at(2), far: at(3), aim: at(4), dark: unit(at(5)), focus: unit(at(6)), film: unit(at(7)), x: star.x * unit(at(8)), z: star.z * unit(at(8)), time };
}

function openIntro() {
  introSeen = true;
  const stage = h("div", { class: "intro-stage" }), text = h("div", { class: "intro-text", "aria-live": "polite" }), labels = h("div", { class: "intro-tags", "aria-hidden": "true" }), hint = h("span", {}, "Scroll down"), steps = h("div", { class: "intro-steps" }), pass = h("div", { class: "intro-pass", "aria-hidden": "true" });
  const enter = h("button", { class: "btn light", type: "button", onclick: () => { if (performance.now() - rang > 700) finish(); } }, "Open the dashboard"), ring = h("button", { class: "btn light", type: "button", hidden: true, onclick: () => call() }, "Call them"), logo = h("div", { class: "logo intro-logo" }, bars(), h("span", {}, "TelcoPulse", h("small", {}, "Customer retention")));
  const pin = h("div", { class: "intro-pin" }, stage, labels, pass, logo, h("div", { class: "intro-words" }, text, h("div", { class: "row" }, ring, enter), h("div", { class: "intro-scroll" }, steps, hint))), box = h("div", { class: "intro", role: "dialog", "aria-modal": "true", "aria-label": "Introduction to TelcoPulse", tabindex: 0 }, h("div", { class: "intro-track" }, pin));
  const rest = ["bar", "top", "main"].map(id => document.getElementById(id));
  let S = null, started = false, time = 0, goal = 0, last = 0, frame = 0, clock = 0, now = -1, over = false, early = false, done = null, words = [], late = 0, W = 0, H = 0, refill = () => {}, auto = !calmMotion, rolled = 0, begun = 0, tags = [], idle = !calmMotion, rough = 0, star = { x: 0, z: 0 }, plan = null, reach = -1, called = false, rang = -1e4;
  document.body.append(box); document.documentElement.classList.add("intro-on"); rest.forEach(e => { e.inert = true; }); box.focus({ preventScroll: true });
  const key = e => { if (e.key === "Escape") finish(); }, side = () => W > 1000 ? W * .38 : 0;
  const resize = () => { if (!S || over) return; W = pin.clientWidth; H = pin.clientHeight; if (S.size(W, H)) refill(); wake(); };
  function close() { if (over === "closed") return; over = "closed"; cancelAnimationFrame(frame); removeEventListener("keydown", key); removeEventListener("resize", resize); removeEventListener("popstate", close); box.remove(); document.documentElement.classList.remove("intro-on"); rest.forEach(e => { e.inert = false; }); done?.(false); done = null; }
  const end = () => (box.scrollHeight - box.clientHeight) * .88;
  /* The visitor presses "Call them": a ring runs out from the tower and every customer it reaches turns green. */
  function call() {
    if (!plan || called || over) return; auto = false; called = true; rang = performance.now(); box.scrollTo({ top: end(), behavior: calmMotion ? "auto" : "smooth" }); refill(true); reach = calmMotion ? 30 : 1; if (calmMotion) S.ring(30);
    now = -1; wake(); enter.focus({ preventScroll: true });
  }
  function say(i) { if (i === now) return; now = i; if (called && i < 3) { called = false; reach = -1; refill(); }
    ring.hidden = i < 3 || !plan || called; enter.classList.toggle("light", ring.hidden); enter.classList.toggle("ghost", !ring.hidden); if (called) i = 4;
    [...steps.children].forEach((b, k) => b.setAttribute("aria-current", String(k === Math.min(3, i)))); box.classList.toggle("titled", i === 0); hint.textContent = i >= SCENES.length - 1 ? "Keep scrolling to go inside" : "Scroll down"; text.replaceChildren(h("h1", {}, words[i][0]), h("p", {}, words[i][1])); }
  const box4 = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
  function paint(step) {
    S.film(shotAt(time, star)); if (called && reach < 18) { reach = Math.min(18, reach + step * 6); S.ring(reach); }
    say(SCENES.findLastIndex(s => s <= time)); S.draw(clock, step, side(), false);
    [...steps.children].forEach((b, i) => { b.firstChild.style.transform = `scaleY(${Math.max(0, Math.min(1, (time - SCENES[i]) / ((SCENES[i + 1] ?? LAST) - SCENES[i])))})`; });
    const near = Math.max(0, Math.min(1, (time - 2.8) / .8, (7.4 - time) / .8)); pass.style.opacity = near;
    if (near && star.g) { const s = S.screen({ ...star, top: star.top - .5 }), up = Math.max(pass.offsetHeight + (W > 1000 ? 24 : 72), Math.min(s.y - 44, H * .5)); pass.style.transform = `translate(${Math.min(W - pass.offsetWidth - 12, s.x)}px,${up}px) translateY(-100%)`; pass.style.setProperty("--pole", `${Math.max(0, s.y - up)}px`); }
    layTags(near);
  }
  /* Every block has its number and name in plain text on the empty floor beside it: below the front blocks, above the back ones. Nothing is covered. */
  function layTags(near) {
    const { yaw, tilt } = shotAt(time, star), left = side() ? side() - 10 : 4;
    for (const t of tags) {
      const { el, p, b } = t, front = p.z > 1, s = front ? S.screen({ x: p.x + Math.sin(yaw) * p.size / 2, z: p.z + Math.cos(yaw) * p.size / 2, top: -.45 }) : S.screen({ x: p.x - Math.sin(yaw) * p.size * .4, z: p.z - Math.cos(yaw) * p.size * .4, top: Math.min(p.top, .9) - .3 });
      const x = Math.max(left, Math.min(W - t.w - 6, s.x - t.w / 2 + p.x * (W > 1000 ? 2 : .5))), y = front ? s.y + 10 : s.y - t.high - 4, clear = time > 3 && s.z < 1 && s.x > left && s.x < W - 10 && y > 4 && y < H - (W > 1000 ? 60 : H * .42) && (p.z > 5 || tilt > .4) && !(near && (p === star || W <= 1000));
      if (called && p.g.called && !t.done && Math.hypot(p.x, p.z) < reach) { t.done = true; el.classList.add("CALLED"); b.textContent = `${n0(p.g.called)} called`; t.w = el.offsetWidth; }
      el.style.opacity = clear ? 1 : 0; el.style.transform = `translate(${x}px,${y}px)`;
    }
  }
  function tick(t) {
    frame = 0; if (over) return;
    const gap = last ? t - last : 0, moving = auto || time !== goal || S.growing || called && reach < 18;
    if (!moving && gap && gap < 40) { frame = requestAnimationFrame(tick); return; }  // At rest, about 24 pictures a second keep the lights and rings alive.
    const step = Math.min(.05, gap / 1000); last = t; clock += Math.min(.1, gap / 1000);
    if (!moving) { rough = Math.max(0, rough + (gap > 85 ? 1 : -1)); if (rough > 8) { rough = 0; if (!S.ease()) idle = false; } } else if (gap > 34) late++; else if (gap && late) late -= .5;
    if (late > 7) { late = 0; S.ease(); }
    if (auto && (begun += step) > 1.6) {  // The film scrolls the page for you, slowly at first.
      const end = (box.scrollHeight - box.clientHeight) * .88; rolled = Math.min(end, rolled + end / 15 * step * Math.min(1, (begun - 1.6) / 1.5)); box.scrollTop = rolled; if (rolled >= end) auto = false;
    }
    time += (goal - time) * (calmMotion ? 1 : Math.min(1, Math.max(.016, step) * 11)); if (Math.abs(goal - time) < .004) time = goal;
    paint(step); if (idle || auto || time !== goal || S.growing || called && reach < 18) frame = requestAnimationFrame(tick); else last = 0;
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
      const first = d.top[0]; words = [["TelcoPulse", "Shows a telecom company which customers to call, and what to offer them."],
        ["This customer needs a call", "TelcoPulse finds people like this early, while there is still time to help."],
        [d.at_risk > 1 ? `${plural(d.at_risk - 1, "other")} ${d.at_risk > 2 ? "need" : "needs"} one too` : "The rest are doing fine", `Every building is ${plural(N.per_block, "customer")}. The numbers show how many may leave.`],
        ["One call can help", "Go inside to see who to call first, and what to offer."]];
      if (first) pass.replaceChildren(h("span", { class: "pass-top" }, h("i", { class: "chip-gold" }), h("b", {}, who(first))), h("span", { class: "pass-mid" }, h("strong", {}, pct(first.prob)), " chance of leaving"), h("span", { class: "pass-end" }, h("span", {}, `Customer for ${plural(first.tenure, "month")}`), h("span", {}, groupName({ contract: first.details.Contract, internet: first.details.InternetService }))));
      api("/api/plan", { method: "POST", body: { calls: d.at_risk, budget: 1e9, acceptance_rate: .3, call_cost: 2 * (me.units_per_usd || 1) } }).then(r => { if (!r.calls || over) return; plan = r; words[3][1] = `Press the button to see what happens when you call ${r.calls === 1 ? "this customer" : `all ${n0(r.calls)}`}.`; words[4] = [`About ${n0(r.expected_yes)} would stay`, "That is if 3 in 10 say yes. Green shows who you called."]; if (now === 3) { now = -1; wake(); } }, () => {});
      steps.replaceChildren(...words.map((w, i) => h("button", { type: "button", "aria-label": `Part ${i + 1}: ${w[0]}`, onclick: () => { auto = false; box.scrollTo({ top: (box.scrollHeight - box.clientHeight) * .88 * (i === SCENES.length - 1 ? 1 : (SCENES[i] + (i ? 1.6 : 0)) / LAST), behavior: calmMotion ? "auto" : "smooth" }); } }, h("i"))));
      stage.append(S.canvas); S.canvas.onpointerdown = S.canvas.onpointermove = S.canvas.onpointerup = S.canvas.onpointerleave = null; S.canvas.style.cursor = ""; W = pin.clientWidth; H = pin.clientHeight; S.size(W, H);
      refill = ringing => { const calls = called && plan ? Object.fromEntries(plan.groups.map(([a, b, n]) => [a + b, n])) : {}; S.film(shotAt(time, star));
        S.populate(N.groups.map(g => ({ ...g, called: calls[g.contract + g.internet] || 0 })), d.cuts, !calmMotion && time < 4 && !started, N.per_block, ringing === true); started = true;
        star = S.places().find(p => first && p.g.contract === first.details.Contract && p.g.internet === first.details.InternetService) || S.places()[0]; const a = Math.atan2(star.x, star.z); SHOTS[1][1] = a + .4; tags = S.places().sort((a, b) => b.g.at_risk - a.g.at_risk).map(p => ({ p, el: h("span", { style: `--hue:${p.g.contract === "Month-to-month" && p.g.internet === "Fiber optic" ? "#ff7a6b" : hueOf(p.g)}` }, h("b", {}, pct(p.g.at_risk / p.g.customers)), h("span", {}, ...(groupName(p.g).length > 22 ? groupName(p.g).split(", ") : [groupName(p.g)]).map(x => h("span", {}, x)))) })); labels.replaceChildren(...tags.map(t => t.el)); for (const t of tags) { t.b = t.el.firstChild; t.w = t.el.offsetWidth; t.high = t.el.offsetHeight; } };
      refill(); paint(.001); box.classList.add("ready"); wake();
      return new Promise(r => { done = r; if (early) finish(); });
    },
    /* The full screen shrinks onto the city in the dashboard. Only a finished picture moves, so it costs almost nothing. */
    leave() {
      const r = document.querySelector(".net-view")?.getBoundingClientRect(); if (calmMotion || !r?.width) return close();
      box.classList.add("leaving"); const k = Math.max(r.width / innerWidth, r.height / innerHeight), to = `translate(${r.left + r.width / 2 - innerWidth / 2}px,${r.top + r.height / 2 - innerHeight / 2}px) scale(${k})`;
      box.animate([{ transform: "none", opacity: 1, borderRadius: "0px" }, { transform: to, opacity: 1, borderRadius: "26px", offset: .72 }, { transform: to, opacity: 0, borderRadius: "26px" }], { duration: 850, easing: "cubic-bezier(.6,0,.2,1)", fill: "forwards" }).onfinish = close; setTimeout(close, 1500);
    } };
}
