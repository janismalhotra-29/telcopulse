"use strict";
// The call queue, customer history, quick search and "what changed" card.
const localDay = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dayName = s => s === localDay() ? "today" : s === localDay(1) ? "tomorrow" : new Date(s + "T00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const callsUrl = size => { const d = new Date(); d.setHours(0, 0, 0, 0); return "/api/calls?" + new URLSearchParams({ today: localDay(), since: d.toISOString(), size }); };
const phoneLink = p => "tel:" + p.replace(/[^\d+]/g, "");

/* ---------- History ---------- */
const EVENT = { approved: "Offer approved", stayed: "Called: staying", left: "Called: leaving", thinking: "Called: thinking about it", no_answer: "Called: no answer",
  set_to_call: "Status set to To call", set_called: "Status set to Called", set_stayed: "Status set to Stayed", set_left: "Status set to Left" };
const historyList = events => h("ul", { class: "past" }, events.map(e => h("li", {}, h("strong", {}, EVENT[e.kind] || e.kind), h("span", { class: "muted small" }, ` ${when(e.created_at)}, ${e.created_by}`),
  e.kind === "approved" && h("p", { class: "small" }, e.title), e.note && h("p", { class: "small" }, e.note), e.call_back_on && h("p", { class: "muted small" }, `Call back ${dayName(e.call_back_on)}`))));
function customerHistory(id) {
  const box = h("div");
  api("/api/customer/history?" + new URLSearchParams({ id })).then(d => { if (d.events.length) box.replaceChildren(h("div", { class: "stack", style: "--gap:10px" }, h("h3", {}, "History"), historyList(d.events))); }).catch(() => {});
  return box;
}

/* ---------- Call queue ---------- */
const OUTCOMES = [["stayed", "Staying", "They accepted, or are happy to stay"], ["thinking", "Thinking about it", "Call back on a day you choose"], ["no_answer", "No answer", "Try again another day"], ["left", "Leaving", "They have decided to go"]];
async function callsPage() {
  const page = h("div"), skipped = new Set();
  let q;
  async function load() { q = await api(callsUrl(50)); waitingCalls = q.counts.ready; drawBar(waitingCalls); draw(); }
  function draw(picked) {
    if (!q.ready.some(o => !skipped.has(o.id))) skipped.clear();
    const o = picked || q.ready.find(x => !skipped.has(x.id)), n = q.counts;
    const status = [n.call_backs_due && plural(n.call_backs_due, "call-back") + " due", n.done_today && plural(n.done_today, "call") + " done today", n.later && `${n0(n.later)} for later`].filter(Boolean).join(", ");
    page.replaceChildren(h("div", { class: "row between" }, h("div", {}, h("h1", {}, n.ready ? `${plural(n.ready, "call")} to make` : "No calls to make right now"), status && h("p", { class: "muted", style: "margin-top:6px" }, status + ".")),
        o && q.ready.length > 1 && h("button", { class: "btn slim", onclick: () => { skipped.add(o.id); draw(); } }, "Skip for now")),
      o ? h("div", { class: "cards", style: "margin-top:26px" }, person(o), outcome(o))
        : h("div", { class: "stack", style: "margin-top:20px" }, h("p", { class: "lead" }, "Approve an offer for a customer and they appear here, ready to call."), h("div", { class: "row" }, h("a", { class: "btn main", href: "/customers" }, "Choose customers"), h("a", { class: "btn", href: "/planner" }, "Plan a campaign"))),
      q.later.length ? h("section", { class: "sheet", style: "margin-top:26px" }, h("h2", { style: "margin-bottom:10px" }, "For later"), table(["Customer", "Offer", "Call back", ""], q.later.map(x => [x.name || x.customer_id, x.title, x.call_back_on ? dayName(x.call_back_on) : "No day set", h("button", { class: "btn slim", "aria-label": `Call ${x.name || x.customer_id} now`, onclick: () => { draw(x); scrollTo(0, 0); } }, "Call now")]))) : "");
  }
  function person(o) {
    const c = o.customer && { ...o.customer, approved: o };
    return h("div", { class: "card w7 stack call", style: "--gap:24px" },
      h("div", { class: "row between" }, h("div", {}, h("h2", {}, o.name || o.customer_id), h("p", { class: "muted small" }, [o.name && o.customer_id, c && `Customer for ${months(c.tenure)}`, c && `${money(c.monthly, true)} a month`].filter(Boolean).join(", "))),
        o.phone ? h("a", { class: "btn main", href: phoneLink(o.phone) }, `Call ${o.phone}`) : h("span", { class: "muted small" }, "No phone number in your list")),
      h("div", { class: "row" }, c ? risk(c.level, c.prob) : h("p", {}, `${pct(o.risk_before)} chance of leaving when the offer was approved`), o.call_back_on && h("span", { class: "chip" }, `Call back ${dayName(o.call_back_on)}`), o.attempts > 0 && h("span", { class: "chip" }, `Called ${o.attempts === 1 ? "once" : plural(o.attempts, "time")} before`)),
      c && c.reasons.up.length > 0 && h("div", { class: "stack", style: "--gap:8px" }, h("h3", {}, "Why they may leave"), h("ul", { class: "why" }, c.reasons.up.map(r => h("li", {}, r.text)))),
      h("div", { class: "stack", style: "--gap:4px" }, h("h3", {}, "Offer"), h("p", {}, o.title), h("p", { class: "muted small" }, o.detail)),
      c ? callScript(c) : h("p", { class: "muted small" }, "This customer is not in your newest list, so only the offer is shown."),
      o.history.length > 1 && h("div", { class: "stack", style: "--gap:10px" }, h("h3", {}, "History"), historyList(o.history)));
  }
  function outcome(o) {
    const extra = h("div"), save = h("button", { class: "btn main", disabled: true }, "Save and next"), problem = h("div");
    const day = d => h("input", { type: "date", name: "call_back_on", value: localDay(d), min: localDay(), required: true });
    const form = h("form", { class: "card w5 stack result", style: "--gap:18px", onsubmit: async e => {
      e.preventDefault();
      const f = Object.fromEntries([...new FormData(form)].filter(([, v]) => v));
      try {
        const r = await working(save, "Saving", () => api(`/api/offers/${o.id}/calls`, { method: "POST", body: { ...f, attempts_seen: o.attempts } }));
        toast(`${o.name || o.customer_id}: ${OUTCOMES.find(x => x[0] === f.result)[1].toLowerCase()}`, "Undo", async () => { try { await api(`/api/offers/${o.id}/calls/${r.event_id}`, { method: "DELETE" }); toast("Call undone"); if (page.isConnected) load(); else refreshWaiting(); } catch (err) { toast(err.message); } });
        await load(); scrollTo(0, 0);
      } catch (err) { if (err.status === 409) { toast(err.message); load(); } else problem.replaceChildren(errorBox(err)); }
    } },
      h("h2", {}, "How did the call go?"),
      h("fieldset", { class: "outcomes" }, h("legend", { class: "skip" }, "Call result"), OUTCOMES.map(([k, t, hint]) => h("label", {}, h("input", { type: "radio", name: "result", value: k, required: true, onchange: () => {
        save.disabled = false;
        extra.replaceChildren(k === "thinking" ? field("Call back on", day(3)) : k === "no_answer" ? field("Try again on", day(1)) : k === "left" ? field("Main reason", select("left_reason", [["", "Not sure"], ...q.left_reasons.map(r => [r, r])])) : "");
      } }), h("span", {}, h("strong", {}, t), h("span", { class: "muted small" }, hint))))),
      extra, field("Note", h("textarea", { name: "note", rows: 3, maxlength: 500, placeholder: "Anything the next person should know" })), problem, save);
    return form;
  }
  await load();
  return page;
}
/* Shown beside the dashboard's call list when calls are waiting. */
const callsLink = () => waitingCalls ? h("a", { class: "btn main slim", href: "/calls" }, `Start calling (${n0(waitingCalls)})`) : "";

/* ---------- Find a customer ---------- */
function openSearch() {
  if (panel.open) panel.close();
  const out = h("div", { role: "status" });
  let timer, ask = 0;
  const run = async () => {
    const text = input.value.trim(), mine = ++ask;
    if (!text) { out.replaceChildren(); return; }
    try {
      const d = await api("/api/customers?" + new URLSearchParams({ level: "all", search: text }));
      if (mine !== ask) return;
      out.replaceChildren(h("p", { class: "muted small", style: "margin-bottom:8px" }, d.total ? plural(d.total, "customer") + (d.total > 8 ? ". Showing the first 8." : "") : "Nobody in your list matches that."),
        h("ul", { class: "found" }, d.customers.slice(0, 8).map(c => h("li", {}, h("button", { onclick: () => openCustomer(c, () => render()) }, h("span", {}, h("strong", {}, who(c)), h("span", { class: "muted small" }, [c.name && c.customer_id, c.phone].filter(Boolean).join(", "))), risk(c.level, c.prob))))));
    } catch (e) { if (mine === ask) out.replaceChildren(errorBox(e)); }
  };
  const input = h("input", { type: "search", placeholder: "Name, ID or phone", autocomplete: "off", oninput: () => { clearTimeout(timer); timer = setTimeout(run, 180); }, onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); out.querySelector("button")?.click(); } } });
  panel.replaceChildren(h("div", { class: "panel stack", style: "--gap:20px" }, h("div", { class: "row between" }, h("h2", { id: "panel-title" }, "Find a customer"), h("button", { class: "btn slim", onclick: () => panel.close() }, "Close")), field("Name, ID or phone", input), out));
  panel.showModal(); input.focus();
}
addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k" && me.state === "signed_in") { e.preventDefault(); openSearch(); } });

/* ---------- What changed since the last list ---------- */
function changesCard(x) {
  const why = { sample: "Upload your own list each month. TelcoPulse then shows who became a risk since the month before.", first_list: "This is your first list. Upload the next one and you'll see who became a risk in between.",
    no_shared_ids: "Your last two lists have no customer IDs in common, so they can't be compared. Add a customer ID column to both." };
  const line = (n, text, link) => h("li", {}, h("strong", { class: "num" }, n0(n)), h("span", {}, text, link && n > 0 && [" ", h("a", { href: "/customers?show=moved_up" }, "See who")]));
  return h("div", { class: "card w6" }, h("h2", {}, "Since your last list"), x.available
    ? [h("p", { class: "sub" }, `Compared with ${x.previous_file}, ${when(x.previous_at)}.`), h("ul", { class: "diff" }, line(x.moved_up, "were low risk and may now leave.", true), line(x.moved_down, "were at risk and are now low risk."), line(x.gone, x.gone ? `are no longer listed. We had flagged ${n0(x.gone_flagged)} of them.` : "are no longer listed."), line(x.joined, "are new."))]
    : h("p", { class: "sub" }, why[x.why] || why.sample));
}

/* ---------- What works (Results page) ---------- */
function whatWorks(r) {
  if (!r.known) return "";
  return h("div", { class: "cards two" }, h("div", { class: "card" }, h("h2", {}, "How each offer did"), h("p", { class: "sub", style: "margin-bottom:10px" }, "Finished calls only. A few calls are not enough to compare offers."),
      table(["Offer", "Stayed", "Left", "Share who stayed"], r.by_offer.map(o => [o.name, n0(o.stayed), n0(o.left), pct(o.stay_rate)]))),
    h("div", { class: "card" }, h("h2", {}, "Why customers left"), r.left_reasons.length ? table(["Main reason", "Customers"], r.left_reasons.map(x => [x.name, n0(x.customers)])) : h("p", { class: "sub" }, "Choose a reason when you mark a customer as leaving in the call queue.")));
}

/* ---------- Control group (Results page) ---------- */
function controlGroup(x) {
  const f = x.finished, one = v => (v * 100).toFixed(1) + "%", points = v => `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}`;
  const say = { works: ["Yes, they do", "Luck alone is unlikely to explain this."], unsure: ["Not sure yet", "This difference could be luck. Run more campaigns with a control group to find out."], harms: ["No, they may be doing harm", "Fewer called customers stayed. Change the offers or the calls before the next campaign."] };
  const row = (name, rate, k, n, color) => h("div", { class: "group" }, h("div", { class: "row between" }, h("strong", {}, name), h("strong", { class: "num" }, one(rate))), h("div", { class: "track" }, h("i", { style: `width:${rate * 100}%;background:${color}` })), h("span", { class: "muted small" }, `${n0(k)} of ${n0(n)} are still customers`));
  return h("section", { class: "card stack test", style: "--gap:18px" }, h("h2", {}, f ? `Do the offers really work? ${say[f.verdict][0]}` : "Do the offers really work?"),
    f && [h("div", { class: "groups" }, row("Called", f.called_rate, f.called_stayed, f.called, C.c1), row("Left out", f.held_rate, f.held_stayed, f.held, C.c2)),
      h("p", {}, `Difference: ${points(f.difference)} points. The true difference is probably between ${points(f.low)} and ${points(f.high)}. ${say[f.verdict][1]}`), f.verdict === "works" && h("p", {}, `That is about ${plural(f.extra_kept, "customer")} who stayed because of the campaign.`)],
    x.running.map(t => h("div", { class: "row between" }, h("p", {}, `Test from ${when(t.created_at)}: ${n0(t.called)} to call and ${n0(t.held)} left out. Upload your next customer list to see the result.`), confirmButton("End this test", "Press again to end it", async () => { try { await api(`/api/experiments/${t.id}`, { method: "DELETE" }); toast("Test ended. Those customers can be called again."); } catch (e) { toast(e.message); } render(); }))),
    !f && !x.running.length && h("p", { class: "sub" }, "Some customers stay without any offer. To measure what your offers change, tick ", h("strong", {}, "Check if the offers really work"), " in the ", h("a", { href: "/planner" }, "campaign planner"), "."));
}
