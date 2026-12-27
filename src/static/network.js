"use strict";
// The opening scene: a cell tower linked to every group of customers. One building is a fixed number of customers,
// its height is their chance of leaving, and its colour is their risk level. Everything is modelled here from simple shapes.
let scene3d = null;  // One 3D view is made once and reused, because browsers allow only a few.
const NET = { high: 0xff4d57, medium: 0xf2a93b, low: 0xe9e2dc, night: 0x1a0e13, floor: 0x3d252e, plate: 0x3f2630, steel: 0xcfc4c2, line: 0xffb066 };
// What this computer can draw smoothly is remembered, so the next visit starts near the right level and tries one step sharper.
const saved = (k, v) => { try { return v === undefined ? localStorage.getItem("telcopulse-" + k) : localStorage.setItem("telcopulse-" + k, v); } catch { return null; } };
const groupName = g => `${CONTRACT_NAME[g.contract]}, ${INTERNET_NAME[g.internet].toLowerCase().replace("dsl", "DSL")}`;
const tone = g => { const s = g.at_risk / g.customers; return s >= .5 ? "HIGH" : s >= .1 ? "MEDIUM" : "LOW"; };  // From the share of the group that may leave.
// Every group has its own colour. Bright red and yellow buildings are kept for customers who may leave, and green for customers you called.
const HUES = { "Month-to-month": ["#d8432f", "#f08c3a", "#ea8fa6"], "One year": ["#c98aa0", "#e6b9a6", "#d2a08c"], "Two year": ["#d6b67c", "#efe7df", "#b8a196"] };
const hueOf = g => HUES[g.contract][["Fiber optic", "DSL", "No"].indexOf(g.internet)];
// Where each group stands around the tower, in the order of the contract and internet names. The gap at the back keeps the tower clear.
const STAND = [1.32, 2.2, 2.92, 3.55, 4.13, 5.25, 5.82, 6.4, 6.98];

async function buildScene() {
  const T = await import("/static/three.js"), canvas = h("canvas", { "aria-hidden": "true" });
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });  // Throws where 3D is not available.
  renderer.outputColorSpace = T.SRGBColorSpace; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.setClearColor(NET.night);
  const world = new T.Scene(), camera = new T.PerspectiveCamera(32, 1, 1, 120), mat = (color, more) => new T.MeshStandardMaterial({ color, roughness: .62, metalness: .12, ...more });
  world.fog = new T.Fog(NET.night, 30, 58);
  const air = new T.HemisphereLight(0xffe3d6, 0x2a1018, 1.15); world.add(air);
  const sun = new T.DirectionalLight(0xffdfc4, 3.1); sun.position.set(-11, 17, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 2, far: 46 }); world.add(sun);
  const warm = new T.PointLight(0xff8a4a, 26, 9, 1.9); warm.position.set(0, 1.6, 0); world.add(warm);
  const M = { floor: new T.MeshLambertMaterial({ color: NET.floor }), plate: mat(NET.plate, { roughness: .7 }), steel: mat(NET.steel, { roughness: .38, metalness: .45 }), white: mat(0xf3ece7, { roughness: .45 }), dark: mat(0x23161b, { roughness: .5, metalness: .4 }),
    glow: new T.MeshBasicMaterial({ color: NET.line }), HIGH: mat(NET.high, { emissive: NET.high, emissiveIntensity: .55, roughness: .45 }), MEDIUM: mat(NET.medium, { emissive: NET.medium, emissiveIntensity: .22, roughness: .5 }), LOW: mat(NET.low, { roughness: .55 }), CALLED: mat(0x35b98c, { emissive: 0x35b98c, emissiveIntensity: .3, roughness: .5 }) };
  const put = (geo, m, x, y, z, to = world, cast = true) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; to.add(o); return o; };
  const floor = put(new T.CircleGeometry(60, 48), M.floor, 0, 0, 0, world, false); floor.rotation.x = -Math.PI / 2;

  // The sky and the light on the ground only show in the opening film, when the camera is low.
  const paint = (w, ht, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = ht; draw(c.getContext("2d")); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
  const sky = new T.Mesh(new T.SphereGeometry(75, 32, 32), new T.MeshBasicMaterial({ side: T.BackSide, fog: false, toneMapped: false, map: paint(4, 512, g => { const r = g.createLinearGradient(0, 0, 0, 512); r.addColorStop(0, "#14090d"); r.addColorStop(.3, "#1e0f15"); r.addColorStop(.43, "#43202a"); r.addColorStop(.5, "#9a4f48"); r.addColorStop(.52, "#6b343a"); r.addColorStop(1, "#1a0e13"); g.fillStyle = r; g.fillRect(0, 0, 4, 512); }) })); world.add(sky);
  const pool = new T.Mesh(new T.PlaneGeometry(26, 26), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending, map: paint(256, 256, g => { const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); r.addColorStop(0, "#ff8a48"); r.addColorStop(.3, "#8a3a1e"); r.addColorStop(.65, "#2a100a"); r.addColorStop(1, "#000"); g.fillStyle = r; g.fillRect(0, 0, 256, 256); }) })); pool.rotation.x = -Math.PI / 2; pool.position.y = .02; world.add(pool);
  const dusk = new T.Color(0x7a3f42), night = new T.Color(NET.night), coal = new T.Color(0x161315), pale = new T.Color(NET.low), dim = new T.Color(0x6d5c60);

  // Windows. The pattern repeats by height, so tall buildings get more floors instead of stretched ones.
  const glass = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 64, 64); g.fillStyle = "#7d6a6c"; g.fillRect(15, 20, 34, 27); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; t.colorSpace = T.SRGBColorSpace; return t; })();
  for (const k of ["HIGH", "MEDIUM", "LOW", "CALLED"]) { M[k].map = M[k].emissiveMap = glass; M[k].onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_INSTANCING\nvMapUv = normal.y > .5 ? vec2(0.) : vec2(uv.x * 2., (position.y + .5) * instanceMatrix[1][1] * 3.4);\n#ifdef USE_EMISSIVEMAP\nvEmissiveMapUv = vMapUv;\n#endif\n#endif"); }; }
  // Faint rings and spokes on the ground, like a coverage map.
  const rings = []; for (const r of [4.2, 7.3, 10.6, 14.2]) { const o = new T.Mesh(new T.TorusGeometry(r, .014, 4, 128), new T.MeshBasicMaterial({ color: 0x6d4651 })); rings.push(o.material); o.rotation.x = Math.PI / 2; o.position.y = .012; world.add(o); }

  // At dusk the windows light up.
  M.LOW.emissive.set(0xffc27a); M.LOW.emissiveMap = paint(64, 64, g => { g.fillStyle = "#000"; g.fillRect(0, 0, 64, 64); g.fillStyle = "#fff"; g.fillRect(15, 20, 34, 27); }); M.LOW.emissiveMap.wrapS = M.LOW.emissiveMap.wrapT = T.RepeatWrapping; M.LOW.emissiveIntensity = 0;

  /* The tower: a three-legged lattice mast with panel antennas, dishes and a beacon. */
  const tower = new T.Group(); world.add(tower);
  put(new T.CylinderGeometry(2.4, 2.4, .1, 64), M.plate, 0, .75, 0, tower); put(new T.CylinderGeometry(1.5, 1.6, .12, 48), M.dark, 0, .85, 0, tower); put(new T.CylinderGeometry(2.22, 2.22, .7, 64, 1, true), new T.MeshBasicMaterial({ color: 0x9c4a1c }), 0, .35, 0, tower);
  for (let i = 0; i < 5; i++) { const ring = put(new T.TorusGeometry(2.29, i === 4 ? .035 : .02, 6, 96), M.glow, 0, .1 + i * .15, 0, tower, false); ring.rotation.x = Math.PI / 2; }
  const beams = [], leg = (i, t) => { const a = i * Math.PI * 2 / 3 + .5, r = .62 - .47 * t; return new T.Vector3(Math.cos(a) * r, .9 + 5.24 * t, Math.sin(a) * r); };
  for (let i = 0; i < 3; i++) for (let s = 0; s < 10; s++) { const a = s / 10, b = (s + 1) / 10; beams.push([leg(i, a), leg(i, b), .045], [leg(i, b), leg(i + 1, b), .022], [leg(i, a), leg(i + 1, b), .018], [leg(i + 1, a), leg(i, b), .018]); }
  const lattice = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 6), M.steel, beams.length), o = new T.Object3D(), up = new T.Vector3(0, 1, 0);
  beams.forEach(([a, b, r], i) => { const d = b.clone().sub(a); o.position.copy(a).add(b).multiplyScalar(.5); o.quaternion.setFromUnitVectors(up, d.clone().normalize()); o.scale.set(r, d.length(), r); o.updateMatrix(); lattice.setMatrixAt(i, o.matrix); }); lattice.castShadow = true; tower.add(lattice);
  const panel = new T.RoundedBoxGeometry(.2, 1, .1, 2, .04), dish = new T.LatheGeometry(Array.from({ length: 8 }, (_, i) => new T.Vector2(i / 7 * .3, (i / 7) ** 2 * .13)), 24), dishMat = mat(0xf3ece7, { roughness: .4, side: T.DoubleSide });
  for (let i = 0; i < 3; i++) { const g = new T.Group(); g.rotation.y = i * Math.PI * 2 / 3; tower.add(g); put(new T.BoxGeometry(1, .05, .05), M.steel, 0, 5.55, .42, g); put(new T.BoxGeometry(1, .05, .05), M.steel, 0, 5.05, .42, g); for (const x of [-.36, 0, .36]) put(panel, M.white, x, 5.3, .52, g); const d = put(dish, dishMat, .16, 3.9 - i * .55, .38, g); d.rotation.x = Math.PI / 2; }
  put(new T.CylinderGeometry(.018, .03, 1.5, 8), M.steel, 0, 6.85, 0, tower); const beacon = put(new T.SphereGeometry(.075, 16, 12), new T.MeshBasicMaterial({ color: NET.high }), 0, 7.62, 0, tower, false);
  const cabinet = new T.RoundedBoxGeometry(.42, .5, .34, 2, .04); [[1.1, .9], [1.55, .35], [-1.2, .95], [-1.6, -.2], [.9, -1.3]].forEach(([x, z], i) => put(cabinet, i % 2 ? M.dark : M.white, x, 1.05, z, tower));
  const waves = [0, 1, 2].map(() => { const w = new T.Mesh(new T.TorusGeometry(1, .012, 6, 72), new T.MeshBasicMaterial({ color: 0xffb9a0, transparent: true, depthWrite: false })); w.rotation.x = Math.PI / 2; w.position.y = 5.3; tower.add(w); return w; });
  const soft = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(.25, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); })();

  // The call: a ring of green light that runs out from the tower.
  const wall = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 96, 1, true), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, side: T.DoubleSide, blending: T.AdditiveBlending, map: paint(4, 128, g => { const r = g.createLinearGradient(0, 0, 0, 128); r.addColorStop(0, "#000"); r.addColorStop(.7, "#0f4a35"); r.addColorStop(1, "#7dffd0"); g.fillStyle = r; g.fillRect(0, 0, 4, 128); }) })); wall.visible = false; world.add(wall);

  const city = new T.Group(); world.add(city);
  const tile = new T.RoundedBoxGeometry(1, 1, 1, 3, .06), block = new T.RoundedBoxGeometry(1, 1, 1, 2, .07), relay = new T.RoundedBoxGeometry(.34, .22, .34, 2, .05), rod = new T.CylinderGeometry(1, 1, 1, 8), hit = new T.CylinderGeometry(1, 1, 1, 12);
  hit.rotateY(.26);
  let sharp = Math.min(1.5, devicePixelRatio || 1, (+saved("sharp") || 9) + .25), pace = 1.5, shot = null, tall = false, places = [], pulses = [], stacks = [], risen = 1, reach = 99, yaw = 0, swing = 0, tilt = .72, aim = { yaw: 0, tilt: .72 }, W = 0, H = 0;
  const tint = new T.Color(), white = new T.Color(1, 1, 1);
  function populate(groups, cuts, again, per = 1, ringing = false) {
    reach = ringing ? 0 : 99; wall.visible = false;
    city.traverse(x => { if (x.isInstancedMesh) x.dispose(); else if (x.isSprite || x.userData.own) x.material.dispose(); }); city.clear(); places = []; pulses = []; stacks = [];
    const level = v => v >= cuts[1] ? "HIGH" : v >= cuts[0] ? "MEDIUM" : "LOW", order = Object.keys(CONTRACT_NAME).flatMap(c => ["Fiber optic", "DSL", "No"].map(i => groups.find(g => g.contract === c && g.internet === i))).filter(Boolean);
    const sized = order.map(g => { const n = Math.ceil(Math.sqrt(g.blocks.length)), gap = Math.min(.5, 3.2 / n); return { g, n, gap, size: n * gap + .5 }; });  // Very large groups are drawn smaller so they never touch the next one.
    const levels = { HIGH: [], MEDIUM: [], LOW: [], CALLED: [] }, wide = W / H > 1.65;
    for (const d of sized) {
      const a = STAND[Object.keys(CONTRACT_NAME).indexOf(d.g.contract) * 3 + ["Fiber optic", "DSL", "No"].indexOf(d.g.internet)], x = Math.cos(a) * (tall ? 4.9 : wide ? 9.2 : 7.7), z = Math.sin(a) * (tall ? 7.6 : 6.6);
      const plate = put(tile, M.plate, x, .1, z, city); plate.scale.set(d.size, .2, d.size);
      const edge = new T.Mesh(tile, new T.MeshBasicMaterial({ color: hueOf(d.g) })); edge.userData.own = true; edge.position.set(x, .055, z); edge.scale.set(d.size + .09, .07, d.size + .09); city.add(edge);
      const spots = []; for (let i = 0; i < d.n; i++) for (let k = 0; k < d.n; k++) spots.push([(i - (d.n - 1) / 2) * d.gap, (k - (d.n - 1) / 2) * d.gap]);
      spots.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));  // The riskiest stand in the middle, like a skyline.
      const done = Math.round((d.g.called || 0) / per);  // Buildings that stand for customers you would call.
      d.g.blocks.forEach((b, i) => { const v = i < done ? b * .5 : b, one = { x: x + spots[i][0], z: z + spots[i][1], w: d.gap * .74, y: .18 + v * 2.9, wait: i / d.g.blocks.length * .5, hue: hueOf(d.g) }; levels[i < done ? "CALLED" : level(v)].push(one); if (ringing && i < done) { one.d = Math.hypot(one.x, one.z); one.was = .18 + b * 2.9; levels[level(b)].push({ ...one, y: one.was, out: true }); } });
      const target = new T.Mesh(hit, new T.MeshBasicMaterial({ visible: false })); target.userData.own = true; target.position.set(x, .9, z); target.scale.set(d.size * .68, 1.8, d.size * .68); target.userData.group = d.g; city.add(target);
      const top = .35 + d.g.blocks[0] * 2.9, len = Math.hypot(x, z), ux = x / len, uz = z / len, from = 2.5, to = len - d.size * .56, mid = (from + to) / 2;
      const wire = put(rod, new T.MeshBasicMaterial({ color: tone(d.g) !== "LOW" ? 0xff7a5e : 0xb98456 }), ux * mid, .06, uz * mid, city, false); wire.userData.own = true; wire.quaternion.setFromUnitVectors(up, new T.Vector3(ux, 0, uz)); wire.scale.set(.022, to - from, .022);
      const r = put(relay, M.white, ux * mid, .13, uz * mid, city); r.rotation.y = Math.atan2(ux, uz);
      const share = d.g.at_risk / Math.max(1, d.g.customers), many = 2 + Math.round(share * 6);
      for (let i = 0; i < many; i++) { const s = new T.Sprite(new T.SpriteMaterial({ map: soft, color: tone(d.g) !== "LOW" ? 0xff8c6b : 0xffc890, blending: T.AdditiveBlending, depthWrite: false, transparent: true })); s.scale.setScalar(.5); city.add(s); pulses.push({ s, ux, uz, from, to, at: i / many, speed: .16 + share * .16 }); }
      places.push({ g: d.g, x, z, top, size: d.size, target, edge });
    }
    for (const [k, list] of Object.entries(levels)) if (list.length) { const m = new T.InstancedMesh(block, M[k], list.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; city.add(m); stacks.push({ m, list }); if (k === "LOW") list.forEach((b, i) => m.setColorAt(i, tint.set(b.hue).lerp(white, b.hue === HUES["Month-to-month"][0] ? .85 : .3))); }
    risen = again ? 0 : 1; grow();
  }
  function grow() { for (const { m, list } of stacks) { list.forEach((b, i) => { const t = Math.max(0, Math.min(1, (risen - b.wait) / .5)), k = b.d == null ? 1 : Math.max(0, Math.min(1, (reach - b.d) / 1.6)), y = b.out ? (k ? .001 : b.y) : b.d == null ? Math.max(.02, b.y * (1 - (1 - t) ** 3)) : k ? b.was + (b.y - b.was) * k * k * (3 - 2 * k) + Math.sin(k * Math.PI) * .45 : .001; o.position.set(b.x, .2 + y / 2, b.z); o.quaternion.identity(); o.scale.set(y > .001 ? b.w : .001, y, y > .001 ? b.w : .001); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); m.instanceMatrix.needsUpdate = true; } renderer.shadowMap.needsUpdate = true; }
  renderer.shadowMap.autoUpdate = false;
  function look(side) {
    const home = tall ? Math.max(30, 24.3 * H / W) : shot ? 25.5 + Math.max(0, 2.02 - (W - side) / H) * 11.5 : 25.6 + Math.max(0, 1.6 - W / H) * 9, s = shot, far = s ? home + (s.far * (tall ? 1.3 : 1) - home) * s.film : home, k = s ? s.film : 0, dark = s ? s.dark : 0;
    sky.visible = pool.visible = !!s; pool.material.opacity = .2 + .6 * dark; sky.material.color.setScalar(.35 + .65 * dark); 
    // In the dark theme the dashboard's city stands on charcoal, not maroon. The start page keeps its own colours.
    const calm = !s && document.documentElement.dataset.theme === "dark", back = calm ? coal : night; renderer.setClearColor(back); M.floor.color.set(calm ? 0x25282f : NET.floor); M.plate.color.set(calm ? 0x383a42 : NET.plate); for (const r of rings) r.color.set(calm ? 0x55555c : 0x6d4651);
    world.fog.color.copy(back).lerp(dusk, dark); world.fog.near = (tall ? 40 : 30) * (1 - k) + 14 * k; world.fog.far = (tall ? 75 : 58) * (1 - k) + 60 * k;
    sun.intensity = 3.1 - 2.1 * dark; air.intensity = 1.15 - .55 * dark; warm.intensity = 26 + 60 * dark; warm.distance = 9 + 8 * dark; M.LOW.emissiveIntensity = dark * 1.1;
    M.LOW.color.copy(pale).lerp(dim, s ? s.focus : 0); M.HIGH.emissiveIntensity = .55 + (s ? s.focus * (.35 + .3 * Math.sin(s.time * 3.2)) : 0);
    if (s) { yaw = s.yaw; tilt = s.tilt; }
    const tx = s ? s.x : 0, tz = s ? s.z : 0; camera.position.set(tx + Math.sin(yaw) * Math.cos(tilt) * far, Math.sin(tilt) * far, tz + Math.cos(yaw) * Math.cos(tilt) * far); camera.lookAt(tx, (tall ? .4 : 1.15) * (1 - k) + (s ? s.aim : 0) * k, tz); camera.aspect = W / H; camera.setViewOffset(W, H, -side / 2, (tall ? H * .035 : shot ? 40 : H * .115) * (1 - k) + (s && tall ? H * .17 : 0), W, H); camera.updateProjectionMatrix();
  }
  const at = new T.Vector3(), ray = new T.Raycaster(), mouse = new T.Vector2();
  return { canvas, populate,
    get growing() { return risen < 1; },
    /* Fewer pixels when this computer is too slow. The text stays sharp, because it is not part of the picture. */
    ease() { if (sharp <= .7) return false; sharp = Math.max(.7, sharp - .25); saved("sharp", sharp); renderer.setPixelRatio(sharp); renderer.setSize(W, H, false); return true; }, places: () => places,
    size(w, ht) { const was = tall; W = w; H = ht; tall = w / ht < 1; renderer.setPixelRatio(sharp); renderer.setSize(w, ht, false); return was !== tall; },
    turn(dx, dy) { aim.yaw = Math.max(-1.1, Math.min(1.1, aim.yaw - dx * .005)); aim.tilt = Math.max(.32, Math.min(1.25, aim.tilt + dy * .004)); }, home() { aim = { yaw: 0, tilt: .72 }; },
    /* How far the call has travelled. Each building turns green when the ring reaches it. */
    ring(r) { reach = r; wall.visible = r > 2.3 && r < 17; wall.scale.set(r, 1.5, r); wall.position.y = .75; wall.material.opacity = Math.max(0, Math.min(1, (17 - r) / 6)); for (const p of places) if (p.g.called && Math.hypot(p.x, p.z) < r) p.edge.material.color.set(0x35b98c); grow(); },
    screen(p) { at.set(p.x, p.top + .45, p.z).project(camera); return { x: (at.x + 1) / 2 * W, y: (1 - at.y) / 2 * H, z: at.z }; },
    pick(x, y) { mouse.set(x / W * 2 - 1, 1 - y / H * 2); ray.setFromCamera(mouse, camera); return ray.intersectObjects(places.map(p => p.target))[0]?.object.userData.group || null; },
    film(s) { shot = s; pace = s ? 4 : 1.5; if (!s) { yaw = swing = 0; tilt = aim.tilt; } },
    mark(g) { for (const p of places) p.edge.scale.set(p.size + (p.g === g ? .3 : .09), p.g === g ? .1 : .07, p.size + (p.g === g ? .3 : .09)); },
    draw(clock, step, side, sway) {
      if (risen < 1) { risen = Math.min(1, risen + step / pace); grow(); }
      const ease = Math.min(1, step * 6); yaw += (aim.yaw + Math.sin((swing += sway ? step : 0) * .16) * .2 - yaw) * ease; tilt += (aim.tilt - tilt) * ease;
      for (const p of pulses) { const t = (p.at + clock * p.speed) % 1, r = p.from + (p.to - p.from) * t; p.s.position.set(p.ux * r, .1, p.uz * r); p.s.material.opacity = Math.min(1, t * 6, (1 - t) * 6); }
      waves.forEach((w, i) => { const t = (clock * .28 + i / 3) % 1; w.scale.setScalar(.6 + t * 3.4); w.material.opacity = (1 - t) * .5; }); beacon.scale.setScalar(1 + .55 * Math.max(0, Math.sin(clock * 3)));
      look(side); renderer.render(world, camera);
    }, finish() { risen = 1; grow(); } };
}

/* The scene in its own panel, with the customer groups listed beside it. It is only redrawn when something changes. */
function customerNetwork(getData, act) {
  const view = h("div", { class: "net-view" }), tag = h("div", { class: "net-tag", hidden: true }), list = h("ul", { class: "net-list" }), all = h("button", { class: "link", type: "button", onclick: () => { whole = !whole; fill(false); } }), note = h("p", { class: "net-note" });
  const reset = h("button", { class: "link", type: "button", hidden: true, onclick: () => { S.home(); reset.hidden = true; wake(); } }, "Reset view"), pause = h("button", { class: "link", type: "button", onclick: () => { alive = !alive; pause.textContent = alive ? "Pause" : "Play"; wake(60); } }, "Pause");
  const box = h("div", { class: "net" }, view, h("div", { class: "net-side" }, h("p", { class: "net-title" }, "Customers at risk in each group"), list, all, h("div", { class: "net-foot" }, note, h("div", { class: "row" }, !calmMotion && pause, reset))));
  let S = null, shown = false, seen = true, frame = 0, last = 0, until = 0, drag = null, over = null, picked = null, whole = false, calls = {}, W = 0, H = 0, alive = !calmMotion, clock = 0, slow = 0, moved = 0;
  // Never draw while the page is being scrolled, so scrolling stays smooth.
  addEventListener("scroll", () => { moved = performance.now(); }, { passive: true });
  const same = (a, b) => a && b && a.contract === b.contract && a.internet === b.internet;
  function label() {
    const g = over || picked || S.places()[0]?.g, p = S.places().find(q => q.g === g); S.mark(g); tag.hidden = !p; if (!p) return;
    const s = S.screen(p); tag.textContent = groupName(g); tag.style.transform = `translate(${Math.max(70, Math.min(W - 70, s.x))}px,${Math.max(26, s.y)}px) translate(-50%,-100%)`;
  }
  function tick(t) {
    frame = 0; if (!shown || !seen || !box.isConnected || !S || !W) { last = 0; return; }
    if (last && document.documentElement.classList.contains("intro-on")) { frame = requestAnimationFrame(tick); return; }  // The start page is still closing on top.
    const busy = S.growing || t < until || drag, gap = last ? t - last : 0;
    if (!busy && (gap && gap < 40 || t - moved < 160)) { frame = requestAnimationFrame(tick); return; }  // About 24 pictures a second is enough for the signals.
    if (alive && !busy && gap && t - moved > 400) { slow = Math.max(0, slow + (gap > 85 ? 1 : -1)); if (slow > 8) { slow = 0; if (!S.ease()) { alive = false; pause.textContent = "Play"; } } }  // Too slow here, so it rests.
    const step = Math.min(.05, gap / 1000); last = t; if (alive) clock += Math.min(.1, gap / 1000);
    S.draw(clock, step, 0, false); label();
    if (busy || alive) frame = requestAnimationFrame(tick); else last = 0;
  }
  function wake(ms = 900) { until = performance.now() + ms; if (!frame) frame = requestAnimationFrame(tick); }
  const light = g => { if (over === g) return; over = g; for (const li of list.children) li.firstChild.classList.toggle("lit", li.g === g); wake(60); };
  function fill(grow) {
    const N = getData().network; if (S) S.populate(N.groups.map(g => Object.assign(g, { called: calls[g.contract + g.internet] || 0 })), getData().cuts, grow && !calmMotion, N.per_block); over = null;
    const sorted = [...N.groups].sort((a, b) => b.at_risk - a.at_risk || b.customers - a.customers), some = Math.max(4, sorted.indexOf(picked) + 1), hide = sorted.length - some;
    all.hidden = hide < 1; all.textContent = whole ? "Show fewer groups" : `Show ${hide} more groups`;
    list.replaceChildren(...(whole ? sorted : sorted.slice(0, some)).map(g => { const li = h("li", {}, h("button", { type: "button", "aria-pressed": String(g === picked), onclick: () => act(g === picked ? null : g), onmouseenter: () => light(g), onmouseleave: () => light(null), onfocus: () => light(g), onblur: () => light(null) },
      h("span", {}, groupName(g)), h("b", { class: "num" }, n0(g.at_risk)), h("i", { class: "num" }, `of ${n0(g.customers)}`), h("u", { style: `width:${g.at_risk / g.customers * 100}%;background:${hueOf(g)}` }))); li.g = g; return li; }));
    note.textContent = `1 building is ${plural(N.per_block, "customer")}. Red and yellow ones may leave.`; wake();
  }
  async function start(fallback, quiet) {
    fill(false);
    try { scene3d = scene3d || await buildScene(); } catch { fallback(); return; }  // No 3D here, so the caller shows the simpler map.
    if (!box.isConnected) return;
    S = scene3d; S.home(); S.film(null); view.replaceChildren(S.canvas, tag); box.classList.add("ready");
    new ResizeObserver(() => { W = view.clientWidth; H = view.clientHeight; if (W && H) { if (S.size(W, H)) fill(false); wake(100); } }).observe(view);
    new IntersectionObserver(e => { seen = e[0].isIntersecting; if (seen) wake(100); }).observe(view);
    W = view.clientWidth || 1; H = view.clientHeight || 1; S.size(W, H);
    const spot = e => { const b = view.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, c = S.canvas;
    c.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, moved: false }; c.setPointerCapture(e.pointerId); };
    c.onpointermove = e => { if (!drag) { const g = S.pick(...spot(e)); c.style.cursor = g ? "pointer" : "grab"; light(g); return; } const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (drag.moved || Math.hypot(dx, dy) > 5) { drag.moved = true; reset.hidden = false; S.turn(dx, e.pointerType === "touch" ? 0 : dy); drag.x = e.clientX; drag.y = e.clientY; wake(); } };
    c.onpointerleave = () => light(null);
    c.onpointerup = e => { const was = drag; drag = null; const g = !was?.moved && S.pick(...spot(e)); if (g) act(g === picked ? null : g); }; c.onpointercancel = () => { drag = null; };
    fill(!quiet);
  }
  return { el: box, start, call(list) { calls = Object.fromEntries(list.map(([a, b, n]) => [a + b, n])); const N = getData().network; if (S) { S.populate(N.groups.map(g => Object.assign(g, { called: calls[g.contract + g.internet] || 0 })), getData().cuts, false, N.per_block); wake(120); } }, show(on) { shown = on; if (on) wake(); }, update(chosen) { picked = getData().network.groups.find(g => same(g, { contract: chosen.contract, internet: chosen.internet })) || null; fill(false); } };
}
