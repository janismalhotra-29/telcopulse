"use strict";
// Solid graphs in the style of the city: a skyline and a ring. They are plain SVG, so they cost almost nothing to draw.
const NSVG = "http://www.w3.org/2000/svg";
function sv(tag, props, ...kids) {
  const el = document.createElementNS(NSVG, tag);
  for (const [k, v] of Object.entries(props || {})) if (v != null && v !== false) k.startsWith("on") ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
  el.append(...kids.flat().filter(x => x != null && x !== false)); return el;
}
const shade = (hex, f) => "#" + [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, "0")).join("");
const CITY = { HIGH: "#ff5d62", MEDIUM: "#f3b341", LOW: "#d8ccc6", CALLED: "#43c59a" };
/* Moves from the old values to the new ones, then stops. */
function glideTo(state, target, draw) {
  const from = target.map((_, i) => state.now[i] || 0), mine = ++state.turn, start = performance.now(); state.goal = target;
  if (calmMotion || document.hidden) { state.now = target; draw(); return; }
  const step = t => { if (mine !== state.turn) return; const k = Math.min(1, Math.max(0, (t - start) / 750)), e = 1 - (1 - k) ** 3; state.now = target.map((v, i) => from[i] + (v - from[i]) * e); draw(); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
const press = fn => ({ onclick: fn, onkeydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } } });

/* One tower for each stage of being a customer. */
function skyline(pick) {
  const svg = sv("svg", { role: "group", "aria-label": "Risk by time as a customer" }), el = h("div", { class: "solid skyline" }, svg), state = { now: [], turn: 0 }; let items = [];
  function draw() {
    const W = el.clientWidth, H = el.clientHeight; if (!W || !items.length) return;
    const n = items.length, gap = W / n, w = Math.min(64, gap * .56), d = w * .38, rise = d * .55, base = H - 50, room = base - rise - 40, focus = svg.contains(document.activeElement) ? [...svg.querySelectorAll("[data-i]")].indexOf(document.activeElement) : -1;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren(sv("polygon", { points: `0,${base + 9} ${W - d},${base + 9} ${W},${base - rise - 5} ${d},${base - rise - 5}`, class: "ground" }), ...items.map((it, i) => {
      const tall = Math.max(5, state.now[i] * room), x = gap * (i + .5) - (w + d) / 2, y = base - tall, cols = w > 34 ? 3 : 2, cell = w / (cols + .4), rows = Math.floor((tall - 6) / (cell * 1.15)), win = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) win.push(`M${x + cell * (c + .42)} ${y + 7 + r * cell * 1.15}h${cell * .56}v${cell * .62}h${-cell * .56}z`);
      return sv("g", { class: "tower" + (it.dim ? " dim" : ""), tabindex: 0, role: "button", "data-i": i, "aria-pressed": String(!!it.on), "aria-label": `${it.label}: ${it.text}`, ...press(() => pick(it.name)) }, sv("title", {}, `${it.label}: ${it.text}, ${it.more}`), sv("rect", { x: gap * i, y: 0, width: gap, height: H, fill: "transparent" }),
        sv("polygon", { points: `${x + w},${base} ${x + w + d},${base - rise} ${x + w + d + tall * .16},${base - rise + 6} ${x + w + tall * .16},${base + 6}`, class: "cast" }),
        sv("rect", { x, y, width: w, height: tall, fill: it.color }), sv("polygon", { points: `${x + w},${y} ${x + w + d},${y - rise} ${x + w + d},${base - rise} ${x + w},${base}`, fill: shade(it.color, .62) }), sv("polygon", { points: `${x},${y} ${x + d},${y - rise} ${x + w + d},${y - rise} ${x + w},${y}`, fill: shade(it.color, 1.14) }), sv("path", { d: win.join(""), class: "win" }),
        sv("text", { x: x + (w + d) / 2, y: y - rise - 10, class: "val" }, it.text), ...it.short.map((t, k) => sv("text", { x: x + w / 2 + d / 4, y: base + 26 + k * 15, class: "under-name" }, t)));
    }));
    if (focus >= 0) svg.querySelectorAll("[data-i]")[focus]?.focus();
  }
  waitingMounts.push(() => new ResizeObserver(draw).observe(el));
  return { el, set(list) { items = list; glideTo(state, list.map(x => x.size), draw); } };
}

/* A thick ring, seen from above. */
function solidRing(pick) {
  const svg = sv("svg", { role: "group", "aria-label": "Customers by risk", viewBox: "0 0 320 218" }), el = h("div", { class: "solid ring3d" }, svg), state = { now: [], turn: 0 }; let items = [];
  const cx = 160, cy = 92, R = 146, r = 84, flat = .56, deep = 44, at = (a, rad, up = 0) => `${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad * flat - up).toFixed(1)}`;
  function draw() {
    const total = state.now.reduce((a, b) => a + b, 0); if (!total) { svg.replaceChildren(sv("ellipse", { cx, cy, rx: R, ry: R * flat, class: "ground" })); return; }
    let a = -Math.PI / 2 - .5; const parts = items.map((it, i) => { const from = a, to = a += state.now[i] / total * Math.PI * 2; return { it, from, to, up: it.on ? 16 : 0 }; }).filter(p => p.to - p.from > .003);
    const line = (from, to, rad, up) => { const n = Math.max(2, Math.ceil((to - from) / .05)); return Array.from({ length: n + 1 }, (_, i) => at(from + (to - from) * i / n, rad, up)); };
    // Only the walls that face you are drawn: the inside of the far half and the outside of the near half.
    const wall = (p, rad, near) => { const out = []; for (let k = -2; k < 3; k++) { const lo = Math.max(p.from, (near ? 0 : -Math.PI) + k * 2 * Math.PI), hi = Math.min(p.to, (near ? Math.PI : 0) + k * 2 * Math.PI); if (hi - lo > .002) out.push(sv("polygon", { points: [...line(lo, hi, rad, p.up), ...line(lo, hi, rad, p.up - deep).reverse()].join(" "), fill: shade(p.it.color, near ? .6 : .42) })); } return out; };
    const group = (p, kids) => sv("g", { class: "slice" + (p.it.dim ? " dim" : ""), onclick: () => pick(p.it.name) }, kids);
    svg.replaceChildren(sv("ellipse", { cx: cx + 7, cy: cy + deep + 12, rx: R + 6, ry: R * flat + 4, class: "cast" }), ...parts.map(p => group(p, wall(p, r, false))), ...parts.map(p => group(p, wall(p, R, true))),
      ...parts.map(p => group(p, [sv("title", {}, `${p.it.label}: ${p.it.text}`), sv("polygon", { points: [...line(p.from + .008, p.to - .008, R, p.up), ...line(p.from + .008, p.to - .008, r, p.up).reverse()].join(" "), fill: p.it.color })])));
  }
  return { el, set(list) { items = list; glideTo(state, list.map(x => x.size), draw); } };
}

/* A short, friendly text the team can send with an offer. Copying it sends nothing. */
function messageFor(c) {
  const o = c.approved || c.offers[0], hello = c.name ? `Hello ${c.name.split(" ")[0]},` : "Hello,", since = c.tenure >= 2 ? ` for ${months(c.tenure)}` : "", call = !o.yearly_cost;
  return `${hello} thank you for being our customer${since}. ` + (call ? "We would like to check that everything is working well for you. When is a good time to call?" : `We would like to offer you something: ${o.title.charAt(0).toLowerCase() + o.title.slice(1)}. ${o.detail} Would you like us to set it up? Reply YES, or tell us a good time to call.`);
}
async function copyMessage(c) { const text = messageFor(c); try { await navigator.clipboard.writeText(text); toast("Message copied. Paste it into WhatsApp, SMS or email."); } catch { panel.replaceChildren(h("div", { class: "panel stack" }, h("h2", { id: "panel-title" }, "Message"), h("textarea", { rows: 8, readonly: true }, text), h("button", { class: "btn main", onclick: () => panel.close() }, "Close"))); if (!panel.open) panel.showModal(); } }
