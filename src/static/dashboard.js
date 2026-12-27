"use strict";
// The pages with graphs. Every number comes from the API; none are written here.
const THEMES = {
  light: { HIGH: "#c0392b", MEDIUM: "#d98a1f", LOW: "#2f8a63", c1: "#8f2440", c2: "#c07f1e", c3: "#1779ad", main: "#7a1f35", mute: "#c9aab3", grid: "#ece7ea", text: "#665a61", ink: "#2a1d24", card: "#ffffff" },
  dark: { HIGH: "#ff6a66", MEDIUM: "#f0b445", LOW: "#45b588", c1: "#ff9b85", c2: "#e0a63a", c3: "#b9aaa6", main: "#ff9b85", mute: "#6b5a5f", grid: "#3b3134", text: "#bdb1b4", ink: "#f5f0f0", card: "#231c1f" } };
const C = {}, RISK = {}, CONTRACT_COLOR = {};
function setTheme(name, save) {
  document.documentElement.dataset.theme = name;
  Object.assign(C, THEMES[name]);
  for (const k of ["HIGH", "MEDIUM", "LOW"]) RISK[k] = C[k];
  Object.assign(CONTRACT_COLOR, { "Month-to-month": C.c1, "One year": C.c2, "Two year": C.c3 });
  Chart.defaults.color = C.text; Chart.defaults.scale.grid.color = C.grid; Chart.defaults.elements.arc.borderColor = C.card;
  if (save) try { localStorage.setItem("telcopulse-look", name); } catch { /* the choice just isn't remembered */ }
}
function savedTheme() { try { return localStorage.getItem("telcopulse-look"); } catch { return null; } }
setTheme(savedTheme() === "dark" ? "dark" : "light");
const CONTRACT_NAME = { "Month-to-month": "Month-to-month", "One year": "1 year", "Two year": "2 years" };
const INTERNET_NAME = { "Fiber optic": "Fibre", DSL: "DSL", No: "No internet" };
const pct1 = x => (x * 100).toFixed(1) + "%";
const short = v => (v < 0 ? "-" : "") + me.currency + Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(Math.abs(v));

/* ---------- Icons ---------- */
const ICONS = {
  upload: "M12 16V4M7 9l5-5 5 5M4 16v4h16v-4", start: "M3 11l9-8 9 8M5 9.5V20h5v-6h4v6h5V9.5",
  "/planner": "M12 2v4M12 18v4M2 12h4M18 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", theme: "M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z",
  "/": "M3 3h8v10H3zM13 3h8v6h-8zM13 11h8v10h-8zM3 15h8v6H3z", "/customers": "M5 3h4l2 5-3 2a11 11 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z",
  "/trends": "M3 6c6 0 8 12 18 12M3 18c6 0 8-12 18-12M3 12h18", "/calls": "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01", find: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  "/check": "M4 18a8 8 0 1 1 16 0M12 18l4-6", "/analytics": "M3 21h18M5 17l5-6 4 3 6-8", "/results": "M4 12l5 5L20 6", "/proof": "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5",
  "/model": "M4 21V10M10 21V4M16 21v-8M21 21H2", "/monitoring": "M2 12h4l3-8 5 16 3-8h5", "/admin": "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6" };
function icon(p) {
  const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), d = document.createElementNS(ns, "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  d.setAttribute("d", ICONS[p]); s.append(d); return s;
}

/* ---------- Graph helpers ---------- */
const waitingMounts = [];
let charts = [];
function clearCharts() { charts.forEach(c => c.destroy()); charts = []; }
function mountCharts() { waitingMounts.splice(0).forEach(f => f()); }
Chart.defaults.font.family = "Jakarta, system-ui, sans-serif";
Chart.defaults.font.size = 13;
Chart.defaults.maintainAspectRatio = false;
Chart.defaults.animation.duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450;
Chart.defaults.scale.border.display = false;
Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: "#1b0f13", padding: 11, cornerRadius: 8, titleFont: { size: 13 }, bodyFont: { size: 13 }, boxPadding: 4 });
Object.assign(Chart.defaults.plugins.legend.labels, { boxWidth: 12, boxHeight: 12 });
const bySide = { interaction: { mode: "index", intersect: false } };

/* A canvas that becomes a graph once it is on the page. `ref.chart` is the live graph. */
function plot(height, label, make, ref = {}, extra) {
  const canvas = h("canvas", { role: "img", "aria-label": label });
  waitingMounts.push(() => { ref.chart = new Chart(canvas, make()); charts.push(ref.chart); });
  return h("div", { class: "plot", style: `height:${height}px` }, canvas, extra);
}
/* Titled card with a graph, optional controls, and the same numbers as a table. */
function chartCard(title, sub, height, make, { ref = {}, size = "", controls, extra, below, above, noTable, format = n0 } = {}) {
  const body = h("div", { class: "tablewrap" });
  const fill = () => {
    const d = ref.chart?.data; if (!d) return;
    const cell = v => v == null ? "None" : typeof v === "number" ? (ref.format || format)(v) : String(v);
    const every = Math.ceil(d.labels.length / 13);
    body.replaceChildren(h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, ""), d.datasets.map(s => h("th", { scope: "col" }, s.label || "Value")))),
      h("tbody", {}, d.labels.map((l, i) => i % every ? null : h("tr", {}, h("td", {}, String(l)), d.datasets.map(s => h("td", {}, cell(s.data[i]))))))));
  };
  const details = h("details", { ontoggle: fill }, h("summary", {}, "Show the numbers"), body);
  ref.refresh = () => details.open && fill();
  return h("div", { class: `card ${size}` }, h("div", { class: "card-head" }, h("div", {}, h("h2", {}, title), sub && h("p", { class: "sub" }, sub)), controls), above, plot(height, title, make, ref, extra), below, !noTable && details);
}
function segments(options, value, onpick) {
  const el = h("div", { class: "seg", role: "group" }, options.map(([k, t]) => h("button", { type: "button", "aria-pressed": String(k === value), onclick: e => { el.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b === e.currentTarget)); onpick(k); } }, t)));
  return el;
}
const barLook = { borderRadius: 4, maxBarThickness: 38 };
const pointer = (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; };
function setData(ref, values, colors) {
  const c = ref.chart; if (!c) return;
  values.forEach((v, i) => { c.data.datasets[i].data = v; if (colors?.[i]) c.data.datasets[i].backgroundColor = colors[i]; });
  c.update(); ref.refresh?.();
}
function slider(label, name, min, max, step, value, show, oninput) {
  const out = h("output", {}, show(value)), input = h("input", { type: "range", name, min, max, step, value, oninput: () => { out.textContent = show(+input.value); oninput?.(); } });
  input.value = value;
  return h("label", { class: "slide" }, h("span", {}, label, out), input);
}

/* ---------- Dashboard ---------- */
// The dashboard answers one question at a time. The step you were on is kept while the page is open.
let dashStep = "where";
const sum = a => a.reduce((x, y) => x + y, 0);
const STEPS = [["where", "Where", "Where are they?"], ["when", "When", "When do they leave?"], ["why", "Why", "Why do they leave?"], ["who", "Who to call", "Who should you call first?"], ["whatif", "What if", "What if you call them?"]];
async function dashboardPage() {
  const q = new URLSearchParams(location.search);
  const chosen = { level: q.get("level") || "", contract: q.get("contract") || "", internet: q.get("internet") || "", tenure_group: q.get("tenure_group") || "" };
  const ask = () => api("/api/dashboard?" + new URLSearchParams(chosen)), intro3d = introWanted() ? openIntro() : null;
  let [d, diff] = await Promise.all([ask(), api("/api/changes")]).catch(e => { intro3d?.close(); throw e; });
  if (!d.has_data || !d.at_risk) intro3d?.close();
  if (!d.has_data) return h("div", {}, h("div", { class: "stack" }, h("h1", {}, "Start with your customer list"), h("p", { class: "lead" }, "Your dashboard fills in as soon as a list is loaded. It takes a few seconds.")),
    h("section", { style: "margin-top:26px" }, uploader(d => { render(); uploadSummary(d); })), h("section", { class: "sheet", style: "margin-top:26px" }, columnsHelp()));

  let trendMode = "risk", barMode = "at_risk", turn = 0;
  const dots = {}, contract = {}, internet = {}, spread = {};
  const kept = h("span"), key = h("div", { class: "key" });
  const heading = h("h1"), clear = h("button", { class: "link", onclick: () => { for (const k in chosen) { chosen[k] = ""; selects[k].value = ""; } load(); } }, "Show everyone");
  const deck = callDeck(() => load()), reasons = reasonBars(), howMany = h("p", { class: "answer-line" }), says = { who: "Start with the customer who could cost you the most.", whatif: "Every customer you call turns green in the city." }, towers = skyline(name => toggle("tenure_group", name)), ring = solidRing(name => toggle("level", name)), shortMoney = v => short(v), recent = h("div", { class: "stack" }), body = h("div");
  const G = k => d.groups[k];
  const fade = (dim, colors) => G(dim).map((g, i) => (chosen[dim] && chosen[dim] !== g.name) ? colors[i] + "44" : colors[i]);
  const trendValues = () => G("tenure_group").map(g => trendMode === "risk" ? (g.average_risk == null ? null : +(g.average_risk * 100).toFixed(1)) : g.expected_loss);
  const barValues = dim => G(dim).map(g => barMode === "at_risk" ? g.at_risk : g.expected_loss);
  const barText = v => barMode === "at_risk" ? n0(v) : money(v);

  const selects = {
    level: select("level", [["", "All"], ...Object.entries(LEVEL)], chosen.level), contract: select("contract", [["", "All"], ...Object.entries(CONTRACT_NAME)], chosen.contract),
    internet: select("internet", [["", "All"], ...Object.entries(INTERNET_NAME)], chosen.internet), tenure_group: select("tenure_group", [["", "All"], ...G("tenure_group").map(g => [g.name, g.name + " months"])], chosen.tenure_group) };
  for (const [k, s] of Object.entries(selects)) s.addEventListener("change", () => { chosen[k] = s.value; load(); });
  const toggle = (dim, name) => { chosen[dim] = chosen[dim] === name ? "" : name; selects[dim].value = chosen[dim]; load(); };
  const click = dim => ({ onClick: (_e, els) => els.length && toggle(dim, G(dim)[els[0].index].name), onHover: pointer });

  async function load() {
    const mine = ++turn;
    body.classList.add("updating");
    try { const next = await ask(); if (mine !== turn) return; d = next; } catch (e) { toast(e.message); return; } finally { if (mine === turn) body.classList.remove("updating"); }
    history.replaceState({}, "", "/?" + new URLSearchParams(Object.entries(chosen).filter(([, v]) => v)));
    draw();
    for (const [ref, dim, colors] of [[contract, "contract", Object.values(CONTRACT_COLOR)], [internet, "internet", [C.c1, C.c1, C.c1]]]) setData(ref, [barValues(dim)], [fade(dim, colors)]);
    setData(spread, [d.spread]);
    if (dots.chart) { dots.chart.data.datasets = mapSets(); dots.chart.update(); }
    mapNote.textContent = mapText(); space.update(); cloud.update(); net.update(chosen);
  }
  function draw() {
    const filtered = Object.values(chosen).some(Boolean), r = d.results.counts;
    heading.textContent = d.at_risk ? `${n0(d.at_risk)} of ${n0(d.customers)} customers may leave` : d.customers ? `None of these ${n0(d.customers)} customers look likely to leave` : "No customers match these filters";
    showing.hidden = !filtered; showingText.textContent = "Showing only: " + [LEVEL[chosen.level], CONTRACT_NAME[chosen.contract], INTERNET_NAME[chosen.internet], STAGE[chosen.tenure_group]].filter(Boolean).join(", ");
    kept.textContent = r.stayed.offers ? ` You have kept ${money(r.stayed.yearly)} a year so far.` : "";
    const g0 = [...d.network.groups].sort((a, b) => b.at_risk - a.at_risk)[0]; says.where = filtered ? "The number at the top is only for the group you picked." : !g0?.at_risk ? "Nobody here looks likely to leave." : `${g0.at_risk * 2 > sum(d.network.groups.map(g => g.at_risk)) ? "Most of them are" : "The biggest group is"} ${groupName(g0).replace("Month", "month").replace(",", "")} customers.`;
    ring.set(G("level").map(g => ({ name: g.name, label: LEVEL[g.name], text: plural(g.customers, "customer"), size: g.customers, color: CITY[g.name], on: chosen.level === g.name, dim: chosen.level && chosen.level !== g.name })));
    key.replaceChildren(...G("level").map(g => h("button", { "aria-pressed": String(chosen.level === g.name), onclick: () => toggle("level", g.name) }, h("i", { style: `background:${CITY[g.name]}` }), LEVEL[g.name], h("b", {}, n0(g.customers)))));
    deck.set(d.top); reasons.set(d.reasons); drawTrend();
    const share = d.at_risk / Math.max(1, d.customers); howMany.textContent = !d.at_risk ? "Nobody looks likely to leave." : share >= .5 ? `${pct(share)} of customers may leave.` : `About 1 in ${Math.round(1 / share)} customers may leave.`;
says.why = d.reasons.length ? `The main reason is ${d.reasons[0].name.toLowerCase()}. It matters for ${n0(d.reasons[0].customers)} of the ${n0(d.at_risk)} at risk.` : "Nobody at risk here.";
    recent.replaceChildren(...(d.recent_offers.length ? d.recent_offers.map(o => h("div", { class: "row between", style: "flex-wrap:nowrap" }, h("div", {}, h("strong", {}, o.name || o.customer_id), h("p", { class: "muted small" }, o.title)), h("span", { class: "chip" }, STATUS[o.status]))) : [h("p", { class: "muted" }, "Approve an offer and it appears here.")]));
  }
  // One row for each stage of being a customer. The row that stands out is where most is at stake.
  const STAGE = { "0-5": "First 6 months", "6-11": "6 to 11 months", "12-23": "1 year", "24-35": "2 years", "36-47": "3 years", "48-59": "4 years", "60+": "5 years or more" };
  const showingText = h("span"), showing = h("p", { class: "showing", hidden: true }, showingText, clear);
  const WHEN = { "0-5": "in their first 6 months", "6-11": "at 6 to 11 months", "12-23": "in their second year", "24-35": "in their third year", "36-47": "in their fourth year", "48-59": "in their fifth year", "60+": "after 5 years" };
  function drawTrend() {
    const g = G("tenure_group");
    const v = trendValues(), most = Math.max(...v.map(x => x || 0), 1e-9), pick = chosen.tenure_group, peak = g[v.indexOf(most)];
    says.when = !peak ? "Nobody here." : trendMode === "risk" ? `The risk is highest ${WHEN[peak.name] || peak.name}.` : `The most money is at risk ${WHEN[peak.name] || peak.name}.`;
    const short = { "0-5": ["First 6", "months"], "6-11": ["6 to 11", "months"], "12-23": ["1 year"], "24-35": ["2 years"], "36-47": ["3 years"], "48-59": ["4 years"], "60+": ["5 years", "or more"] };
    towers.set(g.map((x, i) => ({ name: x.name, label: STAGE[x.name] || x.name, short: short[x.name] || [x.name], size: (v[i] || 0) / most, text: v[i] == null ? "None" : trendMode === "risk" ? Math.round(v[i]) + "%" : shortMoney(v[i]), more: plural(x.customers, "customer"), on: pick === x.name, dim: pick && pick !== x.name,
      color: CITY[x.average_risk >= d.cuts[1] ? "HIGH" : x.average_risk >= d.cuts[0] ? "MEDIUM" : "LOW"] })));
    speak();
  }
  const mapSets = () => Object.keys(LEVEL).map(k => ({ label: LEVEL[k], data: d.map.filter(m => m[3] === k).map(m => ({ x: m[1], y: m[2], id: m[0] })), backgroundColor: RISK[k] + "b0", borderColor: C.card, borderWidth: 1, pointRadius: 5, pointHoverRadius: 9 }));
  const mapText = () => d.map.length < d.customers ? `Showing ${n0(d.map.length)} of ${n0(d.customers)} customers, picked at random. Click a dot to open one.` : "One dot per customer. Click a dot to open one.";
  const mapNote = h("p", { class: "muted small", style: "margin:-6px 0 12px" }, mapText());
  async function openDot(els) {
    if (!els.length) return;
    openId(dots.chart.data.datasets[els[0].datasetIndex].data[els[0].index].id);
  }
  async function openId(id) {
    try { openCustomer(await api("/api/customer?" + new URLSearchParams({ id })), load); } catch (err) { toast(err.message); }
  }
  const H = d.history, historyCard = H.length > 1
    ? chartCard("Your lists over time", "Share of customers at risk in each uploaded list.", 290, () => ({ type: "line", data: { labels: H.map(x => new Date(x.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })), datasets: [{ label: "At risk", data: H.map(x => +(x.at_risk / x.customers * 100).toFixed(1)), borderColor: C.main, backgroundColor: C.main + "22", fill: true, borderWidth: 2.5, pointRadius: 5, pointHoverRadius: 8, pointBackgroundColor: C.card, pointBorderWidth: 2.5 }] },
      options: { ...bySide, plugins: { legend: { display: false }, tooltip: { callbacks: { title: x => H[x[0].dataIndex].filename, label: x => ` ${x.parsed.y}% at risk`, afterLabel: x => ` ${n0(H[x.dataIndex].at_risk)} of ${plural(H[x.dataIndex].customers, "customer")}` } } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: v => v + "%" } } } } }), { size: "w6", format: v => v + "%" })
    : h("div", { class: "card w6" }, h("h2", {}, "Your lists over time"), h("p", { class: "sub" }, "Upload a new list each month and this becomes a graph of whether your risk is going up or down."), h("div", { class: "minis", style: "margin-top:18px" }, h("div", {}, h("span", {}, "First list"), h("strong", {}, H.length ? when(H[0].created_at) : "None")), h("div", {}, h("span", {}, "At risk"), h("strong", {}, H.length ? pct1(H[0].at_risk / H[0].customers) : "None"))));
  function speak() { answer.textContent = says[dashStep] || ""; }
  const answer = h("p", { class: "answer-line" });
  draw();
  const axisY = text => ({ beginAtZero: true, ticks: { callback: text, maxTicksLimit: 6 } });
  const bars1 = (dim, names, colors) => () => ({ type: "bar", data: { labels: G(dim).map(g => names[g.name]), datasets: [{ label: "Customers at risk", data: barValues(dim), backgroundColor: fade(dim, colors), ...barLook }] },
    options: { ...click(dim), plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => barMode === "at_risk" ? ` ${n0(c.parsed.y)} of ${n0(G(dim)[c.dataIndex].customers)} at risk` : ` ${money(c.parsed.y)} likely lost` } } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, callback: i => { const t = names[G(dim)[i].name]; return t.length > 11 && t.startsWith("Month") ? ["Month-to-", "month"] : t; } } }, y: axisY(v => barMode === "at_risk" ? n0(v) : short(v)) } } });
  function setBars(k) {
    barMode = k;
    for (const [r, dim] of [[contract, "contract"], [internet, "internet"]]) { r.chart.data.datasets[0].label = k === "at_risk" ? "Customers at risk" : "Likely yearly loss"; setData(r, [barValues(dim)]); }
  }
  const cDonut = h("div", { class: "card a-donut" }, h("div", { class: "card-head" }, h("div", {}, h("h2", {}, "How many may leave?"), howMany)), ring.el, key),
    cContract = chartCard("Which contract has the most risk?", null, 250, bars1("contract", CONTRACT_NAME, Object.values(CONTRACT_COLOR)), { ref: Object.assign(contract, { format: v => barText(v) }), size: "w6", controls: segments([["at_risk", "Customers"], ["money", "Money"]], "at_risk", setBars) }),
    cInternet = chartCard("Which internet service has the most risk?", null, 250, bars1("internet", INTERNET_NAME, [C.c1, C.c1, C.c1]), { ref: Object.assign(internet, { format: v => barText(v) }), size: "w6" });
  const space = customerSpace(() => d.map, openId), cloud = customerSpace(() => d.map, openId, true);
  const net = customerNetwork(() => d, g => { chosen.contract = selects.contract.value = g?.contract || ""; chosen.internet = selects.internet.value = g?.internet || ""; load(); });
  let flat = false;
  // Browsers without 3D get the simpler customer map in the same place.
  const showHero = on => (flat ? cloud : net).show(on);
  const startHero = async () => { const shown = intro3d && d.at_risk ? await intro3d.play(d) : false; await net.start(() => { net.el.replaceWith(cloud.el); flat = true; tryIt(); if (!hero.hidden) cloud.show(true); hero.append(console3); }, shown); if (shown) intro3d.leave(); };
  const more = h("div", { class: "cards", hidden: true }, cDonut, cContract, cInternet, chartCard("Do bigger bills mean more risk?", null, 340, () => ({ type: "scatter", data: { datasets: mapSets() }, options: { onClick: (_e, els) => openDot(els), onHover: pointer, animation: false, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: x => ` ${x.raw.id}: ${x.parsed.y}% chance of leaving, ${money(x.parsed.x, true)} a month` } } }, scales: { x: { title: { display: true, text: "Monthly bill" }, ticks: { callback: v => short(v) } }, y: { min: 0, max: 100, title: { display: true, text: "Chance of leaving" }, ticks: { callback: v => v + "%" } } } } }), { ref: dots, size: "w6", above: mapNote, noTable: true }),
chartCard("How is the risk spread?", "Number of customers at each chance of leaving.", 340, () => ({ type: "bar", data: { labels: d.spread.map((_, i) => `${i * 10}-${i * 10 + 10}%`), datasets: [{ label: "Customers", data: d.spread, backgroundColor: C.main, borderRadius: 4, barPercentage: .92, categoryPercentage: .95 }] }, options: { ...bySide, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } }, y: axisY(n0) } } }), { ref: spread, size: "w12" }), diff.available && changesCard(diff), H.length > 1 && historyCard,
    d.recent_offers.length > 0 && h("div", { class: "card w6" }, h("div", { class: "card-head" }, h("h2", {}, "Latest offers"), h("a", { href: "/results" }, "See results")), recent),
    !diff.available && h("p", { class: "muted w12" }, "Upload a new customer list each month, and this page also shows what changed since the last one."));
  const filters = h("div", { class: "filters", id: "filters" }, field("Risk", selects.level), field("Contract", selects.contract), field("Internet", selects.internet), field("Time as a customer", selects.tenure_group));
  waitingMounts.push(startHero);
  /* "What if": move the slider and watch the called customers turn green in the city. */
  let trying, asked = 0; const said = h("p", { class: "try-says" }), count = h("output", {}, "0"), goPlan = h("a", { class: "btn main", href: "/planner" }, "Plan these calls");
  const range = h("input", { type: "range", min: 0, max: Math.max(1, d.at_risk), step: 1, value: 0, "aria-label": "Customers you call", oninput: () => { count.textContent = n0(+range.value); clearTimeout(trying); trying = setTimeout(tryIt, 90); } });
  async function tryIt() {
    const mine = ++asked, n = +range.value; goPlan.href = "/planner?calls=" + n; goPlan.hidden = !n;
    if (!n) { net.call([]); said.textContent = "Move the slider to begin."; return; }
    try { const r = await api("/api/plan", { method: "POST", body: { calls: n, budget: 1e9, acceptance_rate: .3, call_cost: 2 * (me.units_per_usd || 1) } }); if (mine !== asked) return; net.call(r.groups); goPlan.href = `/planner?calls=${n}&budget=${Math.ceil(r.offer_spend)}`;
      said.replaceChildren("About ", h("b", {}, n0(r.expected_yes)), " would say yes, and you keep about ", h("b", {}, money(Math.max(0, r.expected_value))), " a year after costs.", r.calls < n ? ` Only ${plural(r.calls, "call")} would be worth it.` : ""); } catch (e) { if (mine === asked) said.textContent = e.message; }
  }
  const console3 = h("div", { class: "net-side try" }, h("p", { class: "try-count" }, count, " customers called"), range, said, goPlan, h("p", { class: "try-note" }, "We assume 3 in 10 say yes. You can change this in the campaign planner."));
  net.el.append(console3);
  const hero = h("section", { class: "scene", "aria-label": "Customer groups in 3D" }, net.el);
  const parts = { where: [hero], when: [segments([["risk", "Risk"], ["money", "Money"]], "risk", k => { trendMode = k; drawTrend(); }), towers.el], why: [reasons.el], who: [h("div", { class: "who-first" }, ...deck.el), h("p", { id: "callnow" }, callsLink(), h("a", { class: "btn slim", href: "/customers" }, "See everyone"))], whatif: [hero] };
  const question = h("h2"), back = h("button", { class: "btn", type: "button", onclick: () => step(-1) }, "Back"), next = h("button", { class: "btn main", type: "button", onclick: () => step(1) });
  const view = h("section", { class: "view" }, h("div", { class: "view-head" }, h("div", {}, question, answer), h("div", { class: "row" }, back, next)), h("div", { class: "view-body" }, ...new Set(Object.values(parts).flat())));
  let tab = null;
  const step = by => { const i = STEPS.findIndex(x => x[0] === dashStep) + by; tab.children[i < STEPS.length ? i : STEPS.length].click(); view.scrollIntoView({ block: "nearest" }); };
  function open(k) {
    const was = dashStep, i = STEPS.findIndex(x => x[0] === k), one = STEPS[i]; dashStep = k; view.hidden = !one; more.hidden = !!one; filters.hidden = !!one;
    if (one) {
      for (const el of new Set(Object.values(parts).flat())) el.hidden = !parts[k].includes(el);
      question.textContent = one[2]; back.hidden = !i; next.textContent = STEPS[i + 1] ? `Next: ${STEPS[i + 1][1]}` : "More graphs"; speak();
    }
    if (tab) { const b = tab.children[one ? i : STEPS.length]; tab.scrollLeft = b.offsetLeft - tab.offsetLeft - 60; }
    hero.classList.toggle("asking", k === "whatif"); showHero(k === "where" || k === "whatif"); space.show(k === "more");
    if (k === "whatif") { if (!clear.closest("[hidden]")) clear.click(); tryIt(); } else if (was === "whatif") { asked++; net.call([]); }
  }
  tab = segments([...STEPS.map(([k, t]) => [k, t]), ["more", "More graphs"]], dashStep, open);
  more.append(space.el, h("p", { class: "w12" }, h("a", { href: "/report" }, "Print a one-page report")));
  body.append(view, more); open(dashStep);
  return h("div", { class: "board" }, h("div", { class: "lead-in" }, heading, h("p", {}, "See where they are, why, and who to call first.", kept)), h("div", { class: "board-head" }, tab), showing, filters, body);
}

/* ---------- Churn prediction ---------- */
async function predictionPage() {
  const rate = me.units_per_usd || 1, gauge = {}, drivers = {}, compare = {};
  let last = null, turn = 0, timer;
  const middle = h("div", { class: "center" }), money1 = h("div", { class: "minis" }), offers = h("div"), versus = h("div", { class: "stack" }), problem = h("div");
  const later = () => { clearTimeout(timer); timer = setTimeout(run, 120); };
  const yes = [["No", "No"], ["Yes", "Yes"]];
  const addons = h("div", { class: "grid" }, field("Tech support", select("TechSupport", yes)), field("Online security", select("OnlineSecurity", yes)));
  const form = h("form", { class: "card w7 stack", style: "--gap:20px", onsubmit: e => e.preventDefault(), onchange: later }, h("div", {}, h("h2", {}, "Customer details"), h("p", { class: "sub" }, "Move a slider and the graphs update. Nothing here is saved.")),
    h("div", { class: "grid" }, field("Contract", select("Contract", Object.entries(CONTRACT_NAME))), field("Internet", select("InternetService", Object.entries(INTERNET_NAME), null, e => addons.hidden = e.target.value === "No"))),
    slider("Time as a customer", "tenure", 0, 72, 1, 12, v => plural(v, "month"), later),
    slider("Monthly bill", "MonthlyCharges", Math.round(18 * rate), Math.round(120 * rate), rate > 5 ? 5 : .5, Math.round(70 * rate), v => money(v, true), later),
    addons, field("How they pay", select("PaymentMethod", [["Electronic check", "Electronic check"], ["Mailed check", "Mailed check"], ["Bank transfer (automatic)", "Bank transfer, automatic"], ["Credit card (automatic)", "Credit card, automatic"]])));
  const what = h("form", { class: "stack", style: "--gap:18px", onsubmit: e => e.preventDefault(), onchange: later }, field("Move them to", select("proposed_contract", Object.entries(CONTRACT_NAME), "One year")),
    slider("Monthly discount", "discount", 0, 30, 1, 10, v => v + "%", later), h("label", { class: "tick-row" }, h("input", { type: "checkbox", name: "support", checked: true }), "Add free tech support"));
  async function run() {
    const mine = ++turn, f = Object.fromEntries(new FormData(form)); f.tenure = +f.tenure; f.MonthlyCharges = +f.MonthlyCharges;
    const w = Object.fromEntries(new FormData(what)), discount = f.MonthlyCharges * w.discount / 100;
    try {
      const [r, s] = await Promise.all([api("/predict", { method: "POST", body: f }), api("/api/what-if", { method: "POST", body: { ...f, proposed_contract: w.proposed_contract, discount_monthly: discount, add_tech_support: !!w.support } })]);
      if (mine !== turn) return;
      last = r; problem.replaceChildren();
      middle.replaceChildren(h("strong", {}, pct1(r.probability)), h("span", {}, "chance of leaving"), h("div", { style: "margin-top:4px" }, risk(r.level)));
      money1.replaceChildren(h("div", {}, h("span", {}, "Pays a year"), h("strong", {}, money(r.yearly_bill))), h("div", {}, h("span", {}, "Likely loss"), h("strong", {}, money(r.yearly_bill * r.probability))));
      setData(gauge, [[r.probability, 1 - r.probability]], [[RISK[r.level], C.grid]]);
      const all = [...r.reasons.up, ...r.reasons.down].sort((a, b) => b.effect - a.effect);
      drivers.chart.data.labels = all.map(x => x.text.length > 30 ? x.text.match(/.{1,30}(\s|$)/g).map(t => t.trim()) : x.text);
      setData(drivers, [all.map(x => x.effect)], [all.map(x => x.effect > 0 ? RISK.HIGH : RISK.LOW)]);
      offers.replaceChildren(offerOptions(r.level === "LOW" ? r.offers.slice(0, 1) : r.offers.slice(0, 3)));
      const y = r.yearly_bill, net = (1 - s.risk_after) * (y - s.yearly_discount) - (1 - s.risk_before) * y, drop = Math.round(s.risk_before * 100) - Math.round(s.risk_after * 100);
      setData(compare, [[+(s.risk_before * 100).toFixed(1), +(s.risk_after * 100).toFixed(1)]], [[RISK[s.level_before], RISK[s.level_after]]]);
      versus.replaceChildren(h("h3", {}, drop > 0 ? `Risk falls by ${drop} points` : drop < 0 ? `Risk rises by ${-drop} points` : "No real change in risk"), h("div", { class: "minis" }, h("div", {}, h("span", {}, "Discount a year"), h("strong", {}, money(s.yearly_discount))), h("div", {}, h("span", {}, net >= 0 ? "Expected gain a year" : "Expected cost a year"), h("strong", {}, money(Math.abs(net))))),
        h("p", { class: "muted small" }, "An estimate from how similar customers behaved. The cost of tech support is not included."));
    } catch (e) { if (mine === turn) problem.replaceChildren(errorBox(e)); }
  }
  waitingMounts.push(() => run());
  const page = h("div", {}, h("div", { class: "row between" }, h("h1", {}, "Will this customer leave?"), h("button", { class: "btn", type: "button", onclick: openUpload }, "Check a whole list")), h("div", { style: "margin-top:12px" }, problem),
    h("div", { class: "cards", style: "margin-top:16px" }, form,
      h("div", { class: "card w5 stack" }, h("h2", {}, "Result"), plot(230, "Chance of leaving", () => ({ type: "doughnut", data: { labels: ["Leaves", "Stays"], datasets: [{ data: [0, 1], backgroundColor: [RISK.LOW, C.grid], borderWidth: 0, borderRadius: 6 }] }, options: { cutout: "80%", rotation: -135, circumference: 270, plugins: { legend: { display: false }, tooltip: { enabled: false } } } }), gauge, middle), money1)),
    h("div", { class: "cards" }, chartCard("What drives this result", "Red pushes towards leaving, green towards staying. Longer means stronger.", 300, () => ({ type: "bar", data: { labels: [], datasets: [{ label: "Strength (SHAP value)", data: [], borderRadius: 4, maxBarThickness: 24 }] }, options: { indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { title: x => [].concat(x[0].label).join(" ").replace(/,/g, " "), label: x => ` ${x.parsed.x > 0 ? "Raises" : "Lowers"} the risk (${x.parsed.x.toFixed(2)})` } } }, scales: { x: { ticks: { maxTicksLimit: 6 } }, y: { grid: { display: false }, ticks: { autoSkip: false } } } } }), { ref: drivers, size: "w7", format: v => v.toFixed(2) }),
      h("div", { class: "card w5" }, h("h2", { style: "margin-bottom:8px" }, "Suggested offers"), offers)),
    h("div", { class: "cards" }, h("div", { class: "card w5" }, h("div", { class: "card-head" }, h("div", {}, h("h2", {}, "Try your own offer"), h("p", { class: "sub" }, "See what a different deal would do."))), what),
      h("div", { class: "card w7 stack" }, h("h2", {}, "Before and after the offer"), plot(150, "Risk before and after the offer", () => ({ type: "bar", data: { labels: ["Now", "With the offer"], datasets: [{ label: "Chance of leaving", data: [0, 0], borderRadius: 4, maxBarThickness: 36 }] }, options: { indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => ` ${x.parsed.x}% chance of leaving` } } }, scales: { x: { min: 0, max: 100, ticks: { stepSize: 25, callback: v => v + "%" } }, y: { grid: { display: false } } } } }), compare), versus)));
  return page;
}

/* ---------- Does it work? ---------- */
async function proofPage() {
  const d = await api("/api/proof");
  if (!d.real) return h("div", { class: "stack" }, h("h1", {}, "No test results yet"), h("p", { class: "lead" }, "Run python -m src.proof on the server, then reload this page."));
  const ABOUT = { real: ["Real telecom company", "customers of a real telecom company in Iran", "Call people who complained first"], ibm: ["IBM sample", "customers from IBM's sample, which the model never saw in training", "Call the newest monthly customers first"] };
  let set = "real", at = d.real.steps.findIndex(s => s.share === .2);
  const answer = h("h2", {}), under = h("p", { class: "answer-line" }), rows = h("div", { class: "proof-rows", role: "status" }), note = h("p", { class: "proof-note" });
  const calls = slider("Your team can call", "share", 0, d.real.steps.length - 1, 1, at, v => `${pct(d[set].steps[v].share)} of customers`, () => { at = +$("input", calls).value; draw(); });
  const row = (name, share, main) => { const n = Math.round(share * 100); return h("div", { class: "proof-row" + (main ? " main" : "") }, h("span", {}, name), h("div", { class: "ticks", "aria-hidden": "true" }, Array.from({ length: 50 }, (_, i) => h("i", { class: i < n / 2 ? "on" : "" }))), h("strong", {}, n)); };
  function draw() {
    const x = d[set], s = x.steps[at], [, people, rule] = ABOUT[set], gap = s.model - s.rule, unsure = s.rule >= s.model_range[0] && s.rule <= s.model_range[1];
    answer.textContent = `It reaches ${n0(Math.round(s.model * 100))} of every 100 customers who left`;
    under.textContent = `Tested on ${n0(x.customers)} ${people}. ${n0(x.left)} of them left.`;
    rows.replaceChildren(row("TelcoPulse", s.model, true), row(rule, s.rule), row("Call anyone, at random", s.share));
    note.textContent = unsure ? "Here the simple rule does about as well as TelcoPulse. TelcoPulse also gives the reasons, the offers and a call list." : gap > 0 ? "TelcoPulse beats both the simple rule and random calls here." : "Here the simple rule does better than TelcoPulse.";
  }
  draw();
  const r = d.real;
  return h("div", {}, h("h1", {}, "Does TelcoPulse really work?"), h("p", { class: "lead", style: "margin-top:6px" }, "We checked it on customers whose answer is already known: some left, some stayed."),
    h("section", { class: "view", style: "margin-top:18px" }, h("div", { class: "view-head" }, h("div", {}, answer, under), segments(Object.entries(ABOUT).map(([k, v]) => [k, v[0]]), set, k => { set = k; draw(); })), h("div", { class: "proof-calls" }, calls), rows, note),
    h("div", { class: "cards", style: "margin-top:18px" },
      h("div", { class: "card w6 stack", style: "--gap:12px" }, h("h2", {}, "How we kept the test fair"), h("ul", { class: "why" }, h("li", {}, "TelcoPulse learned from some of this company's customers and was tested on the others. The algorithm and settings are the same as for IBM's data."), h("li", {}, `We removed ${n0(r.copies)} repeated customers from the file.`),
        h("li", {}, `Many others are almost the same, so we kept similar customers together. That made the test harder: the score fell from ${r.easy_roc_auc.toFixed(2)} to ${r.roc_auc.toFixed(2)}. We show the harder one.`))),
      h("div", { class: "card w6 stack", style: "--gap:12px" }, h("h2", {}, "What this does not prove yet"), h("ul", { class: "why" }, h("li", {}, "That an offer makes someone stay. Only a trial with a real team can show that."), h("li", {}, "That one model fits every company. Each company should train it on its own customers.")),
        h("p", {}, "TelcoPulse can run that trial. It leaves some customers out, then compares the two groups."), h("div", {}, h("a", { class: "btn", href: "/planner" }, "Plan a trial")))),
    h("p", { class: "muted small", style: "margin-top:16px" }, "Data: Iranian Churn, UCI Machine Learning Repository, ", h("a", { href: "https://doi.org/10.24432/C5JW3Z", target: "_blank", rel: "noopener" }, "10.24432/C5JW3Z"), ", CC BY 4.0. Scores are ROC-AUC, where 0.5 is a guess and 1 is perfect."));
}

/* ---------- Analytics and savings ---------- */
async function analyticsPage() {
  const [past, d] = await Promise.all([api("/api/past-customers"), api("/api/dashboard")]);
  const rate = me.units_per_usd || 1, roi = {}, service = {}, bill = d.has_data && d.at_risk ? d.at_risk_yearly / d.at_risk / 12 : 70 * rate;
  let timer, turn = 0;
  const totals = h("div", { class: "minis" }), later = () => { clearTimeout(timer); timer = setTimeout(run, 100); };
  const size = d.has_data ? Math.max(100, Math.round(d.all_customers / 100) * 100) : 1000, left = Math.round(past.left / past.customers * 1000) / 10;
  const form = h("form", { class: "stack", style: "--gap:18px", onsubmit: e => e.preventDefault() },
    slider("Customers", "cohort_size", 100, Math.max(50000, size), 100, size, n0, later), slider("Share who would leave", "churn", 5, 60, .5, left, v => v + "%", later),
    slider("Average monthly bill", "bill", Math.round(18 * rate), Math.round(Math.max(120 * rate, bill)), rate > 5 ? 5 : 1, Math.round(bill), v => money(v), later), slider("Cost of one offer, a year", "cost", 0, Math.round(300 * rate), rate > 5 ? 50 : 5, Math.round(90 * rate / 5) * 5, v => money(v), later),
    slider("Customers who accept and stay", "accept", 0, 100, 1, 30, v => v + "%", later), h("p", { class: "muted small" }, "The last slider is your own guess. Compare it with your Results page once you have outcomes."));
  async function run() {
    const mine = ++turn, f = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, +v]));
    try {
      const r = await api("/api/roi-simulation", { method: "POST", body: { cohort_size: f.cohort_size, churn_rate: f.churn / 100, yearly_bill: f.bill * 12, offer_cost: f.cost, acceptance_rate: f.accept / 100 } });
      if (mine !== turn) return;
      setData(roi, [[r.income_kept, -r.offer_cost, r.net_gain]], [[RISK.LOW, C.c2, r.net_gain >= 0 ? C.main : RISK.HIGH]]);
      totals.replaceChildren(...[["Customers to call", n0(r.customers_contacted)], ["Leavers reached", `${n0(r.leavers_reached)} of ${n0(r.expected_leavers)}`], ["Customers kept", n0(r.customers_kept)], [r.net_gain >= 0 ? "Gain a year" : "Loss a year", money(Math.abs(r.net_gain))]].map(([t, v]) => h("div", {}, h("span", {}, t), h("strong", {}, v))));
    } catch (e) { toast(e.message); }
  }
  waitingMounts.push(run);
  const S = past.services, serviceData = m => m === "rate" ? [S.map(s => +(s.with_rate * 100).toFixed(1)), S.map(s => +(s.without_rate * 100).toFixed(1))] : [S.map(s => Math.round(s.with_customers * s.with_rate)), S.map(s => Math.round(s.without_customers * s.without_rate))];
  let mode = "rate";
  return h("div", {}, h("h1", {}, "What could calling customers be worth?"),
    h("div", { class: "cards", style: "margin-top:20px" }, h("div", { class: "card w5" }, h("h2", { style: "margin-bottom:16px" }, "Savings simulator"), form),
      chartCard("Yearly result", "Uses the model's measured accuracy. Staff time is not included.", 270, () => ({ type: "bar", data: { labels: ["Income kept", "Cost of offers", "Net result"], datasets: [{ label: "Amount a year", data: [0, 0, 0], ...barLook, maxBarThickness: 80 }] }, options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => " " + money(x.parsed.y) } } }, scales: { x: { grid: { display: false } }, y: { ticks: { callback: short, maxTicksLimit: 7 } } } } }), { ref: roi, size: "w7", below: h("div", { style: "margin-top:16px" }, totals), format: v => money(v) })),
    h("div", { style: "margin:34px 0 14px" }, h("h2", {}, `What past customers did`), h("p", { class: "muted" }, `From ${n0(past.customers)} customers in the public IBM dataset, ${n0(past.left)} of whom left.`)),
    h("div", { class: "cards" }, chartCard("How long customers stay", "Share still a customer after each month, by contract. Click a name to hide it.", 310, () => ({ type: "line", data: { labels: past.still_here["One year"].map((_, i) => i), datasets: Object.entries(past.still_here).map(([k, v]) => ({ label: CONTRACT_NAME[k], data: v, borderColor: CONTRACT_COLOR[k], backgroundColor: CONTRACT_COLOR[k], borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 5 })) },
      options: { ...bySide, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { title: x => `After ${plural(+x[0].label, "month")}`, label: x => ` ${x.dataset.label}: ${x.parsed.y}% still here` } } }, scales: { x: { grid: { display: false }, title: { display: true, text: "Months as a customer" }, ticks: { callback: v => v % 12 ? null : v, autoSkip: false, maxRotation: 0 } }, y: { min: 0, max: 100, ticks: { callback: v => v + "%" } } } } }), { size: "w6", format: v => v + "%" }),
      chartCard("Extra services and leaving", "Customers who left, with and without each service.", 310, () => ({ type: "bar", data: { labels: S.map(s => s.name), datasets: [["With the service", RISK.LOW], ["Without it", C.c1]].map(([label, c], i) => ({ label, data: serviceData(mode)[i], backgroundColor: c, borderRadius: 4, maxBarThickness: 26 })) },
        options: { ...bySide, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: x => ` ${x.dataset.label}: ${mode === "rate" ? x.parsed.y + "% left" : n0(x.parsed.y) + " left"}` } } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, callback: i => S[i].name.split(" ") } }, y: { beginAtZero: true, ticks: { callback: v => mode === "rate" ? v + "%" : n0(v) } } } } }),
        { ref: Object.assign(service, { format: v => mode === "rate" ? v + "%" : n0(v) }), size: "w6", controls: segments([["rate", "Rate"], ["count", "Customers"]], "rate", k => { mode = k; setData(service, serviceData(k)); }) })));
}

/* ---------- Model performance and monitoring ---------- */
const adminOnly = () => h("div", { class: "stack" }, h("h1", {}, "Admins only"), h("p", { class: "lead" }, "Ask an admin if you need something from this page."), h("a", { class: "btn main", href: "/" }, "Go to the dashboard"));
async function modelPage() {
  if (me.role !== "admin") return adminOnly();
  const [m, ml, k] = await Promise.all([api("/api/admin/model"), api("/api/admin/mlflow"), api("/api/admin/model-checks")]);
  const names = { roc_auc: "ROC-AUC", recall: "Recall", precision: "Precision", f1_score: "F1", accuracy: "Accuracy" }, board = {};
  let metric = "roc_auc";
  const kpi = (t, v, n, c = "") => h("div", { class: "card kpi " + c }, h("span", {}, t), h("strong", {}, v), h("span", {}, n));
  return h("div", {}, h("h1", {}, `${m.algorithm} is in use`), h("p", { class: "lead", style: "margin-top:6px" }, `Tested on ${n0(m.test_rows)} customers it had never seen.`),
    h("div", { class: "cards kpis", style: "margin-top:20px" }, kpi("ROC-AUC", pct1(m.metrics.roc_auc), "How well it ranks customers", "dark"), kpi("Recall", pct1(m.metrics.recall), "Leavers it caught"), kpi("Precision", pct1(m.metrics.precision), "Flagged customers who left"), kpi("Accuracy", pct1(m.metrics.accuracy), "All correct answers")),
    h("div", { class: "cards" }, chartCard("Algorithms compared", "5-fold cross-validation on the training customers.", 270, () => ({ type: "bar", data: { labels: m.leaderboard.map(r => r.algorithm), datasets: [{ label: names[metric], data: m.leaderboard.map(r => r[metric]), backgroundColor: m.leaderboard.map(r => r.algorithm === m.algorithm ? C.main : C.mute), borderRadius: 4, maxBarThickness: 30 }] }, options: { indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => ` ${names[metric]}: ${x.parsed.x.toFixed(3)}` } } }, scales: { x: { min: 0, max: 1 }, y: { grid: { display: false } } } } }),
      { ref: board, size: "w6", format: v => v.toFixed(3), controls: field("Show", select("metric", Object.entries(names), metric, e => { metric = e.target.value; board.chart.data.datasets[0].label = names[metric]; setData(board, [m.leaderboard.map(r => r[metric])]); })) }),
      chartCard("What affects the risk most", "Share of influence, from SHAP values.", 300, () => ({ type: "bar", data: { labels: m.importance.map(i => i.feature), datasets: [{ label: "Share of influence", data: m.importance.map(i => i.relative_influence), backgroundColor: C.c1, borderRadius: 4, maxBarThickness: 24 }] }, options: { indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => ` ${x.parsed.x}%` } } }, scales: { x: { ticks: { callback: v => v + "%" } }, y: { grid: { display: false } } } } }), { size: "w6", format: v => v + "%" })),
    h("div", { class: "cards" }, chartCard("Do the risk levels hold up?", "Share of test customers at each level who really left.", 240, () => ({ type: "bar", data: { labels: Object.values(LEVEL), datasets: [{ label: "Really left", data: Object.keys(LEVEL).map(k => +((m.levels[k].left_rate || 0) * 100).toFixed(1)), backgroundColor: Object.values(RISK), ...barLook, maxBarThickness: 70 }] }, options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => ` ${x.parsed.y}% of ${n0(m.levels[Object.keys(LEVEL)[x.dataIndex]].customers)} customers left` } } }, scales: { x: { grid: { display: false } }, y: { min: 0, max: 100, ticks: { callback: v => v + "%" } } } } }), { size: "w5", format: v => v + "%" }),
      h("div", { class: "card w7" }, h("h2", { style: "margin-bottom:8px" }, "All scores"), table(["Algorithm", "ROC-AUC", "Recall", "Precision", "F1"], m.leaderboard.map(r => [h("span", {}, r.algorithm, r.algorithm === m.algorithm && h("strong", {}, " (in use)")), d3(r.roc_auc), d3(r.recall), d3(r.precision), d3(r.f1_score)])), h("p", { class: "muted small", style: "margin-top:12px" }, "The risk cut-off for each one is set to catch at least 75% of leavers, so their recall is the same.")),
      cutoffCard(k), fairCard(k),
      h("div", { class: "card w12" }, h("h2", { style: "margin-bottom:8px" }, "MLflow runs"), ml.runs.length ? table(["Run", "Name", "Date", "ROC-AUC", "Recall"], ml.runs.map(r => [h("code", {}, r.id), r.name, when(r.started), d3(r.roc_auc), d3(r.recall)])) : h("p", {}, "No runs recorded yet. They appear after training."))));
}
async function monitoringPage() {
  if (me.role !== "admin") return adminOnly();
  const m = await api("/api/admin/model"), d = m.drift, s = m.service;
  const cards = h("div", { class: "cards kpis", style: "margin-top:20px" }, [["Customers scored", n0(s.predictions), "Since the server started"], ["Time per customer", s.ms_per_customer == null ? "None yet" : s.ms_per_customer + " ms", "Average"], ["Failed requests", n0(s.failed), "Since the server started"], ["Running for", plural(Math.floor(s.uptime_seconds / 60), "minute"), "Without a restart"]].map(([a, b, c]) => h("div", { class: "card kpi" }, h("span", {}, a), h("strong", {}, b), h("span", {}, c))));
  if (!d) return h("div", {}, h("h1", {}, "Nothing to compare yet"), h("p", { class: "lead", style: "margin-top:6px" }, "Upload a customer list to check it against the training customers."), cards);
  const max = Math.max(.35, ...d.features.map(f => f.psi)) * 1.05;
  return h("div", {}, h("h1", {}, !d.enough_customers ? "Too few customers to compare" : d.drift_detected ? "This list looks different from the training customers" : "This list looks like the training customers"),
    h("p", { class: d.drift_detected ? "warn" : "lead", style: "margin-top:8px" }, !d.enough_customers ? `At least 100 customers are needed. ${d.filename} has ${n0(d.customers)}.` : d.drift_detected ? "Results may be less accurate. Train the system on your own customers in Settings." : `${d.filename}, checked ${when(d.checked_at)}.`), cards,
    h("div", { class: "cards" }, chartCard("Data drift", "Population Stability Index. Past the line at 0.25 counts as different.", 300, () => ({ type: "bar", data: { labels: d.features.map(f => f.feature), datasets: [{ label: "PSI", data: d.features.map(f => f.psi), backgroundColor: d.features.map(f => f.drifted ? RISK.HIGH : RISK.LOW), borderRadius: 4, maxBarThickness: 24, minBarLength: 3 }] }, options: { indexAxis: "y", plugins: { legend: { display: false } }, scales: { x: { min: 0, max: Math.ceil(max * 10) / 10 }, y: { grid: { display: false } } } },
      plugins: [{ id: "limit", afterDatasetsDraw(c) { const x = c.scales.x.getPixelForValue(.25), a = c.chartArea; c.ctx.save(); c.ctx.strokeStyle = C.ink; c.ctx.setLineDash([5, 4]); c.ctx.beginPath(); c.ctx.moveTo(x, a.top); c.ctx.lineTo(x, a.bottom); c.ctx.stroke(); c.ctx.restore(); } }] }), { size: "w12", format: v => v.toFixed(3) }),
      h("div", { class: "card w12" }, h("h2", { style: "margin-bottom:8px" }, "Details"), table(["Detail", "Training customers", "This list", "PSI", "KS p-value", "Result"], d.features.map(f => [f.feature, f.before, f.now, d3(f.psi), f.p_value == null ? "Not used" : f.p_value < 0.001 ? "< 0.001" : d3(f.p_value), f.drifted ? h("strong", { style: "color:var(--high)" }, "Different") : "Similar"])))));
}

/* What happens to the results if the risk cut-off moves. */
function cutoffCard(k) {
  const ref = {}, at = c => k.cutoffs.find(r => r.cut === c), out = h("div", { class: "minis" }), note = h("p", { class: "muted small", style: "margin-top:12px" });
  let cut = k.in_use;
  const draw = () => {
    const r = at(cut);
    out.replaceChildren(...[["Customers to call", n0(r.flagged)], ["Leavers caught", `${n0(r.caught)} of ${n0(k.left)}`], ["Leavers missed", n0(r.missed)], ["Called, but would have stayed", n0(r.false_alarms)]].map(([a, b]) => h("div", {}, h("span", {}, a), h("strong", {}, b))));
    note.textContent = cut === k.in_use ? "This is the cut-off in use." : `The cut-off in use is ${k.in_use}%. Moving this slider only explores, it changes nothing.`;
    ref.chart?.update("none");
  };
  const card = chartCard("What if the cut-off moved?", `A lower cut-off catches more leavers but means more calls. Tested on ${n0(k.customers)} customers.`, 250, () => ({ type: "line", data: { labels: k.cutoffs.map(r => r.cut + "%"), datasets: [["Leavers caught (recall)", "recall", C.c1], ["Flagged who left (precision)", "precision", C.c3]].map(([label, f, color]) => ({ label, data: k.cutoffs.map(r => r[f] == null ? null : +(r[f] * 100).toFixed(1)), borderColor: color, backgroundColor: color, borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 5 })) },
    options: { ...bySide, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { title: x => "Cut-off " + x[0].label, label: x => ` ${x.dataset.label}: ${x.parsed.y}%` } } }, scales: { x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, callback: i => k.cutoffs[i].cut % 20 ? null : k.cutoffs[i].cut + "%" } }, y: { min: 0, max: 100, ticks: { stepSize: 25, callback: v => v + "%" } } } },
    plugins: [{ id: "cut", afterDatasetsDraw(c) { const x = c.scales.x.getPixelForValue(cut - k.cutoffs[0].cut), a = c.chartArea; c.ctx.save(); c.ctx.strokeStyle = C.ink; c.ctx.lineWidth = 1.5; c.ctx.setLineDash([5, 4]); c.ctx.beginPath(); c.ctx.moveTo(x, a.top); c.ctx.lineTo(x, a.bottom); c.ctx.stroke(); c.ctx.restore(); } }] }),
    { ref, size: "w6", format: v => v + "%", below: h("div", { style: "margin-top:16px" }, slider("Risk cut-off", "cut", 5, 90, 1, cut, v => { cut = v; return v + "%"; }, draw), h("div", { style: "margin-top:12px" }, out), note) });
  draw();
  return card;
}
/* Does the model treat groups of people alike? */
function fairCard(k) {
  const ref = {}, sets = { caught: "Leavers caught", false_alarms: "Stayers flagged by mistake", left: "Really left" };
  let f = "caught";
  const values = () => k.groups.map(g => +(g[f] * 100).toFixed(1)), gap = (a, b, key) => Math.abs(k.groups[a][key] - k.groups[b][key]);
  const pairs = [[0, 1, "women and men"], [2, 3, "customers under and over 65"], [4, 5, "customers with and without a partner"]];
  const worst = pairs.map(([a, b, t]) => [gap(a, b, "false_alarms"), a, b, t]).sort((x, y) => y[0] - x[0])[0], [, a, b, t] = worst;
  return chartCard("Is it fair to everyone?", "The model never sees gender, age or family. This checks whether results still differ.", 250, () => ({ type: "bar", data: { labels: k.groups.map(g => g.name), datasets: [{ label: sets[f], data: values(), backgroundColor: k.groups.map((_, i) => [C.c1, C.c2, C.c3][Math.floor(i / 2)]), borderRadius: 4, maxBarThickness: 22 }] }, options: { indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => ` ${sets[f]}: ${x.parsed.x}%`, afterLabel: x => ` ${n0(k.groups[x.dataIndex].customers)} customers tested` } } }, scales: { x: { min: 0, max: 100, ticks: { stepSize: 25, callback: v => v + "%" } }, y: { grid: { display: false }, ticks: { autoSkip: false } } } } }),
    { ref, size: "w6", format: v => v + "%", controls: field("Show", select("fair", Object.entries(sets), f, e => { f = e.target.value; ref.chart.data.datasets[0].label = sets[f]; setData(ref, [values()]); })),
      below: h("p", { style: "margin-top:14px" }, worst[0] >= .1 ? `The biggest gap is between ${t}: ${pct(k.groups[a].false_alarms)} and ${pct(k.groups[b].false_alarms)} of those who stayed were flagged by mistake. A mistake here means an extra call or offer, not a refusal, but it is worth watching.` : "Mistakes are spread evenly, with less than 10 points between any two groups.") });
}

/* ---------- Campaign planner ---------- */
async function plannerPage() {
  const d = await api("/api/dashboard");
  if (!d.has_data) return h("div", { class: "stack" }, h("h1", {}, "No customers yet"), h("p", { class: "lead" }, "Upload your customer list and the planner will choose who to call."), h("button", { class: "btn main", onclick: openUpload }, "Upload customers"));
  const rate = me.units_per_usd || 1, curve = {}, head = h("h1"), cards = h("div", { class: "cards kpis" }), list = h("div"), offers = h("div", { class: "stack", style: "--gap:10px" }), go1 = h("button", { class: "btn main" }), said = h("p", { class: "muted" });
  let turn = 0, timer, p = null, body = {};
  const later = () => { clearTimeout(timer); timer = setTimeout(run, 120); }, most = Math.max(10, d.at_risk);
  const wish = new URLSearchParams(location.search);  // Sent by the "What if you call them?" slider.
  const maxBudget = Math.max(1000 * rate, Math.ceil(d.at_risk_yearly * .05 / (500 * rate)) * 500 * rate);
  const form = h("form", { class: "stack", style: "--gap:20px", onsubmit: e => e.preventDefault() },
    slider("Calls your team can make", "calls", 1, most, 1, Math.min(most, Math.max(1, +wish.get("calls") || 100)), n0, later),
    slider("Budget for offers, a year", "budget", 0, maxBudget, maxBudget / 100, Math.min(maxBudget, +wish.get("budget") ? Math.ceil(+wish.get("budget") / (maxBudget / 100)) * (maxBudget / 100) : maxBudget / 4), v => money(v), later),
    slider("Customers who say yes", "accept", 1, 100, 1, 30, v => v + "%", later),
    slider("Cost of one call", "call_cost", 0, 30 * rate, rate, 2 * rate, v => money(v), later),
    h("p", { class: "muted small" }, "How many say yes is your own guess to start with. Your Results page shows the real figure later."));
  const test = h("input", { type: "checkbox", onchange: () => label() });
  function label() {
    const few = p.calls < 10, held = test.checked && !few ? Math.max(1, Math.round(p.calls * .2)) : 0;
    test.disabled = few; delete go1.dataset.sure;
    go1.textContent = held ? `Approve ${n0(p.calls - held)} offers, leave out ${n0(held)}` : `Approve all ${n0(p.calls)} offers`;
  }
  async function run() {
    const mine = ++turn, f = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, +v]));
    body = { calls: f.calls, budget: f.budget, acceptance_rate: f.accept / 100, call_cost: f.call_cost };
    let r; try { r = await api("/api/plan", { method: "POST", body }); } catch (e) { toast(e.message); return; }
    if (mine !== turn) return;
    p = r;
    head.textContent = r.calls ? `Call these ${n0(r.calls)} customers` : r.candidates ? "No call pays for itself with these settings" : "Everyone worth calling already has an offer";
    const i = r.curves.calls.findIndex(c => c >= r.calls), base = r.curves.random[i] || 0;
    cards.replaceChildren(...[["Expected value a year", money(r.expected_value), "After offers and calls are paid for", "dark"], ["Expected to say yes", n0(r.expected_yes), `Out of ${plural(r.calls, "call")}`], ["Offers would cost", money(r.offer_spend), `Of your ${money(body.budget)} budget`], ["Calls would cost", money(r.call_spend), `${n0(r.candidates)} customers could be called`]].map(([a, b, c, k]) => h("div", { class: "card kpi " + (k || "") }, h("span", {}, a), h("strong", {}, b), h("span", {}, c))));
    if (curve.chart) { curve.chart.data.datasets.slice(0, 3).forEach((s, j) => s.data = r.curves.calls.map((c, n) => ({ x: c, y: r.curves[["planner", "biggest_bills", "random"][j]][n] }))); curve.chart.data.datasets[3].data = r.calls ? [{ x: r.calls, y: r.expected_value }] : []; curve.chart.update(); }
    said.textContent = !r.calls ? "" : r.calls < body.calls && r.offer_spend > body.budget * .97 ? "Your budget runs out before your calls do." : r.calls < body.calls ? "Calling more people would cost more than it brings in." : base > 0 && r.expected_value > base ? `That is ${(r.expected_value / base).toFixed(1)} times what the same number of random calls would bring.` : "";
    offers.replaceChildren(...r.offers.map(o => h("div", { class: "row between", style: "flex-wrap:nowrap" }, h("span", {}, o.name), h("strong", {}, n0(o.customers)))));
    go1.hidden = !r.calls; label();
    list.replaceChildren(r.first.length ? table(["Customer", "Risk", "Monthly bill", "Offer"], r.first.map(c => [h("button", { class: "cid", onclick: () => openCustomer(c, run) }, who(c)), risk(c.level, c.prob), money(c.monthly, true), c.offers[0].title])) : h("p", { class: "muted" }, "Try more calls or a bigger budget."));
  }
  go1.addEventListener("click", async () => {
    if (!go1.dataset.sure) { go1.dataset.sure = 1; go1.textContent = go1.textContent.replace(/^Approve( all)?/, "Yes, approve"); return; }
    try { const r = await working(go1, "Approving", () => api("/api/plan/approve", { method: "POST", body: { ...body, control_group: test.checked && !test.disabled } })); toast(`${plural(r.approved, "offer")} approved${r.held_back ? `, ${n0(r.held_back)} left out to compare` : " and ready to call"}`); refreshWaiting(); go("/customers?level=all&show=to_call"); } catch (e) { toast(e.message); }
  });
  waitingMounts.push(run);
  const line = (label, color, dash) => ({ label, data: [], showLine: true, borderColor: color, backgroundColor: color, borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 4, borderDash: dash || [] });
  return h("div", {}, head, h("p", { class: "lead", style: "margin:6px 0 20px" }, "Tell the planner what your team can do. It finds the customers and offers that bring back the most."), cards,
    h("div", { class: "cards" }, h("div", { class: "card w4" }, h("h2", { style: "margin-bottom:16px" }, "Your limits"), form),
      chartCard("Why this list and not another?", "Expected value by number of calls, before the budget limit.", 330, () => ({ type: "scatter", data: { datasets: [line("Planner", C.c1), line("Biggest bills first", C.c2), line("Random", C.c3, [6, 4]), { label: "Your plan", data: [], backgroundColor: C.ink, pointRadius: 8, pointHoverRadius: 10 }] }, options: { interaction: { mode: "nearest", axis: "x", intersect: false }, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: x => ` ${x.dataset.label}: ${money(x.parsed.y)} from ${n0(x.parsed.x)} calls` } } }, scales: { x: { beginAtZero: true, title: { display: true, text: "Calls made" }, grid: { display: false } }, y: { ticks: { callback: short } } } } }), { ref: curve, size: "w8", below: said, noTable: true })),
    h("div", { class: "cards" }, h("div", { class: "card w8" }, h("div", { class: "card-head" }, h("h2", {}, "First on the list")), list), h("div", { class: "card w4 stack" }, h("h2", {}, "Offers in this plan"), offers, h("label", { class: "tick" }, test, h("span", {}, h("strong", {}, "Check if the offers really work"), h("span", { class: "muted small" }, "Leaves out 1 in 5 of these customers at random. Your next list shows whether more of the called customers stayed."))), go1, h("p", { class: "muted small" }, "This adds them to your call list. It does not contact anyone."))));
}

/* ---------- Call script ---------- */
function callScript(c) {
  const o = c.approved || c.offers[0], off = +(o.title.match(/([\d.]+)% off/) || [])[1] || 0, price = money(c.monthly * (1 - off / 100), true), name = c.name ? " " + c.name.split(" ")[0] : "";
  const deal = [];
  const term = o.title.match(/^(\d)-year contract/);
  if (term) deal.push(`If you choose a ${term[1]}-year contract, your bill goes from ${money(c.monthly, true)} to ${price} a month`);
  if (/tech support/i.test(o.title)) deal.push(term ? "we'll add tech support at no extra charge" : "We'd like to add tech support to your plan, free for a year");
  if (/online security/i.test(o.title)) deal.push("We'd like to add online security to your plan, free for a year");
  const thanks = c.tenure >= 12 ? `Thank you for being with us for ${c.tenure < 24 ? "over a year" : Math.floor(c.tenure / 12) + " years"}.` : "Thank you for choosing us.";
  const offer = deal.length ? deal.join(", and ") + "." : "";
  const texts = {
    call: [`Hello${name}, this is [your name] from [company]. ${thanks}`, "I'm calling to check that everything is working well for you. Is there anything you'd like us to fix?", "(Listen first. Solve any problem before you mention an offer.)", offer && `I also have something for you. ${offer}`, offer && "Would you like me to set that up now?"].filter(Boolean).join("\n\n"),
    message: [`Hello${name}, this is [company]. ${thanks}`, offer || "Is everything working well for you?", offer ? "Reply YES and we'll call you to set it up." : "Reply to this message if there is anything we can fix."].join(" ") };
  let kind = "call";
  const box = h("div", { class: "script" }, texts.call);
  return h("div", { class: "stack", style: "--gap:10px" }, h("div", { class: "row between" }, h("h3", {}, "What to say"), segments([["call", "Call"], ["message", "Message"]], "call", k => { kind = k; box.textContent = texts[k]; })), box,
    h("button", { class: "btn slim", onclick: () => (navigator.clipboard ? navigator.clipboard.writeText(texts[kind]) : Promise.reject()).then(() => toast("Copied"), () => toast("Select the text and copy it")) }, "Copy this text"));
}

/* ---------- Printable report ---------- */
async function printReport() {
  const dark = document.documentElement.dataset.theme === "dark";
  if (dark) { setTheme("light"); await render(); await new Promise(f => setTimeout(f, 300)); }
  print();
  if (dark) { setTheme("dark"); render(); }
}
async function reportPage() {
  const [d, r] = await Promise.all([api("/api/dashboard"), api("/api/results")]);
  if (!d.has_data) return h("div", { class: "stack" }, h("h1", {}, "Nothing to report yet"), h("button", { class: "btn main", onclick: openUpload }, "Upload customers"));
  const G = d.groups, m2m = G.contract[0], top = d.reasons[0];
  const quiet = { animation: false, plugins: { legend: { display: false } } };
  const bar1 = (labels, data, colors, fmt) => () => ({ type: "bar", data: { labels, datasets: [{ data, backgroundColor: colors, borderRadius: 4, maxBarThickness: 36 }] }, options: { ...quiet, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0 } }, y: { beginAtZero: true, ticks: { callback: fmt, maxTicksLimit: 5 } } } } });
  const box = (t, ...k) => h("div", { class: "card w6" }, h("h2", { style: "margin-bottom:10px" }, t), ...k);
  return h("div", { class: "report" }, h("div", { class: "row between" }, h("h1", {}, "Customer retention report"), h("button", { class: "btn main noprint", onclick: printReport }, "Print or save as PDF")),
    h("p", { class: "muted", style: "margin-top:4px" }, `${when(new Date())}. ${d.filename}, ${plural(d.customers, "customer")}.`),
    h("p", { class: "lead", style: "margin:18px 0;color:var(--ink);max-width:75ch" }, `${n0(d.at_risk)} customers (${pct(d.at_risk / Math.max(1, d.customers))}) may leave. They pay ${money(d.at_risk_yearly)} a year, and about ${money(d.expected_loss)} of that is likely to be lost if nothing is done.`, d.at_risk ? ` ${pct(m2m.at_risk / d.at_risk)} of them have no fixed contract.` : "", top ? ` The most common reason is ${top.name.toLowerCase()}.` : ""),
    h("div", { class: "cards" },
      box("Customers by risk", plot(210, "Customers by risk", bar1(Object.values(LEVEL), G.level.map(g => g.customers), Object.values(RISK), n0))),
      box("Chance of leaving by months as a customer", plot(210, "Average risk by tenure", bar1(G.tenure_group.map(g => g.name), G.tenure_group.map(g => g.average_risk == null ? null : g.average_risk * 100), C.c1, v => v + "%"))),
      h("div", { class: "card w12" }, h("h2", { style: "margin-bottom:8px" }, "Call these customers first"), table(["Customer", "Chance of leaving", "Monthly bill", "Main reason", "Offer"], d.top.map(c => [who(c), pct(c.prob), money(c.monthly, true), c.reasons.up[0]?.text || "None", (c.approved || c.offers[0]).title]))),
      box("Why customers may leave", table(["Reason", "Customers"], d.reasons.slice(0, 5).map(x => [x.name, n0(x.customers)]))),
      box("Offers so far", table(["Status", "Offers"], Object.keys(STATUS).map(k => [STATUS[k], n0(r.counts[k].offers)])), r.known > 0 && h("p", { style: "margin-top:10px" }, `${n0(r.counts.stayed.offers)} of ${n0(r.known)} stayed.`))),
    h("p", { class: "muted small", style: "margin-top:16px" }, "Risk is an estimate from a model trained on past customers. It is a guide for who to call, not a certainty."));
}
