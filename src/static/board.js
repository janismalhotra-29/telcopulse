"use strict";
// The moving parts of the dashboard: the silk picture, the stack of customers to call, the reason bars, and cards that appear on scroll.
const calmMotion = matchMedia("(prefers-reduced-motion:reduce)").matches;

/* A slow silk wave made of fine threads. It only moves while it can be seen. */
function silkArt() {
  const c = h("canvas", { "aria-hidden": "true" }), box = h("div", { class: "art" }, c), g = c.getContext("2d");
  let W = 0, H = 0, seen = false, frame = 0, last = 0, t = 4;
  function draw() {
    const dark = document.documentElement.dataset.theme === "dark", r = Math.min(2, devicePixelRatio || 1), many = 64;
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H); g.lineWidth = 3.2; g.globalCompositeOperation = dark ? "lighter" : "multiply";
    for (const [shift, from, mid, to, lift] of [[0, "#ffb27a", "#ff5d6c", "#7a1f35", .5], [2.4, "#f7c9d5", "#d9667f", "#ff9a6b", .62]]) {
      const color = g.createLinearGradient(0, 0, W, 0); color.addColorStop(0, from); color.addColorStop(.5, mid); color.addColorStop(1, to); g.strokeStyle = color;
      for (let i = 0; i < many; i++) {
        const k = i / many; g.globalAlpha = (dark ? .2 : .42) * Math.sin(k * Math.PI); g.beginPath();
        for (let x = -10; x <= W + 10; x += 9) {
          const u = x / W, twist = Math.sin(u * 3.1 + t * .5 + shift), y = H * lift + Math.sin(u * 4.6 + t * .42 + shift) * H * .2 + (k - .5) * H * .62 * twist + Math.sin(u * 9 - t * .3 + k * 2.2) * 5;
          x < 0 ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
  }
  const tick = now => { frame = 0; if (!seen || !c.isConnected || document.hidden) { last = 0; return; } if (now - last > 40) { t += last ? Math.min(.1, (now - last) / 1000) : 0; last = now; draw(); } frame = requestAnimationFrame(tick); };
  const wake = () => { if (!calmMotion && !frame) frame = requestAnimationFrame(tick); };
  waitingMounts.push(() => {
    new ResizeObserver(() => { const r = Math.min(2, devicePixelRatio || 1); W = box.clientWidth; H = box.clientHeight; c.width = W * r; c.height = H * r; if (W) draw(); }).observe(box);
    new IntersectionObserver(e => { seen = e[0].isIntersecting; wake(); }).observe(box);
  });
  document.addEventListener("visibilitychange", () => c.isConnected && wake());
  return box;
}

/* The first customers to call, as a stack of cards. Approving one brings the next to the front. */
function callDeck(changed) {
  const stack = h("div", { class: "deck" }), rings = h("div", { class: "rings", role: "group", "aria-label": "Choose a customer" }), offer = h("div", { class: "deck-offer" });
  let list = [], at = 0;
  const spot = e => { if (calmMotion) return; const f = stack.querySelector(".pass"), b = stack.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height; f?.style.setProperty("--rx", `${(0.5 - y) * 14}deg`); f?.style.setProperty("--ry", `${(x - .5) * 18}deg`); f?.style.setProperty("--gx", `${x * 100}%`); f?.style.setProperty("--gy", `${y * 100}%`); };
  stack.addEventListener("pointermove", spot); stack.addEventListener("pointerleave", () => { const f = stack.querySelector(".pass"); f?.style.setProperty("--rx", "0deg"); f?.style.setProperty("--ry", "0deg"); });
  function show(i, move) {
    const old = move && !calmMotion && stack.querySelector(".pass"); at = i; const c = list[i];
    if (!c) { stack.replaceChildren(h("p", { class: "muted" }, "Nobody at high or medium risk here.")); rings.replaceChildren(); offer.replaceChildren(); return; }
    const o = c.approved || c.offers[0], best = c.offers[0], name = groupName({ contract: c.details.Contract, internet: c.details.InternetService });
    const pass = h("button", { class: "pass", type: "button", "aria-label": `Open ${who(c)}`, onclick: () => openCustomer(c, changed) }, h("span", { class: "pass-top" }, h("b", {}, who(c)), bars()), h("span", { class: "pass-mid" }, h("strong", {}, pct(c.prob)), " chance of leaving"),
      h("span", { class: "pass-end" }, h("span", {}, name), h("span", { class: "num" }, `${money(c.monthly)} a month`)));
    stack.replaceChildren(h("i", { class: "under two" }), h("i", { class: "under" }), pass);
    if (old) { old.classList.add("gone"); stack.append(old); const a = old.animate([{ transform: "none", opacity: 1 }, { transform: "translate(70%,-6%) rotate(11deg)", opacity: 0 }], { duration: 420, easing: "cubic-bezier(.5,0,.8,.4)", fill: "forwards" }); a.onfinish = () => old.remove(); pass.animate([{ transform: "translateY(-12px) scale(.94)", opacity: .5 }, { transform: "none", opacity: 1 }], { duration: 480, easing: "cubic-bezier(.2,.8,.2,1)" }); }
    rings.replaceChildren(...list.map((x, k) => h("button", { type: "button", class: "dial " + x.level + (x.approved ? " done" : ""), style: `--p:${Math.round(x.prob * 100)}`, "aria-pressed": String(k === i), "aria-label": `${who(x)}, ${pct(x.prob)} chance of leaving${x.approved ? ", offer approved" : ""}`, title: who(x), onclick: () => k !== at && show(k, true) }, h("span", {}, x.approved ? icon("/results") : Math.round(x.prob * 100)))));
    offer.replaceChildren(h("p", { class: "muted small" }, c.approved ? "Offer approved" : "Best offer"), h("strong", {}, o.title), c.approved ? "" : h("p", { class: "small" }, `Lowers the chance from ${pct(c.prob)} to ${pct(best.risk_after)}.`),
      h("p", { class: "muted small deck-why" }, "Why they may leave"), h("ul", { class: "why small" }, c.reasons.up.slice(0, 3).map(r => h("li", {}, r.text))),
      h("div", { class: "row" }, c.approved ? h("span", { class: "chip" }, STATUS[c.approved.status]) : h("button", { class: "btn main slim", type: "button", "aria-label": `Approve offer for ${who(c)}`, onclick: async e => { const r = await approve([c.customer_id], null, e.target); if (r?.[c.customer_id]) { c.approved = r[c.customer_id]; const next = list.findIndex(x => !x.approved); show(next < 0 ? at : next, next >= 0); changed(); } } }, "Approve"),
        h("button", { class: "btn slim", type: "button", onclick: () => openCustomer(c, changed) }, "See why")));
  }
  return { el: [stack, rings, offer], set(top) { const same = list[at]?.customer_id, k = top.findIndex(c => c.customer_id === same), open = top.findIndex(c => !c.approved); list = top; show(k >= 0 ? k : Math.max(0, open), false); } };
}

/* The reasons as bars that fill up. */
function reasonBars() {
  const el = h("div", { class: "reasons" });
  return { el, set(reasons) {
    const most = Math.max(1, ...reasons.map(r => r.customers)), same = el.children.length === reasons.length && reasons.every((r, i) => el.children[i].dataset.name === r.name);
    if (!same) el.replaceChildren(...reasons.map(r => { const row = h("div", {}, h("span", {}, r.name), h("b", { class: "num" }), h("i", {}, h("u"))); row.dataset.name = r.name; return row; }));
    if (!reasons.length) el.replaceChildren(h("p", { class: "muted" }, "Nobody at risk here."));
    requestAnimationFrame(() => reasons.forEach((r, i) => { el.children[i].querySelector("b").textContent = n0(r.customers); el.children[i].querySelector("u").style.width = r.customers / most * 100 + "%"; }));
  } };
}

/* Cards rise into place when they are scrolled to, and their graph grows at that moment. */
function revealCards(root) {
  if (calmMotion || location.pathname === "/report") return;
  let wait = 0;
  const watch = new IntersectionObserver(all => { for (const e of all) if (e.isIntersecting) {
    watch.unobserve(e.target); const el = e.target; el.style.transitionDelay = `${Math.min(4, wait++) * 70}ms`; el.classList.add("seen"); setTimeout(() => { wait = 0; }, 200);
    for (const c of charts) if (el.contains(c.canvas)) { c.reset(); c.update(); }
    setTimeout(() => { el.classList.remove("rise", "seen"); el.style.transitionDelay = ""; }, 1100);
  } }, { threshold: .08 });
  root.querySelectorAll(".card,.sheet").forEach(el => { el.classList.add("rise"); watch.observe(el); });
}
