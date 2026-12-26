"use strict";
// The moving parts of the dashboard: the stack of customers to call and the reason bars.
const calmMotion = matchMedia("(prefers-reduced-motion:reduce)").matches;

/* The first customers to call, as a stack of cards. Approving one brings the next to the front. */
function callDeck(changed) {
  const stack = h("div", { class: "deck" }), rings = h("div", { class: "rings", role: "group", "aria-label": "Choose a customer" }), offer = h("div", { class: "deck-offer" });
  let list = [], at = 0;
  function show(i, move) {
    const old = move && !calmMotion && stack.querySelector(".pass"); at = i; const c = list[i];
    if (!c) { stack.replaceChildren(h("p", { class: "muted" }, "Nobody at high or medium risk here.")); rings.replaceChildren(); offer.replaceChildren(); return; }
    const o = c.approved || c.offers[0], best = c.offers[0], name = groupName({ contract: c.details.Contract, internet: c.details.InternetService });
    const pass = h("button", { class: "pass", type: "button", "aria-label": `Open ${who(c)}`, onclick: () => openCustomer(c, changed) }, h("span", { class: "pass-top" }, h("i", { class: "chip-gold" }), h("b", {}, who(c))), h("span", { class: "pass-mid" }, h("strong", {}, pct(c.prob)), " chance of leaving"),
      h("span", { class: "pass-end" }, h("span", {}, name), h("span", { class: "num" }, `${money(c.monthly)} a month`)));
    stack.replaceChildren(h("i", { class: "under two" }), h("i", { class: "under" }), pass);
    if (old) { old.classList.add("gone"); stack.append(old); const a = old.animate([{ transform: "none", opacity: 1 }, { transform: "translate(70%,-6%) rotate(11deg)", opacity: 0 }], { duration: 420, easing: "cubic-bezier(.5,0,.8,.4)", fill: "forwards" }); a.onfinish = () => old.remove(); pass.animate([{ transform: "translateY(-12px) scale(.94)", opacity: .5 }, { transform: "none", opacity: 1 }], { duration: 480, easing: "cubic-bezier(.2,.8,.2,1)" }); }
    rings.replaceChildren(...list.map((x, k) => h("button", { type: "button", class: "dial " + x.level + (x.approved ? " done" : ""), "aria-pressed": String(k === i), "aria-label": `${who(x)}, ${pct(x.prob)} chance of leaving${x.approved ? ", offer approved" : ""}`, title: who(x), onclick: () => k !== at && show(k, true) }, x.approved ? icon("/results") : Math.round(x.prob * 100) + "%")));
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
