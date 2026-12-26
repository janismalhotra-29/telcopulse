"use strict";
// The 3D customer map. Three real measurements, one per direction: time as a customer, monthly bill and chance of leaving.
// Drawn on a plain canvas, so it needs no 3D library and works without a graphics card.
// With `hero` it is the opening picture of the dashboard: always on dark, without axes, and with the peak named.
const NIGHT = { HIGH: "#ff5d62", MEDIUM: "#f3b341", LOW: "#37b892", grid: "#46242f", text: "#d9c3ca", ink: "#ffffff" };
function customerSpace(getRows, onOpen, hero) {
  const tone = () => hero ? NIGHT : C;
  const canvas = h("canvas", { tabindex: 0, role: "img" }), tip = h("div", { class: "space-tip", hidden: true }), plot = h("div", { class: "space" }, canvas, tip), says = h("p", { class: "space-says" });
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches, ctx = canvas.getContext("2d"), balls = {};
  let W = 0, H = 0, yaw = -.7, pitch = .38, spin = !still, rise = still ? 1 : 0, dots = [], peakAt = null, range = {}, shown = false, frame = 0, last = 0, hover = null, drag = null;
  const spinButton = h("button", { class: "btn slim", type: "button", onclick: () => setSpin(!spin) });
  function setSpin(on) { spin = on; spinButton.textContent = on ? "Pause" : "Rotate"; wake(); }

  function ball(color) {  // A shaded ball, drawn once per colour and reused for every customer.
    const s = 48, c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = s;
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 1, 0, 7); g.fillStyle = color; g.fill();
    const light = g.createRadialGradient(s * .36, s * .32, 1, s / 2, s / 2, s / 2); light.addColorStop(0, "rgba(255,255,255,.6)"); light.addColorStop(.4, "rgba(255,255,255,.06)"); light.addColorStop(1, "rgba(0,0,0,.32)");
    g.fillStyle = light; g.fill(); return c;
  }
  function update() {
    const rows = getRows(), bills = rows.map(r => r[1]);
    range = { months: Math.max(12, ...rows.map(r => r[4])), low: Math.min(...bills), high: Math.max(...bills) };
    if (!rows.length) range = { months: 72, low: 0, high: 1 };
    if (range.high === range.low) range.high += 1;
    dots = rows.map(r => ({ id: r[0], bill: r[1], risk: r[2], level: r[3], months: r[4], x: r[4] / range.months * 2 - 1, z: (r[1] - range.low) / (range.high - range.low) * 2 - 1, y: r[2] / 100 * 1.25 }));
    for (const k of Object.keys(LEVEL)) balls[k] = ball(tone()[k]);
    hover = null; tip.hidden = true; if (!still) rise = 0;
    const middle = [...bills].sort((a, b) => a - b)[Math.floor(bills.length / 2)], mean = a => a.reduce((s, d) => s + d.risk, 0) / a.length;
    peakAt = null;
    const peak = dots.filter(d => d.months < 12 && d.bill >= middle), rest = dots.filter(d => !(d.months < 12 && d.bill >= middle));
    if (peak.length >= 10 && rest.length >= 10 && mean(peak) > mean(rest) + 10) { const mid = k => peak.reduce((s, d) => s + d[k], 0) / peak.length; peakAt = { x: mid("x"), z: mid("z"), y: Math.max(...peak.map(d => d.y)), risk: Math.round(mean(peak)) }; }
    says.textContent = !dots.length ? "No customers match these filters." : peak.length >= 10 && rest.length >= 10 && mean(peak) > mean(rest) ? `The peak is new customers with bigger bills. Their average chance of leaving is ${Math.round(mean(peak))}%, against ${Math.round(mean(rest))}% for everyone else.` : `Each ball is a customer. The higher it is, the more likely they are to leave.${dots.length < 50 ? " Upload a longer list to see the pattern." : ""}`;
    canvas.setAttribute("aria-label", `3D map of ${plural(dots.length, "customer")}. ${says.textContent} Use the left and right arrow keys to turn it.`);
    wake();
  }
  function project(x, y, z) {
    const c = Math.cos(yaw), s = Math.sin(yaw), a = x * c - z * s, b = x * s + z * c, q = y - .52, cp = Math.cos(pitch), sp = Math.sin(pitch);
    const up = q * cp + b * sp, far = b * cp - q * sp, k = 4.4 / (4.4 + far), size = hero ? Math.min(W / 3.05, H / 2.2) : Math.min(W / 3.15, H / 2.35);
    return { x: W / 2 + a * k * size, y: H / 2 - up * k * size, k, far };
  }
  const line = (a, b, color, width = 1) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
  function text(t, p, dx = 0, dy = 0, strong) { ctx.font = `${strong ? 700 : 500} 13px "Jakarta",sans-serif`; ctx.fillStyle = strong ? tone().ink : tone().text; const half = ctx.measureText(t).width / 2; ctx.fillText(t, Math.max(half + 4, Math.min(W - half - 4, p.x + dx)), Math.min(H - 8, p.y + dy)); }
  function paint() {
    const ratio = Math.min(2, devicePixelRatio || 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, W, H); ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let i = 0; i <= 6; i++) { const v = i / 3 - 1; line(project(v, 0, -1), project(v, 0, 1), tone().grid); line(project(-1, 0, v), project(1, 0, v), tone().grid); }
    if (!hero) axes();
    balls3d();
  }
  function axes() {
    // Labels sit on the floor edges nearest the viewer, and the height scale on the corner furthest left.
    const zs = project(0, 0, -1).far < project(0, 0, 1).far ? -1 : 1, xs = project(-1, 0, 0).far < project(1, 0, 0).far ? -1 : 1;
    const corner = [[-1, -1], [-1, 1], [1, -1], [1, 1]].sort((a, b) => project(a[0], 0, a[1]).x - project(b[0], 0, b[1]).x)[0];
    for (const v of [0, 50, 100]) { const p = project(corner[0], v / 80, corner[1]); text(v + "%", p, -24); line(p, { x: p.x - 5, y: p.y }, C.text); }
    line(project(corner[0], 0, corner[1]), project(corner[0], 1.25, corner[1]), C.text);
    text("Chance of leaving", project(corner[0], 1.25, corner[1]), 10, -20, true);
    text("New", project(-.92, 0, zs * 1.17)); text("Months as a customer", project(0, 0, zs * 1.3), 0, 4, true); text(`${range.months} months`, project(.88, 0, zs * 1.17));
    text(money(range.low), project(xs * 1.17, 0, -.9)); text("Monthly bill", project(xs * 1.34, 0, 0), 0, 4, true); text(money(range.high), project(xs * 1.17, 0, .9));
  }
  function balls3d() {
    for (const d of dots) d.p = project(d.x, d.y * rise, d.z);
    dots.sort((a, b) => b.p.far - a.p.far);
    const base = Math.max(4.2, Math.min(7, hero ? Math.min(W / 115, H / 72) : W / 150)) * Math.max(1, Math.min(2.4, Math.sqrt(250 / Math.max(1, dots.length))));  // Fewer customers, bigger balls.
    for (const d of dots) { const r = d.r = base * d.p.k * (d === hover ? 1.7 : 1); ctx.globalAlpha = hover && d !== hover ? .55 : 1; ctx.drawImage(balls[d.level], d.p.x - r, d.p.y - r, r * 2, r * 2); }
    ctx.globalAlpha = 1;
    if (hero && peakAt && !hover && rise > .7) {
      const a = project(peakAt.x, peakAt.y * rise + .04, peakAt.z), b = project(peakAt.x, peakAt.y * rise + .2, peakAt.z); ctx.globalAlpha = (rise - .7) / .3;
      line(a, b, NIGHT.ink, 1.5); text(`New customers with big bills: ${peakAt.risk}% risk`, b, 0, -12, true); ctx.globalAlpha = 1;
    }
    if (hover) { const f = project(hover.x, 0, hover.z); line(hover.p, f, tone().ink, 1.5); ctx.drawImage(balls[hover.level], hover.p.x - hover.r, hover.p.y - hover.r, hover.r * 2, hover.r * 2); tip.style.transform = `translate(${Math.max(4, Math.min(W - tip.offsetWidth - 4, hover.p.x + 14))}px,${Math.max(4, hover.p.y - tip.offsetHeight - 12)}px)`; }
  }
  function tick(t) {
    frame = 0;
    if (!shown || !canvas.isConnected || document.hidden) return;
    const step = Math.min(50, t - (last || t)); last = t;
    if (rise < 1) rise = Math.min(1, rise + (1 - rise) * step / 260 + .002);
    if (spin && !drag && !hover) yaw += step * .00022;
    paint();
    if (rise < 1 || (spin && !drag && !hover)) frame = requestAnimationFrame(tick); else last = 0;
  }
  function wake() { if (!frame && shown) { last = 0; frame = requestAnimationFrame(tick); } }
  function find(e) {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best = null, near = e.pointerType === "touch" ? 22 : 12;
    for (const d of dots) { const gap = Math.hypot(d.p.x - x, d.p.y - y); if (gap <= near) { near = gap; best = d; } }
    return best;
  }
  function point(d) {
    if (d === hover) return;
    hover = d; tip.hidden = !d; canvas.style.cursor = d ? "pointer" : "grab";
    if (d) tip.replaceChildren(h("strong", {}, d.id), h("span", {}, `${d.risk}% chance of leaving`), h("span", {}, `${months(d.months)}, ${money(d.bill, true)} a month`));
    wake();
  }
  canvas.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, yaw, pitch, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", e => {
    if (!drag) return dots.length && dots[0].p && point(find(e));
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) { drag.moved = true; point(null); }
    if (drag.moved) { yaw = drag.yaw - dx * .008; if (e.pointerType !== "touch") pitch = Math.max(.08, Math.min(1.3, drag.pitch + dy * .006)); wake(); }
  });
  canvas.addEventListener("pointerup", e => { const was = drag; drag = null; if (was?.moved) return setSpin(false); const d = find(e); if (d) onOpen(d.id); wake(); });
  canvas.addEventListener("pointercancel", () => { drag = null; wake(); });
  canvas.addEventListener("pointerleave", () => { if (!drag) point(null); });
  canvas.addEventListener("keydown", e => { const turn = { ArrowLeft: .15, ArrowRight: -.15 }[e.key]; if (turn) { e.preventDefault(); yaw += turn; setSpin(false); } });
  document.addEventListener("visibilitychange", wake);
  new ResizeObserver(() => { W = plot.clientWidth; H = plot.clientHeight; if (!W) return; const ratio = Math.min(2, devicePixelRatio || 1); canvas.width = W * ratio; canvas.height = H * ratio; if (shown) { for (const d of dots) d.p = project(d.x, d.y * rise, d.z); paint(); wake(); } }).observe(plot);
  setSpin(spin); update();
  if (hero) { spinButton.className = "hero-pause"; return { el: h("div", { class: "hero-map" }, plot, spinButton), update, show(on) { shown = on; if (on) { if (!still) rise = 0; wake(); } } }; }
  const key = h("div", { class: "row space-key" }, Object.keys(LEVEL).map(k => h("span", {}, h("i", { style: `background:${RISK[k]}` }), LEVEL[k])));
  const el = h("div", { class: "card space-card", hidden: true }, h("div", { class: "card-head" }, h("h2", {}, "Your customers in 3D"), spinButton), says, plot, h("div", { class: "row between" }, key, h("p", { class: "muted small" }, "Drag to turn it. Click a ball to open that customer.")));
  return { el, update, show(on) { shown = on; el.hidden = !on; if (on) { if (!still) rise = 0; wake(); if (!hero) el.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" }); } } };
}
