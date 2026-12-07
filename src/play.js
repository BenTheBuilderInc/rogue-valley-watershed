/* play.js: add-ons for the watershed pages, loaded as a side file next to them with <script src="play.js" defer>
   (v2.7, 12 4 26). A page opened without this file works as before; these features are simply not there.
   1. Leaf flythrough: a drone-style camera flies along the leaf's whole route over the 3D terrain (to the Pacific, or to
      the edge of this page's map), on a smoothed Catmull-Rom path behind and above the leaf. It banks with bends, rises
      over ridges so it never goes below the terrain or loses sight of the leaf, and slows and dips at landmarks (the
      streams it joins, USGS gauges, lakes, dams and diversions, towns, highways), with captions: place, flow now, river
      time so far, distance. Speed, pause, scrub bar with landmark ticks, exit back to the normal view. Phone friendly.
   2. Voice captions (browser speech synthesis), English or Spanish; captions switch language with them.
   3. Save video: records the map with captions burned in (MediaRecorder; MP4 where the browser can, otherwise WebM).
   4. Shareable link: #drop=lat,lon drops a leaf there; #drop=lat,lon&fly=1 also starts the flythrough.
   5-12 (v2.7 interactivity, 12 4 26), from an "Explore" button next to Settings, each off until used: leaf race (2 to 4
      leaves), what-if flows (storm, snowmelt, drought, Lost Creek and Applegate dam releases; HOOKS.flow), flood and
      drought days on the past-day replay, spill plume on the map (Jobson 1996), gauge 7-day charts with percentile and
      plain words, tilt to look (phones), classroom tours with questions; and a "your spot" card after an address search.
   13 (v2.7 buildings, 12 4 26): 3D buildings from side-file tiles (buildings/<key>/) near the camera, a building card on
      tap and "where does my roof's rain go" (leaf from the roof); engine hook HOOKS.tap.
   Uses window.__shed from engine.js: camera, controls, scene, renderer, leafSprite, leafPoints(), HOOKS.frame (called
   every frame after the map controls, before labels and render), HOOKS.drop, heightUV, lonlatToUV, uvToLonLat,
   insideBoundary, dropLeaf, flyTo, travel, ovSec, fmtT, UN, state. Tests: tests/js/test_play.mjs (window.__play). */
(function () {
  "use strict";
  const W = window.__shed; const THREE = window.THREE;
  if (!W || !THREE || !W.camera || !W.HOOKS || !W.HOOKS.frame || !W.leafPoints) return;   // older engine: nothing to add
  const D = W.D, S = W.S, NIN = W.NIN;
  const $ = (id) => document.getElementById(id);
  const span = Math.max(D.wkm, D.hkm), VEX = D.vex, MW = D.mesh.w, MH = D.mesh.h;
  const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
  const esc = W.esc;

  // ---------- language (captions, voice and the flythrough buttons) ----------
  const TX = {
    en: { fly: "Fly along the route", flyT: "Flythrough", link: "Copy flythrough link", pause: "Pause", play: "Play", replay: "Replay", exit: "Exit",
      voice: "Voice", other: "Español", rec: "Save video", recStop: "Stop and save", speed: "Speed", scrub: "Position along the route",
      start: "Your leaf starts here", reach: (n) => `Runs downhill to ${n}`, join: (n) => `Joins ${n}`, lake: (n) => `Into ${n}`, lakeSub: "Time in the lake is not counted; water leaves through the dam.",
      gauge: (n) => `USGS gauge: ${n}`, town: (n) => `Passing ${n}`, road: (n) => `Under ${n}`, dam: (n) => `Past ${n} (dam or diversion)`,
      endIn: (n) => `Reaches ${n}`, endOut: (n) => `Leaves this map toward ${n}`, more: (d, t, n) => `About ${d} and ${t} more to ${n}.`,
      flowNow: "Flow now", flowTyp: "Typical flow", flowDay: "Flow that day", measured: "measured", soFar: "river time so far", dist: "from your spot",
      next: (n, d) => `Next: ${n} in ${d}`, downhill: "Running downhill", stream: "stream", copied: "Link copied. It opens this page, drops the leaf and starts the flythrough.",
      copyThis: "Copy this link:", noLeaf: "Drop a leaf first.", outside: "The shared spot is outside this watershed.", shared: "Shared spot",
      est: "Estimates; times often within a factor of two.", recNote: "Recording the flythrough. It saves when the leaf arrives, or press Stop and save.", saved: (f) => `Saved ${f}.`, noRec: "This browser cannot record video." },
    es: { fly: "Volar sobre la ruta", flyT: "Vuelo", link: "Copiar enlace del vuelo", pause: "Pausa", play: "Seguir", replay: "Repetir", exit: "Salir",
      voice: "Voz", other: "English", rec: "Guardar video", recStop: "Parar y guardar", speed: "Velocidad", scrub: "Posición en la ruta",
      start: "Tu hoja empieza aquí", reach: (n) => `Baja por la ladera hasta ${n}`, join: (n) => `Se une a ${n}`, lake: (n) => `Entra en ${n}`, lakeSub: "No se cuenta el tiempo en el lago; el agua sale por la presa.",
      gauge: (n) => `Estación de aforo USGS: ${n}`, town: (n) => `Pasa por ${n}`, road: (n) => `Pasa bajo ${n}`, dam: (n) => `Pasa ${n} (presa o desviación)`,
      endIn: (n) => `Llega a ${n}`, endOut: (n) => `Sale de este mapa hacia ${n}`, more: (d, t, n) => `Faltan unos ${d} y ${t} hasta ${n}.`,
      flowNow: "Caudal ahora", flowTyp: "Caudal típico", flowDay: "Caudal ese día", measured: "medido", soFar: "tiempo en el río", dist: "desde tu punto",
      next: (n, d) => `Siguiente: ${n} en ${d}`, downhill: "Bajando por la ladera", stream: "arroyo", copied: "Enlace copiado. Abre esta página, suelta la hoja y empieza el vuelo.",
      copyThis: "Copia este enlace:", noLeaf: "Primero suelta una hoja.", outside: "El punto compartido está fuera de esta cuenca.", shared: "Punto compartido",
      est: "Estimaciones; los tiempos suelen acertar dentro de un factor de dos.", recNote: "Grabando el vuelo. Se guarda cuando llega la hoja, o pulsa Parar y guardar.", saved: (f) => `Guardado ${f}.`, noRec: "Este navegador no puede grabar video." },
  };
  let lang = "en";
  try { const s = localStorage.getItem("wsLang"); lang = s === "es" || s === "en" ? s : /^es/i.test(document.documentElement.lang || "") || /^es/i.test(navigator.language || "") ? "es" : "en"; } catch (e) { /* storage blocked */ }
  const T = () => TX[lang];
  const LANGF = [];       // redraws when the language changes (flythrough bar, Explore panel, tours, cards)
  function setLang(x) { lang = x === "es" ? "es" : "en"; try { localStorage.setItem("wsLang", lang); } catch (e) { /* storage blocked */ } for (const f of LANGF) try { f(); } catch (e) { /* one redraw failing must not stop the rest */ } }
  // the page shows "Lake" names etc. in English; "the Pacific at Gold Beach" reads fine in a Spanish sentence as "el Pacífico"
  const place = (s) => lang === "es" ? String(s).trim().replace(/^the Pacific at /, "el Pacífico en ").replace(/^the /, "el ") : String(s).trim();
  const es = (s) => lang === "es" ? s.replace(/\ba el /g, "al ").replace(/\bde el /g, "del ") : s;

  // ---------- geometry ----------
  const toXZ = (u, v) => [(u - 0.5) * D.wkm, (v - 0.5) * D.hkm];
  const groundY = (x, z) => W.heightUV(x / D.wkm + 0.5, z / D.hkm + 0.5) / 1000 * VEX;
  // highest of the four terrain mesh corners around a point: the drawn mesh never rises above it
  function groundTop(x, z) {
    const gx = clamp(x / D.wkm + 0.5, 0, 1) * (MW - 1), gz = clamp(z / D.hkm + 0.5, 0, 1) * (MH - 1);
    const x0 = Math.floor(gx), z0 = Math.floor(gz); let m = -Infinity;
    for (const [a, b] of [[x0, z0], [x0 + 1, z0], [x0, z0 + 1], [x0 + 1, z0 + 1]]) m = Math.max(m, W.heightUV(Math.min(a, MW - 1) / (MW - 1), Math.min(b, MH - 1) / (MH - 1)));
    return m / 1000 * VEX;
  }
  const D0 = clamp(span * 0.045, 1.2, 7);          // base camera distance from the leaf, km (Bear Creek 2.4, Rogue 7)

  // ---------- the route: leaf points resampled evenly by map distance, and the landmarks on it ----------
  function buildRoute() {
    const L = W.state.leaf; if (!L || !L.profile) return null;
    const pts = W.leafPoints(); const prof = L.profile; const nOv = pts.length - prof.length;
    if (pts.length < 2 || nOv < 0) return null;
    const raw = []; let g = 0;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k]; const [u, v] = W.lonlatToUV(p.lon, p.lat); const [x, z] = toXZ(u, v);
      if (k) g += Math.hypot(x - raw[k - 1].x, z - raw[k - 1].z);
      raw.push({ x, z, u, v, g, t: p.t, d: p.d, seg: k >= nOv ? prof[k - nOv].seg : -1, name: p.name, lake: k >= nOv && prof[k - nOv].lake });
    }
    const Lg = g; if (!(Lg > 1e-4)) return null;
    // even samples (about every 50 m, 200 to 4000 of them)
    const N = clamp(Math.ceil(Lg / 0.05), 200, 4000) + 1;
    const X = new Float64Array(N), Z = new Float64Array(N), Y = new Float64Array(N), TT = new Float64Array(N), DK = new Float64Array(N), SG = new Int32Array(N);
    let j = 0;
    for (let n = 0; n < N; n++) {
      const gn = Lg * n / (N - 1);
      while (j < raw.length - 2 && raw[j + 1].g < gn) j++;
      const a = raw[j], b = raw[j + 1]; const f = b.g > a.g ? clamp((gn - a.g) / (b.g - a.g), 0, 1) : 0;
      X[n] = a.x + (b.x - a.x) * f; Z[n] = a.z + (b.z - a.z) * f; Y[n] = groundY(X[n], Z[n]);
      TT[n] = a.t + (b.t - a.t) * f; DK[n] = a.d + (b.d - a.d) * f; SG[n] = f < 0.5 ? a.seg : b.seg;
      if (n && TT[n] < TT[n - 1]) TT[n] = TT[n - 1];
    }
    const R = { Lg, N, X, Z, Y, T: TT, DK, SG, marks: [], raw: null, end: null };
    // landmarks, by kind; p = priority when two fall close together
    const marks = []; const add = (gm, kind, name, p, extra) => marks.push(Object.assign({ g: clamp(gm, 0, Lg), kind, name, p }, extra || {}));
    add(0, "start", L.label || "", 9);
    if (nOv > 1 && L.ovKm > 0.05) add(raw[nOv].g, "reach", raw[nOv].name || "", 5);
    const onPath = new Set(L.path.filter((i) => i < NIN));
    let cur = nOv < raw.length ? raw[nOv].name : "";
    for (let k = nOv + 1; k < raw.length; k++) {
      const r = raw[k], q = raw[k - 1];
      if (r.name && r.name !== cur) { add(r.g, "join", r.name, 6); cur = r.name; }
      if (r.lake && !q.lake) add(r.g, "lake", D.names[S.lake[r.seg]] || "", 7);
    }
    const nearOnSeg = (seg, u, v) => { let best = null, bd = Infinity; for (const r of raw) if (r.seg === seg) { const dd = Math.hypot((r.u - u) * D.wkm, (r.v - v) * D.hkm); if (dd < bd) { bd = dd; best = r; } } return best ? { r: best, d: bd } : null; };
    for (const G of D.gauges) if (onPath.has(G.seg)) { const h = nearOnSeg(G.seg, G.u, G.v); if (h && h.d < Math.max(0.4, span * 0.004)) add(h.r.g, "gauge", G.name.replace(/, (OR|CA)$/, ""), 8, { id: G.id, seg: G.seg }); }
    for (const b of D.barriers || []) if (b[4] === "Dam" && b[5] && b[5] !== "Unknown" && onPath.has(b[2])) { const h = nearOnSeg(b[2], b[0], b[1]); if (h && h.d < 0.5) add(h.r.g, "dam", b[5], 4); }
    const nearRoute = (u, v) => { let bd = Infinity, bg = 0; for (const r of raw) { const dd = Math.hypot((r.u - u) * D.wkm, (r.v - v) * D.hkm); if (dd < bd) { bd = dd; bg = r.g; } } return [bd, bg]; };
    const townR = Math.max(1.2, span * 0.01);
    for (const l of D.labels || []) if (l.k === "t") { const [dd, gg] = nearRoute(l.u, l.v); if (dd < townR) add(gg, "town", l.t, 3); }
    // highway crossings: the route's line crossing a mapped highway, named from the nearest highway label
    const rl = (D.labels || []).filter((l) => l.k === "r");
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const r of raw) { x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x); z0 = Math.min(z0, r.z); z1 = Math.max(z1, r.z); }
    for (const rd of D.roads || []) {
      const P = rd.l; if (!P || P.length < 4) continue;
      for (let a = 0; a + 3 < P.length; a += 2) {
        const [ax, az] = toXZ(P[a], P[a + 1]), [bx, bz] = toXZ(P[a + 2], P[a + 3]);
        if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
        for (let k = 1; k < raw.length; k++) {
          const c = raw[k - 1], e = raw[k];
          if (Math.max(c.x, e.x) < Math.min(ax, bx) || Math.min(c.x, e.x) > Math.max(ax, bx) || Math.max(c.z, e.z) < Math.min(az, bz) || Math.min(c.z, e.z) > Math.max(az, bz)) continue;
          const d1 = (bx - ax) * (c.z - az) - (bz - az) * (c.x - ax), d2 = (bx - ax) * (e.z - az) - (bz - az) * (e.x - ax);
          const d3 = (e.x - c.x) * (az - c.z) - (e.z - c.z) * (ax - c.x), d4 = (e.x - c.x) * (bz - c.z) - (e.z - c.z) * (bx - c.x);
          if (d1 * d2 < 0 && d3 * d4 < 0) {
            const f = d1 / (d1 - d2); const ux = c.u + (e.u - c.u) * f, vz = c.v + (e.v - c.v) * f;
            let nm = "", bd = 3; for (const l of rl) { const dd = Math.hypot((l.u - ux) * D.wkm, (l.v - vz) * D.hkm); if (dd < bd) { bd = dd; nm = l.t; } }
            if (nm) add(c.g + (e.g - c.g) * f, "road", nm, 2);
          }
        }
      }
    }
    // the end: in this map (the outlet), or where the route leaves it, with what is left to the Pacific
    const lastMs = D.milestones[D.milestones.length - 1];
    const outSegs = L.path.filter((i) => i >= NIN);
    if (!outSegs.length) add(Lg, "endIn", lastMs ? lastMs.label : "", 10);
    else {
      const tr = W.travel(L.start, L.startF); const tEnd = tr.ms.length ? tr.ms[tr.ms.length - 1].t + W.ovSec(L) : NaN;
      R.end = { km: outSegs.reduce((s, i) => s + S.len[i], 0), t: tEnd - TT[N - 1], to: lastMs ? lastMs.label : "" };
      add(Lg, "endOut", D.milestones[0] ? D.milestones[0].label : "", 10);
    }
    // sort; of two landmarks closer than gap, or two of the same name, keep the higher priority
    marks.sort((a, b) => a.g - b.g);
    const gap0 = Math.max(0.25, Math.min(Lg * 0.012, D0 * 0.25)); const out = [];
    for (const m of marks) {
      const same = out.find((o) => o.kind === m.kind && o.name === m.name && m.g - o.g < Math.max(2, gap0 * 3));
      if (same) continue;
      const prev = out[out.length - 1];
      const gap = prev && prev.kind === "start" ? 0.25 : gap0;          // the drop point keeps its own caption
      if (prev && m.g - prev.g < gap) { const [w, l] = m.p > prev.p ? [m, prev] : [prev, m]; w.also = (w.also || []).concat(l, l.also || []); l.also = null; out[out.length - 1] = w; continue; }
      out.push(m);
    }
    R.marks = out;
    buildRail(R);
    return R;
  }
  const lerpAt = (R, A, g) => { const x = clamp(g / R.Lg, 0, 1) * (R.N - 1), k = Math.min(Math.floor(x), R.N - 2), f = x - k; return A[k] + (A[k + 1] - A[k]) * f; };
  // landmark weight 0..1 at g: 1 at a landmark, falling off over sigma km (the camera slows and dips there)
  const markW = (R, g) => { let w = 0; for (const m of R.marks) { const z = (g - m.g) / R.sig; if (z * z < 9) w = Math.max(w, Math.exp(-z * z)); } return w; };

  // ---------- the camera rail ----------
  function buildRail(R) {
    R.sig = clamp(D0 * 0.6, 0.25, Math.max(0.25, R.Lg * 0.05));
    const n = clamp(Math.ceil(R.Lg / (D0 * 0.5)), 4, 1500); const cs = R.Lg / n;
    const P = (g) => [lerpAt(R, R.X, g), lerpAt(R, R.Y, g), lerpAt(R, R.Z, g)];
    const cam = [], look = [];
    let hx = 0, hz = 1;
    for (let c = 0; c <= n; c++) {
      const g = c * cs, a = Math.min(D0 * 1.5, R.Lg / 2);
      const p0 = P(Math.max(g - a, 0)), p1 = P(Math.min(g + a, R.Lg)), p = P(g);
      const dx = p1[0] - p0[0], dz = p1[2] - p0[2], dl = Math.hypot(dx, dz);
      if (dl > 1e-6) { hx = dx / dl; hz = dz / dl; } else if (c === 0) { hx = 0; hz = 1; }
      // straight reaches: zoom out (chord / path length near 1); landmarks: closer and lower
      const w2 = Math.min(D0 * 2, R.Lg / 2), q0 = P(Math.max(g - w2, 0)), q1 = P(Math.min(g + w2, R.Lg));
      const arc = Math.min(g + w2, R.Lg) - Math.max(g - w2, 0), st = arc > 1e-6 ? Math.hypot(q1[0] - q0[0], q1[2] - q0[2]) / arc : 1;
      const lm = markW(R, g);
      const dist = D0 * (0.8 + 0.7 * clamp((st - 0.7) / 0.3, 0, 1)) * (1 - 0.3 * lm);
      cam.push([p[0] - hx * dist * 0.85, p[1] + dist * 0.55, p[2] - hz * dist * 0.85]);
      look.push([p[0] + hx * dist * 0.3, p[1], p[2] + hz * dist * 0.3]);
    }
    const smooth = (A, passes, keepMax) => {
      for (let s = 0; s < passes; s++) {
        const B = A.map((q) => q.slice());
        for (let k = 0; k < A.length; k++) for (let d = keepMax ? 1 : 0; d < (keepMax ? 2 : 3); d++) {
          let sum = 0, cnt = 0; for (let o = -2; o <= 2; o++) { const q = A[k + o]; if (q) { sum += q[d]; cnt++; } }
          B[k][d] = keepMax && d === 1 ? Math.max(A[k][d], sum / cnt) : sum / cnt;
        }
        for (let k = 0; k < A.length; k++) A[k] = B[k];
      }
    };
    smooth(cam, 3, false); smooth(look, 3, false);
    // rise over ridges: the camera stays above the ground, and the line from it to the leaf clears the terrain
    const clear = D0 * 0.08;
    for (let c = 0; c <= n; c++) {
      const q = cam[c], p = P(c * cs); let y = Math.max(q[1], groundTop(q[0], q[2]) + clear);
      for (const a of [0.15, 0.3, 0.45, 0.6, 0.75]) {
        const x = q[0] + (p[0] - q[0]) * a, z = q[2] + (p[2] - q[2]) * a;
        y = Math.max(y, (groundTop(x, z) + clear * (1 - a) - a * p[1]) / (1 - a));
      }
      q[1] = y; look[c][1] = Math.max(look[c][1], groundY(look[c][0], look[c][2]));
    }
    smooth(cam, 4, true);       // smooths the rises without lowering any point
    R.clear = clear; R.n = n;
    R.camC = new THREE.CatmullRomCurve3(cam.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, "centripetal");
    R.lookC = new THREE.CatmullRomCurve3(look.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, "centripetal");
    // flight pace (km of route per second on screen at 1x): 25 to 90 s for the whole route, slower at landmarks
    R.v0 = R.Lg / clamp(20 + R.Lg * 0.6, 25, 90);
  }
  // camera pose at g km along the route: position, look point, bank (radians)
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function camAt(R, g) {
    const t = clamp(g / R.Lg, 0, 1);
    const pos = R.camC.getPoint(t), look = R.lookC.getPoint(t);
    pos.y = Math.max(pos.y, groundTop(pos.x, pos.z) + R.clear * 0.5);    // never below the terrain
    const e = Math.min(D0 / R.Lg, 0.25);
    R.lookC.getPoint(clamp(t - e, 0, 1), _a); R.lookC.getPoint(clamp(t + e, 0, 1), _b);
    const h1x = look.x - _a.x, h1z = look.z - _a.z, h2x = _b.x - look.x, h2z = _b.z - look.z;
    const turn = Math.atan2(h1x * h2z - h1z * h2x, h1x * h2x + h1z * h2z);
    return { pos, look, bank: clamp(-turn * 0.6, -0.3, 0.3) || 0 };
  }
  const leafAt = (R, g) => new THREE.Vector3(lerpAt(R, R.X, g), lerpAt(R, R.Y, g) + span * 0.0045, lerpAt(R, R.Z, g));

  // ---------- links ----------
  function parseLink(hash) {
    const h = String(hash || "");
    const m = /(?:^|[#&?])drop=(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?=$|&)/.exec(h); if (!m) return null;
    const lat = +m[1], lon = +m[2];
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
    return { lat, lon, fly: /(?:^|[#&?])fly=(1|true|yes)(?=$|&)/.test(h) };
  }
  const makeLink = (href, lat, lon, fly) => `${String(href).split("#")[0]}#drop=${lat.toFixed(5)},${lon.toFixed(5)}${fly ? "&fly=1" : ""}`;
  function restore(hash) {
    const p = parseLink(hash); if (!p) return false;
    const uv = W.lonlatToUV(p.lon, p.lat);
    if (!(uv[0] >= 0 && uv[0] <= 1 && uv[1] >= 0 && uv[1] <= 1) || !W.insideBoundary(uv[0], uv[1])) { const s = $("leafstatus"); if (s) s.textContent = T().outside; return false; }
    W.flyTo(uv); W.dropLeaf(uv[0], uv[1], T().shared);
    if (p.fly && W.state.leaf) start();
    return true;
  }

  // ---------- user interface ----------
  const css = document.createElement("style");
  css.textContent = `
    #flyshield { position: absolute; inset: 0; z-index: 3; cursor: pointer; }
    #flycap { position: absolute; inset: .8rem .8rem auto .8rem; margin: 0 auto; max-inline-size: 36rem; z-index: 4; text-align: center; pointer-events: none; }
    #flycap > div { display: inline-block; background: rgba(8,12,17,.82); border: 1px solid var(--line); border-radius: .6rem; padding: .45rem .8rem; }
    #flycap b { display: block; font-size: 1.15rem; } #flycap span { display: block; font-size: .9rem; color: #d4dee6; }
    #flybar { position: absolute; inset: auto .6rem .6rem .6rem; margin-inline: auto; max-inline-size: 52rem; z-index: 5; }
    #flybar .row { margin-block-start: .3rem; } #flybar input[type=range] { flex: 1 1 12rem; min-inline-size: 8rem; inline-size: auto; }
    #flyhud { margin: 0; font-size: .9rem; color: var(--muted); font-variant-numeric: tabular-nums; }
    body.flying header.top, body.flying #panel { display: none !important; }
    @media (max-width: 40em) { #flycap b { font-size: 1rem; } #flybar { inset-inline: .3rem; padding: .45rem .5rem; } #flybar button, #flybar select { padding-inline: .5rem; } }`;
  document.head.appendChild(css);
  const stage = $("stage") || document.body;
  const shield = document.createElement("div"); shield.id = "flyshield"; shield.hidden = true;
  const cap = document.createElement("div"); cap.id = "flycap"; cap.hidden = true; cap.setAttribute("aria-live", "polite");
  const bar = document.createElement("section"); bar.id = "flybar"; bar.className = "box"; bar.hidden = true;
  stage.appendChild(shield); stage.appendChild(cap); stage.appendChild(bar);
  function drawBar() {
    const t = T();
    bar.setAttribute("aria-label", t.flyT);
    bar.innerHTML = `<p id="flyhud"></p><div class="row">
      <button type="button" id="flyplay">${esc(t.pause)}</button>
      <label class="vh" for="flyscrub">${esc(t.scrub)}</label><input type="range" id="flyscrub" min="0" max="1000" step="1" value="0" list="flyticks"><datalist id="flyticks"></datalist>
      <label class="vh" for="flyspeed">${esc(t.speed)}</label><select id="flyspeed"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option></select>
    </div><div class="row">
      <button type="button" id="flyvoice" aria-pressed="${voice}">${esc(t.voice)}</button>
      <button type="button" id="flylang" lang="${lang === "en" ? "es" : "en"}">${esc(t.other)}</button>
      <button type="button" id="flyrec"${window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? "" : " hidden"}>${esc(t.rec)}</button>
      <button type="button" id="flylink">${esc(t.link)}</button>
      <button type="button" id="flyexit">${esc(t.exit)}</button>
    </div><p id="flymsg" class="small" role="status"></p>`;
    $("flyplay").addEventListener("click", togglePlay);
    $("flyscrub").addEventListener("input", (e) => { if (!F) return; F.g = +e.target.value / 1000 * F.R.Lg; F.blend = 1; F.shown = null; F.playing = false; setPlayLabel(); });
    $("flyspeed").addEventListener("change", (e) => { if (F) F.speed = +e.target.value; });
    $("flyspeed").value = String(F ? F.speed : 1);
    $("flyvoice").addEventListener("click", () => { voice = !voice; $("flyvoice").setAttribute("aria-pressed", voice); if (!voice && window.speechSynthesis) speechSynthesis.cancel(); if (voice && F) { F.shown = null; } });
    $("flylang").addEventListener("click", () => { setLang(lang === "en" ? "es" : "en"); $("flylang").focus(); });
    $("flyrec").addEventListener("click", () => (rec ? stopRec() : startRec()));
    $("flylink").addEventListener("click", copyLink);
    $("flyexit").addEventListener("click", stop);
    if (rec) $("flyrec").textContent = T().recStop;
  }
  let voice = false;
  // entry buttons, in the share row under the stream card (it appears when a leaf is dropped)
  const go = document.createElement("button"); go.type = "button"; go.id = "flygo";
  const golink = document.createElement("button"); golink.type = "button"; golink.id = "flygolink";
  const drawGo = () => { go.textContent = T().fly; golink.textContent = T().link; };
  drawGo();
  LANGF.push(() => { if (F) { drawBar(); ticks(); setPlayLabel(); F.shown = null; } drawGo(); });
  const row = $("sharerow"); if (row) { row.insertBefore(golink, row.firstChild); row.insertBefore(go, row.firstChild); }
  go.addEventListener("click", () => start());
  golink.addEventListener("click", copyLink);
  async function copyLink() {
    const L = W.state.leaf; const msg = F ? $("flymsg") : $("sharemsg");
    if (!L || L.lat === undefined) { if (msg) msg.textContent = T().noLeaf; return; }
    const url = makeLink(location.href, L.lat, L.lon, true); let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (e) { /* no clipboard */ }
    if (msg) msg.textContent = ok ? T().copied : `${T().copyThis} ${url}`;
  }

  // ---------- flight ----------
  let F = null;            // the flight now: {R, g, playing, speed, blend, from, shown, ...}
  function start() {
    const L = W.state.leaf; if (!L) { const s = $("sharemsg"); if (s) s.textContent = T().noLeaf; return false; }
    const R = buildRoute(); if (!R) return false;
    if (F) stop(true);
    const C = W.camera;
    F = { R, g: 0, playing: true, speed: 1, blend: 0, shown: null, hudT: 0, bank: 0, endT: 0,
      save: { pos: C.position.clone(), target: W.controls.target.clone(), en: W.controls.enabled, leafVis: W.leafSprite.visible },
      from: { pos: C.position.clone(), look: W.controls.target.clone() } };
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) F.speed = 0.5;
    W.controls.enabled = false;
    document.body.classList.add("flying");
    shield.hidden = false; cap.hidden = false; bar.hidden = false;
    drawBar(); ticks(); setPlayLabel();
    const b = $("flyplay"); if (b && b.focus) b.focus();
    return true;
  }
  function stop(quiet) {
    if (!F) return;
    if (rec) stopRec();
    const s = F.save, C = W.camera;
    C.position.copy(s.pos); W.controls.target.copy(s.target); C.up.set(0, 1, 0); W.controls.enabled = s.en; W.controls.update();
    W.leafSprite.visible = W.state.leaf ? !W.state.leaf.done : false;
    if (window.speechSynthesis) speechSynthesis.cancel();
    F = null; document.body.classList.remove("flying");
    shield.hidden = true; cap.hidden = true; bar.hidden = true;
    if (!quiet && go.focus) go.focus();
  }
  function ticks() {
    const dl = $("flyticks"); if (!dl || !F) return;
    dl.innerHTML = F.R.marks.map((m) => `<option value="${Math.round(1000 * m.g / F.R.Lg)}" label="${esc(title(m))}"></option>`).join("");
  }
  const setPlayLabel = () => { const b = $("flyplay"); if (!b || !F) return; b.textContent = F.playing ? T().pause : F.g >= F.R.Lg - 1e-9 ? T().replay : T().play; };
  function togglePlay() { if (!F) return; if (!F.playing && F.g >= F.R.Lg - 1e-9) { F.g = 0; F.shown = null; } F.playing = !F.playing; setPlayLabel(); }
  shield.addEventListener("click", togglePlay);
  document.addEventListener("keydown", (e) => {
    if (!F) return;
    if (e.key === "Escape") { e.preventDefault(); stop(); }
    else if (e.key === " " && !/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || "")) { e.preventDefault(); togglePlay(); }
  });
  W.HOOKS.drop.push(() => { if (F && !restoring) stop(true); });       // a new leaf ends the flight
  let restoring = false;

  // caption text for a landmark
  const title = (m) => es(title0(m));
  function title0(m) {
    const t = T(), n = place(m.name);
    switch (m.kind) {
      case "start": return t.start;
      case "reach": return t.reach(n || t.stream);
      case "join": return t.join(n);
      case "lake": return t.lake(n);
      case "gauge": return t.gauge(n);
      case "town": return t.town(n);
      case "road": return t.road(n);
      case "dam": return t.dam(n);
      case "endIn": return t.endIn(n);
      default: return t.endOut(n);
    }
  }
  function flowAt(R, g, m) {
    const t = T(); const st = W.state;
    if (m && m.kind === "gauge" && st.live[m.id] > 0) return `${st.past ? t.flowDay : t.flowNow} ${W.UN.q(st.live[m.id])} (${t.measured})`;
    const seg = R.SG[Math.round(clamp(g / R.Lg, 0, 1) * (R.N - 1))]; if (seg < 0) return t.downhill;
    const q = st.Q[seg]; const lbl = st.past ? t.flowDay : st.mode === "live" && st.liveOk ? t.flowNow : t.flowTyp;
    return q > 0 ? `${lbl} ${W.UN.q(q)}` : "";
  }
  function sub(R, g, m) {
    const t = T(); const parts = [flowAt(R, g, m), `${W.fmtT(lerpAt(R, R.T, g))} ${t.soFar}`, `${W.UN.km(lerpAt(R, R.DK, g))} ${t.dist}`].filter(Boolean);
    let s = parts.join(" · ");
    if (m && m.kind === "lake") s = `${t.lakeSub} ${s}`;
    if (m && m.also && m.also.length) s = `${m.also.map(title).join(". ")}. ${s}`;
    if (m && m.kind === "endOut" && R.end) s += `. ${t.more(W.UN.km(R.end.km), W.fmtT(Math.max(R.end.t, 0)), place(R.end.to))}`;
    return es(s);
  }
  function speak(text) {
    if (!voice || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    try {
      speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text.replace(/·/g, ",").replace(/\bcfs\b/g, lang === "es" ? "pies cúbicos por segundo" : "cubic feet per second"));
      u.lang = lang === "es" ? "es-US" : "en-US"; const vs = speechSynthesis.getVoices(); const v = vs.find((x) => x.lang && x.lang.toLowerCase().startsWith(lang)); if (v) u.voice = v;
      u.rate = 1.02; speechSynthesis.speak(u);
    } catch (e) { /* no speech */ }
  }
  // the landmark captioned at g: the last one passed, for a while after it; else null
  function activeMark(R, g) {
    let a = null; for (const m of R.marks) { if (m.g <= g + R.sig * 0.2) a = m; else break; }
    return a && (g - a.g < R.sig * 2.5 || a.kind === "endIn" || a.kind === "endOut" || g >= R.Lg - 1e-9) ? a : null;
  }

  // every frame (engine.js HOOKS.frame, after the map controls, before labels and render)
  const _p = new THREE.Vector3(), _l = new THREE.Vector3();
  W.HOOKS.frame.push((dt) => {
    if (!F) return;
    const R = F.R;
    if (F.playing) {
      const pace = R.v0 * (1 - 0.7 * markW(R, F.g)) * F.speed;
      F.g = Math.min(F.g + pace * dt, R.Lg);
      if (F.g >= R.Lg) { F.endT += dt; if (F.endT > 2.5) { F.playing = false; F.endT = 0; setPlayLabel(); if (rec) stopRec(); } }
    }
    const c = camAt(R, F.g);
    F.blend = Math.min(F.blend + dt / 1.6, 1); const k = F.blend * F.blend * (3 - 2 * F.blend);     // ease in from the map view
    _p.copy(F.from.pos).lerp(c.pos, k); _l.copy(F.from.look).lerp(c.look, k);
    _p.y = Math.max(_p.y, groundTop(_p.x, _p.z) + R.clear * 0.5);
    F.bank += ((reduceMotion ? 0 : c.bank) - F.bank) * Math.min(1, dt * 2.5);
    const C = W.camera; C.position.copy(_p); C.up.set(0, 1, 0); C.lookAt(_l); C.rotateZ(F.bank * k); C.updateMatrixWorld();
    W.controls.target.copy(_l);
    const lf = leafAt(R, F.g); W.leafSprite.position.copy(lf); W.leafSprite.visible = true;
    // captions and the progress line (text only when it changes)
    const m = activeMark(R, F.g);
    if (m !== F.shown) {
      F.shown = m;
      if (m) { cap.innerHTML = `<div><b>${esc(title(m))}</b><span>${esc(sub(R, m.g, m))}</span></div>`; speak(`${title(m)}. ${sub(R, m.g, m)}`); }
      else cap.innerHTML = "";
    }
    F.hudT -= dt;
    if (F.hudT <= 0) {
      F.hudT = 0.2;
      const nx = R.marks.find((q) => q.g > F.g + 1e-6);
      const hud = $("flyhud"); if (hud) hud.textContent = `${sub(R, F.g, null)}${nx ? " · " + T().next(title(nx), W.UN.km(Math.max(lerpAt(R, R.DK, nx.g) - lerpAt(R, R.DK, F.g), 0))) : ""}`;
      const sc = $("flyscrub"); if (sc && document.activeElement !== sc) sc.value = String(Math.round(1000 * F.g / R.Lg));
    }
    if (rec) recFrame(m);
  });
  const reduceMotion = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

  // ---------- save video ----------
  let rec = null, rc = null, rx = null, chunks = [];
  const TYPES = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  function startRec() {
    const MR = window.MediaRecorder; const gl = W.renderer.domElement; const msg = $("flymsg");
    if (!MR || !gl || !document.createElement("canvas").captureStream) { if (msg) msg.textContent = T().noRec; return; }
    const k = Math.min(1, 1280 / Math.max(gl.width, 1));
    rc = document.createElement("canvas"); rc.width = Math.max(2, Math.round(gl.width * k / 2) * 2); rc.height = Math.max(2, Math.round(gl.height * k / 2) * 2); rx = rc.getContext("2d");
    const type = TYPES.find((t) => MR.isTypeSupported && MR.isTypeSupported(t)) || "";
    try { rec = new MR(rc.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 6e6 } : undefined); } catch (e) { rec = null; if (msg) msg.textContent = T().noRec; return; }
    chunks = []; const r = rec;
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      const blob = new Blob(chunks, { type: r.mimeType || type || "video/webm" }); chunks = [];
      const ext = /mp4/.test(blob.type) ? "mp4" : "webm"; const d = new Date();
      const name = `Watershed ${D.name} leaf flythrough ${d.getMonth() + 1} ${d.getDate()} ${String(d.getFullYear()).slice(2)}.${ext}`;
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      const ms = $("flymsg"); if (ms) ms.textContent = T().saved(name);
    };
    r.start(1000);
    F.g = 0; F.shown = null; F.playing = true; F.endT = 0; setPlayLabel();
    const b = $("flyrec"); if (b) b.textContent = T().recStop; if (msg) msg.textContent = T().recNote;
  }
  function stopRec() {
    const r = rec; rec = null; if (r && r.state !== "inactive") try { r.stop(); } catch (e) { /* already stopped */ }
    const b = $("flyrec"); if (b) b.textContent = T().rec;
  }
  function recFrame(m) {
    // draw this frame now (the engine renders again after; the WebGL buffer is only readable right after a render)
    W.renderer.render(W.scene, W.camera);
    const w = rc.width, h = rc.height; rx.drawImage(W.renderer.domElement, 0, 0, w, h);
    const fs = Math.max(14, Math.round(h / 28));
    rx.font = `600 ${fs}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; rx.textAlign = "center"; rx.textBaseline = "top";
    if (m) {
      const a = title(m), b = sub(F.R, m.g, m);
      rx.font = `600 ${fs}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; const wa = rx.measureText(a).width;
      rx.font = `${Math.round(fs * 0.75)}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; const wb = rx.measureText(b).width;
      const bw = Math.min(Math.max(wa, wb) + fs * 1.4, w - 20), bh = fs * 2.6;
      rx.fillStyle = "rgba(8,12,17,.8)"; rx.fillRect((w - bw) / 2, fs * 0.6, bw, bh);
      rx.fillStyle = "#e8eef3"; rx.font = `600 ${fs}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; rx.fillText(a, w / 2, fs * 0.9, w - 30);
      rx.fillStyle = "#d4dee6"; rx.font = `${Math.round(fs * 0.75)}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; rx.fillText(b, w / 2, fs * 2.1, w - 30);
    }
    rx.textAlign = "left"; rx.textBaseline = "bottom"; rx.font = `${Math.round(fs * 0.6)}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`;
    rx.fillStyle = "rgba(0,0,0,.55)"; rx.fillRect(0, h - fs * 1.1, w, fs * 1.1);
    rx.fillStyle = "#e8eef3"; rx.fillText(`${D.name} watershed · ${W.fmtT(lerpAt(F.R, F.R.T, F.g))} ${T().soFar} · ${T().est} · Ben The Builder Inc`, fs * 0.5, h - fs * 0.25, w - fs);
  }

  // ---------- open from a link: #drop=lat,lon (and &fly=1) once the page has its flows ----------
  function boot(tries) {
    if (!parseLink(location.hash)) return;
    if (!(W.state.V && W.state.V.some((v) => v > 0)) && tries > 0) { setTimeout(() => boot(tries - 1), 250); return; }
    restoring = true; try { restore(location.hash); } finally { restoring = false; }
  }
  boot(80);
  window.addEventListener("hashchange", () => { if (parseLink(location.hash)) boot(80); });


  // =====================================================================================================================
  // v2.7 interactivity (12 4 26). An "Explore" button next to Settings opens a panel with: leaf race (C2), what-if flows
  // (C3), flood and drought days (C4), spill plume (C5), gauge 7-day charts (C7), tilt to look (C9, phones) and classroom
  // tours (C11); the "my address" card (C8) appears after an address search. English and Spanish throughout (wsLang).
  // Each is off until used: the map, its flows and taps are unchanged until then (one exception, C7: on the pages that
  // label their gauges on the map, a tap on a gauge label opens its chart instead of dropping a leaf there).
  // Engine hooks: HOOKS.flow (what if: runs after the flows add up, before speeds), HOOKS.drop, HOOKS.frame; extras.js
  // W.spillCalc (the plume's times are checked against it in tests/js/test_play.mjs).
  // =====================================================================================================================
  const TX2 = {
    en: {
      explore: "Explore", exploreT: "Explore the watershed", close: "Close", langB: "Español", offNote: "Each of these is off until you use it.",
      race: "Leaf race", raceIntro: (n) => `Drop 2 to 4 leaves in different places. Which one leaves the map at ${n} first?`,
      raceAdd: "Pick spots", raceAdding: (k) => `Tap the map or search an address for leaf ${k} (up to 4).`, raceGo: "Start the race", raceAgain: "Race again", raceClear: "Clear",
      raceNeed: "Pick at least 2 spots first.", leafN: (k) => `Leaf ${k}`, cols: ["red", "yellow", "blue", "white"], raceT: (t) => `River time ${t}`,
      arrived: (t) => `out after ${t}`, toGo: (d) => `${d} to go`, raceWin: (n, t) => `${n} wins: out of the map after ${t} of river time.`,
      raceNote: "Order on the way is by distance left to the map's outlet; the winner is the first to get there. Times are estimates at today's flows.",
      toSea: (t) => `${t} to the sea`,
      wi: "What if...", wiIntro: "Change the weather or a dam and watch flows and travel times change. These are not real flows.",
      storm: "Storm size (rain on every stream)", melt: "Snowmelt (streams above about 1,000 m get more)", dry: "Drought (every stream)",
      rel: (n) => `${n}: dam release`, relSet: "Set the release", relNow: (q) => `model flow now ${q}`, reset: "Reset", wiBan: "WHAT IF", wiNot: "not real flows",
      x: (v) => `×${v}`, wiHow: "How: the inflow each stream adds is multiplied (snowmelt more on high ground); a set dam release replaces the dam's outflow and holds back what flows into the lake. Speeds follow the new flows the same way as live flows.",
      days: "Floods and droughts", daysIntro: "One click shows that day: USGS daily mean flows at this page's gauges, read from USGS (needs internet).",
      dayVals: (gp, bc) => `Rogue at Grants Pass ${gp}, Bear Creek at Medford ${bc} (USGS daily means).`, backLive: "Back to live flow",
      plume: "Spill plume", plumeIntro: "For a spill of something that dissolves, at the stream under your leaf: the front, the peak and the tail moving downstream, coloured by strength. USGS method (Jobson, 1996). Not for oil.",
      kg: "Amount spilled, kg", plumeGo: "Show the plume", plumeStop: "Stop", pause: "Pause", play: "Play", plumeNeed: "Drop a leaf first: the plume starts at the stream under it.",
      plumeLake: (n) => `The plume stops at ${n}: the method is for flowing rivers, and a lake slows and dilutes a spill a great deal.`, plumeEdge: "The plume leaves this map.",
      plumeHud: (t) => `Since the spill: ${t}`, front: "front", peak: "peak", tail: "tail", frontAt: (d) => `front ${d} downstream`, peakC: (c) => `peak about ${c}`,
      plumeWarn: "Planning estimate from this page's flows; full mixing, nothing lost (a worst case). In a real spill call 911 and the Oregon Emergency Response System, 1-800-452-0311.",
      weak: "weaker", strong: "stronger",
      gauges: "Gauge charts", gaugesIntro: "The last 7 days at a USGS gauge against what is normal for those dates.", chart7: "7-day chart",
      gLoading: "Loading the last 7 days from USGS...", gFail: "USGS readings could not be loaded right now.", gBusy: "USGS is limiting requests from this connection just now. Try again in a minute.", gNow: "Now", gNormal: "Normal for today (median)",
      gPct: (p, n) => `${p}th percentile of the daily means for this date (${n} years).`, gBand: "Shading: middle half of past years for each date (25th to 75th percentile); dashed: median.",
      gSrc: "USGS Water Data API: readings (provisional) and approved daily means.", gPast: "The chart shows the last 7 days, not the replayed day.",
      cls: ["lowest on record for this date", "much below normal", "below normal", "normal", "above normal", "much above normal", "highest on record for this date"],
      why: ["Dry weather, and in summer water taken for farms and towns, keep it low.", "Dry weather, and in summer water taken for farms and towns, keep it low.", "A drier spell than usual for this time of year.",
        "About what this stream usually carries now.", "Recent rain or snowmelt.", "Rain or snowmelt is running off: a storm, or warm rain on snow.", "Rain or snowmelt is running off: a storm, or warm rain on snow."],
      dam: "Flow here is mostly a dam's release.",
      tilt: "Tilt to look", tiltIntro: "Turn your phone to look around the map. Off until you turn it on.", tiltOn: "Turn tilt on", tiltOff: "Turn tilt off",
      tiltNo: "No tilt sensor found on this device.", tiltDenied: "Motion access was not allowed.", tiltGo: "Tilt on: turn the phone to look around. Hold it the way it was to come back.",
      tours: "Classroom tours", toursIntro: "Guided tours that move the map, drop leaves and ask questions.", tourOf: (a, b) => `Step ${a} of ${b}`,
      next: "Next", back: "Back", finish: "Finish", exitT: "Exit tour", right: "Right.", wrong: "Not quite.", flyBtn: "Fly along with the leaf",
      addrT: "Your spot", shed: "Watershed", runsTo: "Rain here runs to", downhill: (d) => `after ${d} downhill`, toSeaL: "To the sea", nearG: "Nearest stream gauge",
      fema: "FEMA flood map for this spot", addrNote: "Estimates at today's flows; times are often within a factor of two.", unnamed: "an unnamed stream", likely: (a, b) => `likely ${a} to ${b}`,
      away: (d) => `${d} away`,
    },
    es: {
      explore: "Explorar", exploreT: "Explora la cuenca", close: "Cerrar", langB: "English", offNote: "Nada de esto se activa hasta que lo uses.",
      race: "Carrera de hojas", raceIntro: (n) => `Suelta de 2 a 4 hojas en lugares distintos. ¿Cuál sale primero del mapa en ${n}?`,
      raceAdd: "Elegir puntos", raceAdding: (k) => `Toca el mapa o busca una dirección para la hoja ${k} (hasta 4).`, raceGo: "Empezar la carrera", raceAgain: "Otra carrera", raceClear: "Borrar",
      raceNeed: "Primero elige al menos 2 puntos.", leafN: (k) => `Hoja ${k}`, cols: ["roja", "amarilla", "azul", "blanca"], raceT: (t) => `Tiempo en el río ${t}`,
      arrived: (t) => `sale a las ${t}`, toGo: (d) => `faltan ${d}`, raceWin: (n, t) => `Gana la ${n}: sale del mapa tras ${t} en el río.`,
      raceNote: "En el camino, el orden es por la distancia que falta hasta la salida del mapa; gana la primera en llegar. Los tiempos son estimaciones con el caudal de hoy.",
      toSea: (t) => `${t} hasta el mar`,
      wi: "¿Y si...?", wiIntro: "Cambia el tiempo o una presa y mira cómo cambian los caudales y los tiempos de viaje. No son caudales reales.",
      storm: "Tamaño de la tormenta (lluvia en todos los arroyos)", melt: "Deshielo (más en arroyos por encima de unos 1,000 m)", dry: "Sequía (todos los arroyos)",
      rel: (n) => `${n}: descarga de la presa`, relSet: "Fijar la descarga", relNow: (q) => `caudal del modelo ahora ${q}`, reset: "Restablecer", wiBan: "¿Y SI...?", wiNot: "no son caudales reales",
      x: (v) => `×${v}`, wiHow: "Cómo: se multiplica el agua que aporta cada arroyo (el deshielo, más en lo alto); una descarga fijada reemplaza la salida de la presa y retiene lo que entra al lago. Las velocidades siguen a los nuevos caudales igual que con los caudales en vivo.",
      days: "Crecidas y sequías", daysIntro: "Con un clic se ve ese día: caudales medios diarios del USGS en las estaciones de esta página, leídos del USGS (necesita internet).",
      dayVals: (gp, bc) => `Rogue en Grants Pass ${gp}, Bear Creek en Medford ${bc} (medias diarias del USGS).`, backLive: "Volver al caudal en vivo",
      plume: "Pluma de un derrame", plumeIntro: "Para un derrame de algo que se disuelve, en el arroyo bajo tu hoja: el frente, el pico y la cola río abajo, con color según la concentración. Método del USGS (Jobson, 1996). No sirve para petróleo.",
      kg: "Cantidad derramada, kg", plumeGo: "Mostrar la pluma", plumeStop: "Parar", pause: "Pausa", play: "Seguir", plumeNeed: "Primero suelta una hoja: la pluma empieza en el arroyo bajo ella.",
      plumeLake: (n) => `La pluma se detiene en ${n}: el método es para ríos que corren, y un lago frena y diluye mucho un derrame.`, plumeEdge: "La pluma sale de este mapa.",
      plumeHud: (t) => `Desde el derrame: ${t}`, front: "frente", peak: "pico", tail: "cola", frontAt: (d) => `frente a ${d} río abajo`, peakC: (c) => `pico de unos ${c}`,
      plumeWarn: "Estimación para planificar con los caudales de esta página; mezcla completa, sin pérdidas (el peor caso). En un derrame real llama al 911 y al Oregon Emergency Response System, 1-800-452-0311.",
      weak: "más débil", strong: "más fuerte",
      gauges: "Gráficas de estaciones", gaugesIntro: "Los últimos 7 días en una estación de aforo del USGS frente a lo normal para esas fechas.", chart7: "Gráfica de 7 días",
      gLoading: "Cargando los últimos 7 días del USGS...", gFail: "No se pudieron cargar las lecturas del USGS ahora.", gBusy: "El USGS está limitando las consultas desde esta conexión. Intenta de nuevo en un minuto.", gNow: "Ahora", gNormal: "Normal para hoy (mediana)",
      gPct: (p, n) => `Percentil ${p} de las medias diarias para esta fecha (${n} años).`, gBand: "Sombra: la mitad central de los años pasados para cada fecha (percentiles 25 a 75); línea discontinua: mediana.",
      gSrc: "USGS Water Data API: lecturas (provisionales) y medias diarias aprobadas.", gPast: "La gráfica muestra los últimos 7 días, no el día reproducido.",
      cls: ["el más bajo registrado para esta fecha", "muy por debajo de lo normal", "por debajo de lo normal", "normal", "por encima de lo normal", "muy por encima de lo normal", "el más alto registrado para esta fecha"],
      why: ["El tiempo seco y, en verano, el agua que se toma para granjas y pueblos lo mantienen bajo.", "El tiempo seco y, en verano, el agua que se toma para granjas y pueblos lo mantienen bajo.", "Una racha más seca de lo normal para esta época.",
        "Más o menos lo que este arroyo suele llevar ahora.", "Lluvia o deshielo recientes.", "Está escurriendo lluvia o deshielo: una tormenta, o lluvia tibia sobre nieve.", "Está escurriendo lluvia o deshielo: una tormenta, o lluvia tibia sobre nieve."],
      dam: "Aquí el caudal es sobre todo la descarga de una presa.",
      tilt: "Inclinar para mirar", tiltIntro: "Gira el teléfono para mirar alrededor del mapa. Apagado hasta que lo enciendas.", tiltOn: "Encender inclinación", tiltOff: "Apagar inclinación",
      tiltNo: "Este aparato no tiene sensor de inclinación.", tiltDenied: "No se permitió el acceso al movimiento.", tiltGo: "Inclinación encendida: gira el teléfono para mirar. Vuelve a la posición inicial para regresar.",
      tours: "Recorridos para clase", toursIntro: "Recorridos guiados que mueven el mapa, sueltan hojas y hacen preguntas.", tourOf: (a, b) => `Paso ${a} de ${b}`,
      next: "Siguiente", back: "Atrás", finish: "Terminar", exitT: "Salir del recorrido", right: "¡Correcto!", wrong: "No exactamente.", flyBtn: "Volar con la hoja",
      addrT: "Tu punto", shed: "Cuenca", runsTo: "La lluvia de aquí llega a", downhill: (d) => `tras ${d} ladera abajo`, toSeaL: "Hasta el mar", nearG: "Estación de aforo más cercana",
      fema: "Mapa de inundación de FEMA para este punto", addrNote: "Estimaciones con el caudal de hoy; los tiempos suelen acertar dentro de un factor de dos.", unnamed: "un arroyo sin nombre", likely: (a, b) => `probablemente de ${a} a ${b}`,
      away: (d) => `a ${d}`,
    },
  };
  const X = () => TX2[lang];
  const fmtN = (x, dp) => (+x).toLocaleString("en-US", { maximumFractionDigits: dp || 0 });
  const toWorld = (x, z, lift) => new THREE.Vector3(x, groundY(x, z) + (lift || 0), z);
  const outletName = () => place(D.milestones[0] ? D.milestones[0].label : D.name);
  const mkEl = (tag, id, cls) => { const e = document.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; return e; };

  // ---------- the Explore panel ----------
  const css2 = document.createElement("style");
  css2.textContent = `
    #xpanel { position: absolute; inset: .6rem .6rem auto auto; inline-size: min(23rem, calc(100% - 1.2rem)); max-block-size: calc(100% - 1.2rem); overflow: auto; z-index: 4; }
    #xpanel details { border-block-start: 1px solid var(--line); padding-block: .2rem; } #xpanel summary { font-weight: 600; }
    #xpanel label { display: block; margin-block-start: .5rem; } #xpanel input[type=range] { inline-size: 100%; }
    #xpanel .sw { display: inline-block; inline-size: .9rem; block-size: .9rem; border-radius: 50%; border: 2px solid #111; vertical-align: -.1rem; margin-inline-end: .3rem; }
    #xpanel ol, #racehud ol { margin: .3rem 0; padding-inline-start: 1.3rem; } #xpanel a { color: #bfe3ff; }
    #wiban { position: absolute; inset: .6rem auto auto 50%; translate: -50% 0; z-index: 4; background: #6b2c00; color: #fff; border: 2px solid #ffb347; border-radius: .5rem; padding: .25rem .6rem; font-size: .9rem; max-inline-size: calc(100% - 2rem); text-align: center; }
    #wiban button { min-block-size: 2rem; padding: .1rem .5rem; margin-inline-start: .4rem; }
    #racehud, #plumehud { position: absolute; inset: auto .6rem 6.5rem auto; inline-size: min(20rem, calc(100% - 1.2rem)); z-index: 4; font-size: .9rem; }
    #plumehud { inset-block-end: .6rem; } #plumehud .bar { block-size: .6rem; border-radius: .3rem; background: linear-gradient(90deg, #ffe680, #ff8a3d, #d7263d, #7a1fa2); }
    #gchart { position: absolute; inset: auto .6rem .6rem auto; inline-size: min(26rem, calc(100% - 1.2rem)); max-block-size: calc(100% - 1.2rem); overflow: auto; z-index: 5; }
    #gchart canvas { inline-size: 100%; block-size: 170px; display: block; margin-block: .3rem; } #gchart a { color: #bfe3ff; }
    #tourbox { position: absolute; inset: auto auto .6rem 50%; translate: -50% 0; inline-size: min(30rem, calc(100% - 1.2rem)); max-block-size: 60%; overflow: auto; z-index: 5; }
    #tourbox h2 { font-size: 1.05rem; margin: .2rem 0; } #tourbox .opts button { display: block; inline-size: 100%; text-align: start; margin-block-start: .3rem; }
    #addrcard h2 { font-size: 1rem; margin: 0 0 .2rem; } #addrcard dl { margin: .2rem 0; } #addrcard dt { color: var(--muted); font-size: .85rem; } #addrcard dd { margin: 0 0 .25rem; } #addrcard a { color: #bfe3ff; }
    .plbl { position: absolute; z-index: 3; pointer-events: none; font-size: .8rem; background: rgba(8,12,17,.8); border: 1px solid var(--line); border-radius: .3rem; padding: 0 .3rem; translate: -50% -130%; white-space: nowrap; }
    body.flying #xpanel, body.flying #tourbox, body.flying #racehud, body.flying #plumehud, body.flying #gchart, body.flying #wiban { display: none !important; }
    @media (max-width: 40em) {
      #xpanel { position: fixed; inset: auto 0 0 0; inline-size: auto; max-block-size: 75vh; border-radius: .9rem .9rem 0 0; z-index: 6; }
      #gchart, #tourbox { position: fixed; inset: auto 0 0 0; translate: none; inline-size: auto; max-block-size: 60vh; border-radius: .9rem .9rem 0 0; z-index: 6; }
      #racehud, #plumehud { inset: auto .4rem .4rem .4rem; inline-size: auto; } #wiban { inset-block-start: auto; inset-block-end: 4.2rem; font-size: .8rem; }
    }`;
  document.head.appendChild(css2);
  const xbtn = mkEl("button", "xbtn"); xbtn.type = "button"; xbtn.setAttribute("aria-expanded", "false"); xbtn.setAttribute("aria-controls", "xpanel");
  const ptog = $("paneltoggle"); if (ptog && ptog.parentNode) ptog.parentNode.insertBefore(xbtn, ptog);
  const xp = mkEl("aside", "xpanel", "box"); xp.hidden = true; stage.appendChild(xp);
  const wiban = mkEl("div", "wiban"); wiban.hidden = true; wiban.setAttribute("role", "status"); stage.appendChild(wiban);
  const racehud = mkEl("section", "racehud", "box"); racehud.hidden = true; racehud.setAttribute("aria-live", "polite"); stage.appendChild(racehud);
  const plumehud = mkEl("section", "plumehud", "box"); plumehud.hidden = true; stage.appendChild(plumehud);
  const gchart = mkEl("section", "gchart", "box"); gchart.hidden = true; stage.appendChild(gchart);
  const tourbox = mkEl("section", "tourbox", "box"); tourbox.hidden = true; tourbox.setAttribute("aria-live", "polite"); stage.appendChild(tourbox);
  const addrcard = mkEl("section", "addrcard", "box"); addrcard.hidden = true; addrcard.setAttribute("aria-live", "polite");
  const hdr = document.querySelector ? document.querySelector("header.top") : null; const cw = $("cardwrap");
  if (hdr && cw && cw.parentNode === hdr) hdr.insertBefore(addrcard, cw); else stage.appendChild(addrcard);
  const openX = (open) => {
    xp.hidden = !open; xbtn.setAttribute("aria-expanded", String(open));
    if (open) { const p = $("panel"); if (p && !p.hidden) { p.hidden = true; if (ptog) ptog.setAttribute("aria-expanded", "false"); } drawX(); const c = $("xclose"); if (c && c.focus) c.focus(); }
  };
  xbtn.addEventListener("click", () => openX(xp.hidden));
  if (ptog) ptog.addEventListener("click", () => { if (!xp.hidden) { xp.hidden = true; xbtn.setAttribute("aria-expanded", "false"); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !F && !xp.hidden) openX(false); });
  const det = (id, title, body) => `<details id="${id}"${OPEN.has(id) ? " open" : ""}><summary>${esc(title)}</summary>${body}</details>`;
  const OPEN = new Set();
  function drawX() {
    xbtn.textContent = X().explore;
    if (xp.hidden) return;
    xp.querySelectorAll("details").forEach((d) => { if (d.open) OPEN.add(d.id); else OPEN.delete(d.id); });
    const t = X(); const tiltOk = "DeviceOrientationEvent" in window && !!(window.matchMedia && matchMedia("(any-pointer: coarse)").matches);   // phones and tablets
    xp.setAttribute("aria-label", t.exploreT);
    xp.innerHTML = `<div class="panelhead"><h2>${esc(t.exploreT)}</h2><button type="button" id="xclose">${esc(t.close)}</button></div>
      <div class="row"><button type="button" id="xlang" lang="${lang === "en" ? "es" : "en"}">${esc(t.langB)}</button></div><p class="small">${esc(t.offNote)}</p>` +
      det("xd-tours", t.tours, toursHTML()) + det("xd-race", t.race, raceHTML()) + det("xd-wi", t.wi, wiHTML()) + det("xd-days", t.days, daysHTML()) +
      det("xd-plume", t.plume, plumeHTML()) + det("xd-gauges", t.gauges, gaugesHTML()) + (tiltOk ? det("xd-tilt", t.tilt, tiltHTML()) : "");
    $("xclose").addEventListener("click", () => { openX(false); if (xbtn.focus) xbtn.focus(); });
    $("xlang").addEventListener("click", () => { setLang(lang === "en" ? "es" : "en"); const b = $("xlang"); if (b && b.focus) b.focus(); });
    wireRace(); wireWI(); wireDays(); wirePlume(); wireGauges(); wireTours(); if (tiltOk) wireTilt();
  }
  LANGF.push(() => {
    drawX(); drawWIBan(); if (RC.run || RC.racers.length) drawRaceHud(); if (PL) drawPlumeHud(); if (GC.id) drawGauge(); if (!addrcard.hidden && AC.L) drawAddr();
    if (TR.tour) { TR.tour = TOURS()[TR.k] || TR.tour; const st = TR.tour.steps[TR.i]; try { TR.q = st && st.q ? st.q() : null; } catch (e) { TR.q = null; } drawTour(); }
  });
  const narrow = () => !!(window.matchMedia && matchMedia("(max-width: 40em)").matches);

  // ---------- C2 leaf race: 2 to 4 leaves, live order by distance left, arrival by river time ----------
  const RCOL = ["#ff4d4d", "#ffd23f", "#4da3ff", "#f2f2f2"];
  const RC = { picking: false, racers: [], run: null };
  function dotTex(color) {
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
    g.fillStyle = color; g.strokeStyle = "#111"; g.lineWidth = 7; g.beginPath(); g.arc(32, 32, 24, 0, 2 * Math.PI); g.fill(); g.stroke();
    return new THREE.CanvasTexture(c);
  }
  function makeDot(color) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex(color), depthTest: false, transparent: true }));
    m.renderOrder = 30; const k = Math.max(W.leafSprite.scale.x * 0.8, span * 0.01); m.scale.set(k, k, 1); W.scene.add(m); return m;
  }
  // one racer from a dropped leaf: its route with river time (s) and distance (km) from the drop, finish = where it leaves this map
  function racerFrom(L, k) {
    const keep = W.state.leaf; W.state.leaf = L; let pts;
    try { pts = W.leafPoints(); } finally { W.state.leaf = keep; }
    if (!pts || pts.length < 2) return null;
    const P = pts.map((p) => { const [u, v] = W.lonlatToUV(p.lon, p.lat); const [x, z] = toXZ(u, v); return { x, z, t: p.t, d: p.d }; });
    for (let j = 1; j < P.length; j++) { if (!(P[j].t >= P[j - 1].t)) P[j].t = P[j - 1].t; if (!(P[j].d >= P[j - 1].d)) P[j].d = P[j - 1].d; }
    const tr = W.travel(L.start, L.startF); const sea = tr.ms.length ? tr.ms[tr.ms.length - 1] : null;
    const q = P[P.length - 1];
    return { k, L, P, tEnd: q.t, dEnd: q.d, tSea: sea ? sea.t + W.ovSec(L) : NaN, stream: D.names[S.n[L.start]] || "" };
  }
  function racePos(r, tau) {
    const P = r.P;
    if (!(tau > P[0].t)) return { x: P[0].x, z: P[0].z, d: P[0].d };
    if (tau >= r.tEnd) { const q = P[P.length - 1]; return { x: q.x, z: q.z, d: q.d }; }
    let lo = 0, hi = P.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].t <= tau) lo = m; else hi = m; }
    const a = P[lo], b = P[hi], f = b.t > a.t ? (tau - a.t) / (b.t - a.t) : 1;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, d: a.d + (b.d - a.d) * f };
  }
  // standings at river time tau: arrived first (by arrival time), then by distance left to the finish
  function raceOrder(rs, tau) {
    return rs.map((r) => { const p = racePos(r, tau); return { r, done: tau >= r.tEnd, left: Math.max(r.dEnd - p.d, 0) }; })
      .sort((a, b) => (a.done && b.done ? a.r.tEnd - b.r.tEnd : a.done ? -1 : b.done ? 1 : a.left - b.left || a.r.tEnd - b.r.tEnd));
  }
  function addRacer(L) {
    if (RC.racers.length >= 4) return;
    const k = RC.racers.length; const r = racerFrom(L, k); if (!r) return;
    r.dot = makeDot(RCOL[k]); const p = r.P[0]; r.dot.position.copy(toWorld(p.x, p.z, span * 0.006));
    RC.racers.push(r);
    if (RC.racers.length >= 4) RC.picking = false;
    drawX(); drawRaceHud();
  }
  function clearRace() {
    for (const r of RC.racers) if (r.dot) { W.scene.remove(r.dot); r.dot.material.map.dispose(); r.dot.material.dispose(); }
    RC.racers = []; RC.run = null; RC.picking = false; racehud.hidden = true; drawX();
  }
  function startRace() {
    if (RC.racers.length < 2) { const m = $("racemsg"); if (m) m.textContent = X().raceNeed; return false; }
    // fresh times at the flows now (a what-if or a replayed day may have changed them since the spots were picked)
    RC.racers = RC.racers.map((r) => { const n = racerFrom(r.L, r.k); if (n) { n.dot = r.dot; return n; } return r; });
    const end = Math.max(...RC.racers.map((r) => r.tEnd));
    RC.run = { tau: 0, end, rate: Math.max(end, 1) / (reduceMotion ? 60 : 30), hudT: 0, over: false };
    RC.picking = false; openX(false);      // the map and the standings need the room
    drawRaceHud(); return true;
  }
  function raceFrame(dt) {
    const R = RC.run; if (!R) return;
    if (!R.over) R.tau = Math.min(R.tau + R.rate * dt, R.end);
    for (const r of RC.racers) { const p = racePos(r, R.tau); r.dot.position.copy(toWorld(p.x, p.z, span * 0.006)); }
    R.hudT -= dt; if (R.hudT <= 0 || (R.tau >= R.end && !R.over)) { R.hudT = 0.25; if (R.tau >= R.end) R.over = true; drawRaceHud(); }
  }
  function drawRaceHud() {
    const t = X(); if (!RC.racers.length) { racehud.hidden = true; return; }
    racehud.hidden = false; const R = RC.run; const tau = R ? R.tau : 0;
    const st = raceOrder(RC.racers, tau);
    const li = st.map((s) => `<li><span class="sw" style="background:${RCOL[s.r.k]}"></span>${esc(t.leafN(s.r.k + 1))} (${esc(t.cols[s.r.k])}): ${esc(s.done ? t.arrived(W.fmtT(s.r.tEnd)) : t.toGo(W.UN.km(s.left)))}${s.done && isFinite(s.r.tSea) ? `, ${esc(t.toSea(W.fmtT(s.r.tSea)))}` : ""}</li>`).join("");
    const win = R && R.over ? `<p><b>${esc(t.raceWin(`${t.leafN(st[0].r.k + 1)} (${t.cols[st[0].r.k]})`, W.fmtT(st[0].r.tEnd)))}</b></p>` : "";
    racehud.innerHTML = `<b>${esc(t.race)}</b> · ${esc(t.raceT(W.fmtT(tau)))}<ol>${li}</ol>${win}<div class="row"><button type="button" id="rhgo">${esc(R ? t.raceAgain : t.raceGo)}</button><button type="button" id="rhclear">${esc(t.raceClear)}</button></div>`;
    $("rhgo").addEventListener("click", startRace); $("rhclear").addEventListener("click", clearRace);
  }
  const raceHTML = () => { const t = X(); return `<p class="small">${esc(t.raceIntro(outletName()))}</p>
    <ol>${RC.racers.map((r) => `<li><span class="sw" style="background:${RCOL[r.k]}"></span>${esc(t.leafN(r.k + 1))} (${esc(t.cols[r.k])}): ${esc(r.L.label || r.stream || "")}</li>`).join("")}</ol>
    <div class="row"><button type="button" id="raceadd" aria-pressed="${RC.picking}">${esc(t.raceAdd)}</button><button type="button" id="racego">${esc(t.raceGo)}</button><button type="button" id="raceclear">${esc(t.raceClear)}</button></div>
    <p class="small" id="racemsg" role="status">${RC.picking ? esc(t.raceAdding(RC.racers.length + 1)) : ""}</p><p class="small">${esc(t.raceNote)}</p>`; };
  function wireRace() {
    const a = $("raceadd"); if (!a) return;
    a.addEventListener("click", () => {
      if (RC.run) { RC.run = null; for (const r of RC.racers) r.dot.position.copy(toWorld(r.P[0].x, r.P[0].z, span * 0.006)); drawRaceHud(); }
      RC.picking = RC.racers.length < 4 ? !RC.picking : false; drawX(); if (RC.picking && narrow()) openX(false);
    });
    $("racego").addEventListener("click", startRace); $("raceclear").addEventListener("click", clearRace);
  }
  W.HOOKS.drop.push(() => { if (RC.picking && W.state.leaf) addRacer(W.state.leaf); });

  // ---------- C3 what if: storm, snowmelt, drought, dam releases (HOOKS.flow) ----------
  const WI = { storm: 1, melt: 1, dry: 1, rel: {} };
  const NS = S.dn.length;
  const DAMS = [["Lost Creek Lake", 10000], ["Applegate Lake", 5000]].map(([n, hi]) => {
    const k = D.names.indexOf(n); if (k < 0) return null;
    const segs = []; for (let i = 0; i < NS; i++) if (S.lake[i] === k) segs.push(i);
    if (!segs.length) return null;
    const out = segs.find((i) => S.dn[i] < 0 || S.lake[S.dn[i]] !== k);
    return { name: n, segs, out, hi, base: 0 };
  }).filter(Boolean);
  let TOPO = null;
  function topo() {
    if (TOPO) return TOPO;
    const nUp = new Int32Array(NS), ups = Array.from({ length: NS }, () => []);
    for (let i = 0; i < NS; i++) { const d = S.dn[i]; if (d >= 0) { nUp[d]++; ups[d].push(i); } }
    const ord = []; for (let i = 0; i < NS; i++) if (!nUp[i]) ord.push(i);
    for (let k = 0; k < ord.length; k++) { const d = S.dn[ord[k]]; if (d >= 0 && !--nUp[d]) ord.push(d); }
    // snowmelt weight by stream elevation: an assumed ramp from 0 at 1,000 m to 1 at 1,700 m (the seasonal snow zone here)
    const mw = new Float32Array(NS);
    for (let i = 0; i < NIN; i++) { const [a, b] = W.segPts(i); if (b <= a) continue; const k = (a + b) >> 1; mw[i] = clamp((W.heightUV(W.XY[2 * k], W.XY[2 * k + 1]) - 1000) / 700, 0, 1); }
    return (TOPO = { ups, ord, mw });
  }
  const wiOn = () => WI.storm !== 1 || WI.melt !== 1 || WI.dry !== 1 || Object.keys(WI.rel).some((n) => WI.rel[n] >= 0);
  // new flow = flow from upstream (already changed) + this stream's own inflow x factor; losses (inflow < 0) scale with
  // drought only. All factors 1: unchanged. Drought alone: every flow x the factor exactly. A set dam release replaces the
  // lake's outflow; the change carries downstream as added (or less) flow.
  function applyWI(Q) {
    for (const dm of DAMS) dm.base = Q[dm.out];
    if (!wiOn()) return;
    const { ups, ord, mw } = topo(); const Q0 = Float64Array.from(Q), out = new Float64Array(NS);
    const ctl = new Map(); for (const dm of DAMS) if (WI.rel[dm.name] >= 0) for (const i of dm.segs) ctl.set(i, WI.rel[dm.name]);
    for (const i of ord) {
      let s0 = 0, s1 = 0; for (const u of ups[i]) { s0 += Q0[u]; s1 += out[u]; }
      if (ctl.has(i)) { out[i] = ctl.get(i); continue; }
      const loc = Q0[i] - s0, f = WI.storm * (1 + (WI.melt - 1) * mw[i]) * WI.dry;
      out[i] = Math.max(s1 + (loc > 0 ? loc * f : loc * WI.dry), 0.01 * Q0[i] * Math.min(WI.dry, 1), 0);
    }
    for (let i = 0; i < NS; i++) Q[i] = out[i];
  }
  W.HOOKS.flow.push(applyWI);
  for (const dm of DAMS) dm.base = W.state.Q[dm.out];     // until the next recompute records it
  const sl = { storm: [(v) => Math.pow(10, v), (x) => Math.log10(x)], melt: [(v) => 1 + 4 * v, (x) => (x - 1) / 4], dry: [(v) => 1 - 0.8 * v, (x) => (1 - x) / 0.8] };
  const relV = (dm, v) => Math.round(Math.pow(10, Math.log10(20) + v * (Math.log10(dm.hi) - Math.log10(20))));
  const relS = (dm, q) => clamp((Math.log10(Math.max(q, 20)) - Math.log10(20)) / (Math.log10(dm.hi) - Math.log10(20)), 0, 1);
  const r2 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  function setWI(k, val) { if (k === "rel") Object.assign(WI.rel, val); else WI[k] = val; W.refresh(); drawWIBan(); }
  function resetWI() { WI.storm = 1; WI.melt = 1; WI.dry = 1; WI.rel = {}; W.refresh(); drawWIBan(); drawX(); }
  function wiText() {
    const t = X(); const p = [];
    if (WI.storm !== 1) p.push(`${t.storm.split(" (")[0]} ${t.x(r2(WI.storm))}`);
    if (WI.melt !== 1) p.push(`${t.melt.split(" (")[0]} ${t.x(r2(WI.melt))}`);
    if (WI.dry !== 1) p.push(`${t.dry.split(" (")[0]} ${t.x(r2(WI.dry))}`);
    for (const dm of DAMS) if (WI.rel[dm.name] >= 0) p.push(`${t.rel(place(dm.name))} ${W.UN.q(WI.rel[dm.name])}`);
    return p.join(" · ");
  }
  function drawWIBan() {
    if (!wiOn()) { wiban.hidden = true; return; }
    const t = X(); wiban.hidden = false;
    wiban.innerHTML = `<b>${esc(t.wiBan)}</b>: ${esc(wiText())} (${esc(t.wiNot)})<button type="button" id="wibreset">${esc(t.reset)}</button>`;
    $("wibreset").addEventListener("click", resetWI);
  }
  const wiHTML = () => { const t = X(); const rng = (id, lab, k) => `<label for="${id}">${esc(lab)}: <output id="${id}o">${esc(t.x(r2(WI[k])))}</output></label><input type="range" id="${id}" min="0" max="1" step="0.02" value="${sl[k][1](WI[k]).toFixed(2)}">`;
    return `<p class="small">${esc(t.wiIntro)}</p>${rng("wistorm", t.storm, "storm")}${rng("wimelt", t.melt, "melt")}${rng("widry", t.dry, "dry")}` +
      DAMS.map((dm, j) => { const on = WI.rel[dm.name] >= 0; const q = on ? WI.rel[dm.name] : dm.base;
        return `<label class="check" style="margin-block-start:.6rem"><input type="checkbox" id="wirc${j}"${on ? " checked" : ""}> ${esc(t.relSet)}: ${esc(place(dm.name))}</label>
        <label for="wirr${j}">${esc(t.rel(place(dm.name)))}: <output id="wirr${j}o">${esc(W.UN.q(q))}</output> <span class="small">(${esc(t.relNow(W.UN.q(dm.base)))})</span></label><input type="range" id="wirr${j}" min="0" max="1" step="0.01" value="${relS(dm, q).toFixed(2)}"${on ? "" : " disabled"}>`; }).join("") +
      `<div class="row"><button type="button" id="wireset">${esc(t.reset)}</button></div><p class="small">${esc(t.wiHow)}</p>`; };
  function wireWI() {
    if (!$("wistorm")) return;
    for (const [id, k] of [["wistorm", "storm"], ["wimelt", "melt"], ["widry", "dry"]]) {
      $(id).addEventListener("input", (e) => { const v = sl[k][0](+e.target.value); const o = $(id + "o"); if (o) o.textContent = X().x(r2(v)); setWI(k, Math.abs(v - 1) < 1e-9 ? 1 : v); });
    }
    DAMS.forEach((dm, j) => {
      $("wirc" + j).addEventListener("change", (e) => { const r = $("wirr" + j); if (r) r.disabled = !e.target.checked; if (e.target.checked) setWI("rel", { [dm.name]: Math.round(dm.base) }); else { delete WI.rel[dm.name]; W.refresh(); drawWIBan(); } });
      $("wirr" + j).addEventListener("input", (e) => { const q = relV(dm, +e.target.value); const o = $("wirr" + j + "o"); if (o) o.textContent = W.UN.q(q); setWI("rel", { [dm.name]: q }); });
    });
    $("wireset").addEventListener("click", resetWI);
  }

  // ---------- C4 flood and drought days on the past-day replay (engine.js loadPast) ----------
  // Dates checked 12 4 26 against USGS daily means (Water Data API, statistic 00003): Rogue at Grants Pass 14361500 and
  // Bear Creek at Medford 14357500. Every page lists the Grants Pass gauge, so every page can load these days.
  const DAYS = [
    { d: "1964-12-23", en: "Dec 23, 1964 flood", es: "Crecida, 23 dic 1964", gp: 124000, bc: 4850 },
    { d: "1997-01-01", en: "Jan 1, 1997 flood", es: "Crecida, 1 ene 1997", gp: 69000, bc: 10900 },
    { d: "2005-12-31", en: "Dec 31, 2005 flood", es: "Crecida, 31 dic 2005", gp: 50600, bc: 2710 },
    { d: "2015-09-20", en: "Sep 20, 2015 drought", es: "Sequía, 20 sep 2015", gp: 1030, bc: 29.8 },
    { d: "2021-08-16", en: "Aug 16, 2021 drought", es: "Sequía, 16 ago 2021", gp: 1530, bc: 6.25 },
  ];
  const pp = $("pastpresets");
  if (pp) for (const x of DAYS) {
    const ex = pp.querySelector ? pp.querySelector(`[data-day="${x.d}"]`) : null; if (ex && ex.dataset && ex.dataset.day === x.d) continue;
    const b = mkEl("button"); b.type = "button"; b.dataset.day = x.d; b.textContent = x.en; b.dataset.play = "1";
    const ly = pp.querySelector ? pp.querySelector('[data-day="lastyear"]') : null; if (ly && ly.parentNode === pp) pp.insertBefore(b, ly); else pp.appendChild(b);
  }
  function loadDay(d) {
    const sel = $("flowmode"), box = $("pastbox"); if (!sel || !pp) return false;
    sel.value = "past"; if (box) box.hidden = false;
    const b = [...(pp.querySelectorAll ? pp.querySelectorAll("button") : [])].find((x) => x.dataset && x.dataset.day === d);
    if (b) { b.click(); return true; }
    const pd = $("pastdate"), go = $("pastgo"); if (pd && go) { pd.value = d; go.click(); return true; }
    return false;
  }
  function setFlowMode(m) {
    const sel = $("flowmode"); if (sel) { sel.value = String(m); const box = $("pastbox"); if (box) box.hidden = true; try { sel.dispatchEvent(new Event("change")); } catch (e) { /* old browser */ } }
    if (W.state.mode !== m && !W.state.past) { W.state.mode = m; W.refresh(); }
  }
  const daysHTML = () => { const t = X(); return `<p class="small">${esc(t.daysIntro)}</p>` + DAYS.map((x, j) => `<div class="row"><button type="button" data-xday="${x.d}">${esc(x[lang])}</button><span class="small">${esc(t.dayVals(W.UN.q(x.gp), W.UN.q(x.bc)))}</span></div>`).join("") +
    `<div class="row"><button type="button" id="daylive">${esc(t.backLive)}</button></div>`; };
  function wireDays() {
    const box = $("xd-days"); if (!box || !$("daylive")) return;
    box.addEventListener("click", (e) => { const b = e.target && e.target.closest ? e.target.closest("button[data-xday]") : null; if (b) loadDay(b.dataset.xday); });
    $("daylive").addEventListener("click", () => setFlowMode("live"));
  }

  // ---------- C5 spill plume on the map: Jobson (1996), the same equations as extras.js spillCalc, point by point ----------
  // Peak time T along the stream; leading edge 0.89 T (eq. 18); unit peak Cup = 857 (T h)^-0.760 (Q/Qa)^-0.079 per second
  // (eq. 7); peak Cp = Cup x mass / flow (mg/L); passage to 10% of the peak Td = 2x10^6 / Cup s (eq. 19). Between the front
  // and the peak the strength rises linearly; after the peak it falls to 10% of the peak by the end of Td. In the first
  // 15 minutes the cloud is not yet mixed across the stream, so strengths there are held at the 15-minute value.
  function plumeTrack(kg) {
    const L = W.state.leaf; if (!L || !(kg > 0)) return null;
    const g = 9.80665, cfs = 0.0283168; let i = L.start, t = 0, guard = 0, stop = "", edge = false; const pts = [], segT = [];
    while (i >= 0 && guard++ < 5000) {
      if (i >= NIN) { edge = true; break; }
      if (S.lake[i] >= 0) { stop = D.names[S.lake[i]]; break; }
      const Q = Math.max(W.state.Q[i], 0.01) * cfs, Qa = Math.max(D.q[i][0] || 0, 0.01) * cfs, Da = Math.max(S.da[i], 0.01) * 1e6;
      const Dpa = Math.pow(Da, 1.25) * Math.sqrt(g) / Qa, Qpa = Q / Qa, k = Math.pow(Dpa, 0.821) * Math.pow(Qpa, -0.465) * Q / Da;
      const f0 = i === L.start ? (L.startF || 0) : 0; const T1 = t + S.len[i] * 1000 * (1 - f0) / (0.020 + 0.051 * k);
      const m = clamp(Math.ceil(S.len[i] * (1 - f0) / Math.max(span * 0.003, 0.02)), 1, 40);
      for (let j = pts.length ? 1 : 0; j <= m; j++) {
        const T = t + (T1 - t) * j / m; const [u, v] = W.pointOnSeg(i, f0 + (1 - f0) * j / m); const [x, z] = toXZ(u, v);
        const cup = 857 * Math.pow(Math.max(T, 900) / 3600, -0.760) * Math.pow(Qpa, -0.079);
        pts.push({ x, z, T, cp: cup * kg / (Q * 1000), td: 2e6 / cup, seg: i });
      }
      segT.push({ seg: i, T1 }); t = T1; i = S.dn[i];
    }
    if (pts.length < 2) return null;
    let d = 0; pts[0].d = 0; for (let j = 1; j < pts.length; j++) { d += Math.hypot(pts[j].x - pts[j - 1].x, pts[j].z - pts[j - 1].z); pts[j].d = d; }
    return { pts, segT, stop, edge, kg, end: Math.max(...pts.map((p) => 0.89 * p.T + p.td)) };
  }
  function plumeC(p, tau) {
    const Tl = 0.89 * p.T, Tp = p.T;
    if (tau < Tl) return 0;
    if (tau <= Tp) return Tp > Tl ? p.cp * (tau - Tl) / (Tp - Tl) : p.cp;
    return p.cp * Math.pow(0.1, (tau - Tp) / Math.max(Tl + p.td - Tp, 1));
  }
  const frontIdx = (pts, tau) => { let k = -1; for (let j = 0; j < pts.length; j++) if (0.89 * pts[j].T <= tau) k = j; else break; return k; };
  let PL = null;
  const RAMP = [[255, 230, 128], [255, 138, 61], [215, 38, 61], [122, 31, 162]];
  function rampAt(s) { s = clamp(s, 0, 1) * (RAMP.length - 1); const k = Math.min(Math.floor(s), RAMP.length - 2), f = s - k; return RAMP[k].map((c, j) => (c + (RAMP[k + 1][j] - c) * f) / 255); }
  function plumeStart(kg) {
    plumeStop(); const msg = $("plumemsg");
    const tr = plumeTrack(kg); if (!tr) { if (msg) msg.textContent = X().plumeNeed; return false; }
    const n = tr.pts.length, w = clamp(span * 0.005, 0.05, 0.5);
    const pos = new Float32Array(n * 6), col = new Float32Array(n * 6), idx = [];
    for (let j = 0; j < n; j++) {
      const a = tr.pts[Math.max(j - 1, 0)], b = tr.pts[Math.min(j + 1, n - 1)], p = tr.pts[j];
      let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const y = groundY(p.x, p.z) + span * 0.002;
      pos.set([p.x - dz * w, y, p.z + dx * w, p.x + dz * w, y, p.z - dx * w], j * 6);
      if (j) idx.push(2 * j - 2, 2 * j - 1, 2 * j, 2 * j - 1, 2 * j + 1, 2 * j);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9 }));
    mesh.renderOrder = 25; mesh.frustumCulled = false; geo.setDrawRange(0, 0); W.scene.add(mesh);
    const cps = tr.pts.slice(1).map((p) => p.cp).filter((c) => c > 0);
    const hi = Math.max(...cps), lo = Math.max(Math.min(...cps) * 0.1, hi * 1e-4);
    const lbl = {}; for (const k of ["front", "peak"]) { const e = mkEl("span", "", "plbl"); e.hidden = true; e.setAttribute("aria-hidden", "true"); stage.appendChild(e); lbl[k] = e; }
    PL = { tr, mesh, geo, col, tau: 0, rate: tr.end / (reduceMotion ? 80 : 40), playing: true, hi, lo, hudT: 0, lbl };
    PL.note = tr.stop ? X().plumeLake(place(tr.stop)) : tr.edge ? X().plumeEdge : "";
    openX(false);
    drawPlumeHud(); return true;
  }
  function plumeStop() {
    if (!PL) return; W.scene.remove(PL.mesh); PL.geo.dispose(); PL.mesh.material.dispose();
    for (const e of Object.values(PL.lbl)) if (e.remove) e.remove();
    PL = null; plumehud.hidden = true;
  }
  const _pv = new THREE.Vector3();
  function placeLbl(e, p, text) {
    const cv = W.renderer.domElement; _pv.copy(toWorld(p.x, p.z, span * 0.004)).project(W.camera);
    if (_pv.z > 1 || Math.abs(_pv.x) > 1.05 || Math.abs(_pv.y) > 1.05) { e.hidden = true; return; }
    e.hidden = false; e.textContent = text; e.style.left = `${(_pv.x + 1) / 2 * (cv.clientWidth || 800)}px`; e.style.top = `${(1 - _pv.y) / 2 * (cv.clientHeight || 600)}px`;
  }
  const mgL = (c) => c >= 100 ? `${fmtN(c)} mg/L` : c >= 1 ? `${fmtN(c, 1)} mg/L` : c >= 0.001 ? `${(+c.toPrecision(2))} mg/L` : `${(c * 1000).toPrecision(2)} µg/L`;
  function plumeFrame(dt) {
    if (!PL) return;
    const tr = PL.tr, pts = tr.pts;
    if (PL.playing) { PL.tau = Math.min(PL.tau + PL.rate * dt, tr.end); if (PL.tau >= tr.end) { PL.playing = false; PL.hudT = 0; } }
    let k0 = -1, k1 = -1, kp = 0, cmax = 0; const la = Math.log(PL.lo), lb = Math.log(PL.hi);
    for (let j = 0; j < pts.length; j++) {
      const c = plumeC(pts[j], PL.tau); const on = c > PL.lo * 0.5;
      if (on) { if (k0 < 0) k0 = j; k1 = j; if (c > cmax) { cmax = c; kp = j; } }
      const rgb = rampAt((Math.log(Math.max(c, PL.lo)) - la) / Math.max(lb - la, 1e-9)); PL.col.set(rgb, j * 6); PL.col.set(rgb, j * 6 + 3);
    }
    PL.geo.attributes.color.needsUpdate = true;
    if (k0 >= 0 && k1 > k0) PL.geo.setDrawRange(6 * k0, 6 * (k1 - k0)); else PL.geo.setDrawRange(0, 0);
    const kf = frontIdx(pts, PL.tau); PL.k = { k0, k1, kp, kf, cmax };
    if (kf >= 0 && k1 >= 0) { placeLbl(PL.lbl.front, pts[Math.min(kf, k1)], X().front); placeLbl(PL.lbl.peak, pts[kp], `${X().peak} ${mgL(cmax)}`); } else { PL.lbl.front.hidden = true; PL.lbl.peak.hidden = true; }
    PL.hudT -= dt; if (PL.hudT <= 0) { PL.hudT = 0.25; drawPlumeHud(); }
  }
  function drawPlumeHud() {
    if (!PL) { plumehud.hidden = true; return; }
    const t = X(), k = PL.k || { kf: -1, cmax: 0 }; plumehud.hidden = false;
    const front = k.kf >= 0 ? t.frontAt(W.UN.km(PL.tr.pts[k.kf].d)) : "";
    plumehud.innerHTML = `<b>${esc(t.plume)}</b> · ${esc(fmtN(PL.tr.kg))} kg<br>${esc(t.plumeHud(W.fmtT(PL.tau)))}${front ? ` · ${esc(front)}` : ""}${k.cmax > 0 ? ` · ${esc(t.peakC(mgL(k.cmax)))}` : ""}
      <div class="row" style="justify-content:space-between"><span class="small">${esc(t.weak)} ${esc(mgL(PL.lo))}</span><span class="small">${esc(mgL(PL.hi))} ${esc(t.strong)}</span></div><div class="bar" role="img" aria-label="${esc(t.weak)} - ${esc(t.strong)}"></div>
      ${PL.note ? `<p class="small">${esc(PL.note)}</p>` : ""}<p class="small">${esc(t.plumeWarn)}</p><div class="row"><button type="button" id="plpp">${esc(PL.playing ? t.pause : t.play)}</button><button type="button" id="plstop">${esc(t.plumeStop)}</button></div>`;
    $("plpp").addEventListener("click", () => { if (!PL) return; if (!PL.playing && PL.tau >= PL.tr.end) PL.tau = 0; PL.playing = !PL.playing; drawPlumeHud(); });
    $("plstop").addEventListener("click", plumeStop);
  }
  const plumeHTML = () => { const t = X(); return `<p class="small">${esc(t.plumeIntro)}</p><div class="row"><label for="plkg" style="margin:0">${esc(t.kg)}</label><input id="plkg" type="number" min="0" step="any" value="${PL ? PL.tr.kg : 1000}" style="inline-size:7rem"><button type="button" id="plgo">${esc(t.plumeGo)}</button></div><p class="small" id="plumemsg" role="status"></p>`; };
  function wirePlume() { const b = $("plgo"); if (!b) return; b.addEventListener("click", () => plumeStart(parseFloat(($("plkg") || {}).value))); }

  // ---------- C7 gauge charts: last 7 days against normal for the date, percentile and plain words ----------
  const pctRank = (a, v) => { if (!a.length || !(v >= 0)) return NaN; let lo = 0, eq = 0; for (const x of a) { if (x < v) lo++; else if (x === v) eq++; } return 100 * (lo + eq / 2) / a.length; };
  const pctOf = (a, q) => { const i = (a.length - 1) * q, lo = Math.floor(i); return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo); };
  // USGS WaterWatch classes: 0 lowest for the date, 1 <10th, 2 10-24th, 3 25-75th, 4 76-90th, 5 >90th, 6 highest for the date
  function flowClass(a, v) {
    const p = pctRank(a, v); if (!(p >= 0)) return -1;
    if (v < a[0]) return 0; if (v > a[a.length - 1]) return 6;
    return p < 10 ? 1 : p < 25 ? 2 : p <= 75 ? 3 : p <= 90 ? 4 : 5;
  }
  const dayKey = (d) => `${d.getMonth() + 1}-${d.getDate()}`;
  function dayStats(rows) {         // rows: USGS daily values; approved means per calendar date, sorted
    const by = {};
    for (const p of rows) { if (p.approval_status && p.approval_status !== "Approved") continue; const v = parseFloat(p.value); if (!(v >= 0)) continue; const k = `${+p.time.slice(5, 7)}-${+p.time.slice(8, 10)}`; (by[k] = by[k] || []).push(v); }
    for (const k in by) by[k].sort((x, y) => x - y);
    return by;
  }
  const GC = { id: null, iv: null, by: null, err: false, seq: 0 };
  const visGauges = () => D.gauges.filter((g) => g.inShed && D.key !== "rogue" && g.u >= 0 && g.u <= 1 && g.v >= 0 && g.v <= 1);   // the ones engine.js labels on the map
  async function openGauge(id) {
    const seq = ++GC.seq; Object.assign(GC, { id, iv: null, by: null, err: false });
    gchart.hidden = false; drawGauge(); const c = $("gcclose"); if (c && c.focus) c.focus();
    try {
      const [iv, dv] = await Promise.all([
        W.usgsItems("continuous", `monitoring_location_id=USGS-${id}&parameter_code=00060&time=P7D`),
        W.usgsItems("daily", `monitoring_location_id=USGS-${id}&parameter_code=00060&statistic_id=00003`).catch(() => []),
      ]);
      if (seq !== GC.seq) return;
      GC.iv = iv.map((p) => [new Date(p.time).getTime(), parseFloat(p.value)]).filter((p) => p[1] >= 0 && isFinite(p[0])).sort((a, b) => a[0] - b[0]);
      GC.by = dayStats(dv);
    } catch (e) { if (seq === GC.seq) GC.err = /429/.test(String(e && e.message)) ? "busy" : true; }
    if (seq === GC.seq && !gchart.hidden) drawGauge();
  }
  function gaugeSummary(G, iv, by, now) {
    const last = iv && iv.length ? iv[iv.length - 1] : null; const d = now || new Date();
    const a = by ? by[dayKey(d)] || [] : []; const q = last ? last[1] : NaN;
    const p50 = a.length >= 5 ? pctOf(a, 0.5) : G.p50 ? G.p50[W.doy()] : NaN;
    return { q, at: last ? new Date(last[0]) : null, p50, pct: a.length >= 5 ? pctRank(a, q) : NaN, cls: a.length >= 5 ? flowClass(a, q) : -1, n: a.length };
  }
  function drawGauge() {
    const t = X(), G = D.gauges.find((g) => g.id === GC.id); if (!G) { gchart.hidden = true; return; }
    const s = gaugeSummary(G, GC.iv, GC.by);
    const dam = { "14335072": 1, "14337600": 1, "14362000": 1 }[G.id];
    const words = s.cls >= 0 ? `<p><b>${esc(t.cls[s.cls].charAt(0).toUpperCase() + t.cls[s.cls].slice(1))}</b>. ${esc(t.why[s.cls])}${dam ? " " + esc(t.dam) : ""}</p><p class="small">${esc(t.gPct(Math.round(s.pct), s.n))}</p>` : "";
    gchart.innerHTML = `<div class="panelhead"><h2 style="font-size:1rem">${W.A(W.LINK.usgs(G.id), G.name)}</h2><button type="button" id="gcclose">${esc(t.close)}</button></div>
      <canvas id="gccv" role="img" aria-label="${esc(t.chart7)}: ${esc(G.name)}"></canvas>
      <p>${s.q >= 0 ? `${esc(t.gNow)}: <b>${esc(W.UN.q(s.q))}</b>${s.at ? ` (${esc(W.fmtWhen(s.at))})` : ""}` : esc(GC.err === "busy" ? t.gBusy : GC.err ? t.gFail : t.gLoading)}${s.p50 > 0 ? ` · ${esc(t.gNormal)}: ${esc(W.UN.q(s.p50))}` : ""}</p>${words}
      <p class="small">${esc(t.gBand)} ${W.state.past ? esc(t.gPast) + " " : ""}${esc(t.gSrc)}</p>`;
    $("gcclose").addEventListener("click", () => { gchart.hidden = true; GC.id = null; GC.seq++; });
    drawChart($("gccv"), GC.iv || [], GC.by, G);
  }
  function drawChart(cv, iv, by, G) {
    if (!cv || !cv.getContext) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth || 380, h = cv.clientHeight || 170; cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext("2d"); if (!g) return; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const t1 = Date.now(), t0 = t1 - 7 * 864e5, days = [];
    for (let k = 0; k <= 7; k++) { const d = new Date(t0 + k * 864e5); d.setHours(0, 0, 0, 0); const a = by ? by[dayKey(d)] : null; const md = G.p50 ? G.p50[Math.min(DOY(d), 365)] : NaN; days.push({ s: d.getTime(), a: a && a.length >= 5 ? a : null, md }); }
    const vals = iv.map((p) => p[1]).concat(...days.map((x) => x.a ? [pctOf(x.a, 0.25), pctOf(x.a, 0.75)] : [x.md]).flat()).filter((v) => v > 0);
    if (!vals.length) return;
    let lo = Math.log10(Math.min(...vals) * 0.8), hi = Math.log10(Math.max(...vals) * 1.25); if (hi - lo < 0.3) { lo -= 0.15; hi += 0.15; }
    const L = 44, R = 6, Tp = 6, B = 18; const X_ = (tm) => L + (tm - t0) / (t1 - t0) * (w - L - R), Y_ = (v) => Tp + (hi - Math.log10(v)) / (hi - lo) * (h - Tp - B);
    g.font = "11px Aptos, Calibri, Arial, sans-serif"; g.fillStyle = "#b3c2cf"; g.strokeStyle = "#2a3742"; g.lineWidth = 1; g.fillText(W.US ? "cfs" : "m³/s", 2, h - 4);
    for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const m of [1, 2, 5]) { const v = m * Math.pow(10, e); if (Math.log10(v) < lo || Math.log10(v) > hi) continue; const y = Y_(v); g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke(); g.fillText(fmtN(W.US ? v : v * 0.0283168, W.US ? 0 : 2), 2, y + 4); }
    for (let k = 0; k < days.length; k++) {
      const x0 = Math.max(X_(days[k].s), L), x1 = Math.min(X_(days[k].s + 864e5), w - R); if (x1 <= x0) continue; const a = days[k].a;
      if (a) { g.fillStyle = "rgba(77,163,255,.25)"; const y1 = Y_(pctOf(a, 0.75)), y0 = Y_(pctOf(a, 0.25)); g.fillRect(x0, y1, x1 - x0, y0 - y1); }
      const md = a ? pctOf(a, 0.5) : days[k].md; if (md > 0) { g.strokeStyle = "#9fd0ff"; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(x0, Y_(md)); g.lineTo(x1, Y_(md)); g.stroke(); g.setLineDash([]); }
      g.fillStyle = "#b3c2cf"; if (k < 7) g.fillText(new Date(days[k].s).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" }), x0 + 2, h - 4);
    }
    g.strokeStyle = "#f4a51c"; g.lineWidth = 2; g.beginPath(); iv.forEach((p, k) => { const x = X_(p[0]), y = Y_(p[1]); if (k) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
  }
  const DOY = (d) => { const s = new Date(d.getFullYear(), 0, 1); const leapFix = (d.getMonth() > 1 && (d.getFullYear() % 4)) ? 1 : 0; return Math.floor((d - s) / 864e5) + leapFix; };   // as engine.js doy()
  // a tap on a gauge label on the map (pages that label gauges) opens its chart in place of dropping a leaf there
  const _gv = new THREE.Vector3();
  function gaugeAt(cx, cy, rad) {
    const cv = W.renderer.domElement, r = cv.getBoundingClientRect(); let best = null, bd = rad; W.camera.updateMatrixWorld();
    for (const G of visGauges()) {
      const [x, z] = toXZ(G.u, G.v); _gv.copy(toWorld(x, z)).project(W.camera); if (_gv.z > 1) continue;
      const d = Math.hypot(r.left + (_gv.x + 1) / 2 * r.width - cx, r.top + (1 - _gv.y) / 2 * r.height - cy); if (d < bd) { bd = d; best = G; }
    }
    return best;
  }
  let gDown = null;
  stage.addEventListener("pointerdown", (e) => { gDown = e.target === W.renderer.domElement ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; }, true);
  stage.addEventListener("pointerup", (e) => {
    const d = gDown; gDown = null; if (!d || F || RC.picking || e.target !== W.renderer.domElement) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 8 || performance.now() - d.t >= 500) return;
    const G = gaugeAt(e.clientX, e.clientY, e.pointerType === "touch" ? 24 : 14); if (G) { e.stopPropagation(); openGauge(G.id); }
  }, true);
  // a "7-day chart" button on every gauge in the Settings gauge list
  const glist = $("gaugelist");
  function gaugeButtons() {
    if (!glist || !glist.querySelectorAll) return;
    glist.querySelectorAll("li").forEach((li) => {
      const a = li.querySelector("a"); const id = a && (a.href.match(/USGS-(\d+)/) || [])[1]; if (!id) return;
      let b = li.querySelector("button.g7"); if (!b) { b = mkEl("button", "", "mini g7"); b.type = "button"; b.dataset.id = id; b.addEventListener("click", () => openGauge(id)); li.appendChild(b); }
      b.textContent = X().chart7;
    });
  }
  if (glist && window.MutationObserver) new MutationObserver(gaugeButtons).observe(glist, { childList: true });
  gaugeButtons(); LANGF.push(gaugeButtons);
  const gaugesHTML = () => { const t = X(); const gs = D.gauges.filter((g) => g.inShed || (g.u >= 0 && g.u <= 1 && g.v >= 0 && g.v <= 1 && g.seg >= 0));
    return `<p class="small">${esc(t.gaugesIntro)}</p><div class="row">${gs.map((g) => `<button type="button" class="mini" data-gid="${esc(g.id)}">${esc(g.name.replace(/, (OR|CA)$/, ""))}</button>`).join("")}</div>`; };
  function wireGauges() { const box = $("xd-gauges"); if (box) box.addEventListener("click", (e) => { const b = e.target && e.target.closest ? e.target.closest("button[data-gid]") : null; if (b) { if (narrow()) openX(false); openGauge(b.dataset.gid); } }); }

  // ---------- C8 "my address" card after an address search (or Use my location) ----------
  const AC = { L: null };
  function addrInfo(L) {
    const tr = W.travel(L.start, L.startF), ov = W.ovSec(L), last = tr.ms.length ? tr.ms[tr.ms.length - 1] : null;
    let km = L.ovKm > 0.05 ? L.ovKm : 0; L.path.forEach((i, k) => { km += S.len[i] * (k === 0 ? 1 - (L.startF || 0) : 1); });
    let g = null, gd = Infinity; for (const G of D.gauges) { const d = Math.hypot((G.u - L.u0) * D.wkm, (G.v - L.v0) * D.hkm); if (d < gd) { gd = d; g = G; } }
    const [lon, lat] = W.uvToLonLat(L.u0, L.v0);
    return { stream: D.names[S.n[L.start]] || "", ovKm: L.ovKm, km, sea: last ? last.label : "", t: last ? last.t + ov : NaN, tl: last ? last.tl + ov : NaN, th: last ? last.th + ov : NaN, g, gd, lat, lon,
      fema: `https://msc.fema.gov/portal/search?AddressQuery=${lat.toFixed(5)}%2C${lon.toFixed(5)}` };
  }
  function drawAddr() {
    const L = AC.L; if (!L) { addrcard.hidden = true; return; }
    const t = X(), a = addrInfo(L); const gq = a.g ? W.state.live[a.g.id] : 0;
    addrcard.hidden = false;
    addrcard.innerHTML = `<div class="panelhead"><h2>${esc(t.addrT)}: ${esc(L.label || "")}</h2><button type="button" id="acclose" class="mini">${esc(t.close)}</button></div><dl>
      <dt>${esc(t.shed)}</dt><dd>${esc(D.name)} → ${esc(outletName())}</dd>
      <dt>${esc(t.runsTo)}</dt><dd>${esc(place(a.stream) || t.unnamed)}${a.ovKm > 0.05 ? ` (${esc(t.downhill(W.UN.km(a.ovKm)))})` : ""}</dd>
      <dt>${esc(t.toSeaL)} (${esc(place(a.sea))})</dt><dd>${esc(W.UN.km(a.km))} · ${esc(W.fmtT(a.t))} <span class="small">(${esc(t.likely(W.fmtT(a.tl), W.fmtT(a.th)))})</span></dd>
      ${a.g ? `<dt>${esc(t.nearG)}</dt><dd>${W.A(W.LINK.usgs(a.g.id), a.g.name)}, ${esc(t.away(W.UN.km(a.gd)))}${gq > 0 ? ` · ${esc(W.UN.q(gq))}` : ""} <button type="button" class="mini" id="acg">${esc(t.chart7)}</button></dd>` : ""}
      </dl><p>${W.A(a.fema, t.fema)}</p><p class="small">${esc(t.addrNote)}</p>`;
    $("acclose").addEventListener("click", () => { addrcard.hidden = true; AC.L = null; });
    const b = $("acg"); if (b) b.addEventListener("click", () => openGauge(a.g.id));
  }
  W.HOOKS.drop.push((u, v, lon, lat, label) => {
    const L = W.state.leaf; const addr = !!label && (/^\d+\s/.test(label) || label === "Your location");
    if (!addr || !L || RC.picking || TR.tour) { if (!addrcard.hidden && AC.L !== L) { addrcard.hidden = true; AC.L = null; } return; }
    AC.L = L; drawAddr();
  });

  // ---------- C9 tilt to look around (DeviceOrientation; iOS asks for permission on the button press) ----------
  const TL = { on: false, b0: null, g0: null, b: 0, g: 0, az: 0, pol: 0, seen: false };
  function tiltOffsets(b0, g0, b, g, angle) {
    let db = b - b0, dg = g - g0; if (dg > 180) dg -= 360; if (dg < -180) dg += 360;
    if (angle === 90) [db, dg] = [-dg, db]; else if (angle === 270 || angle === -90) [db, dg] = [dg, -db]; else if (angle === 180) [db, dg] = [-db, -dg];
    return { az: clamp(dg, -45, 45) * Math.PI / 180 * 0.9, pol: clamp(db, -40, 40) * Math.PI / 180 * 0.6 };
  }
  function onOri(e) {
    if (e.beta === null || e.gamma === null || e.beta === undefined) return;
    if (TL.b0 === null) { TL.b0 = TL.b = e.beta; TL.g0 = TL.g = e.gamma; }
    TL.b += (e.beta - TL.b) * 0.3; TL.g += (e.gamma - TL.g) * 0.3; TL.seen = true;
  }
  async function tiltToggle() {
    const m = $("tiltmsg");
    if (TL.on) { TL.on = false; window.removeEventListener("deviceorientation", onOri); drawX(); return; }
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === "function") {
      try { if (await DOE.requestPermission() !== "granted") { if (m) m.textContent = X().tiltDenied; return; } } catch (e) { if (m) m.textContent = X().tiltDenied; return; }
    }
    Object.assign(TL, { on: true, b0: null, g0: null, az: 0, pol: 0, seen: false }); window.addEventListener("deviceorientation", onOri); drawX();
    const m2 = $("tiltmsg"); if (m2) m2.textContent = X().tiltGo;
    setTimeout(() => { if (TL.on && !TL.seen) { const m3 = $("tiltmsg"); if (m3) m3.textContent = X().tiltNo; } }, 2500);
  }
  const _off = new THREE.Vector3(), _sph = new THREE.Spherical();
  function tiltFrame() {
    if (!TL.on || F || TL.b0 === null) return;
    const ang = (screen.orientation && screen.orientation.angle) || (typeof window.orientation === "number" ? window.orientation : 0) || 0;
    const o = tiltOffsets(TL.b0, TL.g0, TL.b, TL.g, ang); const dAz = o.az - TL.az, dPol = o.pol - TL.pol; TL.az = o.az; TL.pol = o.pol;
    if (Math.abs(dAz) + Math.abs(dPol) < 1e-6) return;
    const C = W.camera, tg = W.controls.target; _off.copy(C.position).sub(tg); _sph.setFromVector3(_off);
    _sph.theta -= dAz; _sph.phi = clamp(_sph.phi + dPol, 0.05, W.controls.maxPolarAngle || 1.32); _off.setFromSpherical(_sph);
    C.position.copy(tg).add(_off); C.lookAt(tg);
  }
  const tiltHTML = () => { const t = X(); return `<p class="small">${esc(t.tiltIntro)}</p><div class="row"><button type="button" id="tiltgo" aria-pressed="${TL.on}">${esc(TL.on ? t.tiltOff : t.tiltOn)}</button></div><p class="small" id="tiltmsg" role="status"></p>`; };
  function wireTilt() { const b = $("tiltgo"); if (b) b.addEventListener("click", tiltToggle); }

  // ---------- C11 classroom tours ----------
  const TR = { tour: null, k: 0, i: 0, ans: null, prev: null };
  function highPoint(nearLL, rkm) {      // highest map point inside the watershed line (within rkm of a place when given)
    const n = 160, c = []; const [cu, cv] = nearLL ? W.lonlatToUV(nearLL[0], nearLL[1]) : [0, 0];
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) { const u = a / n, v = b / n; if (nearLL && Math.hypot((u - cu) * D.wkm, (v - cv) * D.hkm) > rkm) continue; c.push([W.heightUV(u, v), u, v]); }
    c.sort((p, q) => q[0] - p[0]);
    for (const [h, u, v] of c) if (W.insideBoundary(u, v)) return { uv: [u, v], h };     // highest first: usually only a few boundary tests
    return null;
  }
  function mainSeg() { let b = -1, ba = -1; for (let i = 0; i < NIN; i++) if (S.lake[i] < 0 && S.da[i] > ba) { ba = S.da[i]; b = i; } return b; }
  function mainGauge() {
    const inm = D.gauges.filter((g) => g.u >= 0 && g.u <= 1 && g.v >= 0 && g.v <= 1 && g.seg >= 0 && g.seg < NIN);
    const pool = inm.filter((g) => g.inShed).length ? inm.filter((g) => g.inShed) : inm;
    return pool.sort((a, b) => S.da[b.seg] - S.da[a.seg])[0] || null;
  }
  const rot = (opts, k) => { const n = opts.length, s = ((k % n) + n) % n; return { opts: opts.slice(s).concat(opts.slice(0, s)), ok: (n - s) % n }; };
  const timesTxt = (r) => (lang === "es" ? `unas ${fmtN(r, 1)} veces` : `about ${fmtN(r, 1)} times`);
  const threeX = (r) => [r, Math.round(r / 4 * 10) / 10 || 0.1, Math.round(r * 4 * 10) / 10];     // the answer and two that are 4x off
  function flowsTypical(seg, months) {      // the page's typical-month flow at one stream (no what-if), then back as it was
    const st = W.state, keep = { mode: st.mode }, wi = JSON.stringify(WI), out = {};
    Object.assign(WI, { storm: 1, melt: 1, dry: 1, rel: {} });
    try { for (const m of months) { st.mode = m; W.refresh(); out[m] = st.Q[seg]; } } finally { Object.assign(WI, JSON.parse(wi)); st.mode = keep.mode; W.refresh(); }
    return out;
  }
  function buildTours() {
    const es_ = lang === "es", t = X(), tours = [], name = D.name, seaLbl = place(D.milestones[D.milestones.length - 1].label), outL = outletName();
    const top = highPoint(); const ms = mainSeg(); const stream0 = ms >= 0 ? D.names[S.n[ms]] || name : name; const G = mainGauge();
    const stream = !es_ && /River$/.test(stream0) ? `the ${stream0}` : stream0;
    const dropAt = (uv, lab) => () => { W.flyTo(uv); W.dropLeaf(uv[0], uv[1], lab); };
    const tripQ = (k) => () => {
      const L = W.state.leaf; if (!L) return null; const tr = W.travel(L.start, L.startF); const last = tr.ms[tr.ms.length - 1]; if (!last) return null;
      const tt = last.t + W.ovSec(L); const r = rot([W.fmtT(tt), W.fmtT(tt / 8), W.fmtT(tt * 8)], k);
      return { q: es_ ? `Más o menos, ¿cuánto tarda el viaje hasta ${seaLbl} con el caudal de hoy?` : `About how long does the trip to ${seaLbl} take at today's flow?`, opts: r.opts, ok: r.ok,
        why: es_ ? `El modelo dice ${W.fmtT(tt)} (estimación; suele acertar dentro de un factor de dos).` : `The model says ${W.fmtT(tt)} (an estimate, often within a factor of two).` };
    };
    // 1. from the highest ridge to the sea
    if (top) {
      const where = rot([seaLbl, es_ ? "el lago Klamath" : "Klamath Lake", es_ ? "el río Columbia" : "the Columbia River"], 1);
      tours.push({ id: "ridge", title: es_ ? "De la cresta más alta al mar" : "From the highest ridge to the sea", steps: [
        { t: es_ ? "El punto más alto" : "The highest ground", x: es_ ? `Este es el terreno más alto de la cuenca de ${name}, a unos ${W.UN.m(top.h)}. La lluvia y la nieve que caen dentro de la línea roja bajan hacia el mismo río.` : `This is the highest ground in the ${name} watershed, about ${W.UN.m(top.h)} up. Rain and snow that fall inside the red line all drain to the same river.`,
          act: () => W.flyTo(top.uv), q: () => ({ q: es_ ? "¿A dónde llega al final el agua de aquí?" : "Where does water from here end up?", opts: where.opts, ok: where.ok, why: es_ ? `Al ${outL} y luego al océano Pacífico en Gold Beach.` : `To ${outL}, then the Pacific Ocean at Gold Beach.` }) },
        { t: es_ ? "Suelta una hoja" : "Drop a leaf", x: es_ ? "La hoja baja por la ladera hasta el arroyo más cercano y luego sigue la corriente." : "The leaf runs downhill to the nearest stream, then rides the current.", act: dropAt(top.uv, es_ ? "Cresta más alta" : "Highest ridge"), q: tripQ(2) },
        { t: es_ ? "Vuela con la hoja" : "Fly along", x: es_ ? "Pulsa el botón para seguir la hoja en un vuelo hasta el final del mapa." : "Press the button to follow the leaf in a flythrough to the edge of the map.", fly: true },
      ] });
    }
    // 2. why the main stream runs low in late summer (typical February and August flows at the outlet, from this page)
    if (ms >= 0 && D.gauges.length) {
      const fl = flowsTypical(ms, [2, 8]); const ratio = fl[8] > 0 ? fl[2] / fl[8] : NaN;
      const rr = ratio >= 2 ? Math.round(ratio) : Math.round(ratio * 10) / 10;
      const ro = rot(threeX(rr).map(timesTxt), 2);
      const why = rot(es_ ? ["El deshielo y los manantiales de agua subterránea", "Tormentas de verano todos los días", "Agua que sube desde el océano"] : ["Snowmelt and springs fed by groundwater", "Summer thunderstorms every day", "Water flowing in from the ocean"], 1);
      const atUV = (() => { const [a, b] = W.segPts(ms); const k = (a + b) >> 1; return [W.XY[2 * k], W.XY[2 * k + 1]]; })();
      if (isFinite(ratio) && ratio > 0) tours.push({ id: "august", title: es_ ? `¿Por qué baja tanto ${stream} en agosto?` : `Why ${stream} runs low in August`, restore: true, steps: [
        { t: es_ ? "Febrero típico" : "A typical February", x: es_ ? `Así se ve ${stream} en un febrero típico: unos ${W.UN.q(fl[2])} cerca de la salida. El color de los ríos muestra el caudal.` : `This is ${stream} in a typical February: about ${W.UN.q(fl[2])} near the outlet. River colours show the flow.`, act: () => { W.flyTo(atUV); setFlowMode(2); } },
        { t: es_ ? "Agosto típico" : "A typical August", x: es_ ? `Y en un agosto típico: unos ${W.UN.q(fl[8])}.` : `And in a typical August: about ${W.UN.q(fl[8])}.`, act: () => setFlowMode(8),
          q: () => ({ q: es_ ? "¿Cuántas veces más agua pasa aquí en febrero que en agosto?" : "About how many times more water flows here in February than in August?", opts: ro.opts, ok: ro.ok, why: es_ ? `Unas ${fmtN(rr, 1)} veces (caudales mensuales típicos de esta página).` : `About ${fmtN(rr, 1)} times (this page's typical monthly flows).` }) },
        { t: es_ ? "¿Por qué?" : "Why?", x: es_ ? "Aquí casi toda la lluvia cae de noviembre a marzo; los veranos son secos. La nieve se derrite a principios del verano, y en agosto canales y bombas toman agua para granjas y pueblos." : "Here most rain falls from November to March, and summers are dry. Snow melts by early summer, and in August canals and pumps take water for farms and towns.",
          q: () => ({ q: es_ ? "¿Qué mantiene algo de agua en los arroyos en verano?" : "What keeps some water in the creeks in summer?", opts: why.opts, ok: why.ok, why: es_ ? "La nieve que se derrite y el agua subterránea que sale por manantiales." : "Melting snow and groundwater seeping out through springs." }) },
      ] });
    }
    // 3. a flood day: January 1, 1997 (USGS daily means checked 12 4 26)
    const gp = D.gauges.find((g) => g.id === "14361500"); const gpN = gp && gp.n && gp.n[1] > 0 ? gp.n[1] : 0;
    if (gpN) {
      const r = Math.round(69000 / gpN * 10) / 10; const ro = rot(threeX(r).map(timesTxt), 1);
      const fs = rot(es_ ? ["Más rápido", "Más lento", "Igual"] : ["Faster", "Slower", "The same"], 2);
      const dropUV = G ? [G.u, G.v] : top ? top.uv : null;
      tours.push({ id: "flood", title: es_ ? "Un día de crecida: 1 de enero de 1997" : "A flood day: January 1, 1997", restore: true, steps: [
        { t: es_ ? "Año Nuevo de 1997" : "New Year's Day 1997", x: es_ ? `Lluvia tibia sobre nieve llenó los ríos. El mapa carga los caudales medidos ese día (USGS). El Rogue en Grants Pass promedió ${W.UN.q(69000)} y Bear Creek en Medford ${W.UN.q(10900)}.` : `Warm rain on snow filled the rivers. The map loads the flows measured that day (USGS). The Rogue at Grants Pass averaged ${W.UN.q(69000)} and Bear Creek at Medford ${W.UN.q(10900)}.`,
          act: () => loadDay("1997-01-01"), q: () => ({ q: es_ ? `Un enero típico en Grants Pass lleva unos ${W.UN.q(gpN)}. ¿Cuántas veces más llevó ese día?` : `A typical January at Grants Pass carries about ${W.UN.q(gpN)}. About how many times more was that?`, opts: ro.opts, ok: ro.ok, why: es_ ? `Unas ${fmtN(r, 1)} veces la media de enero de 1991-2020 (${W.UN.q(gpN)}).` : `About ${fmtN(r, 1)} times the 1991-2020 January mean (${W.UN.q(gpN)}).` }) },
        { t: es_ ? "Una hoja en la crecida" : "A leaf in the flood", x: es_ ? "Suelta una hoja y mira su tiempo de viaje con los caudales de ese día." : "Drop a leaf and look at its travel time with that day's flows.", act: dropUV ? dropAt(dropUV, es_ ? "Crecida de 1997" : "1997 flood") : null,
          q: () => ({ q: es_ ? "En una crecida, ¿la hoja viaja más rápido o más lento que de costumbre?" : "In a flood, does the leaf travel faster or slower than usual?", opts: fs.opts, ok: fs.ok, why: es_ ? "Más rápido: el agua corre más cuando el río va crecido (ver Métodos)." : "Faster: water moves faster when the river is high (see Methods)." }) },
      ] });
    }
    // 4. how a stream gauge works
    if (G) {
      const cfsQ = rot(es_ ? ["Pies cúbicos de agua por segundo", "Pies de profundidad del cauce", "Peces contados por semana"] : ["Cubic feet of water per second", "Feet of channel depth", "Fish counted per week"], 1);
      const band = rot(es_ ? ["Lo normal para esas fechas en años pasados", "El nivel de inundación", "La lluvia de ayer"] : ["What is normal for those dates in past years", "The flood level", "Yesterday's rain"], 2);
      tours.push({ id: "gauge", title: es_ ? "Cómo funciona una estación de aforo" : "How a stream gauge works", steps: [
        { t: G.name.replace(/, (OR|CA)$/, ""), x: es_ ? "Una estación del USGS mide la altura del agua cada 15 minutos. Con mediciones a mano de vez en cuando, convierte la altura en caudal: cuánta agua pasa cada segundo." : "A USGS gauge measures the water's height every 15 minutes. With hand measurements now and then, it turns height into flow: how much water passes each second.",
          act: () => W.flyTo([G.u, G.v]), q: () => ({ q: es_ ? "¿Qué significa cfs?" : "What does cfs mean?", opts: cfsQ.opts, ok: cfsQ.ok, why: es_ ? "Pies cúbicos por segundo: 1 cfs son unos 28 litros por segundo." : "Cubic feet per second: 1 cfs is about 7.5 gallons every second." }) },
        { t: es_ ? "Los últimos 7 días" : "The last 7 days", x: es_ ? "La gráfica muestra las lecturas recientes. La sombra azul es la mitad central de los años pasados para cada fecha." : "The chart shows recent readings. The blue shading is the middle half of past years for each date.",
          act: () => openGauge(G.id), q: () => ({ q: es_ ? "¿Qué muestra la sombra azul?" : "What does the blue shading show?", opts: band.opts, ok: band.ok, why: es_ ? "Lo normal: entre los percentiles 25 y 75 de las medias diarias de años pasados." : "Normal: the 25th to 75th percentile of past years' daily means." }) },
      ] });
    }
    // 5. Rogue page: from Crater Lake's rim to the sea
    if (D.key === "rogue") {
      const rim = highPoint([-122.108, 42.94], 9);
      if (rim) {
        const cq = rot(es_ ? ["No: el lago no tiene río de salida; pierde agua por evaporación y filtración", "Sí, por una cascada", "Sí, por un túnel"] : ["No: the lake has no outlet stream; it loses water to evaporation and seepage", "Yes, over a waterfall", "Yes, through a tunnel"], 1);
        tours.push({ id: "crater", title: es_ ? "Del borde del lago Crater al mar" : "From Crater Lake's rim to the sea", steps: [
          { t: es_ ? "Junto al borde del lago Crater" : "Near Crater Lake's rim", x: es_ ? `El Rogue nace cerca del lago Crater. Este punto junto al borde, a unos ${W.UN.m(rim.h)}, está dentro de la cuenca del Rogue.` : `The Rogue begins near Crater Lake. This spot near the rim, about ${W.UN.m(rim.h)} up, is inside the Rogue watershed.`,
            act: () => W.flyTo(rim.uv), q: () => ({ q: es_ ? "¿Sale el agua del lago Crater al Rogue por un arroyo?" : "Does Crater Lake's water flow out to the Rogue in a stream?", opts: cq.opts, ok: cq.ok, why: es_ ? "No. El lago se llena con lluvia y nieve y pierde agua por evaporación y filtración." : "No. Rain and snow fill the lake; it loses water to evaporation and seepage." }) },
          { t: es_ ? "Una hoja desde el borde" : "A leaf from the rim", x: es_ ? "La hoja cae por fuera del borde y baja hacia el Rogue." : "The leaf falls on the outer slope of the rim and heads down to the Rogue.", act: dropAt(rim.uv, es_ ? "Borde del lago Crater" : "Crater Lake rim"), q: tripQ(1) },
          { t: es_ ? "Vuela hasta el mar" : "Fly to the sea", x: es_ ? "Sigue la hoja por todo el Rogue hasta Gold Beach." : "Follow the leaf down the whole Rogue to Gold Beach.", fly: true },
        ] });
      }
    }
    return tours;
  }
  const toursHTML = () => { const t = X(); let tours = []; try { tours = TOURS(); } catch (e) { /* none */ } return `<p class="small">${esc(t.toursIntro)}</p>` + tours.map((x, k) => `<div class="row"><button type="button" data-tour="${k}">${esc(x.title)}</button></div>`).join(""); };
  let tourCache = null;
  const TOURS = () => { if (!tourCache || tourCache.lang !== lang) tourCache = { lang, list: buildTours() }; return tourCache.list; };
  LANGF.unshift(() => { tourCache = null; });
  function wireTours() { const box = $("xd-tours"); if (box) box.addEventListener("click", (e) => { const b = e.target && e.target.closest ? e.target.closest("button[data-tour]") : null; if (b) tourOpen(+b.dataset.tour); }); }
  function tourOpen(k) {
    const tours = TOURS(); if (!tours[k]) return false;
    Object.assign(TR, { tour: tours[k], k, i: 0, prev: { mode: W.state.mode, past: !!W.state.past } });
    openX(false); runStep(); return true;
  }
  function runStep() {
    const s = TR.tour.steps[TR.i]; TR.ans = null; TR.q = null;
    try { if (s.act) s.act(); } catch (e) { /* a step that cannot run still shows its text */ }
    try { TR.q = s.q ? s.q() : null; } catch (e) { TR.q = null; }
    drawTour();
  }
  function tourEnd() {
    const T0 = TR.tour; TR.tour = null; tourbox.hidden = true;
    if (T0 && T0.restore && TR.prev) setFlowMode(TR.prev.past ? "live" : TR.prev.mode);
  }
  function drawTour() {
    if (!TR.tour) { tourbox.hidden = true; return; }
    const t = X(), T0 = TR.tour, s = T0.steps[TR.i], n = T0.steps.length; tourbox.hidden = false;
    if (TR.q === undefined) TR.q = null;
    const q = TR.q;
    tourbox.innerHTML = `<p class="small">${esc(T0.title)} · ${esc(t.tourOf(TR.i + 1, n))}</p><h2>${esc(s.t)}</h2><p>${esc(s.x)}</p>` +
      (q ? `<fieldset><legend>${esc(q.q)}</legend><div class="opts">${q.opts.map((o, j) => `<button type="button" data-ans="${j}" aria-pressed="${TR.ans === j}">${esc(o)}</button>`).join("")}</div></fieldset>` +
        (TR.ans !== null ? `<p role="status"><b>${esc(TR.ans === q.ok ? t.right : t.wrong)}</b> ${esc(q.why)}</p>` : "") : "") +
      (s.fly ? `<div class="row"><button type="button" id="tourfly">${esc(t.flyBtn)}</button></div>` : "") +
      `<div class="row"><button type="button" id="tourback"${TR.i ? "" : " disabled"}>${esc(t.back)}</button><button type="button" id="tournext">${esc(TR.i < n - 1 ? t.next : t.finish)}</button><button type="button" id="tourexit">${esc(t.exitT)}</button></div>`;
    tourbox.querySelectorAll("button[data-ans]").forEach((b) => b.addEventListener("click", () => { TR.ans = +b.dataset.ans; drawTour(); }));
    const fb = $("tourfly"); if (fb) fb.addEventListener("click", () => start());
    $("tourback").addEventListener("click", () => { if (TR.i > 0) { TR.i--; runStep(); } });
    $("tournext").addEventListener("click", () => { if (TR.i < n - 1) { TR.i++; runStep(); } else tourEnd(); });
    $("tourexit").addEventListener("click", tourEnd);
  }
  function tourAnswer(j) { if (!TR.q) return null; TR.ans = j; drawTour(); return j === TR.q.ok; }
  function tourNext() { if (!TR.tour) return false; if (TR.i < TR.tour.steps.length - 1) { TR.i++; runStep(); return true; } tourEnd(); return false; }

  // ---------- 13. Buildings (v2.7, 12 4 26): USA Structures footprints (FEMA / ORNL, CC BY 4.0) as 3D blocks near the camera ----------
  // Side files next to the pages: buildings/<key>/index.json and buildings/<key>/<ix>_<iy>.json (scripts/fetch_buildings.py
  // docstring has the format). A page without them (offline copy, archive, file://) shows no Buildings switch and nothing
  // changes. Tiles load only when the camera is within BL.near km of its target (zoomed into a town): tiles within R of the
  // target, nearest first, within the triangle budget (phones 250k, desktop 900k), a hard cap: never more triangles drawn,
  // farther tiles give way, a tile that alone is over is thinned to the buildings nearest the target; tiles beyond 1.6 R are
  // dropped. One merged mesh per tile, flat colours by use with baked wall shading (no lights, no shadows). Base at the
  // lowest map-terrain point under the footprint (the drawn triangles, not the bilinear DEM, so no building floats);
  // heights are estimates (use and size), drawn x HX = the terrain exaggeration, at most 2. Tap a building: card and
  // "where does my roof's rain go" (dropLeaf from a point on the roof, then the normal downhill run, route and flythrough).
  // Engine hook used: HOOKS.tap (a tap on a building opens the card instead of dropping a leaf).
  const BTX = {
    en: { sw: "Buildings", swT: "3D buildings when zoomed into a town (USA Structures; heights estimated)", h: (c) => `${c} building`, use: "Use", ht: "Height (estimated)",
      st: (n) => `about ${n} ${n === 1 ? "storey" : "storeys"}`, area: "Footprint", go: "Where does my roof's rain go?", close: "Close", roof: "Roof of this building",
      note: "Heights are estimates from building use and size. The leaf follows the land downhill from the roof; real roofs drain through gutters and storm drains, which often reach the creek sooner.",
      out: "Rain on this roof drains to another watershed.", src: "Building footprints", cls: ["Residential", "Commercial", "Industrial", "Government", "Education", "Assembly", "Agriculture", "Utility and misc.", "Unclassified"] },
    es: { sw: "Edificios", swT: "Edificios en 3D al acercarse a un pueblo (USA Structures; alturas estimadas)", h: (c) => `Edificio: ${c.toLowerCase()}`, use: "Uso", ht: "Altura (estimada)",
      st: (n) => `unos ${n} ${n === 1 ? "piso" : "pisos"}`, area: "Planta", go: "¿Adónde va la lluvia de mi techo?", close: "Cerrar", roof: "Techo de este edificio",
      note: "Las alturas son estimaciones según el uso y el tamaño. La hoja sigue el terreno cuesta abajo desde el techo; los techos reales desaguan por canaletas y alcantarillas pluviales, que suelen llegar antes al arroyo.",
      out: "La lluvia de este techo va a otra cuenca.", src: "Huellas de edificios", cls: ["Residencial", "Comercial", "Industrial", "Gobierno", "Educación", "Reunión", "Agrícola", "Servicios y otros", "Sin clasificar"] },
  };
  const BT = () => BTX[lang];
  const phoneish = () => narrow() || !!(window.matchMedia && matchMedia("(any-pointer: coarse)").matches);
  const HX = Math.min(VEX, 2);
  const BL = { idx: null, have: null, on: true, base: `buildings/${D.key}/`, tiles: new Map(), triN: new Map(), group: null, q: [], inflight: 0, t: 1, sel: null, roof: null, keep: [],
    near: 6, budget: () => (phoneish() ? 250000 : 900000), radius: (d) => clamp(d * 1.1, 1, phoneish() ? 3 : 5), maxFetch: 4, buildMs: () => (phoneish() ? 4 : 6),
    src: (url) => fetch(url).then((r) => (r.ok ? r.json() : null)), near0: W.camera.near, minD0: W.controls.minDistance };
  try { const s = localStorage.getItem("wsBld"); if (s === "0") BL.on = false; } catch (e) { /* storage blocked */ }
  // sRGB colours, soft, by use class (index.json "classes"), stored linear for the sRGB output
  const BCOL = [[222, 205, 172], [168, 190, 214], [186, 172, 194], [156, 200, 194], [230, 212, 150], [218, 172, 176], [182, 204, 150], [186, 186, 186], [204, 198, 188]]
    .map((c) => c.map((x) => Math.pow(x / 255, 2.2)));
  // ground of the drawn terrain: the same two triangles per cell as THREE.PlaneGeometry (a,b,d and b,c,d)
  function meshH(u, v) {
    const x = clamp(u, 0, 1) * (MW - 1), y = clamp(v, 0, 1) * (MH - 1);
    const x0 = Math.min(Math.floor(x), MW - 2), y0 = Math.min(Math.floor(y), MH - 2), fx = x - x0, fy = y - y0;
    const n = (c, r) => W.heightUV(c / (MW - 1), r / (MH - 1));
    const a = n(x0, y0), b = n(x0, y0 + 1), c = n(x0 + 1, y0 + 1), d = n(x0 + 1, y0);
    return fx + fy <= 1 ? a + (d - a) * fx + (b - a) * fy : c + (b - c) * (1 - fx) + (d - c) * (1 - fy);
  }
  // one tile file -> [{h (m), c (class), p: [x0, y0, x1, y1, ...] page meters from the NW corner}]
  function decodeTile(J, idx) {
    const q = idx.q_m, T = idx.tile_m, ox = J.t[0] * T, oy = J.t[1] * T, out = [];
    for (const r of J.b) {
      const p = new Float64Array(r.length - 2); let x = r[2], y = r[3]; p[0] = ox + x * q; p[1] = oy + y * q;
      for (let k = 4; k < r.length; k += 2) { x += r[k]; y += r[k + 1]; p[k - 2] = ox + x * q; p[k - 1] = oy + y * q; }
      out.push({ h: r[0] / 10, c: r[1], p });
    }
    return out;
  }
  const ringArea = (p) => { let a = 0; const n = p.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; } return a / 2; };
  function insideRing(p, x, y) {
    let ins = false; const n = p.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) { const xi = p[2 * i], yi = p[2 * i + 1], xj = p[2 * j], yj = p[2 * j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins; }
    return ins;
  }
  function roofTris(p) {               // index triples into the ring
    const n = p.length / 2; if (n < 3) return [];
    let sgn = 0, convex = true;
    for (let i = 0; i < n && convex; i++) {
      const a = i, b = (i + 1) % n, c = (i + 2) % n;
      const cr = (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * b + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * b]);
      if (Math.abs(cr) > 1e-9) { const s = Math.sign(cr); if (!sgn) sgn = s; else if (s !== sgn) convex = false; }
    }
    if (convex) { const t = []; for (let i = 1; i < n - 1; i++) t.push([0, i, i + 1]); return t; }
    const pts = []; for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(p[2 * i], p[2 * i + 1]));
    try { return THREE.ShapeUtils.triangulateShape(pts, []); } catch (e) { const t = []; for (let i = 1; i < n - 1; i++) t.push([0, i, i + 1]); return t; }
  }
  // a point on the roof for the leaf: the area centroid if it is inside, else the centre of the biggest roof triangle
  function roofPoint(b) {
    const p = b.p, n = p.length / 2; let A = 0, cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, cr = p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; A += cr; cx += (p[2 * i] + p[2 * j]) * cr; cy += (p[2 * i + 1] + p[2 * j + 1]) * cr; }
    if (Math.abs(A) > 1e-9) { cx /= 3 * A; cy /= 3 * A; if (insideRing(p, cx, cy)) return [cx, cy]; }
    let best = null, ba = -1;
    for (const [a, b2, c] of roofTris(p)) {
      const ar = Math.abs((p[2 * b2] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b2 + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]));
      if (ar > ba) { ba = ar; best = [(p[2 * a] + p[2 * b2] + p[2 * c]) / 3, (p[2 * a + 1] + p[2 * b2 + 1] + p[2 * c + 1]) / 3]; }
    }
    return best || [p[0], p[1]];
  }
  const pmUV = (x, y) => [x / (D.wkm * 1000), y / (D.hkm * 1000)];
  // merged geometry for one tile: walls (2 triangles per edge) and a flat roof; per-building base and roof height kept for picking and tests
  // cap (optional): at most this many triangles; over it the tile is thinned to the buildings nearest `near` (page meters)
  function prepTile(J, idx) {          // decoded buildings, roof triangles and the exact triangle count, before any geometry
    const B = decodeTile(J, idx), roofs = B.map((b) => roofTris(b.p));
    let full = 0; const tb = B.map((b, i) => b.p.length + roofs[i].length);     // 2 per edge = p.length / 2 * 2, plus the roof
    for (const n of tb) full += n;
    return { B, roofs, tb, full };
  }
  function buildTile(J, idx, cap, near, pre) {
    const pr = pre || prepTile(J, idx), tb = pr.tb, full = pr.full; let B = pr.B, roofs = pr.roofs;
    if (cap !== undefined && full > cap) {
      const [nx, ny] = near || [0, 0], ord = B.map((b, i) => i).sort((a, b) => Math.hypot(B[a].p[0] - nx, B[a].p[1] - ny) - Math.hypot(B[b].p[0] - nx, B[b].p[1] - ny));
      const ok = new Uint8Array(B.length); let s = 0;
      for (const i of ord) if (s + tb[i] <= cap) { ok[i] = 1; s += tb[i]; }
      roofs = roofs.filter((r, i) => ok[i]); B = B.filter((b, i) => ok[i]);
    }
    const nb = B.length; let tris = 0;
    for (let i = 0; i < nb; i++) tris += B[i].p.length + roofs[i].length;
    const pos = new Float32Array(tris * 9), col = new Uint8Array(tris * 9), tri0 = new Uint32Array(nb + 1), base = new Float32Array(nb), top = new Float32Array(nb);
    const hw = D.wkm / 2, hh = D.hkm / 2; let o = 0, t = 0;
    const put = (x, y, z, c) => { pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2]; o += 3; };
    for (let i = 0; i < nb; i++) {
      const b = B[i], p = b.p, n = p.length / 2; tri0[i] = t;
      let gmin = Infinity, gmax = -Infinity;
      for (let k = 0; k < n; k++) { const [u, v] = pmUV(p[2 * k], p[2 * k + 1]); const g = meshH(u, v); if (g < gmin) gmin = g; if (g > gmax) gmax = g; }
      const y0 = (gmin - 0.5) / 1000 * VEX, y1 = gmax / 1000 * VEX + b.h * HX / 1000; base[i] = y0; top[i] = y1;
      const ccw = ringArea(p) > 0 ? 1 : -1, cl = BCOL[b.c] || BCOL[8];
      const roofC = cl.map((x) => Math.round(255 * Math.min(1, x * 1.05)));
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n, xa = p[2 * k] / 1000 - hw, za = p[2 * k + 1] / 1000 - hh, xb = p[2 * j] / 1000 - hw, zb = p[2 * j + 1] / 1000 - hh;
        const dx = xb - xa, dz = zb - za, L = Math.hypot(dx, dz) || 1, nx = ccw * dz / L, nz = -ccw * dx / L;
        const sh = 0.55 + 0.4 * Math.max(0, -0.707 * nx - 0.707 * nz);    // light from the north-west
        const c = cl.map((x) => Math.round(255 * x * sh));
        put(xa, y0, za, c); put(xb, y0, zb, c); put(xb, y1, zb, c);
        put(xa, y0, za, c); put(xb, y1, zb, c); put(xa, y1, za, c); t += 2;
      }
      for (const [a, b2, c] of roofs[i]) { for (const k of [a, b2, c]) put(p[2 * k] / 1000 - hw, y1, p[2 * k + 1] / 1000 - hh, roofC); t++; }
    }
    tri0[nb] = t;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3, true));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    return { B, geo, tris: t, full, thin: t < full, tri0, base, top, bytes: pos.byteLength + col.byteLength };
  }
  let BMAT = null;
  const bmat = () => BMAT || (BMAT = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  function tileDist(ix, iy, cx, cz) {        // km from (cx, cz) (km from the NW corner) to the tile's square
    const T = BL.idx.tile_m / 1000, x0 = ix * T, z0 = iy * T;
    return Math.hypot(Math.max(x0 - cx, 0, cx - x0 - T), Math.max(z0 - cz, 0, cz - z0 - T));
  }
  function bldUnload(k) {
    const t = BL.tiles.get(k); if (!t) return;
    if (t.mesh) { BL.group.remove(t.mesh); t.mesh.geometry.dispose(); }
    if (BL.sel && BL.sel.t === t) bldDeselect();
    BL.tiles.delete(k);
  }
  function bldState() {
    const tg = W.controls.target, d = W.camera.position.distanceTo(tg);
    return { tg, d, active: !!BL.idx && BL.on && d < BL.near, cx: tg.x + D.wkm / 2, cz: tg.z + D.hkm / 2, R: BL.radius(d) };
  }
  // pick the tiles to show, start their downloads, drop the far ones
  function bldUpdate() {
    if (!BL.idx) return;
    const s = bldState(), budget = BL.budget(), T = BL.idx.tile_m / 1000; const want = [];
    if (s.active) {
      for (let ix = Math.floor((s.cx - s.R) / T); ix <= Math.floor((s.cx + s.R) / T); ix++)
        for (let iy = Math.floor((s.cz - s.R) / T); iy <= Math.floor((s.cz + s.R) / T); iy++) {
          const k = `${ix}_${iy}`, e = BL.have.get(k); if (!e) continue;
          const dd = tileDist(ix, iy, s.cx, s.cz); if (dd <= s.R) want.push({ k, ix, iy, dd, est: e[0] * 16 });
        }
      want.sort((a, b) => a.dd - b.dd);
    }
    // tiles to keep, nearest first, by their real triangle count once built (BL.triN), else the estimate; the nearest always
    // (bldBuild thins it if it alone is over the budget)
    let sum = 0; const keep = new Set();
    for (const w of want) { const n = BL.triN.get(w.k) || w.est; if (sum + n > budget && keep.size) break; sum += n; keep.add(w.k); }
    BL.keep = want.filter((w) => keep.has(w.k));
    // drop: everything when off or zoomed out; else tiles not kept beyond 1.6 R, then the farthest while over budget
    const loaded = [...BL.tiles.entries()].map(([k, t]) => ({ k, t, dd: tileDist(t.ix, t.iy, s.cx, s.cz) })).sort((a, b) => b.dd - a.dd);
    let tot = loaded.reduce((a, x) => a + (x.t.tris || 0), 0);
    for (const x of loaded) {
      if (keep.has(x.k)) continue;
      if (!s.active || x.dd > 1.6 * s.R || tot > budget || x.t.st === "held") { tot -= x.t.tris || 0; bldUnload(x.k); }
    }
    // hard cap (the budget may have dropped, e.g. desktop -> phone): the farthest go, kept or not
    for (const x of loaded) { if (tot <= budget) break; if (BL.tiles.get(x.k) === x.t && x.t.tris) { tot -= x.t.tris; bldUnload(x.k); } }
    // kept tiles waiting for room (held), or thinned while full ones now fit: build again
    for (const w of BL.keep) {
      const t = BL.tiles.get(w.k); if (!t || !t.J || BL.q.includes(t)) continue;
      if (t.st === "held" || (t.thin && budget - tot >= t.full - t.tris)) { if (t.st === "held") t.st = "queued"; BL.q.push(t); }
    }
    for (const w of BL.keep) {
      if (BL.inflight >= BL.maxFetch) break;
      if (BL.tiles.has(w.k)) continue;
      const t = { k: w.k, ix: w.ix, iy: w.iy, st: "loading", tris: 0 }; BL.tiles.set(w.k, t); BL.inflight++;
      let pr; try { pr = Promise.resolve(BL.src(`${BL.base}${w.k}.json`)); } catch (e) { pr = Promise.resolve(null); }
      pr.then((J) => { BL.inflight--; if (BL.tiles.get(w.k) !== t) return; if (!J || !J.b) { t.st = "failed"; return; } t.st = "queued"; t.J = J; BL.q.push(t); })
        .catch(() => { BL.inflight--; t.st = "failed"; });
    }
    if (BL.group) BL.group.visible = s.active;
  }
  const readyTris = () => { let n = 0; for (const t of BL.tiles.values()) if (t.mesh) n += t.tris; return n; };
  // build queued tiles, a few milliseconds per frame (at least one tile). The triangle budget is a hard cap here, where
  // meshes enter the scene: farther tiles make room for nearer ones; a tile that still does not fit is thinned to the
  // buildings nearest the camera target, or held (kept, not drawn) until there is room.
  function bldBuild(limitMs) {
    const t0 = performance.now(); let n = 0;
    while (BL.q.length && (n === 0 || performance.now() - t0 < limitMs)) {
      const t = BL.q.shift(); if (BL.tiles.get(t.k) !== t || !t.J) continue;
      const budget = BL.budget(), s = bldState(), dd = tileDist(t.ix, t.iy, s.cx, s.cz);
      const pre = prepTile(t.J, BL.idx); BL.triN.set(t.k, pre.full);
      let used = readyTris() - (t.mesh ? t.tris : 0);
      if (used + pre.full > budget) {
        const far = [...BL.tiles.values()].filter((x) => x !== t && x.mesh).map((x) => ({ x, d: tileDist(x.ix, x.iy, s.cx, s.cz) })).filter((o) => o.d > dd).sort((a, b) => b.d - a.d);
        for (const o of far) { if (used + pre.full <= budget) break; used -= o.x.tris; bldUnload(o.x.k); }
      }
      const cap = budget - used;
      if (t.mesh && cap <= t.tris) continue;                    // a thinned tile with no more room: keep it as it is
      if (cap <= 0) { t.st = "held"; continue; }
      const r = buildTile(t.J, BL.idx, cap, [s.cx * 1000, s.cz * 1000], pre);
      if (!r.tris) { r.geo.dispose(); if (!t.mesh) t.st = "held"; continue; }
      if (t.mesh) { if (BL.sel && BL.sel.t === t) bldDeselect(); BL.group.remove(t.mesh); t.mesh.geometry.dispose(); }
      Object.assign(t, r, { st: "ready" }); if (!r.thin) t.J = null;   // a thinned tile keeps its data to fill in later
      t.mesh = new THREE.Mesh(r.geo, bmat()); t.mesh.userData.tile = t; t.mesh.matrixAutoUpdate = false; BL.group.add(t.mesh); n++;
    }
    return n;
  }
  function bldFrame(dt) {
    if (!BL.idx) return;
    BL.t += dt || 0;
    if (BL.t >= 0.2) { BL.t = 0; bldUpdate(); }
    if (BL.q.length) bldBuild(BL.buildMs());
    // close to the ground the near plane comes in, so walls are not cut away
    const d = W.camera.position.distanceTo(W.controls.target), nn = Math.min(BL.near0, Math.max(d / 25, 0.003));
    if (Math.abs(nn - W.camera.near) > W.camera.near * 0.05) { W.camera.near = nn; W.camera.updateProjectionMatrix(); }
  }
  function bldStats() {
    let tiles = 0, tris = 0, bytes = 0, n = 0;
    for (const t of BL.tiles.values()) if (t.st === "ready") { tiles++; tris += t.tris; bytes += t.bytes; n += t.B.length; }
    const s = BL.idx ? bldState() : null;
    return { on: BL.on, active: !!(s && s.active), tiles, buildings: n, tris, gpuMB: +(bytes / 1e6).toFixed(2), queued: BL.q.length, inflight: BL.inflight, R: s ? +s.R.toFixed(2) : 0, d: s ? +s.d.toFixed(2) : 0, budget: BL.budget() };
  }
  // ---- tap, card, roof drop ----
  const bray = new THREE.Raycaster(), bndc = new THREE.Vector2();
  let TERR = null;
  function bldPick(clientX, clientY) {
    if (!BL.group || !BL.group.visible || !BL.group.children.length) return null;
    const cv = W.renderer.domElement, r = cv.getBoundingClientRect();
    bndc.set((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1); bray.setFromCamera(bndc, W.camera);
    const hit = bray.intersectObjects(BL.group.children, false)[0]; if (!hit) return null;
    TERR = TERR || W.scene.children.find((o) => o.isMesh && o.geometry && o.geometry.type === "PlaneGeometry");
    if (TERR) { const g = bray.intersectObject(TERR, false)[0]; if (g && g.distance < hit.distance - 0.002) return null; }   // a hill is in front
    const t = hit.object.userData.tile, f = hit.faceIndex; let lo = 0, hi = t.B.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t.tri0[m] <= f) lo = m; else hi = m - 1; }
    return { t, i: lo };
  }
  let SELL = null;
  const bcard = mkEl("section", "bldcard", "box"); bcard.hidden = true; bcard.setAttribute("aria-live", "polite"); stage.appendChild(bcard);
  function bldDeselect() { if (SELL) { W.scene.remove(SELL); SELL.geometry.dispose(); SELL = null; } BL.sel = null; bcard.hidden = true; }
  function bldSelect(sel) {
    bldDeselect(); BL.sel = sel; const b = sel.t.B[sel.i], p = b.p, n = p.length / 2, y1 = sel.t.top[sel.i] + 0.0006, y0 = sel.t.base[sel.i];
    const v = []; const hw = D.wkm / 2, hh = D.hkm / 2;
    for (let k = 0; k < n; k++) { const j = (k + 1) % n; const xa = p[2 * k] / 1000 - hw, za = p[2 * k + 1] / 1000 - hh; v.push(xa, y1, za, p[2 * j] / 1000 - hw, y1, p[2 * j + 1] / 1000 - hh, xa, y0, za, xa, y1, za); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    SELL = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffd23f })); W.scene.add(SELL);
    drawBCard();
  }
  const css3 = document.createElement("style");
  css3.textContent = `#bldcard { position: absolute; inset: auto auto .6rem .6rem; inline-size: min(20rem, calc(100% - 1.2rem)); z-index: 5; font-size: .92rem; }
    #bldcard h2 { font-size: 1rem; margin: 0 0 .2rem; } #bldcard dl { margin: .2rem 0; display: grid; grid-template-columns: auto 1fr; gap: .1rem .6rem; } #bldcard dt { color: var(--muted); } #bldcard dd { margin: 0; }
    body.flying #bldcard { display: none !important; }
    @media (max-width: 40em) { #bldcard { position: fixed; inset: auto 0 0 0; inline-size: auto; border-radius: .9rem .9rem 0 0; z-index: 6; } }`;
  document.head.appendChild(css3);
  function bldInfo(sel) {
    const b = sel.t.B[sel.i], a = Math.abs(ringArea(b.p));
    return { cls: b.c, name: (BL.idx.classes || [])[b.c] || "Unclassified", h: b.h, storeys: Math.max(1, Math.round(b.h / 3.2)), area: a };
  }
  function drawBCard() {
    if (!BL.sel) { bcard.hidden = true; return; }
    const t = BT(), I = bldInfo(BL.sel), cn = t.cls[I.cls] || t.cls[8];
    const ar = W.US ? `${fmtN(I.area * 10.7639)} sq ft` : `${fmtN(I.area)} m²`;
    bcard.innerHTML = `<div class="panelhead"><h2>${esc(t.h(cn))}</h2><button type="button" id="bldclose">${esc(t.close)}</button></div>
      <dl><dt>${esc(t.use)}</dt><dd>${esc(cn)}</dd><dt>${esc(t.ht)}</dt><dd>${esc(W.UN.m(I.h))}, ${esc(t.st(I.storeys))}</dd><dt>${esc(t.area)}</dt><dd>${esc(ar)}</dd></dl>
      <div class="row"><button type="button" id="bldgo">${esc(t.go)}</button></div><p class="small" id="bldmsg" role="status">${esc(t.note)}</p>`;
    bcard.hidden = false;
    $("bldclose").addEventListener("click", bldDeselect);
    $("bldgo").addEventListener("click", () => roofDrop());
  }
  // drop a leaf from the selected roof: the normal downhill run to the creek, then the route (flythrough works from it)
  function roofDrop(sel) {
    sel = sel || BL.sel; if (!sel) return false;
    const [x, y] = roofPoint(sel.t.B[sel.i]), [u, v] = pmUV(x, y);
    if (W.insideBoundary && !W.insideBoundary(u, v)) { const m = $("bldmsg"); if (m) m.textContent = BT().out; return false; }
    BL.roof = { u, v, x, y, sel };
    W.dropLeaf(u, v, BT().roof); bcard.hidden = true;
    return true;
  }
  if (W.HOOKS.tap) W.HOOKS.tap.push((ev) => {
    if (!BL.on || F) return false;
    const s = bldPick(ev.clientX, ev.clientY); if (!s) { if (BL.sel) bldDeselect(); return false; }
    bldSelect(s); return true;
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && BL.sel) bldDeselect(); });
  // ---- switch and source line, once the index is there ----
  function bldUI() {
    const t = BT(); let lab = $("bldlab");
    if (!lab || !lab.parentNode) {
      lab = mkEl("label", "bldlab", "check"); const cb = mkEl("input", "showbuildings"); cb.type = "checkbox"; cb.checked = BL.on;
      const sp = mkEl("span", "bldsw"); lab.appendChild(cb); lab.appendChild(sp);
      cb.addEventListener("change", () => { BL.on = !!cb.checked; try { localStorage.setItem("wsBld", BL.on ? "1" : "0"); } catch (e) { /* storage blocked */ } if (!BL.on) bldDeselect(); bldUpdate(); });
      const cc = $("showcanals"), cl = cc && cc.parentNode, host = cl && cl.parentNode;
      if (host && host.insertBefore) host.insertBefore(lab, cl.nextSibling || null); else { const p = $("panel"); if (p) p.appendChild(lab); }
      const ver = $("version"), foot = ver && ver.closest ? ver.closest("footer") : null;
      if (foot) { const ps = mkEl("p", "bldsrc"); foot.appendChild(ps); }
    }
    const sp = $("bldsw"); if (sp) sp.textContent = " " + t.sw; lab.title = t.swT;
    const ps = $("bldsrc");
    if (ps && BL.idx) ps.innerHTML = `${esc(t.src)}: ${W.A("https://www.arcgis.com/home/item.html?id=0ec8512ad21e4bb987d7e848d14e7e24", "USA Structures")}, FEMA Geospatial Response Office and Oak Ridge National Laboratory (ORNL), ${W.A("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")}. ${lang === "es" ? "Simplificadas y cuantizadas; alturas estimadas según el uso y el tamaño." : "Simplified and quantized; heights estimated from building use and size."}`;
  }
  function bldInit(idx) {
    if (!idx || !Array.isArray(idx.tiles) || !(idx.tile_m > 0)) return false;
    BL.idx = idx; BL.have = new Map(idx.tiles.map((r) => [`${r[0]}_${r[1]}`, [r[2], r[3]]]));
    if (!BL.group) { BL.group = new THREE.Group(); BL.group.name = "buildings"; W.scene.add(BL.group); }
    W.controls.minDistance = Math.min(BL.minD0, 0.25);      // let the camera come down to street level
    bldUI(); BL.t = 1;
    return true;
  }
  LANGF.push(() => { if (BL.idx) bldUI(); if (BL.sel && !bcard.hidden) drawBCard(); });
  W.HOOKS.frame.push((dt) => { try { bldFrame(dt); } catch (e) { /* buildings must never stop the map */ } });
  if (D.key && !/^file:/.test(String(location.protocol || ""))) {
    try { Promise.resolve(BL.src(`${BL.base}index.json`)).then((idx) => { if (idx) bldInit(idx); }).catch(() => { /* no buildings beside this page */ }); } catch (e) { /* fetch missing */ }
  }

  // every frame: race, plume, tilt
  W.HOOKS.frame.push((dt) => { raceFrame(dt); plumeFrame(dt); tiltFrame(); });
  drawX();

  window.__play = { parseLink, makeLink, restore, buildRoute, camAt, leafAt, groundTop, groundY, start, stop, activeMark, title, sub, markW,
    get flight() { return F; }, get lang() { return lang; }, set lang(x) { lang = x === "es" ? "es" : "en"; }, setLang, drawX, openX,
    RC, racerFrom, racePos, raceOrder, addRacer, startRace, clearRace, raceFrame,
    WI, DAMS, applyWI, setWI, resetWI, wiOn, DAYS, loadDay, setFlowMode,
    plumeTrack, plumeC, frontIdx, plumeStart, plumeStop, plumeFrame, get plume() { return PL; },
    pctRank, flowClass, dayStats, gaugeSummary, gaugeAt, openGauge, visGauges, GC,
    addrInfo, get addr() { return AC; }, tiltOffsets, TL, tiltFrame,
    buildTours, tourOpen, tourAnswer, tourNext, tourEnd, highPoint, get tour() { return TR; },
    bld: { BL, HX, meshH, decodeTile, prepTile, buildTile, readyTris, roofTris, roofPoint, insideRing, ringArea, pmUV, init: bldInit, update: bldUpdate, build: bldBuild, frame: bldFrame, stats: bldStats, pick: bldPick, select: bldSelect, deselect: bldDeselect, info: bldInfo, roofDrop } };
})();
