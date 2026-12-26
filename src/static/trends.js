"use strict";
// Company trends: a moving flow from contract to internet service to risk, how each service is doing, and how that changes.
const RISK_ORDER = ["HIGH", "MEDIUM", "LOW"];

/* The flow. Each stream is one mix of contract, internet and risk. Its width is the number of customers, or their bills. */
function customerFlow(rows) {
  const canvas = h("canvas", { role: "img" }), tip = h("div", { class: "space-tip", hidden: true }), plot = h("div", { class: "flow" }, canvas, tip), ctx = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches, smooth = (a, b, t) => a + (b - a) * t * t * (3 - 2 * t);
  const columns = [Object.keys(CONTRACT_NAME), Object.keys(INTERNET_NAME), RISK_ORDER], names = [CONTRACT_NAME, INTERNET_NAME, LEVEL];
  let W = 0, H = 0, by = 3, nodes = [], streams = [], dots = [], run = !still, shown = still ? 1 : 0, frame = 0, last = 0, hover = null, clock = 0;
  const toggle = h("button", { class: "btn slim", type: "button", onclick: () => { run = !run; label(); wake(); } }), label = () => { toggle.textContent = run ? "Pause" : "Play"; };
  function layout() {
    if (!W) return;
    const total = rows.reduce((s, r) => s + r[by], 0) || 1, gap = 26, top = 42, bar = 14, scale = (H - top - 14 - gap * 2) / total, xs = [2, (W - bar) / 2, W - bar - 2];
    nodes = columns.map((keys, c) => { let y = top; return keys.map((k, i) => { const v = rows.filter(r => r[c] === k).reduce((s, r) => s + r[by], 0), n = { c, k, name: names[c][k], value: v, share: v / total, x: xs[c], y, h: v * scale, bar }; y += n.h + (v ? gap : 0); return n; }); });
    streams = rows.map(r => ({ r, size: r[by] * scale, at: [columns[0].indexOf(r[0]), columns[1].indexOf(r[1]), RISK_ORDER.indexOf(r[2])], color: RISK[r[2]] }));
    // Stack the streams at every node in an order that keeps them from crossing more than they must.
    const stack = (c, key, order) => nodes[c].forEach((n, i) => { let y = n.y; streams.filter(s => s.at[c] === i).sort((a, b) => order(a) - order(b)).forEach(s => { s[key] = y; y += s.size; }); });
    stack(0, "y0", s => s.at[1] * 3 + s.at[2]); stack(1, "y1", s => s.at[0] * 3 + s.at[2]); stack(1, "y2", s => s.at[2] * 3 + s.at[0]); stack(2, "y3", s => s.at[1] * 3 + s.at[0]);
    dots = streams.flatMap((s, i) => Array.from({ length: Math.round(s.r[by] / total * (W < 600 ? 130 : 300)) }, (_, n) => ({ s, start: (n * .618 + i * .37) % 1, lane: .12 + .76 * ((n * .7548 + i * .21) % 1), speed: .055 + .03 * ((n * .5698) % 1) })));
  }
  const ends = [() => [nodes[0][0].x + nodes[0][0].bar, nodes[1][0].x], () => [nodes[1][0].x + nodes[1][0].bar, nodes[2][0].x]];
  function ribbon(s, part, alpha) {
    const [a, b] = ends[part](), m = (a + b) / 2, y = part ? s.y2 : s.y0, z = part ? s.y3 : s.y1;
    ctx.globalAlpha = alpha; ctx.fillStyle = s.color; ctx.beginPath(); ctx.moveTo(a, y); ctx.bezierCurveTo(m, y, m, z, b, z); ctx.lineTo(b, z + s.size); ctx.bezierCurveTo(m, z + s.size, m, y + s.size, a, y + s.size); ctx.fill();
  }
  const lit = s => !hover || (hover.r ? s === hover : s.at[hover.c] === columns[hover.c].indexOf(hover.k));
  function paint() {
    if (!W || !nodes.length) return;
    const ratio = Math.min(2, devicePixelRatio || 1), dark = document.documentElement.dataset.theme === "dark";
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, W, H); ctx.save();
    if (shown < 1) { ctx.beginPath(); ctx.rect(0, 0, W * smooth(0, 1, shown), H); ctx.clip(); }
    for (const s of streams) for (const part of [0, 1]) ribbon(s, part, lit(s) ? (hover ? .5 : dark ? .34 : .26) : .07);
    for (const d of dots) {
      if (!lit(d.s)) continue;
      const t = (d.start + clock * d.speed) % 1, part = t < .5 ? 0 : 1, [a, b] = ends[part](), u = (t - part * .5) * 2, v = 1 - u, m = (a + b) / 2, s = d.s, y = part ? s.y2 : s.y0, z = part ? s.y3 : s.y1, off = s.size * d.lane;
      ctx.globalAlpha = Math.min(1, t * 12, (1 - t) * 12); ctx.fillStyle = s.color; ctx.beginPath();
      ctx.arc(v * v * v * a + 3 * v * u * m + u * u * u * b, (v * v * v + 3 * v * v * u) * y + (3 * v * u * u + u * u * u) * z + off, 2.3, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    const small = W < 600;
    nodes.forEach((list, c) => {
      const edge = c === 2 ? "right" : c ? "center" : "left"; ctx.textAlign = edge; ctx.font = `700 ${small ? 12 : 14}px Jakarta,sans-serif`; ctx.fillStyle = C.text;
      ctx.fillText(["Contract", "Internet", "Chance of leaving"][c], c === 2 ? W - 2 : c ? W / 2 : 2, 14);
      for (const n of list) {
        if (!n.value) continue;
        ctx.fillStyle = c === 2 ? RISK[n.k] : C.ink; ctx.beginPath(); ctx.roundRect(n.x, n.y, n.bar, Math.max(2, n.h), 4); ctx.fill();
        const x = c === 2 ? n.x - 9 : n.x + n.bar + 9, y = n.y + n.h / 2, two = n.h > 34; ctx.textAlign = c === 2 ? "right" : "left"; ctx.strokeStyle = C.card; ctx.lineWidth = 5;
        const write = (t, yy, weight, size, color) => { ctx.font = `${weight} ${size}px Jakarta,sans-serif`; ctx.strokeText(t, x, yy); ctx.fillStyle = color; ctx.fillText(t, x, yy); };
        const share = Math.round(n.share * 100) + "%";
        if (two) { write(n.name, y - 9, 700, small ? 12 : 15, C.ink); write(share, y + 10, 600, small ? 12 : 14, C.ink); } else write(`${n.name} ${share}`, y, 700, small ? 11 : 13, C.ink);
      }
    });
    ctx.restore();
  }
  function tick(t) {
    frame = 0;
    if (!canvas.isConnected || document.hidden) return;
    const step = Math.min(50, t - (last || t)) / 1000; last = t;
    if (shown < 1) shown = Math.min(1, shown + step / 1.4);
    if (run) clock += step;
    paint();
    if (run || shown < 1) frame = requestAnimationFrame(tick); else last = 0;
  }
  function wake() { if (!frame) { last = 0; frame = requestAnimationFrame(tick); } }
  function find(x, y) {
    for (const n of nodes.flat()) if (n.value && x >= n.x - 6 && x <= n.x + n.bar + 6 && y >= n.y && y <= n.y + n.h) return n;
    for (const part of [0, 1]) { const [a, b] = ends[part](); if (x <= a || x >= b) continue; const u = (x - a) / (b - a);
      let t = u; for (let i = 0; i < 6; i++) { const v = 1 - t, f = 1.5 * v * t + t * t * t - u, g = 1.5 - 3 * t + 3 * t * t; t = Math.max(0, Math.min(1, t - f / g)); }  // Where along the curve is this x?
      const k = 3 * t * t - 2 * t * t * t; for (const s of [...streams].reverse()) { const top = (part ? s.y2 : s.y0) * (1 - k) + (part ? s.y3 : s.y1) * k; if (y >= top && y <= top + s.size) return s; } }
    return null;
  }
  canvas.addEventListener("pointermove", e => {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, f = find(x, y);
    if (f !== hover) { hover = f; tip.hidden = !f; if (f) { const list = f.r ? [f.r] : rows.filter(r => r[f.c] === f.k), sum = i => list.reduce((s, r) => s + r[i], 0); tip.replaceChildren(h("strong", {}, f.r ? `${CONTRACT_NAME[f.r[0]]}, ${INTERNET_NAME[f.r[1]]}, ${LEVEL[f.r[2]].toLowerCase()}` : f.name), h("span", {}, plural(sum(3), "customer")), h("span", {}, `${money(sum(4))} in bills a year`)); } if (!run) paint(); }
    if (f) tip.style.transform = `translate(${Math.max(4, Math.min(W - tip.offsetWidth - 4, x + 14))}px,${Math.max(4, Math.min(H - tip.offsetHeight - 4, y + 14))}px)`;
  });
  canvas.addEventListener("pointerleave", () => { hover = null; tip.hidden = true; if (!run) paint(); });
  document.addEventListener("visibilitychange", wake);
  new ResizeObserver(() => { W = plot.clientWidth; H = plot.clientHeight; if (!W) return; const ratio = Math.min(2, devicePixelRatio || 1); canvas.width = W * ratio; canvas.height = H * ratio; layout(); paint(); wake(); }).observe(plot);
  label();
  const worst = [...rows].filter(r => r[2] === "HIGH").sort((a, b) => b[3] - a[3])[0], high = rows.filter(r => r[2] === "HIGH").reduce((s, r) => s + r[3], 0);
  const says = worst ? `${pct(worst[3] / high)} of high-risk customers follow one path: ${CONTRACT_NAME[worst[0]].toLowerCase()} contract and ${INTERNET_NAME[worst[1]].toLowerCase()}.` : "Nobody in this list is at high risk.";
  canvas.setAttribute("aria-label", `Flow from contract to internet service to risk. ${says} The numbers are in the table below.`);
  const numbers = h("details", {}, h("summary", {}, "Show the numbers"), table(["Contract", "Internet", "Risk", "Customers", "Bills a year"], [...rows].sort((a, b) => b[3] - a[3]).map(r => [CONTRACT_NAME[r[0]], INTERNET_NAME[r[1]], LEVEL[r[2]], n0(r[3]), money(r[4])])));
  return h("div", { class: "card flow-card" }, h("div", { class: "card-head" }, h("div", {}, h("h2", {}, "Where your customers flow"), h("p", { class: "sub" }, says)), h("div", { class: "row" }, segments([["3", "Customers"], ["4", "Money"]], "3", k => { by = +k; layout(); paint(); }), toggle)), plot, numbers);
}

function serviceTile(s, i) {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), color = C.c1, round = 2 * Math.PI * 42;
  svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("aria-hidden", "true");
  for (const [stroke, dash] of [[C.grid, round], [color, 0]]) { const c = document.createElementNS(ns, "circle"); for (const [k, v] of Object.entries({ cx: 50, cy: 50, r: 42, fill: "none", stroke, "stroke-width": 10, "stroke-linecap": dash ? "butt" : "round", "stroke-dasharray": `${dash} ${round}`, transform: "rotate(-90 50 50)" })) c.setAttribute(k, v); svg.append(c); }
  waitingMounts.push(() => requestAnimationFrame(() => requestAnimationFrame(() => { svg.lastChild.style.transition = `stroke-dasharray 1.1s ${i * .08}s cubic-bezier(.2,.8,.2,1)`; svg.lastChild.style.strokeDasharray = `${round * s.share} ${round}`; })));
  const gap = s.risk != null && s.others_risk != null ? s.risk - s.others_risk : null;
  return h("div", { class: "card tile" }, h("div", { class: "ring" }, svg, h("strong", {}, pct(s.share))), h("div", { class: "stack", style: "--gap:4px" }, h("h3", {}, s.name), h("p", { class: "muted small" }, plural(s.customers, "customer"), h("br"), `${money(s.income)} a month`),
    gap != null && h("p", { class: "small" }, h("strong", { style: `color:var(--${gap > .02 ? "high" : gap < -.02 ? "low" : "ink"})` }, `${pct(s.risk)} risk`), ` against ${pct(s.others_risk)} without it`)));
}

async function trendsPage() {
  const d = await api("/api/trends");
  if (!d.has_data) return h("div", { class: "stack" }, h("h1", {}, "No customers yet"), h("p", { class: "lead" }, "Upload your customer list to see which services they use and where the risk is."), h("button", { class: "btn main", onclick: openUpload }, "Upload customers"));
  const net = d.services.slice(0, 2).sort((a, b) => b.income_share - a.income_share)[0], L = d.lists, prev = L.length > 1 ? L[L.length - 2] : null, longName = "1 or 2 year contract";
  const nice = f => { const t = f.replace(/\.\w+$/, "").replace(/[_-]+/g, " ").replace(/^\d+\s*/, "").replace(/ customers$/i, "").trim() || f; return t[0].toUpperCase() + t.slice(1); };
  const moved = (now, then, points) => { if (!prev) return null; const v = points ? (now - then) * 100 : (now / then - 1) * 100; return Math.abs(v) < .05 ? `Same as ${nice(prev.filename)}` : `${v > 0 ? "Up" : "Down"} ${Math.abs(v).toFixed(1)}${points ? " points" : "%"} since ${nice(prev.filename)}`; };
  const kpi = (t, v, note, cls = "") => h("div", { class: "card kpi " + cls }, h("span", {}, t), h("strong", {}, v), h("span", {}, note));
  const J = d.joined, ref = {}, looks = { extras: [["Tech support", C.c1], ["Online security", C.c3], ["Automatic payment", C.c2]], contract: Object.keys(CONTRACT_NAME).map(k => [k, CONTRACT_COLOR[k]]), internet: [["Fiber optic", C.c1], ["DSL", C.c3], ["No", C.c2]] };
  const sets = k => looks[k].map(([n, color]) => ({ label: CONTRACT_NAME[n] || INTERNET_NAME[n] || n, data: J[k][n], borderColor: color, backgroundColor: color + "22", borderWidth: 3, tension: .35, spanGaps: true, pointRadius: 4, pointHoverRadius: 8, pointBackgroundColor: C.card, pointBorderWidth: 2.5 }));
  const percent = { beginAtZero: true, ticks: { callback: v => v + "%", maxTicksLimit: 6 } }, tips = { callbacks: { label: x => ` ${x.dataset.label}: ${x.parsed.y}%` } };
  const joined = chartCard("What customers use, by when they joined", "Today's customers, from the oldest to the newest. People who already left are not in the list.", 330, () => ({ type: "line", data: { labels: J.labels, datasets: sets("extras") }, options: { ...bySide, plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { ...tips.callbacks, afterTitle: x => plural(J.customers[x[0].dataIndex], "customer") } } }, scales: { x: { grid: { display: false } }, y: percent } } }),
    { ref, size: "w7", format: v => v + "%", controls: segments([["extras", "Extras"], ["contract", "Contract"], ["internet", "Internet"]], "extras", k => { ref.chart.data.datasets = sets(k); ref.chart.update(); ref.refresh(); }) });
  const month = L.length > 1 ? chartCard("Month by month", "Every list you uploaded, in order.", 330, () => ({ type: "line", data: { labels: L.map(x => nice(x.filename)), datasets: [["At risk", x => x.at_risk, RISK.HIGH], ["Fibre", x => x.uses["Fibre internet"], C.c1], ["Tech support", x => x.uses["Tech support"], C.c3], [longName, x => x.uses[longName], C.c2]].map(([label, get, color], i) => ({ label, data: L.map(x => +(get(x) * 100).toFixed(1)), borderColor: color, borderWidth: 3, borderDash: i ? [] : [7, 4], tension: .3, pointRadius: 4, pointHoverRadius: 8, pointBackgroundColor: C.card, pointBorderWidth: 2.5 })) }, options: { ...bySide, plugins: { legend: { position: "bottom" }, tooltip: tips }, scales: { x: { grid: { display: false } }, y: percent } } }), { size: "w5", format: v => v + "%" })
    : h("div", { class: "card w5" }, h("h2", {}, "Month by month"), h("p", { class: "sub" }, `Upload a new list every month. From the second one, this becomes a graph of your services and risk over time.${d.is_sample ? " The sample customers don't count." : ""}`));
  return h("div", { class: "board trends" }, h("div", { style: "margin-bottom:26px" }, h("h1", {}, `${net.name.replace(" internet", "")} brings in ${pct(net.income_share)} of your income${net.loss_share == null ? "" : ` and ${pct(net.loss_share)} of the likely loss`}`), h("p", { class: "muted", style: "margin-top:6px" }, d.is_sample ? "Sample customers." : `From ${d.filename}.`)),
    h("div", { class: "cards kpis" }, kpi("Income a month", money(d.income), (prev && moved(d.income, prev.income)) || "From all customers in the list", "dark"), kpi("Customers", n0(d.customers), (prev && moved(d.customers, prev.customers)) || `Paying ${money(d.average_bill, true)} each on average`), kpi("On a 1 or 2 year contract", pct(d.uses[longName]), (prev && moved(d.uses[longName], prev.uses[longName], true)) || "The rest can leave in any month")),
    customerFlow(d.flow), h("h2", { class: "part" }, "How each service is doing"), h("div", { class: "tiles" }, d.services.map(serviceTile)), h("p", { class: "muted small", style: "margin-top:12px" }, "A lower risk with a service does not prove that the service keeps people. A control group can test that."),
    h("div", { class: "cards" }, joined, month));
}
