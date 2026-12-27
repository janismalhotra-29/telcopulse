"use strict";
// All text from files and the server is added with textContent, never as HTML.
const $ = (s, el = document) => el.querySelector(s);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k === "value" || k === "checked") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
  return el;
}
const topBar = $("#top"), main = $("#main"), bar = $("#bar"), panel = $("#panel"), toastEl = $("#toast");
let me = {}, visit = 0;

async function api(path, { method = "GET", body, form } = {}) {
  let res;
  try {
    res = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: form || (body && JSON.stringify(body)) });
  } catch { throw Object.assign(new Error("TelcoPulse can't be reached. Check that the server is running, then try again."), { status: 0 }); }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401 && me.state === "signed_in") { me = {}; panel.close(); start(); }
  let msg = data.detail;
  if (Array.isArray(msg)) msg = msg.map(e => `${String(e.loc.at(-1)).replace(/_/g, " ")}: ${e.msg}`).join(". ");
  throw Object.assign(new Error(msg || "Something went wrong on the server. Try again."), { status: res.status, data });
}

const n0 = x => Number(x).toLocaleString();
const pct = x => Math.round(x * 100) + "%";
const money = (x, exact) => (x < 0 ? "-" : "") + me.currency + Math.abs(x).toLocaleString(undefined, exact ? { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 });
const plural = (n, one, many) => `${n0(n)} ${n === 1 ? one : many || one + "s"}`;
const when = s => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const months = n => n < 1 ? "under a month" : n < 24 ? plural(n, "month") : `${Math.floor(n / 12)} years`;
const LEVEL = { HIGH: "High risk", MEDIUM: "Medium risk", LOW: "Low risk" };
const STATUS = { to_call: "To call", called: "Called", stayed: "Stayed", left: "Left" };
const bars = () => h("span", { class: "bars", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
const risk = (level, prob) => h("span", { class: "risk " + level }, bars(), h("span", {}, LEVEL[level]), prob != null && h("span", { class: "num" }, pct(prob)));
const outOfTen = r => r == null ? "" : `about ${Math.round(r * 10)} in 10`;
const errorBox = e => h("p", { class: "error", role: "alert" }, e.message);

let toastTimer;
function toast(text, action, fn) {
  clearTimeout(toastTimer);
  toastEl.replaceChildren(h("span", {}, text), action ? h("button", { class: "link", onclick: () => { toastEl.className = ""; fn(); } }, action) : "");
  toastEl.className = "on";
  toastTimer = setTimeout(() => toastEl.className = "", action ? 8000 : 4000);
}
async function working(btn, label, fn) {
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = old; }
}
const field = (label, input, hint) => h("label", { class: "field" }, h("span", {}, label), input, hint && h("small", {}, hint));
const select = (name, options, value, onchange) => {
  const s = h("select", { name, onchange }, options.map(([v, t]) => h("option", { value: v }, t)));
  if (value != null) s.value = value;
  return s;
};

/* ---------- Navigation ---------- */
const PAGES = {
  "/": ["Dashboard", dashboardPage], "/trends": ["Company trends", trendsPage], "/customers": ["Customers at risk", customersPage], "/calls": ["Call queue", callsPage], "/planner": ["Campaign planner", plannerPage], "/check": ["Churn prediction", predictionPage],
  "/analytics": ["Analytics and savings", analyticsPage], "/proof": ["Does it work?", proofPage], "/results": ["Results", resultsPage], "/report": ["Report", reportPage],
  "/model": ["Model performance", modelPage], "/monitoring": ["Monitoring", monitoringPage], "/admin": ["Settings", adminPage] };
function go(url) { history.pushState({}, "", url); render(); }
document.addEventListener("click", e => {
  const a = e.target.closest("a[href^='/']");
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || a.target || a.hasAttribute("download") || !PAGES[new URL(a.href).pathname]) return;
  e.preventDefault(); go(a.getAttribute("href"));
});
addEventListener("popstate", () => render());

let menuOpen = false;
function drawBar(waiting) {
  const here = location.pathname;
  const link = p => h("a", { href: p, "aria-current": here === p && "page" }, icon(p), h("span", {}, PAGES[p][0]), p === "/calls" && waiting ? h("b", { title: `${plural(waiting, "call")} to make` }, n0(waiting)) : "");
  document.body.classList.add("app");
  document.body.classList.remove("menu");
  bar.hidden = topBar.hidden = false;
  const toStart = () => { introAgain = true; };  // The link itself then opens the dashboard, which plays the start page first.
  const others = me.role === "admin" ? ["/model", "/monitoring", "/admin"] : [];
  const rest = h("div", { id: "more-pages", hidden: !(menuOpen || others.includes(here)) }, others.map(link), champion && h("a", { class: "champion", href: "/model" }, h("strong", {}, "Model in use"), h("span", {}, champion.algorithm), h("span", {}, `ROC-AUC ${pct1(champion.metrics.roc_auc)}`)));
  const moreButton = h("button", { class: "more-pages", type: "button", "aria-controls": "more-pages", "aria-expanded": String(!rest.hidden), onclick: () => { menuOpen = rest.hidden; rest.hidden = !menuOpen; moreButton.setAttribute("aria-expanded", String(menuOpen)); } }, "Model and settings");
  bar.replaceChildren(h("a", { class: "logo", href: "/", title: "Go to the start page", onclick: toStart }, bars(), h("span", {}, "TelcoPulse", h("small", {}, "Customer retention"))),
    h("nav", { "aria-label": "Main" }, h("a", { href: "/", onclick: toStart }, icon("start"), h("span", {}, "Start page")), ["/"].map(link)),
    h("nav", { "aria-label": "Daily work" }, h("button", { type: "button", onclick: openUpload }, icon("upload"), h("span", {}, "Upload your CSV")), ["/check", "/customers", "/calls", "/planner", "/results"].map(link)),
    h("nav", { "aria-label": "Graphs" }, ["/trends", "/analytics", "/proof"].map(link)),
    others.length > 0 && h("nav", { "aria-label": "Model and settings" }, moreButton, rest));
  topBar.replaceChildren(h("button", { class: "burger", "aria-label": "Open the menu", onclick: () => document.body.classList.toggle("menu") }, h("i"), h("i"), h("i")),
    h("strong", {}, (PAGES[here] || PAGES["/"])[0]),
    h("div", { class: "who" }, h("button", { class: "round", "aria-label": "Find a customer", title: "Find a customer (Ctrl+K)", onclick: openSearch }, icon("find")), h("button", { class: "round", "aria-label": document.documentElement.dataset.theme === "dark" ? "Use light colours" : "Use dark colours", title: "Light or dark", onclick: () => { setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true); render(); } }, icon("theme")),
      !me.demo && h("button", { class: "btn main slim", onclick: openUpload }, "Upload", h("span", { class: "wide" }, "\u00a0customers")),
      me.demo || me.testing ? h("span", { class: "chip" }, me.demo ? "Live demo" : "Testing mode") : [h("span", {}, me.username), h("button", { class: "link", onclick: signOut }, "Sign out")]));
}
function openUpload() {
  document.body.classList.remove("menu");
  if (me.demo) {  // The public website never takes in customer files.
    panel.replaceChildren(h("div", { class: "panel stack", style: "--gap:24px" }, h("div", { class: "row between" }, h("h2", { id: "panel-title" }, "Upload your CSV"), h("button", { class: "btn slim", onclick: () => panel.close() }, "Close")),
      h("p", {}, "Uploading is off on this public website, so nobody can put real customer details here. It works when you run TelcoPulse on your own computer."), h("div", { class: "row" }, h("button", { class: "btn main", onclick: () => { panel.close(); go("/check"); } }, "Check one customer instead")), columnsHelp()));
    return panel.showModal();
  }
  panel.replaceChildren(h("div", { class: "panel stack", style: "--gap:24px" }, h("div", { class: "row between" }, h("h2", { id: "panel-title" }, "Upload customers"), h("button", { class: "btn slim", onclick: () => panel.close() }, "Close")),
    uploader(d => { panel.close(); go("/"); uploadSummary(d); }), columnsHelp()));
  panel.showModal();
}
let champion = null;
let waitingCalls = 0;
async function refreshWaiting() {
  try { waitingCalls = (await api(callsUrl(0))).counts.ready; drawBar(waitingCalls); $("#callnow")?.replaceChildren(callsLink()); } catch { /* the page shows its own error */ }
}
async function render() {
  if (me.state !== "signed_in") return start();
  const mine = ++visit, [title, draw] = PAGES[location.pathname] || PAGES["/"];
  document.title = `${title} | TelcoPulse`;
  drawBar(waitingCalls);
  let content;
  waitingMounts.length = 0;
  try { content = await draw(); } catch (e) { content = h("div", { class: "stack" }, errorBox(e), h("button", { class: "btn", onclick: render }, "Try again")); }
  if (mine !== visit || me.state !== "signed_in") return;
  clearCharts();
  main.replaceChildren(content);
  mountCharts();
  scrollTo(0, 0); main.focus({ preventScroll: true });
}
async function signOut() { await api("/api/logout", { method: "POST" }).catch(() => {}); me = {}; waitingCalls = 0; history.replaceState({}, "", "/"); start(); }

/* ---------- Sign in and first-time setup ---------- */
async function start() {
  try { me = await api("/api/me"); } catch (e) { bar.hidden = true; main.replaceChildren(h("div", { class: "stack" }, errorBox(e), h("button", { class: "btn main", onclick: start }, "Try again"))); return; }
  if (me.state === "signed_in") { render(); refreshWaiting(); if (me.role === "admin") api("/api/admin/model").then(m => { champion = m; drawBar(waitingCalls); }).catch(() => {}); return; }
  bar.hidden = topBar.hidden = true;
  document.body.classList.remove("app");
  document.title = "TelcoPulse";
  const first = me.state === "setup", problem = h("div");
  const form = h("form", { class: "stack", onsubmit: async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    try { await working($("button", form), first ? "Creating account" : "Signing in", () => api(first ? "/api/setup" : "/api/login", { method: "POST", body: f })); start(); }
    catch (err) { problem.replaceChildren(errorBox(err)); }
  } },
    h("h2", {}, first ? "Create the admin account" : "Sign in"),
    first && h("p", { class: "muted" }, "This is a one-time step. You can add your team afterwards."),
    problem,
    field("Username", h("input", { type: "text", name: "username", required: true, minlength: first && 2, autocomplete: "username", autocapitalize: "none" })),
    field("Password", h("input", { type: "password", name: "password", required: true, minlength: first && 8, autocomplete: first ? "new-password" : "current-password" }), first && "At least 8 characters."),
    first && me.needs_code && field("Setup code", h("input", { type: "text", name: "setup_code", required: true, autocomplete: "off" }), "Printed in the window where the server was started."),
    h("button", { class: "btn main" }, first ? "Create account" : "Sign in"));
  main.replaceChildren(h("div", { class: "gate" },
    h("div", { class: "side" }, bars(), h("h1", {}, "Know who is about to leave, while you can still call them"), h("p", {}, "TelcoPulse reads your customer list, finds the people likely to leave, and suggests what to offer each one.")),
    h("div", {}, form)));
}

/* ---------- Uploading ---------- */
/* Says what was left out or assumed. A clean file only gets a short message. */
function uploadSummary(d) {
  const kinds = { skipped: "Left out", assumed: "Filled in for you", warning: "Please check" };
  if (!d.notes.length) return toast(`${plural(d.customers, "customer")} ready`);
  panel.replaceChildren(h("div", { class: "panel stack", style: "--gap:24px" }, h("h2", { id: "panel-title" }, d.customers === d.rows_in_file ? `All ${plural(d.customers, "customer")} are ready` : `${n0(d.customers)} of ${plural(d.rows_in_file, "row")} are ready`),
    Object.entries(kinds).map(([k, title]) => { const some = d.notes.filter(n => n.type === k); return some.length > 0 && h("div", { class: "stack", style: "--gap:8px" }, h("h3", {}, title), h("ul", { class: "why" }, some.map(n => h("li", {}, n.count ? `${plural(n.count, "row")} ${n.count === 1 ? n.text.replace(/^have /, "has ").replace(/^are /, "is ").replace(/^repeat /, "repeats ") : n.text}.` : n.text)))); }),
    d.notes.some(n => n.type === "skipped") && h("p", { class: "muted" }, "Fix these rows in your file and upload it again to include them."), h("button", { class: "btn main", onclick: () => panel.close() }, "See the dashboard")));
  panel.showModal();
}
function uploader(done) {
  const box = h("div", { class: "drop" });
  const input = h("input", { type: "file", accept: ".csv,.xlsx", hidden: true, onchange: () => input.files[0] && send(input.files[0]) });
  const idle = err => box.replaceChildren(h("div", { class: "stack" }, err && errorBox(err), h("div", {},
    h("h2", {}, "Upload your customer list"), h("p", { class: "muted" }, "Drop a CSV or Excel file here. One row per customer."),
    h("div", { class: "row" }, h("button", { class: "btn main", onclick: () => { input.value = ""; input.click(); } }, "Choose a file"),
      h("button", { class: "btn", onclick: sample }, "Try it with sample customers")), input)));
  const busy = text => box.replaceChildren(h("p", { class: "busy", role: "status" }, bars(), text));
  async function send(file, mapping) {
    if (file.size > 20 * 1024 * 1024) return idle(new Error("This file is larger than 20 MB. Split it into smaller files and upload them one at a time."));
    busy(`Checking ${file.name}`);
    const form = new FormData();
    form.append("file", file);
    if (mapping) form.append("mapping", JSON.stringify(mapping));
    try { done(await api("/api/upload", { method: "POST", form })); }
    catch (e) { e.data?.needs_mapping ? match(file, e.data) : idle(e); }
  }
  async function sample() { busy("Checking the sample customers"); try { done(await api("/api/upload/sample", { method: "POST" })); } catch (e) { idle(e); } }
  function match(file, d) {
    const required = Object.entries(d.fields).filter(([, f]) => f.required);
    const form = h("form", { class: "stack", style: "text-align:left;max-width:620px;margin:auto", onsubmit: e => { e.preventDefault(); send(file, Object.fromEntries([...new FormData(form)].filter(([, v]) => v))); } },
      h("h2", {}, "Which column is which?"),
      h("p", { class: "muted" }, `We couldn't match every column in ${file.name}. Pick the right one for each line.`),
      required.map(([key, f]) => {
        const hint = h("small"), show = () => hint.textContent = s.value ? `For example: ${(d.samples[s.value] || []).join(", ") || "empty"}` : "";
        const s = select(key, [["", "Choose a column"], ...d.columns.map(c => [c, c])], d.guess[key] || "", show);
        s.required = true; show();
        return h("label", { class: "field" }, h("span", {}, f.label), s, hint);
      }),
      h("p", { class: "muted small" }, "If your file has no such column, add it in your spreadsheet first. All four are needed to work out the risk."),
      h("div", { class: "row" }, h("button", { class: "btn main" }, "Continue"), h("button", { type: "button", class: "btn", onclick: () => idle() }, "Use another file")));
    box.replaceChildren(form);
    $("select", form).focus();
  }
  box.addEventListener("dragover", e => { e.preventDefault(); box.classList.add("over"); });
  box.addEventListener("dragleave", () => box.classList.remove("over"));
  box.addEventListener("drop", e => { e.preventDefault(); box.classList.remove("over"); if (e.dataTransfer.files[0]) send(e.dataTransfer.files[0]); });
  idle();
  return box;
}
const columnsHelp = () => h("section", {}, h("div", { class: "row between" }, h("h2", {}, "What your file needs"), h("a", { href: "/api/sample-file", download: true }, "Download an example file")),
  h("div", { class: "tablewrap", style: "margin-top:12px" }, h("table", {}, h("thead", {}, h("tr", {}, ["Column", "What goes in it", "Needed?"].map(t => h("th", { scope: "col" }, t)))),
    h("tbody", {}, [["Months as a customer", "A number, such as 14", "Yes"], ["Monthly bill", "A number, such as 70.50", "Yes"], ["Contract type", "Month-to-month, One year or Two year", "Yes"], ["Internet service", "Fiber optic, DSL or No", "Yes"],
      ["Customer ID, name, phone", "Shown to your team so they know who to call", "Helpful"], ["Tech support, online security, payment method", "Yes or No, and how they pay", "More accurate"]].map(r => h("tr", {}, r.map(c => h("td", {}, c))))))));

/* ---------- Customer rows, approving, status ---------- */
const who = c => c.name || c.customer_id;
async function approve(ids, key, btn) {
  try {
    const r = await working(btn, "Approving", () => api("/api/offers", { method: "POST", body: { customer_ids: ids, offer_key: key } }));
    refreshWaiting();
    const made = ids.map(i => r.offers[i]).filter(o => o && o.status === "to_call");
    if (r.approved === 1 && ids.length === 1) toast("Offer approved. Ready to call.", "Undo", async () => { try { await api(`/api/offers/${made[0].id}`, { method: "DELETE" }); toast("Offer undone"); } catch (e) { toast(e.message); } refreshWaiting(); render(); });
    else toast(r.approved ? `${plural(r.approved, "offer")} approved${r.skipped ? `. ${n0(r.skipped)} already had one` : ""}` : "Already approved earlier");
    return r.offers;
  } catch (e) { toast(e.message); }
}
function statusSelect(offer, name, changed) {
  const s = select("status", Object.entries(STATUS), offer.status, async () => {
    s.disabled = true;
    try { Object.assign(offer, await api(`/api/offers/${offer.id}`, { method: "PATCH", body: { status: s.value } })); toast(`Marked as ${STATUS[offer.status].toLowerCase()}`); refreshWaiting(); changed?.(); }
    catch (e) { s.value = offer.status; toast(e.message); } finally { s.disabled = false; }
  });
  s.setAttribute("aria-label", `Status for ${name}`);
  return s;
}
function customerRow(c, pick) {
  const action = h("div"), offerCell = h("div");
  const draw = () => {
    const o = c.approved, best = c.offers[0];
    offerCell.replaceChildren(h("span", { class: "lab" }, o ? "Approved offer" : "Suggested offer"), h("p", {}, o ? o.title : best.title),
      !o && best.risk_after != null && h("p", { class: "muted small" }, `Estimated risk if they accept: ${pct(best.risk_after)}`) || "");
    action.replaceChildren(o ? statusSelect(o, who(c)) : h("button", { class: "btn main slim", onclick: async e => { const r = await approve([c.customer_id], null, e.target); if (r?.[c.customer_id]) { c.approved = r[c.customer_id]; draw(); pick?.update(); } } }, "Approve offer"));
    if (tick) { tick.hidden = !!o; if (o) tick.checked = false; }
  };
  const tick = pick && h("input", { type: "checkbox", "aria-label": `Select ${who(c)}`, onchange: () => pick.toggle(c, tick.checked) });
  const li = h("li", {}, pick && h("div", { class: "tick" }, tick),
    h("div", {}, h("button", { class: "cid", onclick: () => openCustomer(c, () => { draw(); pick?.update(); }) }, who(c)), c.name && h("p", { class: "muted small" }, c.customer_id), c.phone && h("p", { class: "small" }, h("a", { href: "tel:" + c.phone.replace(/[^\d+]/g, "") }, c.phone)),
      h("p", { style: "margin-top:6px" }, risk(c.level, c.prob)), h("p", { class: "muted small num" }, `${money(c.monthly, true)} a month`)),
    h("div", {}, h("span", { class: "lab" }, c.reasons.up.length ? "Why they may leave" : "Why they may stay"), h("ul", { class: "why" + (c.reasons.up.length ? "" : " good") }, (c.reasons.up.length ? c.reasons.up : c.reasons.down).map(r => h("li", {}, r.text)))),
    offerCell, action);
  draw();
  return li;
}
const customerList = (rows, pick) => h("ul", { class: "list" }, rows.map(c => customerRow(c, pick)));

function openCustomer(c, changed) {
  let key = c.offers[0].key;
  if (panel.open) panel.close();
  const draw = () => panel.replaceChildren(h("div", { class: "panel stack", style: "--gap:26px" },
    h("div", { class: "row between" }, h("h2", { id: "panel-title" }, who(c)), h("button", { class: "btn slim", onclick: () => panel.close() }, "Close")),
    h("div", { class: "stack", style: "--gap:8px" }, risk(c.level), h("p", {}, `${pct(c.prob)} chance of leaving. They pay ${money(c.yearly)} a year.`), h("button", { class: "link", type: "button", onclick: () => copyMessage(c) }, "Copy a message for them"), c.phone && h("a", { class: "btn main", href: "tel:" + c.phone.replace(/[^\d+]/g, "") }, `Call ${c.phone}`)),
    c.reasons.up.length > 0 && h("div", { class: "stack", style: "--gap:8px" }, h("h3", {}, "Why they may leave"), h("ul", { class: "why" }, c.reasons.up.map(r => h("li", {}, r.text)))),
    c.reasons.down.length > 0 && h("div", { class: "stack", style: "--gap:8px" }, h("h3", {}, "What keeps them"), h("ul", { class: "why good" }, c.reasons.down.map(r => h("li", {}, r.text)))),
    c.approved ? h("div", { class: "stack", style: "--gap:10px" }, h("h3", {}, "Approved offer"), h("p", {}, h("strong", {}, c.approved.title)), h("p", { class: "muted" }, c.approved.detail), field("What happened?", statusSelect(c.approved, who(c), changed)))
      : h("div", { class: "stack", style: "--gap:12px" }, h("h3", {}, "Choose an offer"), offerOptions(c.offers, k => key = k, c.customer_id),
        h("button", { class: "btn main", onclick: async e => { const r = await approve([c.customer_id], key, e.target); if (r?.[c.customer_id]) { c.approved = r[c.customer_id]; changed?.(); draw(); } } }, "Approve offer")),
    callScript(c), customerHistory(c.customer_id),
    h("div", { class: "stack", style: "--gap:10px" }, h("h3", {}, "Their plan"), h("dl", { class: "facts" }, [["Customer ID", c.customer_id], ["Customer for", months(c.tenure)], ["Monthly bill", money(c.monthly, true)], ["Contract", c.details.Contract], ["Internet", c.details.InternetService], ["Tech support", c.details.TechSupport], ["Online security", c.details.OnlineSecurity], ["Pays by", c.details.PaymentMethod]].map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])))));
  draw(); panel.showModal(); panel.scrollTop = 0;
}
panel.addEventListener("click", e => { if (e.target === panel) panel.close(); });
const offerOptions = (offers, onpick, group) => h("div", {}, h("ul", { class: "opts" }, offers.map((o, i) => {
  const text = h("span", {}, h("strong", {}, o.title), i === 0 && h("span", { class: "muted" }, " (suggested)"), h("br"), h("span", { class: "muted small" }, o.detail, o.risk_after != null && ` Estimated risk ${pct(o.risk_after)}, cost up to ${money(o.yearly_cost)} a year.`));
  return h("li", {}, onpick ? h("label", {}, h("input", { type: "radio", name: "offer-" + group, checked: i === 0, onchange: () => onpick(o.key) }), text) : text);
})), h("p", { class: "muted small" }, "Estimates come from how similar customers behaved in the past. They are not a promise."));

/* ---------- Customers at risk ---------- */
async function customersPage() {
  const q = new URLSearchParams(location.search), get = (k, d) => q.get(k) || d;
  const state = { level: get("level", "at_risk"), show: get("show", "any"), search: get("search", ""), sort: get("sort", "loss"), page: +get("page", 1) || 1 };
  const chosen = new Map(), body = h("div"), foot = h("div");
  const pick = {
    toggle(c, on) { on ? chosen.set(c.customer_id, c) : chosen.delete(c.customer_id); this.update(); },
    update() {
      for (const [id, c] of chosen) if (c.approved) chosen.delete(id);
      foot.replaceChildren(chosen.size ? h("div", { class: "pickbar row between" }, h("span", {}, `${plural(chosen.size, "customer")} selected`), h("div", { class: "row" },
        h("button", { class: "link", onclick: () => { chosen.clear(); load(); } }, "Clear"),
        h("button", { class: "btn slim", onclick: async e => { if (await approve([...chosen.keys()], null, e.target)) { chosen.clear(); load(); } } }, `Approve ${plural(chosen.size, "offer")}`))) : "");
    }
  };
  let ask = 0;
  async function load() {
    const mine = ++ask, params = new URLSearchParams(state);
    history.replaceState({}, "", "/customers?" + params);
    exportLink.href = "/api/customers/export?" + new URLSearchParams({ level: state.level, show: state.show, search: state.search });
    try {
      const d = await api("/api/customers?" + params);
      if (mine !== ask) return d;
      chosen.clear(); pick.update();
      const turn = p => { state.page = p; load().then(() => scrollTo(0, 0)); };
      if (!d.total) { body.replaceChildren(h("div", { class: "stack" }, h("p", {}, "No customers match these choices."), h("button", { class: "btn", onclick: () => go("/customers") }, "Clear filters"))); return d; }
      const open = d.customers.filter(c => !c.approved);
      const all = open.length > 0 && h("button", { class: "link", onclick: () => { const boxes = body.querySelectorAll(".tick input:not([hidden])"); boxes.forEach((b, i) => { b.checked = true; chosen.set(open[i].customer_id, open[i]); }); pick.update(); } }, `Select all ${n0(open.length)} on this page`);
      body.replaceChildren(h("div", { class: "row between", style: "margin-bottom:16px" }, h("p", { role: "status" }, plural(d.total, "customer")), all),
        h("div", { class: "pick" }, h("div", { class: "heads", "aria-hidden": "true" }, ["", "Customer", "Why", "Offer", ""].map(t => h("span", {}, t))), customerList(d.customers, pick)),
        d.pages > 1 && h("div", { class: "row between", style: "margin-top:22px" }, h("button", { class: "btn slim", disabled: d.page <= 1, onclick: () => turn(d.page - 1) }, "Previous"), h("span", {}, `Page ${n0(d.page)} of ${n0(d.pages)}`), h("button", { class: "btn slim", disabled: d.page >= d.pages, onclick: () => turn(d.page + 1) }, "Next")) || "");
      return d;
    } catch (e) { if (mine === ask) body.replaceChildren(errorBox(e)); return { has_data: true }; }
  }
  const set = k => e => { state[k] = e.target.value; state.page = 1; load(); };
  let typing;
  const exportLink = h("a", { class: "btn", download: true, href: "#" }, "Download this list");
  const first = await load();
  if (first && !first.has_data) return h("div", { class: "stack" }, h("h1", {}, "No customers yet"), h("p", { class: "lead" }, "Upload your customer list and the people worth calling will appear here."), h("a", { class: "btn main", href: "/" }, "Upload a list"));
  return h("div", {}, h("div", { class: "row between" }, h("h1", {}, "Customers at risk"), exportLink),
    h("div", { class: "sheet", style: "margin-top:22px" }, h("div", { class: "tools", style: "margin-top:0" },
      h("div", { class: "find field" }, field("Find a customer", h("input", { type: "search", value: state.search, placeholder: "Name, ID or phone", oninput: e => { clearTimeout(typing); typing = setTimeout(() => set("search")(e), 250); } }))),
      field("Risk", select("level", [["at_risk", "High and medium"], ["high", "High only"], ["medium", "Medium only"], ["low", "Low only"], ["all", "Everyone"]], state.level, set("level"))),
      field("Show", select("show", [["any", "Any"], ["new", "Not approved yet"], ["to_call", "Approved, to call"], ["approved", "All approved"], ["moved_up", "Newly at risk since last list"], ["held", "Left out for a test"]], state.show, set("show"))),
      field("Sort by", select("sort", [["loss", "Most money at stake"], ["risk", "Highest risk"], ["bill", "Biggest bill"], ["newest", "Newest customers"]], state.sort, set("sort")))),
    body), foot);
}

/* ---------- Results ---------- */
async function resultsPage() {
  const page = +new URLSearchParams(location.search).get("page") || 1;
  const [r, list] = await Promise.all([api("/api/results"), api(`/api/offers?size=25&page=${page}`)]);
  if (!r.total) return h("div", { class: "stack" }, h("h1", {}, "No offers yet"), h("p", { class: "lead" }, "When you approve an offer and record how the call went, you'll see here how many customers stayed."), h("a", { class: "btn main", href: "/customers" }, "Choose who to call"));
  const c = r.counts;
  const headline = r.known ? `${n0(c.stayed.offers)} of ${plural(r.known, "customer")} stayed` : `${plural(r.total, "offer")} approved, no outcomes yet`;
  return h("div", {}, h("div", { class: "row between" }, h("h1", {}, headline), h("a", { class: "btn", href: "/api/offers/export", download: true }, "Download offers")),
    h("p", { class: "lead", style: "margin-top:12px" }, r.known ? `They pay ${money(c.stayed.yearly)} a year. Their offers cost up to ${money(c.stayed.cost)} a year. Some may have stayed without an offer.` : "After each call, mark whether the customer stayed or left."),
    h("div", { class: "cards two", style: "margin-top:24px" }, chartCard("Where the offers stand", null, 210, () => ({ type: "bar", data: { labels: Object.values(STATUS), datasets: [{ label: "Offers", data: Object.keys(STATUS).map(k => c[k].offers), backgroundColor: [C.c2, C.c3, RISK.LOW, RISK.HIGH], borderRadius: 4, maxBarThickness: 34 }] }, options: { indexAxis: "y", plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false } } } } })),
      chartCard("Yearly bills by outcome", null, 210, () => ({ type: "doughnut", data: { labels: ["Waiting", "Stayed", "Left"], datasets: [{ data: [c.to_call.yearly + c.called.yearly, c.stayed.yearly, c.left.yearly], backgroundColor: [C.c2, RISK.LOW, RISK.HIGH], borderWidth: 2 }] }, options: { cutout: "66%", plugins: { legend: { position: "right" }, tooltip: { callbacks: { label: x => ` ${x.label}: ${money(x.parsed)}` } } } } }))),
    controlGroup(r.experiment), whatWorks(r),
    h("div", { class: "stats" }, Object.keys(STATUS).map(k => h("div", {}, h("span", { class: "muted" }, STATUS[k]), h("strong", { class: "num" }, n0(c[k].offers))))),
    h("section", { class: "stack sheet" }, h("h2", {}, "Offers"), h("ul", { class: "list" }, list.offers.map(o => h("li", {},
      h("div", {}, h("p", {}, h("strong", {}, o.name || o.customer_id)), o.phone && h("a", { href: "tel:" + o.phone.replace(/[^\d+]/g, "") }, o.phone), h("p", { class: "muted small" }, `Risk was ${pct(o.risk_before)}`)),
      h("div", {}, h("p", {}, o.title), h("p", { class: "muted small" }, `Bill ${money(o.yearly)} a year`)),
      h("p", { class: "muted small" }, `Approved by ${o.created_by} on ${when(o.created_at)}`), h("div", {}, statusSelect(o, o.name || o.customer_id, render))))),
      list.pages > 1 && h("div", { class: "row between" }, page > 1 ? h("a", { class: "btn slim", href: `/results?page=${page - 1}` }, "Previous") : h("span"), h("span", {}, `Page ${page} of ${list.pages}`), page < list.pages ? h("a", { class: "btn slim", href: `/results?page=${page + 1}` }, "Next") : h("span"))));
}

/* ---------- Admin ---------- */
const TABS = { train: ["Training", adminTrain], settings: ["Offers and currency", adminSettings], team: ["Team", adminTeam], connect: ["Connect a system", adminConnect], data: ["Data", adminData] };
async function adminPage() {
  if (me.role !== "admin") return h("div", { class: "stack" }, h("h1", {}, "Admins only"), h("p", { class: "lead" }, "Ask an admin if you need something changed here."), h("a", { class: "btn main", href: "/" }, "Go to Home"));
  const tab = TABS[new URLSearchParams(location.search).get("tab")] ? new URLSearchParams(location.search).get("tab") : "train";
  return h("div", {}, h("h1", {}, "Settings"), h("div", { class: "tabs" }, Object.entries(TABS).map(([k, [t]]) => h("a", { href: `/admin?tab=${k}`, "aria-current": k === tab && "page" }, t))), h("div", { class: "sheet" }, await TABS[tab][1]()));
}
const table = (heads, rows) => h("div", { class: "tablewrap" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map(t => h("th", { scope: "col" }, t)))), h("tbody", {}, rows.map(r => h("tr", {}, r.map(c => h("td", {}, c)))))));
const d3 = x => x == null ? "Not recorded" : x.toFixed(3);
async function adminTrain() {
  const m = await api("/api/admin/model"), out = h("div");
  const input = h("input", { type: "file", accept: ".csv,.xlsx", hidden: true, onchange: async () => {
    const file = input.files[0]; if (!file) return;
    out.replaceChildren(h("p", { class: "busy", style: "justify-content:start", role: "status" }, bars(), `Training on ${file.name}. Keep this page open.`)); btn.disabled = true;
    const form = new FormData(); form.append("file", file);
    try { const r = await api("/api/admin/retrain", { method: "POST", form });
      out.replaceChildren(h("div", { class: "stack" }, h("p", { class: r.promoted ? "good-note" : "warn" }, r.reason), table(["", "ROC-AUC", "Recall", "Precision"], [["Current model", r.production_metrics], ["New model", r.candidate_metrics]].map(([t, x]) => [t, d3(x.roc_auc), d3(x.recall), d3(x.precision)])), r.promoted && h("p", {}, "Upload your customer list again to score it with the new model."))); }
    catch (e) { out.replaceChildren(errorBox(e)); } btn.disabled = false; input.value = "";
  } });
  const btn = h("button", { class: "btn main", onclick: () => input.click() }, "Choose a training file");
  return h("div", {}, h("section", { class: "stack" }, h("h2", {}, "Train on your own customers"),
    h("p", { style: "max-width:68ch" }, `The system last learned from ${m.source}. It is most accurate for you when it has learned from your own customers. ` + "Use the same columns as a customer list, plus one called Churn: Yes if the customer left, No if they stayed. You need at least 500 customers, including 100 who left."),
    h("p", { style: "max-width:68ch" }, "The new model is tested against the current one and replaces it only if it does better."), btn, input, out),
    h("section", { class: "stack" }, h("h2", {}, "Training history"), table(["Date", "File", "Algorithm", "ROC-AUC", "Outcome"], m.history.map(x => [when(x.timestamp), x.source, x.algorithm, d3(x.candidate_metrics.roc_auc), x.promoted ? "Put into use" : "Not used"]))));
}
async function adminSettings() {
  const s = await api("/api/admin/settings"), out = h("div");
  const num = (name, min, max) => h("input", { type: "number", name, value: s[name], min, max, step: "any", required: true });
  const form = h("form", { class: "stack", style: "max-width:680px;--gap:24px", onsubmit: async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(form)); for (const k in f) if (k !== "currency") f[k] = +f[k];
    try { await working($("button", form), "Saving", () => api("/api/admin/settings", { method: "PUT", body: f })); me.currency = f.currency; me.units_per_usd = f.units_per_usd; out.replaceChildren(h("p", { class: "good-note", role: "status" }, "Settings saved. Upload your customer list again to update the offers.")); } catch (err) { out.replaceChildren(errorBox(err)); } } },
    h("h2", {}, "Currency"), h("div", { class: "grid" }, field("Symbol", h("input", { type: "text", name: "currency", value: s.currency, maxlength: 4, required: true }), "The currency used in your files, such as $ or ₹."), field("How many make 1 US dollar?", num("units_per_usd", 0.0001, 1000000), "Use 1 for dollars. The system learned from bills in dollars.")),
    h("h2", {}, "What each offer costs you"), h("p", { class: "muted" }, "As a share of the customer's bill, in percent."),
    h("div", { class: "grid" }, field("Discount for a 1-year contract (%)", num("discount_1yr", 0, 60)), field("Discount for a 2-year contract (%)", num("discount_2yr", 0, 60)), field("Cost of free tech support (%)", num("support_cost", 0, 60)), field("Cost of free online security (%)", num("security_cost", 0, 60))),
    out, h("div", {}, h("button", { class: "btn main" }, "Save settings")));
  return form;
}
const confirmButton = (text, ask, fn) => { const b = h("button", { class: "link", onclick: async () => { if (b.dataset.sure) { try { await fn(); } catch (e) { toast(e.message); } } else { b.dataset.sure = 1; b.textContent = ask; setTimeout(() => { delete b.dataset.sure; b.textContent = text; }, 4000); } } }, text); return b; };
async function adminTeam() {
  const t = await api("/api/admin/team"), out = h("div");
  const form = h("form", { class: "stack", style: "max-width:680px", onsubmit: async e => { e.preventDefault(); try { await api("/api/admin/team", { method: "POST", body: Object.fromEntries(new FormData(form)) }); toast("Team member added"); render(); } catch (err) { out.replaceChildren(errorBox(err)); } } },
    h("h2", {}, "Add someone"), out, h("div", { class: "grid" }, field("Username", h("input", { type: "text", name: "username", required: true, minlength: 2, autocomplete: "off", autocapitalize: "none" })), field("First password", h("input", { type: "password", name: "password", required: true, minlength: 8, autocomplete: "new-password" }), "At least 8 characters."),
      field("They can", select("role", [["staff", "Use every screen except System"], ["admin", "Do everything"]]))), h("div", {}, h("button", { class: "btn main" }, "Add team member")));
  if (me.testing) return h("div", { class: "stack" }, h("h2", {}, "Login is off for testing"), h("p", { style: "max-width:68ch" }, "Anyone using this computer can open TelcoPulse without an account. To turn login on, stop the server, set TELCOPULSE_LOGIN to on, and start it again. You will then create an admin account and can add your team here."));
  return h("div", {}, h("section", { class: "stack" }, h("h2", {}, "Your team"), table(["Username", "Role", "Added", ""], t.users.map(u => [u.username, u.role === "admin" ? "Admin" : "Staff", when(u.created_at), u.username === me.username ? "You" : confirmButton("Remove", "Press again to remove", async () => { await api(`/api/admin/team/${u.id}`, { method: "DELETE" }); toast("Team member removed"); render(); })]))), h("section", {}, form));
}
const fileSize = b => b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`;
async function adminData() {
  const d = await api("/api/admin/data"), id = h("input", { type: "text", required: true, autocomplete: "off" }), out = h("div");
  const erase = confirmButton("Erase this customer", "Press again to erase for good", async () => {
    if (!id.value.trim()) { out.replaceChildren(errorBox(new Error("Type a customer ID first."))); return; }
    try { await api("/api/customer?" + new URLSearchParams({ id: id.value.trim() }), { method: "DELETE" }); out.replaceChildren(h("p", { class: "good-note", role: "status" }, `Everything about ${id.value.trim()} is erased.`)); id.value = ""; refreshWaiting(); } catch (e) { out.replaceChildren(errorBox(e)); }
  });
  return h("div", {}, h("section", { class: "stack" }, h("h2", {}, "What is stored"),
      h("dl", { class: "facts" }, [["Customers in the current list", n0(d.customers)], ["Offers", n0(d.offers)], ["Calls, notes and changes", n0(d.events)], ["Lists uploaded", n0(d.lists)], ["Database size", fileSize(d.size)]].map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      h("p", { style: "max-width:68ch" }, "The backup holds customer details and team accounts, so keep it somewhere safe."), me.demo ? h("p", { class: "muted" }, "Backups are turned off in the public demo.") : h("a", { class: "btn main", href: "/api/admin/backup", download: true }, "Download a backup")),
    h("section", { class: "stack" }, h("h2", {}, "Uploaded lists"), table(["Date", "File", "Customers", "At risk", "Uploaded by"], d.recent_lists.map(x => [when(x.created_at), x.filename, n0(x.customers || 0), n0(x.at_risk || 0), x.created_by]))),
    h("section", { class: "stack", style: "max-width:680px" }, h("h2", {}, "Erase a customer"), h("p", {}, "Use this when someone asks you to delete their data. Their details, risk, offers and call notes are removed and can't be brought back. Take them out of your next file too, or they will return when you upload it."), field("Customer ID", id), out, erase));
}
async function adminConnect() {
  const t = await api("/api/admin/team"), out = h("div");
  const form = h("form", { class: "row", style: "align-items:end", onsubmit: async e => { e.preventDefault(); try { const r = await api("/api/admin/keys", { method: "POST", body: { name: new FormData(form).get("name") } });
    out.replaceChildren(h("div", { class: "good-note stack", style: "--gap:8px" }, h("p", {}, h("strong", {}, "Copy this key now. It won't be shown again.")), h("p", {}, h("code", {}, r.key)), h("button", { class: "btn slim", onclick: () => navigator.clipboard?.writeText(r.key).then(() => toast("Key copied"), () => toast("Select the key and copy it")) }, "Copy key"))); } catch (err) { out.replaceChildren(errorBox(err)); } } },
    h("div", { style: "flex:0 1 340px" }, field("What will use this key?", h("input", { type: "text", name: "name", required: true, maxlength: 60, placeholder: "Billing system" }))), h("button", { class: "btn main" }, "Create key"));
  return h("div", {}, h("section", { class: "stack" }, h("h2", {}, "Use TelcoPulse from your own website or CRM"), h("p", { style: "max-width:68ch" }, "Your system sends a customer's details and gets back the risk, the reasons and the offers. It can also read the list of approved offers to create call tasks."), form, out),
    h("section", { class: "stack" }, h("h2", {}, "Example"), h("pre", {}, h("code", {}, `curl -X POST ${location.origin}/predict \\\n  -H "X-API-Key: YOUR_KEY" -H "Content-Type: application/json" \\\n  -d '{"tenure": 3, "MonthlyCharges": 85, "Contract": "Month-to-month", "InternetService": "Fiber optic"}'`)), h("p", {}, h("a", { href: "/docs", target: "_blank" }, "See everything the API can do"))),
    t.keys.length > 0 && h("section", { class: "stack" }, h("h2", {}, "Keys in use"), table(["Name", "Ends in", "Created", ""], t.keys.map(k => [k.name, h("code", {}, k.hint), when(k.created_at), confirmButton("Delete", "Press again to delete", async () => { await api(`/api/admin/keys/${k.id}`, { method: "DELETE" }); toast("Key deleted"); render(); })]))));
}
start();
