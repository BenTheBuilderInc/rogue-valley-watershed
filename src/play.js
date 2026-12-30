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
  // Visitor reports + leaderboard service (Cloudflare Worker, 12 7 26), set at build time from scripts/build_pages.py
  // REPORTS_ENDPOINT. Empty: no leaderboard reads or posts and no report link; the page is exactly as before.
  let EP = /*{{REPORTS}}*/"";

  // ---------- language (captions, voice and the flythrough buttons) ----------
  const TX = {
    en: { fly: "Fly along the route", flyT: "Flythrough", link: "Copy link", pause: "Pause", play: "Play", replay: "Replay", exit: "Exit",
      voice: "Voice", other: "Español", rec: "Save video", recStop: "Stop and save", speed: "Speed", scrub: "Position along the route",
      start: "Your leaf starts here", reach: (n) => `Runs downhill to ${n}`, join: (n) => `Joins ${n}`, lake: (n) => `Into ${n}`, lakeSub: "Time in the lake is not counted; water leaves through the dam.",
      gauge: (n) => `USGS gauge: ${n}`, town: (n) => `Passing ${n}`, road: (n) => `Under ${n}`, dam: (n) => `Past ${n} (dam or diversion)`,
      endIn: (n) => `Reaches ${n}`, endOut: (n) => `Leaves this map toward ${n}`, more: (d, t, n) => `About ${d} and ${t} more to ${n}.`,
      flowNow: "Flow now", flowTyp: "Typical flow", flowDay: "Flow that day", measured: "measured", soFar: "river time so far", dist: "from your spot",
      next: (n) => `Next: ${n}`, goesOn: (n) => `The water goes on to ${n}.`, downhill: "Running downhill", stream: "stream", copied: "Link copied. It opens this page, drops the leaf and starts the flythrough.",
      copyThis: "Copy this link:", noLeaf: "Drop a leaf first.", outside: "The shared spot is outside this watershed.", shared: "Shared spot",
      est: "Estimates; we found no timed trip on these rivers to check them against.", recNote: "Recording the flythrough. It saves when the leaf arrives, or press Stop and save.", saved: (f) => `Saved ${f}.`, noRec: "This browser cannot record video." },
    es: { fly: "Volar sobre la ruta", flyT: "Vuelo", link: "Copiar enlace", pause: "Pausa", play: "Seguir", replay: "Repetir", exit: "Salir",
      voice: "Voz", other: "English", rec: "Guardar video", recStop: "Parar y guardar", speed: "Velocidad", scrub: "Posición en la ruta",
      start: "Tu hoja empieza aquí", reach: (n) => `Baja por la ladera hasta ${n}`, join: (n) => `Se une a ${n}`, lake: (n) => `Entra en ${n}`, lakeSub: "No se cuenta el tiempo en el lago; el agua sale por la presa.",
      gauge: (n) => `Estación de aforo USGS: ${n}`, town: (n) => `Pasa por ${n}`, road: (n) => `Pasa bajo ${n}`, dam: (n) => `Pasa ${n} (presa o desviación)`,
      endIn: (n) => `Llega a ${n}`, endOut: (n) => `Sale de este mapa hacia ${n}`, more: (d, t, n) => `Faltan unos ${d} y ${t} hasta ${n}.`,
      flowNow: "Caudal ahora", flowTyp: "Caudal típico", flowDay: "Caudal ese día", measured: "medido", soFar: "tiempo en el río", dist: "desde tu punto",
      next: (n) => `Siguiente: ${n}`, goesOn: (n) => `El agua sigue hasta ${n}.`, downhill: "Bajando por la ladera", stream: "arroyo", copied: "Enlace copiado. Abre esta página, suelta la hoja y empieza el vuelo.",
      copyThis: "Copia este enlace:", noLeaf: "Primero suelta una hoja.", outside: "El punto compartido está fuera de esta cuenca.", shared: "Punto compartido",
      est: "Son estimaciones: no encontramos mediciones de cuánto tarda el agua en recorrer estos ríos.", recNote: "Grabando el vuelo. Se guarda cuando llega la hoja, o pulsa Parar y guardar.", saved: (f) => `Guardado ${f}.`, noRec: "Este navegador no puede grabar video." },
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
    const R = { dk0: raw[nOv] ? raw[nOv].d : 0, Lg, N, X, Z, Y, T: TT, DK, SG, marks: [], raw: null, end: null };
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
    { const seen = new Set(); for (let k = 0; k < marks.length; k++) { const m = marks[k]; if (m.kind !== "road") continue; if (seen.has(m.name)) marks.splice(k--, 1); else seen.add(m.name); } }          // a highway that winds over the river is named once, at its first crossing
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
    @media (max-width: 40em) { #flycap b { font-size: 1rem; } #flybar { inset-inline: .3rem; padding: .45rem .5rem; } #flybar button, #flybar select { padding-inline: .5rem; } }
    .golink { display: inline-flex; align-items: center; min-block-size: 2.75rem; color: #bfe3ff; }
    /* 2.10.0: on a touch phone the flight bar is two lines of buttons at most and the chart is low, so most of the screen stays the map */
    @media (max-width: 40em), (max-height: 30em) { #flyhud { font-size: .8rem; line-height: 1.25; } #flybar .row { flex-wrap: nowrap; gap: .3rem; } #flybar .row + .row { gap: .2rem; } #flybar .row + .row button { flex: 1 1 auto; min-inline-size: 0; padding-inline: .3rem; font-size: .88rem; line-height: 1.15; } #flyexit { order: -1; } #flybar input[type=range] { flex: 1 1 4rem; min-inline-size: 4rem; }
      #flymsg:empty { display: none; } #flybar p { margin-block: 0; } body.flying #strip .head { display: none; } body.flying #profile { block-size: 4rem; } }`;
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
  // height of the drawn terrain mesh (its own triangles)
  function meshY(x, z) {
    const gx = clamp(x / D.wkm + 0.5, 0, 1) * (MW - 1), gz = clamp(z / D.hkm + 0.5, 0, 1) * (MH - 1), i = Math.min(Math.floor(gx), MW - 2), j = Math.min(Math.floor(gz), MH - 2), fx = gx - i, fz = gz - j;
    const h = (a, b) => W.heightUV(a / (MW - 1), b / (MH - 1)), b = h(i, j + 1), d = h(i + 1, j);          // PlaneGeometry cuts each cell along b-d
    const y = fx + fz <= 1 ? h(i, j) * (1 - fx - fz) + d * fx + b * fz : h(i + 1, j + 1) * (fx + fz - 1) + b * (1 - fx) + d * (1 - fz);
    return y / 1000 * VEX;
  }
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
    for (const m of R.marks) if (m.kind === "gauge" && m.id) badge("g", m.id);     // v2.8 badges: a flythrough past a gauge visits it
    return true;
  }
  function stop(quiet) {
    if (!F) return;
    if (rec) stopRec();
    const s = F.save, C = W.camera;
    C.position.copy(s.pos); W.controls.target.copy(s.target); C.up.set(0, 1, 0); W.controls.enabled = s.en; W.controls.update();
    W.leafSprite.visible = W.state.leaf ? !W.state.leaf.done : false;
    if (window.speechSynthesis) speechSynthesis.cancel();
    F = null; W.state.flyKm = null; document.body.classList.remove("flying");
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
  // on the picture the time and distance stand once, on the progress line: the caption says what the place is and what the water does there.
  // The spoken caption keeps them (sub).
  function capSub(R, g, m) {
    const t = T(), names = [...new Set((m.also || []).map(title))].filter((x) => x !== title(m)), parts = [];
    if (names.length) parts.push(es(names.join(". ")) + ".");
    if (m.kind === "lake") parts.push(es(t.lakeSub));
    if (m.kind === "gauge") parts.push(es(flowAt(R, g, m)));
    if (m.kind === "endOut" && R.end) parts.push(es(t.goesOn(place(R.end.to))));
    return parts.join(" ");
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
    W.state.flyKm = Math.max(0, lerpAt(R, R.DK, F.g) - R.dk0);          // the elevation strip's dot (engine.js drawProfile)
    const lf = leafAt(R, F.g); W.leafSprite.position.copy(lf); W.leafSprite.visible = true;
    // captions and the progress line (text only when it changes)
    const m = activeMark(R, F.g);
    if (m !== F.shown) {
      F.shown = m;
      if (m) { cap.innerHTML = `<div><b>${esc(title(m))}</b>${capSub(R, m.g, m) ? `<span>${esc(capSub(R, m.g, m))}</span>` : ""}</div>`; speak(`${title(m)}. ${sub(R, m.g, m)}`); }
      else cap.innerHTML = "";
    }
    F.hudT -= dt;
    if (F.hudT <= 0) {
      F.hudT = 0.2; W.drawProfile && W.drawProfile();
      const nx = R.marks.find((q) => q.g > F.g + 1e-6 && q !== m && !(m && title(q) === title(m)));
      const hud = $("flyhud"); if (hud) hud.textContent = `${sub(R, F.g, null)}${nx ? " · " + T().next(title(nx)) : ""}`;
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
      const a = title(m), b = capSub(F.R, m.g, m);
      rx.font = `600 ${fs}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; const wa = rx.measureText(a).width;
      rx.font = `${Math.round(fs * 0.75)}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; const wb = rx.measureText(b).width;
      const bw = Math.min(Math.max(wa, wb) + fs * 1.4, w - 20), bh = fs * (b ? 2.6 : 1.6);
      rx.fillStyle = "rgba(8,12,17,.8)"; rx.fillRect((w - bw) / 2, fs * 0.6, bw, bh);
      rx.fillStyle = "#e8eef3"; rx.font = `600 ${fs}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; rx.fillText(a, w / 2, fs * 0.9, w - 30);
      rx.fillStyle = "#d4dee6"; rx.font = `${Math.round(fs * 0.75)}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`; rx.fillText(b, w / 2, fs * 2.1, w - 30);
    }
    rx.textAlign = "left"; rx.textBaseline = "bottom"; rx.font = `${Math.round(fs * 0.6)}px Aptos, Calibri, "Segoe UI", Arial, sans-serif`;
    rx.fillStyle = "rgba(0,0,0,.55)"; rx.fillRect(0, h - fs * 1.1, w, fs * 1.1);
    rx.fillStyle = "#e8eef3"; rx.fillText(`${D.name} watershed · ${W.fmtT(lerpAt(F.R, F.R.T, F.g))} ${T().soFar} · ${W.UN.km(lerpAt(F.R, F.R.DK, F.g))} ${T().dist} · ${T().est} · Ben The Builder Inc`, fs * 0.5, h - fs * 0.25, w - fs);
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
      ds: { "xd-tours": "Guided tours with questions.", "xd-race": "Race 2 to 4 leaves down the river.", "xd-wi": "Change the weather or a dam.", "xd-days": "Replay the flows of a past day.", "xd-plume": "Follow a dissolved spill downstream.", "xd-gauges": "The last 7 days at a USGS gauge.", "xd-tilt": "Turn your phone to look around.", "xd-rep": "Tell us what you saw." },
      rep: "Report a creek", repI: "Seen a creek flowing, in pools or dry? Send what you saw, with a photo if you like. A person checks every report before it shows on the map; no name, email or exact spot is kept.", repGo: "Open the report form",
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
      fema: "FEMA flood map for this spot", addrNote: "Estimates at today's flows; we found no timed trip on these rivers to check them against.", unnamed: "an unnamed stream", likely: (a, b) => `likely ${a} to ${b}`,
      away: (d) => `${d} away`,
    },
    es: {
      explore: "Explorar", exploreT: "Explora la cuenca", close: "Cerrar", langB: "English", offNote: "Nada de esto se activa hasta que lo uses.",
      ds: { "xd-tours": "Recorridos guiados con preguntas.", "xd-race": "Compite con 2 a 4 hojas río abajo.", "xd-wi": "Cambia el tiempo o una presa.", "xd-days": "Repite los caudales de un día pasado.", "xd-plume": "Sigue un derrame disuelto río abajo.", "xd-gauges": "Los últimos 7 días en una estación del USGS.", "xd-tilt": "Gira el teléfono para mirar alrededor.", "xd-rep": "Cuéntanos lo que viste." },
      rep: "Reportar un arroyo", repI: "¿Viste un arroyo con agua corriente, en pozas o seco? Envía lo que viste, con una foto si quieres. Una persona revisa cada reporte antes de mostrarlo en el mapa; no se guarda nombre, correo ni el lugar exacto.", repGo: "Abrir el formulario",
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
      fema: "Mapa de inundación de FEMA para este punto", addrNote: "Son estimaciones con el caudal de hoy: no encontramos mediciones de cuánto tarda el agua en recorrer estos ríos.", unnamed: "un arroyo sin nombre", likely: (a, b) => `probablemente de ${a} a ${b}`,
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
    #addrinfo h2 { font-size: 1rem; margin: 0 0 .2rem; } #addrinfo dl { margin: .2rem 0; } #addrinfo dt { color: var(--muted); font-size: .85rem; } #addrinfo dd { margin: 0 0 .25rem; } #addrinfo a { color: #bfe3ff; }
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
  // id addrinfo since 2.8.1 (was addrcard): #addrcard is now the search card, the same markup as the MapLibre pages
  const addrcard = mkEl("section", "addrinfo", "box"); addrcard.hidden = true; addrcard.setAttribute("aria-live", "polite");
  const hdr = document.querySelector ? document.querySelector("header.top") : null; const cw = $("cardwrap");
  if (hdr && cw && cw.parentNode === hdr) hdr.insertBefore(addrcard, cw); else stage.appendChild(addrcard);
  const openX = (open) => {
    xp.hidden = !open; xbtn.setAttribute("aria-expanded", String(open));
    if (open) { const p = $("panel"), g = $("gpanel"); if (p && !p.hidden) { p.hidden = true; if (ptog) ptog.setAttribute("aria-expanded", "false"); } if (g && !g.hidden) { g.hidden = true; const gb = $("gbtn"); if (gb) gb.setAttribute("aria-expanded", "false"); } drawX(); const c = $("xclose"); if (c && c.focus) c.focus(); }
  };
  xbtn.addEventListener("click", () => openX(xp.hidden));
  if (ptog) ptog.addEventListener("click", () => { if (!xp.hidden) { xp.hidden = true; xbtn.setAttribute("aria-expanded", "false"); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !F && !xp.hidden) openX(false); });
  // the visitor report form of this watershed (built by build_pages.py into reports/ beside the pages when EP is set)
  const repHref = () => "reports/" + encodeURIComponent(`Watershed visitor reports ${D.name}${lang === "es" ? " Spanish" : ""} 12 3 26.html`);
  const det = (id, title, body) =>`<details id="${id}"${OPEN.has(id) ? " open" : ""}><summary><span class="grow"><b>${esc(title)}</b> <span class="gds">${esc(X().ds[id])}</span></span></summary>${body}</details>`;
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
      det("xd-plume", t.plume, plumeHTML()) + det("xd-gauges", t.gauges, gaugesHTML()) + (tiltOk ? det("xd-tilt", t.tilt, tiltHTML()) : "") +
      (EP && D.key ? det("xd-rep", t.rep, `<p class="small">${esc(t.repI)}</p><p><a id="xrep" href="${esc(repHref())}" target="_blank" rel="noopener">${esc(t.repGo)}</a></p>`) : "");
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
  function plumeTrack(kg) { const L = W.state.leaf; return L ? plumeFrom(L.start, L.startF || 0, kg) : null; }
  // v2.8: from any stream point (segment, fraction along it); the spill detective game uses it for its hidden source
  function plumeFrom(seg, sf, kg) {
    if (!(seg >= 0) || !(kg > 0)) return null;
    const g = 9.80665, cfs = 0.0283168; let i = seg, t = 0, guard = 0, stop = "", edge = false; const pts = [], segT = [];
    while (i >= 0 && guard++ < 5000) {
      if (i >= NIN) { edge = true; break; }
      if (S.lake[i] >= 0) { stop = D.names[S.lake[i]]; break; }
      const Q = Math.max(W.state.Q[i], 0.01) * cfs, Qa = Math.max(D.q[i][0] || 0, 0.01) * cfs, Da = Math.max(S.da[i], 0.01) * 1e6;
      const Dpa = Math.pow(Da, 1.25) * Math.sqrt(g) / Qa, Qpa = Q / Qa, k = Math.pow(Dpa, 0.821) * Math.pow(Qpa, -0.465) * Q / Da;
      const f0 = i === seg ? (sf || 0) : 0; const T1 = t + S.len[i] * 1000 * (1 - f0) / (0.020 + 0.051 * k);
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
    const seq = ++GC.seq; Object.assign(GC, { id, iv: null, by: null, err: false }); badge("g", id);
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
    return { stream: D.names[S.n[L.start]] || "", ovKm: L.ovKm, km, sea: last ? last.label : "", t: last ? last.t + ov : NaN, tl: last ? last.tl + ov * 0.5 : NaN, th: last ? last.th + ov * 2 : NaN, g, gd, lat, lon,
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
        why: es_ ? `El modelo dice ${W.fmtT(tt)} (una estimación: no encontramos mediciones de cuánto tarda el agua aquí).` : `The model says ${W.fmtT(tt)} (an estimate; we found no timed trip here to check it against).` };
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
    .map((c) => { const m = (c[0] + c[1] + c[2]) / 3; return c.map((x, k) => Math.pow((0.45 * x + 0.55 * [1, 0.985, 0.95][k] * m) * 0.8 / 255, 2.2)); });          // round 4: softer and dimmer, so the leaf's path stands out among them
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
  // with a leaf down, buildings farther from it fade toward the color of the ground (none at 0.3 km, 60% from 1.5 km), so the path is the subject
  const BLEAF = { value: new THREE.Vector3(0, 0, 0) };
  const bmat = () => {
    if (BMAT) return BMAT; BMAT = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    BMAT.onBeforeCompile = (s) => {
      s.uniforms.uLeaf = BLEAF; s.vertexShader = "uniform vec3 uLeaf; varying float vFar;\n" + s.vertexShader.replace("#include <fog_vertex>", "#include <fog_vertex>\n  vFar = uLeaf.z * smoothstep(0.3, 1.5, distance((modelMatrix * vec4(position, 1.0)).xz, uLeaf.xy));");
      s.fragmentShader = "varying float vFar;\n" + s.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.105, 0.07), 0.6 * vFar);");
    };
    W.HOOKS.frame.push(() => { const p = W.leafSprite.position, on = !!W.state.leaf && !F; BLEAF.value.set(p.x, p.z, on ? 1 : 0); }); return BMAT;
  };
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

  // =====================================================================================================================
  // 14. v2.8 Play view and games (12 7 26). Mode contract with shell.js (step 10a): the shell sets
  // document.documentElement.dataset.mode = standard|science|play and fires window "wsmode" {detail:{mode}}; the Play
  // panel shows only in play mode. Without the shell (a 2.7.0-style page) the "Play" button sets mode=play itself.
  // The panel groups the flythrough, the Explore tools, the buildings switch and seven games, each off until chosen:
  // D1 guess the arrival (+ a daily challenge: same spot for everyone per Pacific-time day), D2 guess today's flow
  // (live USGS), D3 fastest to the sea (best times on this device), D4 salmon run, D5 dam operator (what-if hook),
  // D6 badges (this device), D7 spill detective (Jobson 1996, as the plume). EN/ES. Each says what is model, what is live.
  // =====================================================================================================================
  const GT = {
    en: {
      play: "Play", playT: "Play: games on the real watershed", playS: "Games on the real watershed.", ride: "Ride along", backG: ", back to all games", how: "How to play", dataT: "Data and accuracy", soFar: "What happened so far",
      ds: { ride: "Fly down the river with your leaf.", d1: "How long until the leaf gets there?", d2: "How much water is in the river right now?", d3: "Find the spot whose water gets there first.", d4: "Swim a salmon up to its spawning creek.", d5: "Run a dam through a storm or a dry summer.", d6: "What you have found so far.", d7: "Work out where a spill started." },
      s1: (n) => `A leaf starts at the marked spot. How long until it reaches ${n}?`, s2: "How much water passes this gauge right now? Guess, then see the live reading.", s4: (n) => `Swim a salmon up from ${n} to its spawning creek. Pick a branch at each fork before the energy runs out.`,
      s5: (l, g) => `You choose how much water ${l} lets out each day. Keep the river at ${g} between the fish flow and the flood flow.`, s7: "Something spilled upstream and reached the purple marker. Tap the map where you think it started.",
      s7b: "Tap the map where you think it started.", goal: (n) => `Green marker: ${n}.`, endRun: "End run", fly: "Fly along the leaf's route", flyNeed: "Drop a leaf first: tap a stream or search an address.",
      explore: "Explore tools (race, what if, tours)", bld: (on) => `Buildings: ${on ? "on" : "off"}`, model: "Model estimate", live: "Live data",
      noteM: "Times and flows come from this page's model. Its typical flows differ from 896 measured monthly means by a median factor of 1.52, and we found no timed trip on these rivers to check the times against.",
      d1: "Guess the arrival", d1I: (n) => `A leaf starts at the marked spot. How long until it reaches ${n}? The closer to the model's time, the more points.`,
      daily: "Today's challenge", dailyN: (d) => `Same spot for everyone on ${d} (Pacific time).`, rand: "Random spot", guess: "Your guess", lock: "Lock in my guess",
      d1R: (m, g, s) => `Model time: ${m}. Your guess: ${g}. Score ${s} of 100.`, d1S: "100 points if exact; none if off by 4 times or more.", best: (s) => `Your best today: ${s}`, noSpot: "Pick a spot first.", flyR: "Fly along this route",
      d1L: "Live part: the model starts from today's USGS readings when they load.", fail: "That spot did not work; try another.",
      d2: "Guess today's flow", d2I: "Guess the flow at a USGS gauge right now, then reveal the live reading.", gauge: "Gauge", normal: (q) => `Normal for today (USGS daily median): ${q}`,
      reveal: "Reveal the live reading", d2R: (q, at, g, s) => `USGS reading: ${q} (${at}). Your guess: ${g}. Score ${s} of 100.`, busy: "USGS is limiting requests just now. Try again in a minute.",
      offline: "The live reading could not be loaded (offline?). Try again later.", fromLoad: "Reading from when this page loaded.", wait: "Reading USGS...",
      d2F: "Live data: the answer is a measured USGS reading (provisional), not the model. 100 points if exact; none if off by 3 times or more.",
      d3: "Fastest to the sea", d3I: (n) => `Drop leaves anywhere inside the circle. Which spot gets to ${n} fastest?`, d3Go: "Show today's circle", d3Pick: "Tap the map inside the circle.",
      d3Out: "That spot is outside the circle.", d3Try: (t) => `This leaf: ${t}`, d3Best: (t) => `Your best: ${t}`, d3New: "New best!", stop: "Stop",
      d3B: "Best times are kept on this device only; a shared leaderboard needs the score server, not built yet.",
      lbB: "When you beat your best, the time goes to a shared list for this page and day. Nothing personal is sent: no name unless you pick a made-up one below. Best times also stay on this device.",
      lbT: (d) => `Top 20 on ${d} (everyone)`, lbNone: "No times yet. Be the first!", lbLoad: "Loading the shared list...", lbErr: "The shared list could not be loaded just now.",
      lbSent: (r) => `Sent to the shared list: number ${r} today.`, lbBusy: "Too many times sent from this place this hour. Your best is kept here; try later.", lbFail: "This time could not be sent to the shared list.",
      lbFair: "Not sent to the shared list: it counts only today's live flows (no what-if, past day or changed flow).", nickL: "Your name on the list", nickNone: "no name", nickNew: "Pick a made-up name", nickOff: "No name", anon: "Player",
      nickA: ["Swift", "Brave", "Happy", "Bright", "Bold", "Cheerful", "Strong", "Nimble", "Free", "Kind", "Patient", "Noble", "Gentle", "Great", "Lively", "Clever"],
      nickB: ["Otter", "Salmon", "Heron", "Beaver", "Trout", "Kingfisher", "Frog", "Dipper", "Newt", "Crayfish", "Duck", "Turtle", "Osprey", "Mink", "Dragonfly", "Lamprey"],
      nick: (a, b) => `${a} ${b}`,
      d4: "Salmon run", d4I: (n) => `Swim a salmon up from ${n} to its spawning creek (green marker). At each fork pick a branch. Fast water, partial barriers, low and warm water cost energy; blocked barriers send you back.`,
      sea: "the Pacific", edge: "where this map's river leaves the map", d4Go: "Start the run", d4New: "Another creek", d4Long: "Long run (past the removed dams)", d4T: (n) => `Spawning creek: ${n}`, energy: "Energy",
      fork: "Which way upstream?", back: "Turn back downstream", dead: "Dead end: no way further up. Turn back.", block: (n) => `Blocked: ${n} stops fish. Back to the fork.`,
      part: (n) => `Jumped ${n} (partly passable): extra effort.`, soft: (n) => `${n}: ODFW marks it as blocking fish, but salmon are mapped just above it, so it likely sits on a side creek; counted as partly passable here.`, lakeB: (n) => `${n}: in this game fish cannot pass the dam that makes this lake. Back to the fork.`,
      warm: (c) => `Warm water (about ${c} in August, modeled): extra effort.`, low: "Shallow, low water: extra effort.", opened: (n, y) => `Swims past where ${n} stood: removed in ${y}, the river is open.`,
      passed: (l) => `From the Pacific it already passed where ${l} stood (removed; the river is open).`, win: (e) => `Made it! Spawning with ${e}% energy left.`, lose: "Out of energy. The salmon did not make it this time.",
      rem: (l) => `Opened for fish on this map (cyan markers, approximate sites): ${l}.`, remY: (n, y) => `${n} (removed ${y})`, fishH: "salmon mapped", unnamed: "unnamed creek", bar: "barrier", here: (n) => `At the top of ${n}.`,
      d4N: "Barriers: ODFW fish passage barriers on this page (blocked or partly passable); ODFW matches them to the mapped stream within about 130 m, so a \"blocked\" one with salmon mapped just above it is counted as partly passable. Warm water: USFS NorWeST modeled August mean, not measured. Speeds and flows: model estimate. Dam removals: Oregon DEQ Rogue Basin plan (2011).",
      d5: "Dam operator", d5I: (l, g) => `Choose how much ${l} releases each day. Keep the river at ${g} under flood flow and above the fish flow. 10 points a day in the safe band; a day over flood flow loses 10.`,
      d5Go: (l, n) => `${l} · ${n} map`,
      d5None: "This game is on two other maps. Choose a reservoir to play.", storm: "Winter storm", summer: "Dry summer",
      day: (k, n) => `Day ${k} of ${n}`, rel: "Release from the dam", run: "Run the day", inflow: "Flowing into the lake", full: (p) => `Lake ${p}% full`, atG: "At the gauge",
      flood: "flood flow", fish: "fish flow", over: "Over flood flow!", under: "Below the fish flow.", ok: "In the safe band.", spill: "The lake is full: the extra spills over.",
      empty: "The lake is empty: it can only pass what flows in.", score: (s) => `Score ${s} of 100.`, quit: "End the game",
      d5N: (st, fl, ff, nw) => `Flood flow: NWS flood stage ${st} ft = ${fl} on the NWS rating (NOAA National Water Prediction Service, read Dec 7, 2026). Fish flow ${ff}: a game threshold, the lowest monthly mean at this gauge (USGS, ${nw}), not a legal flow. The storm, the dry summer and the starting lake level are game settings. Lake size: usable capacity listed on this page. Flows: model estimate from today's flows, worked out day by day as steady flows (no travel time).`,
      d6: "Badges", pg: (n, m) => `Every watershed page: ${n} of ${m}`, gg: (n, m) => `Every gauge on this page: ${n} of ${m}`, gm: (n, m) => `Every game finished: ${n} of ${m}`,
      d6H: "A gauge counts when you open its 7-day chart, fly past it, or play Guess today's flow there. Kept on this device only.", got: "earned", clr: "Clear my badges",
      d7: "Spill detective", d7I: "Something spilled upstream and was detected at the purple marker. Tap the map where you think it started: each tap drops a leaf there and tells you if you are close.",
      d7Go: "New case", d7C: (t, c) => `The peak passed the marker ${t} after the spill, at about ${c} (for 500 kg).`, never: "Water from there never passes the marker. Try a stream that flows to it.",
      near: (t) => `Too close: from there the peak would reach the marker ${t} early. Go further upstream.`, far: (t) => `Too far: from there the peak would reach the marker ${t} late. Come downstream.`,
      branch: "Right timing, wrong creek.", found: (n, s) => `Found it in ${n} ${n === 1 ? "try" : "tries"}! Score ${s} of 100.`, give: "Show the answer", was: "The spill started at the red marker.", tries: (n) => `Guesses: ${n}`,
      d7N: "Spill timing: USGS method (Jobson, 1996), the same as the spill plume and the spill planner, from this page's model flows.", d7P: "Practice only; in a real spill call 911 and the Oregon Emergency Response System, 1-800-452-0311.",
    },
    es: {
      play: "Jugar", playT: "Jugar: juegos en la cuenca real", playS: "Juegos en la cuenca real.", ride: "Acompañar", backG: ", volver a todos los juegos", how: "Cómo se juega", dataT: "Datos y precisión", soFar: "Lo que ha pasado",
      ds: { ride: "Vuela río abajo con tu hoja.", d1: "¿Cuánto tarda la hoja en llegar?", d2: "¿Cuánta agua lleva el río ahora mismo?", d3: "Encuentra el punto cuya agua llega primero.", d4: "Lleva un salmón hasta su arroyo de desove.", d5: "Maneja una presa en una tormenta o un verano seco.", d6: "Lo que has encontrado hasta ahora.", d7: "Averigua dónde empezó un derrame." },
      s1: (n) => `Una hoja sale del punto marcado. ¿Cuánto tarda en llegar a ${n}?`, s2: "¿Cuánta agua pasa por esta estación ahora mismo? Adivina y luego mira la lectura en vivo.", s4: (n) => `Lleva un salmón río arriba desde ${n} hasta su arroyo de desove. En cada bifurcación elige un brazo antes de que se acabe la energía.`,
      s5: (l, g) => `Tú eliges cuánta agua suelta ${l} cada día. Mantén el río en ${g} entre el caudal para peces y el caudal de inundación.`, s7: "Algo se derramó río arriba y llegó a la marca morada. Toca el mapa donde crees que empezó.",
      s7b: "Toca el mapa donde crees que empezó.", goal: (n) => `Marca verde: ${n}.`, endRun: "Terminar", fly: "Volar sobre la ruta de la hoja", flyNeed: "Primero suelta una hoja: toca un arroyo o busca una dirección.",
      explore: "Herramientas de Explorar (carrera, ¿y si?, recorridos)", bld: (on) => `Edificios: ${on ? "sí" : "no"}`, model: "Estimación del modelo", live: "Datos en vivo",
      noteM: "Los tiempos y caudales salen del modelo de esta página. Sus caudales típicos difieren de 896 medias mensuales medidas por un factor mediano de 1.52, y no encontramos mediciones de cuánto tarda el agua en recorrer estos ríos para comprobar los tiempos.",
      d1: "Adivina la llegada", d1I: (n) => `Una hoja sale del punto marcado. ¿Cuánto tarda en llegar a ${n}? Cuanto más cerca del tiempo del modelo, más puntos.`,
      daily: "Reto de hoy", dailyN: (d) => `El mismo punto para todos el ${d} (hora del Pacífico).`, rand: "Punto al azar", guess: "Tu respuesta", lock: "Confirmar mi respuesta",
      d1R: (m, g, s) => `Tiempo del modelo: ${m}. Tu respuesta: ${g}. ${s} de 100 puntos.`, d1S: "100 puntos si aciertas; ninguno si fallas por 4 veces o más.", best: (s) => `Tu mejor de hoy: ${s}`, noSpot: "Primero elige un punto.", flyR: "Volar sobre esta ruta",
      d1L: "Parte en vivo: el modelo parte de las lecturas del USGS de hoy cuando se cargan.", fail: "Ese punto no funcionó; prueba otro.",
      d2: "Adivina el caudal de hoy", d2I: "Adivina el caudal en una estación del USGS ahora mismo y luego mira la lectura en vivo.", gauge: "Estación", normal: (q) => `Normal para hoy (mediana diaria del USGS): ${q}`,
      reveal: "Ver la lectura en vivo", d2R: (q, at, g, s) => `Lectura del USGS: ${q} (${at}). Tu respuesta: ${g}. ${s} de 100 puntos.`, busy: "El USGS está limitando las consultas ahora. Intenta en un minuto.",
      offline: "No se pudo cargar la lectura en vivo (¿sin conexión?). Intenta más tarde.", fromLoad: "Lectura de cuando se cargó la página.", wait: "Leyendo el USGS...",
      d2F: "Datos en vivo: la respuesta es una lectura medida del USGS (provisional), no el modelo. 100 puntos si aciertas; ninguno si fallas por 3 veces o más.",
      d3: "El más rápido al mar", d3I: (n) => `Suelta hojas donde quieras dentro del círculo. ¿Qué punto llega antes a ${n}?`, d3Go: "Mostrar el círculo de hoy", d3Pick: "Toca el mapa dentro del círculo.",
      d3Out: "Ese punto está fuera del círculo.", d3Try: (t) => `Esta hoja: ${t}`, d3Best: (t) => `Tu mejor tiempo: ${t}`, d3New: "¡Nuevo récord!", stop: "Parar",
      d3B: "Los mejores tiempos se guardan solo en este aparato; una tabla compartida necesita el servidor de puntos, aún no hecho.",
      lbB: "Cuando mejoras tu récord, el tiempo va a una lista compartida de esta página y este día. No se envía nada personal: ningún nombre, salvo uno inventado que elijas abajo. Los récords también quedan en este aparato.",
      lbT: (d) => `Los 20 mejores del ${d} (todos)`, lbNone: "Aún no hay tiempos. ¡Sé el primero!", lbLoad: "Cargando la lista compartida...", lbErr: "No se pudo cargar la lista compartida ahora.",
      lbSent: (r) => `Enviado a la lista compartida: puesto ${r} de hoy.`, lbBusy: "Se enviaron demasiados tiempos desde este lugar en esta hora. Tu récord queda aquí; prueba más tarde.", lbFail: "No se pudo enviar este tiempo a la lista compartida.",
      lbFair: "No se envió a la lista compartida: solo cuenta con los caudales en vivo de hoy (sin ¿y si?, día pasado ni caudal cambiado).", nickL: "Tu nombre en la lista", nickNone: "sin nombre", nickNew: "Elegir un nombre inventado", nickOff: "Sin nombre", anon: "Jugador",
      nickA: ["Veloz", "Valiente", "Feliz", "Brillante", "Audaz", "Alegre", "Fuerte", "Ágil", "Libre", "Amable", "Paciente", "Noble", "Gentil", "Grande", "Vivaz", "Sagaz"],
      nickB: ["Nutria", "Salmón", "Garza", "Castor", "Trucha", "Martín pescador", "Rana", "Mirlo acuático", "Tritón", "Cangrejo de río", "Pato", "Tortuga", "Águila pescadora", "Visón", "Libélula", "Lamprea"],
      nick: (a, b) => `${b} ${a}`,
      d4: "Carrera del salmón", d4I: (n) => `Lleva un salmón río arriba desde ${n} hasta su arroyo de desove (marca verde). En cada bifurcación elige un brazo. El agua rápida, las barreras parciales y el agua baja o tibia cuestan energía; las barreras que bloquean te hacen volver.`,
      sea: "el Pacífico", edge: "donde el río de este mapa sale del mapa", d4Go: "Empezar", d4New: "Otro arroyo", d4Long: "Carrera larga (por las presas retiradas)", d4T: (n) => `Arroyo de desove: ${n}`, energy: "Energía",
      fork: "¿Por dónde río arriba?", back: "Volver río abajo", dead: "Sin salida: no se puede subir más. Vuelve.", block: (n) => `Bloqueado: ${n} detiene a los peces. De vuelta a la bifurcación.`,
      part: (n) => `Saltó ${n} (paso parcial): esfuerzo extra.`, soft: (n) => `${n}: ODFW la marca como barrera que bloquea, pero hay salmón registrado justo arriba, así que quizá está en un arroyo lateral; aquí cuenta como paso parcial.`, lakeB: (n) => `${n}: en este juego los peces no pueden pasar la presa de este lago. De vuelta a la bifurcación.`,
      warm: (c) => `Agua tibia (unos ${c} en agosto, modelado): esfuerzo extra.`, low: "Agua baja y poco profunda: esfuerzo extra.", opened: (n, y) => `Pasa por donde estaba ${n}: retirada en ${y}, el río está abierto.`,
      passed: (l) => `Desde el Pacífico ya pasó por donde estaban ${l} (retiradas; el río está abierto).`, win: (e) => `¡Lo logró! Desova con ${e}% de energía.`, lose: "Sin energía. Esta vez el salmón no llegó.",
      rem: (l) => `Abiertas para los peces en este mapa (marcas celestes, sitios aproximados): ${l}.`, remY: (n, y) => `${n} (retirada en ${y})`, fishH: "salmón registrado", unnamed: "arroyo sin nombre", bar: "barrera", here: (n) => `En lo alto de ${n}.`,
      d4N: "Barreras: barreras al paso de peces de ODFW en esta página (bloquean o paso parcial); ODFW las asigna al arroyo del mapa dentro de unos 130 m, así que una \"que bloquea\" con salmón registrado justo arriba cuenta como paso parcial. Agua tibia: media de agosto modelada por USFS NorWeST, no medida. Velocidades y caudales: estimación del modelo. Retiro de presas: plan de la cuenca del Rogue del DEQ de Oregón (2011).",
      d5: "Operador de presa", d5I: (l, g) => `Elige cuánta agua suelta ${l} cada día. Mantén el río en ${g} bajo el caudal de inundación y sobre el caudal para peces. 10 puntos por día en la franja segura; un día sobre el caudal de inundación resta 10.`,
      d5Go: (l, n) => `${l} · mapa de ${n}`,
      d5None: "Este juego está en otros dos mapas. Elige un embalse para jugar.", storm: "Tormenta de invierno", summer: "Verano seco",
      day: (k, n) => `Día ${k} de ${n}`, rel: "Descarga de la presa", run: "Pasar el día", inflow: "Entra al lago", full: (p) => `Lago al ${p}%`, atG: "En la estación",
      flood: "caudal de inundación", fish: "caudal para peces", over: "¡Sobre el caudal de inundación!", under: "Bajo el caudal para peces.", ok: "En la franja segura.", spill: "El lago está lleno: el exceso se derrama.",
      empty: "El lago está vacío: solo puede pasar lo que entra.", score: (s) => `${s} de 100 puntos.`, quit: "Terminar el juego",
      d5N: (st, fl, ff, nw) => `Caudal de inundación: etapa de inundación del NWS ${st} pies = ${fl} según la curva del NWS (NOAA National Water Prediction Service, leído el 7 dic 2026). Caudal para peces ${ff}: un umbral del juego, la media mensual más baja en esta estación (USGS, ${nw}), no un caudal legal. La tormenta, el verano seco y el nivel inicial del lago son ajustes del juego. Tamaño del lago: capacidad útil que lista esta página. Caudales: estimación del modelo a partir de los de hoy, calculados día por día como caudales estables (sin tiempo de viaje).`,
      d6: "Insignias", pg: (n, m) => `Todas las páginas de cuencas: ${n} de ${m}`, gg: (n, m) => `Todas las estaciones de esta página: ${n} de ${m}`, gm: (n, m) => `Todos los juegos terminados: ${n} de ${m}`,
      d6H: "Una estación cuenta cuando abres su gráfica de 7 días, vuelas junto a ella o juegas Adivina el caudal allí. Se guarda solo en este aparato.", got: "ganada", clr: "Borrar mis insignias",
      d7: "Detective de derrames", d7I: "Algo se derramó río arriba y se detectó en la marca morada. Toca el mapa donde crees que empezó: cada toque suelta una hoja allí y te dice si estás cerca.",
      d7Go: "Nuevo caso", d7C: (t, c) => `El pico pasó por la marca ${t} después del derrame, con unos ${c} (para 500 kg).`, never: "El agua de ahí nunca pasa por la marca. Prueba un arroyo que llegue a ella.",
      near: (t) => `Muy cerca: desde ahí el pico llegaría a la marca ${t} antes. Sube más.`, far: (t) => `Muy lejos: desde ahí el pico llegaría a la marca ${t} después. Baja.`,
      branch: "Tiempo correcto, arroyo equivocado.", found: (n, s) => `¡Encontrado en ${n} ${n === 1 ? "intento" : "intentos"}! ${s} de 100 puntos.`, give: "Ver la respuesta", was: "El derrame empezó en la marca roja.", tries: (n) => `Intentos: ${n}`,
      d7N: "Tiempos del derrame: método del USGS (Jobson, 1996), el mismo de la pluma y del planificador de derrames, con los caudales del modelo de esta página.", d7P: "Solo práctica; en un derrame real llama al 911 y al Oregon Emergency Response System, 1-800-452-0311.",
    },
  };
  const Y = () => GT[lang];
  const GM = { now: null, reader: null, active: "", seq: 0 };          // now / reader: injectable for tests (date, USGS reader)
  // ---- storage on this device (junk-safe) ----
  const store = {
    get(k, d) { try { const s = localStorage.getItem(k); if (s === null) return d; const v = JSON.parse(s); return v && typeof v === "object" && !Array.isArray(v) ? v : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };
  // ---- seeds: FNV-1a hash of a string, mulberry32 generator; the day is the Pacific-time date (the same for everyone) ----
  function hash32(s) { let h = 2166136261 >>> 0; s = String(s); for (let k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function pacDay(d) {
    d = d || GM.now || new Date();
    try { const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d); const g = (t) => (p.find((x) => x.type === t) || {}).value; return `${g("year")}-${g("month")}-${g("day")}`; }
    catch (e) { return new Date(d.getTime() - 8 * 36e5).toISOString().slice(0, 10); }
  }
  // stream spots: in-map, not a lake, inside the watershed line; picked by length so long rivers get their share
  let CAND = null;
  function cands() {
    if (CAND) return CAND; const c = []; let tot = 0;
    for (let i = 0; i < NIN; i++) {
      if (S.lake[i] >= 0) continue; const [a, b] = W.segPts(i); if (b - a < 2) continue;
      const [u, v] = W.pointOnSeg(i, 0.5); if (W.insideBoundary && !W.insideBoundary(u, v)) continue;
      tot += S.len[i]; c.push([i, tot]);
    }
    return (CAND = { c, tot });
  }
  function spotFrom(seed, ok) {
    const r = rng(hash32(seed)), C = cands(); if (!C.c.length) return null;
    for (let k = 0; k < 500; k++) {
      const x = r() * C.tot; let lo = 0, hi = C.c.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (C.c[m][1] < x) lo = m + 1; else hi = m; }
      const i = C.c[lo][0], f = 0.2 + 0.6 * r(); if (ok && !ok(i, f)) continue;
      const [u, v] = W.pointOnSeg(i, f); if (W.insideBoundary && !W.insideBoundary(u, v)) continue;
      const [lon, lat] = W.uvToLonLat(u, v); return { seg: i, f, u, v, lon, lat };
    }
    return null;
  }
  // closeness score: 100 at the answer, falling with the log of the ratio, 0 at a factor `fac` or more off
  const logScore = (g, t, fac) => (g > 0 && t > 0 && isFinite(g) && isFinite(t)) ? Math.round(100 * Math.max(0, 1 - Math.abs(Math.log(g / t)) / Math.log(fac))) : 0;
  // time to the sea (or the end of the last milestone) for a dropped leaf: travel() + the overland part, as the address card
  function arrival(L) {
    if (!L) return null; const tr = W.travel(L.start, L.startF), last = tr.ms.length ? tr.ms[tr.ms.length - 1] : null;
    if (last) return { t: last.t + W.ovSec(L), label: last.label };
    const p = W.leafPoints(); return p && p.length ? { t: p[p.length - 1].t, label: "" } : null;
  }
  const seaName = () => place(D.milestones.length ? D.milestones[D.milestones.length - 1].label : D.name);
  const gDots = [];
  function gDot(color, u, v, k) { const d = makeDot(color); const [x, z] = toXZ(u, v); d.position.copy(toWorld(x, z, span * 0.006)); if (k) d.scale.multiplyScalar(k); gDots.push(d); return d; }
  function gUndot(d) { if (!d) return; W.scene.remove(d); if (d.material) { if (d.material.map) d.material.map.dispose(); d.material.dispose(); } const k = gDots.indexOf(d); if (k >= 0) gDots.splice(k, 1); }
  const tSlider = (v) => 1800 * Math.pow(86400 * 60 / 1800, v / 1000);          // 30 min .. 60 days, log scale
  const tSliderInv = (t) => clamp(Math.round(1000 * Math.log(t / 1800) / Math.log(86400 * 60 / 1800)), 0, 1000);
  // the closed parts at the end of a game: how to play, data and accuracy. Which ones are open is kept over a redraw
  const GMORE = new Set(), more = (k, title, html) => `<details class="gmore" data-k="${k}"${GMORE.has(k) ? " open" : ""}><summary>${esc(title)}</summary>${html}</details>`;
  const howBox = (id, ...txt) => more(id + "how", Y().how, txt.map((x) => `<p class="small">${esc(x)}</p>`).join("")), dataBox = (id, html) => more(id + "data", Y().dataT, html), sm = (x) => `<p class="small">${esc(x)}</p>`;
  const noteBox = (kind, txt) => `<p class="small gnote"><b>${esc(kind === "live" ? Y().live : Y().model)}:</b> ${esc(txt)}</p>`;

  // ---- D6 badges (first, so every game can award them); safe to call at any time ----
  const PAGES = ["ashland", "wagner", "bear", "rogue", "applegate", "illinois", "littlebutte", "evans"];
  const GAMES = ["d1", "d2", "d3", "d4", "d5", "d7"];
  function bget() { let b = null; try { b = JSON.parse(localStorage.getItem("wsBadges") || "{}"); } catch (e) { b = {}; } if (!b || typeof b !== "object" || Array.isArray(b)) b = {}; for (const k of ["g", "p", "d"]) if (!b[k] || typeof b[k] !== "object" || Array.isArray(b[k])) b[k] = {}; return b; }
  function badge(kind, id) {
    try {
      if (!/^[gpd]$/.test(kind) || !id) return false; const b = bget(); if (b[kind][id]) return false;
      b[kind][id] = 1; localStorage.setItem("wsBadges", JSON.stringify(b)); if (typeof gRedraw === "function") gRedraw("gd-d6"); return true;
    } catch (e) { return false; }
  }
  function badgeCounts() {
    const b = bget(), ids = [...new Set(D.gauges.map((g) => g.id))];
    return { pages: [PAGES.filter((k) => b.p[k]).length, PAGES.length], gauges: [ids.filter((k) => b.g[k]).length, ids.length], games: [GAMES.filter((k) => b.d[k]).length, GAMES.length] };
  }
  if (D.key) badge("p", D.key);
  const d6HTML = () => { const t = Y(), c = badgeCounts(); const li = (lab, [n, m]) => `<li>${esc(lab(n, m))}${n >= m ? ` · <b>${esc(t.got)}</b>` : ""}</li>`;
    return `<ul>${li(t.pg, c.pages)}${li(t.gg, c.gauges)}${li(t.gm, c.games)}</ul><p class="small">${esc(t.d6H)}</p><div class="row"><button type="button" id="gbclr" class="mini">${esc(t.clr)}</button></div>`; };
  function d6Wire() { const b = $("gbclr"); if (b) b.addEventListener("click", () => { try { localStorage.removeItem("wsBadges"); } catch (e) { /* storage blocked */ } if (D.key) badge("p", D.key); gRedraw("gd-d6"); }); }

  // ---- D1 guess the arrival, and the daily challenge ----
  const G1 = { spot: null, daily: false, guess: 7 * 3600, res: null, dot: null };
  const dailySpot = (day) => spotFrom(`d1|${D.key}|${day || pacDay()}`);
  function d1Pick(daily, seed) {
    gStopAll("d1"); gUndot(G1.dot); G1.res = null; G1.daily = !!daily;
    G1.spot = daily ? dailySpot() : spotFrom(`r|${D.key}|${seed === undefined ? Date.now() + Math.random() : seed}`);
    if (G1.spot) { G1.dot = gDot("#7CFC00", G1.spot.u, G1.spot.v); try { W.flyTo([G1.spot.u, G1.spot.v]); } catch (e) { /* camera */ } }
    return G1.spot;
  }
  function d1Lock(guess) {
    const t = Y(); if (!G1.spot) return null; if (guess > 0) G1.guess = guess;
    GM.quiet = true; try { W.dropLeaf(G1.spot.u, G1.spot.v, G1.daily ? t.daily : t.rand); } finally { GM.quiet = false; } const a = arrival(W.state.leaf);
    if (!a || !(a.t > 0)) { G1.res = { err: t.fail }; return G1.res; }
    const s = logScore(G1.guess, a.t, 4); G1.res = { t: a.t, label: a.label, g: G1.guess, s };
    if (G1.daily) { const day = pacDay(), all = store.get("wsDaily", {}); const k = `${day}|${D.key}`; if (!(all[k] >= s)) { all[k] = s; for (const x of Object.keys(all)) if (x.slice(0, 10) < day.slice(0, 8)) delete all[x]; store.set("wsDaily", all); } }
    gUndot(G1.dot); G1.dot = null; badge("d", "d1"); return G1.res;
  }
  const d1HTML = () => { const t = Y(), r = G1.res, best = store.get("wsDaily", {})[`${pacDay()}|${D.key}`];
    const pick = `<div class="row"><button type="button" id="g1day"${G1.spot ? "" : ` class="gmain"`}>${esc(t.daily)}</button><button type="button" id="g1rnd">${esc(t.rand)}</button></div>`;
    return `${G1.spot ? "" : `<p>${esc(t.s1(seaName()))}</p>${pick}`}
      ${G1.spot && !r ? `<label for="g1t">${esc(t.guess)}: <output id="g1o" class="gbig">${esc(W.fmtT(G1.guess))}</output></label><input type="range" id="g1t" min="0" max="1000" step="1" value="${tSliderInv(G1.guess)}"><button type="button" id="g1lock" class="gmain">${esc(t.lock)}</button>` : ""}
      ${r ? (r.err ? `<p role="status">${esc(r.err)}</p>` : `<p role="status"><b>${esc(t.d1R(W.fmtT(r.t), W.fmtT(r.g), r.s))}</b></p><button type="button" id="g1fly" class="gmain">${esc(t.flyR)}</button>`) : ""}
      ${G1.spot ? pick : ""}${G1.spot && G1.daily ? sm(t.dailyN(pacDay())) : ""}${best >= 0 ? sm(t.best(best)) : ""}
      ${howBox("d1", t.d1I(seaName()), t.d1S)}${dataBox("d1", noteBox("model", t.noteM) + noteBox("live", t.d1L))}`; };
  function d1Wire() {
    const a = $("g1day"); if (!a) return;
    a.addEventListener("click", () => { d1Pick(true); gRedraw("gd-d1"); }); $("g1rnd").addEventListener("click", () => { d1Pick(false); gRedraw("gd-d1"); });
    const sl = $("g1t"); if (sl) sl.addEventListener("input", (e) => { G1.guess = tSlider(+e.target.value); const o = $("g1o"); if (o) o.textContent = W.fmtT(G1.guess); });
    const lk = $("g1lock"); if (lk) lk.addEventListener("click", () => { d1Lock(); gRedraw("gd-d1"); });
    const fl = $("g1fly"); if (fl) fl.addEventListener("click", () => { openG(false); start(); });
  }

  // ---- D2 guess today's flow at a gauge (live USGS reading, fetched only when revealed) ----
  const G2 = { id: null, guess: 0, res: null, busy: false };
  const g2Gauges = () => D.gauges.filter((g) => g.inShed || (g.seg >= 0 && g.u >= 0 && g.u <= 1 && g.v >= 0 && g.v <= 1));
  const g2Def = () => { const gs = g2Gauges(); return (gs.find((g) => g.id === "14361500") || gs[0] || D.gauges[0] || {}).id; };
  const medToday = (G) => G && G.p50 ? G.p50[Math.min(W.doy(), G.p50.length - 1)] : NaN;
  async function d2Reveal() {
    const t = Y(), G = D.gauges.find((g) => g.id === G2.id); if (!G || !(G2.guess > 0)) return null;
    const seq = ++GM.seq; G2.busy = true; let q = NaN, at = null, note = "", err = "";
    try {
      const rd = GM.reader || ((id) => W.usgsLatest([id], "00060"));
      const r = await rd(G.id); const x = r && r[G.id]; if (x && x.v >= 0) { q = x.v; at = x.at; }
      else throw new Error("no reading");
    } catch (e) {
      const live = W.state.live && W.state.live[G.id];
      if (/429/.test(String(e && e.message))) err = t.busy;
      else if (live > 0 && !W.state.past) { q = live; at = W.state.liveAt && W.state.liveAt[G.id]; note = t.fromLoad; }
      else err = t.offline;
    }
    if (seq !== GM.seq) return null;
    G2.busy = false;
    G2.res = err ? { err } : { q, at, note, g: G2.guess, s: logScore(G2.guess, q, 3) };
    if (!err) { badge("g", G.id); badge("d", "d2"); }
    return G2.res;
  }
  const d2HTML = () => { const t = Y(); if (!G2.id) G2.id = g2Def(); const G = D.gauges.find((g) => g.id === G2.id); const md = medToday(G);
    if (!(G2.guess > 0)) G2.guess = md > 0 ? md : 100; const lo = (md > 0 ? md : 100) / 20; const r = G2.res;
    const sv = clamp(Math.round(500 + 500 * Math.log(G2.guess / (lo * 20)) / Math.log(20)), 0, 1000);
    return `<p>${esc(t.s2)}</p><label for="g2g">${esc(t.gauge)}</label><select id="g2g">${g2Gauges().map((g) => `<option value="${esc(g.id)}"${g.id === G2.id ? " selected" : ""}>${esc(g.name.replace(/, (OR|CA)$/, ""))}</option>`).join("")}</select>
      ${md > 0 ? `<p class="small">${esc(t.normal(W.UN.q(md)))}</p>` : ""}
      <label for="g2q">${esc(t.guess)}: <output id="g2o" class="gbig">${esc(W.UN.q(G2.guess))}</output></label><input type="range" id="g2q" min="0" max="1000" step="1" value="${sv}" data-lo="${lo}">
      <button type="button" id="g2go" class="gmain"${G2.busy ? " disabled" : ""}>${esc(G2.busy ? t.wait : t.reveal)}</button>
      ${r ? (r.err ? `<p role="status">${esc(r.err)}</p>` : `<p role="status"><b>${esc(t.d2R(W.UN.q(r.q), r.at ? W.fmtWhen(new Date(r.at)) : "", W.UN.q(r.g), r.s))}</b>${r.note ? ` <span class="small">${esc(r.note)}</span>` : ""}</p>`) : ""}
      ${howBox("d2", t.d2I)}${dataBox("d2", noteBox("live", t.d2F))}`; };
  function d2Wire() {
    const s = $("g2g"); if (!s) return;
    s.addEventListener("change", (e) => { G2.id = e.target.value; G2.guess = 0; G2.res = null; gRedraw("gd-d2"); });
    $("g2q").addEventListener("input", (e) => { const lo = +e.target.dataset.lo || 5; G2.guess = +(lo * Math.pow(400, +e.target.value / 1000)).toPrecision(3); const o = $("g2o"); if (o) o.textContent = W.UN.q(G2.guess); });
    $("g2go").addEventListener("click", async () => { G2.busy = true; gRedraw("gd-d2"); await d2Reveal(); G2.busy = false; gRedraw("gd-d2"); });
  }

  // ---- D3 fastest to the sea from inside today's circle ----
  const G3 = { on: false, area: null, ring: null, tries: [], msg: "" };
  function d3Area(day) {
    const sp = spotFrom(`d3|${D.key}|${day || pacDay()}`); if (!sp) return null;
    return { u: sp.u, v: sp.v, r: clamp(span * 0.05, 0.8, 5), day: day || pacDay() };
  }
  const inArea = (A, u, v) => !!A && Math.hypot((u - A.u) * D.wkm, (v - A.v) * D.hkm) <= A.r;
  const d3Key = (A) => `${A.day}|${D.key}`;
  function d3Best(A) { const b = store.get("wsFast", {})[d3Key(A)]; return b && b.t > 0 ? b : null; }
  function d3Record(A, t, lat, lon) {      // keeps the lower time; returns true when it is a new best
    if (!(t > 0)) return false; const all = store.get("wsFast", {}), k = d3Key(A), b = all[k];
    if (b && b.t > 0 && b.t <= t) return false; all[k] = { t, lat: +(+lat).toFixed(5), lon: +(+lon).toFixed(5) }; store.set("wsFast", all); return true;
  }
  function d3Start() {
    gStopAll("d3"); d3Stop(); G3.area = d3Area(); if (!G3.area) return false; G3.on = true; G3.tries = []; G3.msg = Y().d3Pick; GM.active = "d3";
    const n = 72, pos = new Float32Array(n * 3), [cx, cz] = toXZ(G3.area.u, G3.area.v);
    for (let k = 0; k < n; k++) { const a = 2 * Math.PI * k / n, x = cx + G3.area.r * Math.cos(a), z = cz + G3.area.r * Math.sin(a); pos.set([x, groundTop(x, z) + span * 0.003, z], k * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    G3.ring = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true })); G3.ring.renderOrder = 28; W.scene.add(G3.ring);
    try { W.flyTo([G3.area.u, G3.area.v]); } catch (e) { /* camera */ }
    return true;
  }
  function d3Stop() { if (G3.ring) { W.scene.remove(G3.ring); G3.ring.geometry.dispose(); G3.ring.material.dispose(); G3.ring = null; } G3.on = false; if (GM.active === "d3") GM.active = ""; }
  function d3Drop() {
    const L = W.state.leaf, t = Y(); if (!G3.on || !L) return null;
    if (!inArea(G3.area, L.u0, L.v0)) { G3.msg = t.d3Out; gRedraw("gd-d3"); return { out: true }; }
    const a = arrival(L); if (!a) return null; const nb = d3Record(G3.area, a.t, L.lat !== undefined ? L.lat : W.uvToLonLat(L.u0, L.v0)[1], L.lon !== undefined ? L.lon : W.uvToLonLat(L.u0, L.v0)[0]);
    G3.tries.push(a.t); G3.msg = `${t.d3Try(W.fmtT(a.t))}${nb ? " · " + t.d3New : ""}`; badge("d", "d3");
    if (EP && nb) { const ll = W.uvToLonLat(L.u0, L.v0); lbSend(G3.area, a.t, L.lat !== undefined ? L.lat : ll[1], L.lon !== undefined ? L.lon : ll[0]); }
    gRedraw("gd-d3"); return { t: a.t, best: nb };
  }
  // ---- shared leaderboard (only with EP set): a new best on this device is sent; the day's top 20 is shown ----
  // Sent only for today's live flows as everyone sees them (no what-if, past-day replay or flow slider). Nothing personal:
  // page, day, time, drop point (the service rounds it to 0.001 degree and never shows it) and an optional made-up name =
  // two indexes into the word lists above (no free text, so nothing to filter). The name choice is kept in wsNick.
  const LB = { list: null, day: null, busy: false, err: "", sent: "", seq: 0 };
  const lbFetch = (u, o) => (GM.fetch || fetch)(u, o);
  const lbFair = () => !W.state.past && W.state.mode === "live" && !!W.state.liveOk && W.state.mult === 1 && !wiOn();
  const nickOk = (n) => Array.isArray(n) && n.length === 2 && n.every((x) => Number.isInteger(x) && x >= 0 && x < 16);
  const nickGet = () => { const n = store.get("wsNick", {}).n; return nickOk(n) ? n : null; };
  const nickName = (n) => { const t = Y(); return nickOk(n) ? t.nick(t.nickA[n[0]], t.nickB[n[1]]) : t.anon; };
  async function lbLoad(A) {
    if (!EP || !A) return null; const seq = ++LB.seq; LB.busy = true; LB.err = ""; LB.day = A.day;
    let list = null, err = "";
    try {
      const r = await lbFetch(`${EP}/api/scores?ws=${encodeURIComponent(D.key)}&day=${encodeURIComponent(A.day)}`, { cache: "no-store" });
      const j = r && r.ok ? await r.json() : null; if (!j || !Array.isArray(j.scores)) throw new Error("bad");
      list = j.scores.filter((s) => s && Number.isFinite(+s.t) && +s.t > 0).slice(0, 20).map((s) => ({ t: +s.t, nick: nickOk(s.nick) ? s.nick : null }));
    } catch (e) { err = Y().lbErr; }
    if (seq !== LB.seq) return null;
    LB.busy = false; LB.list = list; LB.err = err; gRedraw("gd-d3"); return list;
  }
  async function lbSend(A, t, lat, lon) {
    const y = Y(); if (!EP || !A) return null;
    if (!lbFair()) { LB.sent = y.lbFair; return null; }
    const body = { ws: D.key, day: A.day, t: Math.round(t), lat: +(+lat).toFixed(5), lon: +(+lon).toFixed(5), nick: nickGet() };
    let res = null;
    try {
      const r = await lbFetch(`${EP}/api/scores`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => null);
      res = r.ok && j && j.ok ? { rank: +j.rank } : { err: r.status === 429 ? y.lbBusy : y.lbFail };
    } catch (e) { res = { err: y.lbFail }; }
    LB.sent = res.err || (res.rank > 0 ? y.lbSent(res.rank) : ""); await lbLoad(A); gRedraw("gd-d3"); return res;
  }
  const lbHTML = (A) => {
    const t = Y(), n = nickGet(), L = LB.day === (A && A.day) ? LB.list : null;
    const msg = LB.busy ? t.lbLoad : LB.err || (L ? t.lbNone : "");      // nothing until the circle is shown (the list loads then)
    const rows = L && L.length ? `<ol class="small">${L.map((s) => `<li>${esc(W.fmtT(s.t))} · ${esc(nickName(s.nick))}</li>`).join("")}</ol>` : msg ? `<p class="small">${esc(msg)}</p>` : "";
    return `<h3>${esc(t.lbT(A ? A.day : pacDay()))}</h3>${LB.sent ? `<p role="status" class="small">${esc(LB.sent)}</p>` : ""}${rows}
      <p class="small">${esc(t.nickL)}: <b>${esc(n ? nickName(n) : t.nickNone)}</b></p><div class="row"><button type="button" id="g3nick" class="mini">${esc(t.nickNew)}</button>${n ? `<button type="button" id="g3nonick" class="mini">${esc(t.nickOff)}</button>` : ""}</div><p class="small">${esc(t.lbB)}</p>`;
  };
  function lbWire() {
    const a = $("g3nick"); if (a) a.addEventListener("click", () => { store.set("wsNick", { n: [Math.floor(Math.random() * 16), Math.floor(Math.random() * 16)] }); gRedraw("gd-d3"); });
    const b = $("g3nonick"); if (b) b.addEventListener("click", () => { try { localStorage.removeItem("wsNick"); } catch (e) { /* storage blocked */ } gRedraw("gd-d3"); });
  }
  W.HOOKS.drop.push(() => { if (GM.quiet) return; if (GM.active === "d3") d3Drop(); else if (GM.active === "d7") d7Guess(); });
  const d3HTML = () => { const t = Y(), b = G3.area ? d3Best(G3.area) : d3Best(d3Area() || { day: pacDay() });
    return `${G3.on ? "" : `<p>${esc(t.d3I(seaName()))}</p>`}${G3.msg ? `<p role="status"><b>${esc(G3.msg)}</b></p>` : ""}${b ? `<p>${esc(t.d3Best(W.fmtT(b.t)))}</p>` : ""}
      ${G3.on ? `<div class="row"><button type="button" id="g3stop">${esc(t.stop)}</button></div>` : `<button type="button" id="g3go" class="gmain">${esc(t.d3Go)}</button>`}
      ${EP ? lbHTML(G3.area || d3Area()) : ""}${howBox("d3", t.d3I(seaName()), ...(EP ? [] : [t.d3B]))}${dataBox("d3", noteBox("model", t.noteM))}`; };
  function d3Wire() { const a = $("g3go"); if (a) a.addEventListener("click", () => { d3Start(); if (EP) { LB.sent = ""; lbLoad(G3.area); } gRedraw("gd-d3"); const A = G3.area; if (A) gFrame([0, 1, 2, 3, 4, 5, 6, 7].map((k) => [A.u + A.r * Math.cos(k * Math.PI / 4) / D.wkm, A.v + A.r * Math.sin(k * Math.PI / 4) / D.hkm])); }); const s = $("g3stop"); if (s) s.addEventListener("click", () => { d3Stop(); G3.msg = ""; gRedraw("gd-d3"); }); if (EP) lbWire(); }

  // ---- D4 salmon run: upstream from this map's outlet along the real network ----
  // Energy units: km of easy swimming. A segment costs len x (1 + (V / 3 ft/s)^2) x warm x low, where warm = 1.3 at a
  // NorWeST August mean of 16 °C or more and 1.8 at 20 °C or more, low = 1.5 under 10 cfs; a partly passable barrier 3 more;
  // swimming back down costs a fifth. Blocked barriers and lakes (dams) send the fish back. Budget: 1.5 x the direct path + 5.
  // ODFW barriers are matched to the mapped stream within about 130 m, so a culvert on a side creek can land on the river
  // it crosses near: a "blocked" barrier with salmon mapped (ODFW) on the streams just above it counts as partly passable.
  const TWB = D.tw ? Uint8Array.from(atob(D.tw), (c) => c.charCodeAt(0)) : null;
  const twAt = (i) => TWB && TWB[2 * i] ? TWB[2 * i] / 10 : 0;
  const OUTSEG = (() => { let o = -1; for (let i = 0; i < NIN; i++) if ((S.dn[i] < 0 || S.dn[i] >= NIN) && (o < 0 || S.da[i] > S.da[o])) o = i; return o; })();
  const upIn = (i) => topo().ups[i].filter((j) => j < NIN);
  const BARS = new Map(); for (const b of D.barriers || []) if (b[2] < NIN) { if (!BARS.has(b[2])) BARS.set(b[2], []); BARS.get(b[2]).push(b); }
  // removed Rogue main-stem dams (Oregon DEQ, Rogue Basin Water Quality Status and Action Plan, Sept 2011, p. 36: "Savage
  // Rapids Dam removal was completed in 2009 and Gold Ray Dam was removed in 2010"); approximate sites, snapped to the river
  const REMOVED = [{ n: "Gold Ray Dam", y: 2010, lat: 42.436, lon: -122.990 }, { n: "Savage Rapids Dam", y: 2009, lat: 42.4201, lon: -123.2295 }];
  const PASSED = { bear: [0, 1], ashland: [0, 1], wagner: [0, 1], littlebutte: [0, 1], evans: [1] };     // pages whose outlet lies upstream of them
  const remSeg = REMOVED.map((r) => {
    const [u, v] = W.lonlatToUV(r.lon, r.lat); if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return -1;
    let best = -1, bd = 1.5; for (let i = 0; i < NIN; i++) { if (S.o && S.o[i] < 5) continue; const [a, b] = W.segPts(i); for (let k = a; k < b; k++) { const d = Math.hypot((W.XY[2 * k] - u) * D.wkm, (W.XY[2 * k + 1] - v) * D.hkm); if (d < bd) { bd = d; best = i; } } }
    return best;
  });
  function barFrac(i, b) { let bf = 0.5, bd = Infinity; for (let k = 0; k <= 20; k++) { const [u, v] = W.pointOnSeg(i, k / 20); const d = Math.hypot(u - b[0], v - b[1]); if (d < bd) { bd = d; bf = k / 20; } } return bf; }
  function segCost(i) {
    const V = Math.max(W.state.V[i] || 0, 0), q = W.state.Q[i], tw = twAt(i);
    return S.len[i] * (1 + (V / 3) * (V / 3)) * (tw >= 20 ? 1.8 : tw >= 16 ? 1.3 : 1) * (q < 10 ? 1.5 : 1);
  }
  // what entering segment i (from below) does: cost to the top, or to a blocking barrier / the lake's dam and back
  function segPass(i) {
    if (S.lake[i] >= 0) return { block: true, lake: D.names[S.lake[i]] || "", cost: 0, f: 1 };
    const bs = BARS.get(i) || []; let cost = segCost(i); const part = [];
    let blk = null, bf = 0; for (const b of bs) { if (blocks(i, b)) { const f = barFrac(i, b); if (!blk || f > bf) { blk = b; bf = f; } } }
    for (const b of bs) if (!blocks(i, b) && (!blk || barFrac(i, b) > bf)) { cost += 3; part.push(b); }
    if (blk) { const up = segCost(i) * (1 - bf); return { block: true, bar: blk, f: bf, cost: up * 1.2 + part.length * 3 }; }
    return { block: false, cost, part };
  }
  const blocks = (i, b) => !!b[3] && !(S.fish && salmonMask() && upIn(i).some((j) => S.fish[j] & salmonMask()));
  const salmonMask = () => { const fn = D.fishNames || []; let m = 0; ["Fall Chinook", "Spring Chinook", "Coho"].forEach((n) => { const k = fn.indexOf(n); if (k >= 0) m |= 1 << k; }); return m; };
  function pathDown(i) { const p = []; let g = 0; while (i >= 0 && i < NIN && g++ < 5000) { p.push(i); if (i === OUTSEG) return p; i = S.dn[i]; } return null; }
  let TGTS = null, LONG = [];
  function salTargets() {          // tops of the mapped salmon range (or headwaters) reachable from the outlet with no full block or lake
    if (TGTS) return TGTS; const m = salmonMask(), out = [];
    const clear = (p) => p.every((j) => S.lake[j] < 0 && !(BARS.get(j) || []).some((b) => blocks(j, b)));
    for (let i = 0; i < NIN; i++) {
      if (S.lake[i] >= 0) continue; const has = S.fish && m ? (S.fish[i] & m) : 1; if (!has) continue;
      const ups = upIn(i); if (S.fish && m ? ups.some((j) => S.fish[j] & m) : ups.length) continue;
      const p = pathDown(i); if (!p || p.length < 3 || !clear(p)) continue;
      if (p.filter((j) => upIn(j).length > 1).length < 1) continue; out.push(i);
    }
    // keep the runs to at most 30 real choices (the whole Rogue has runs of 100 forks and more), when there are such runs
    const forks = (i) => pathDown(i).filter((j) => j !== i && ways(j).length > 1).length, short = out.filter((i) => forks(i) <= 30);
    // long runs: the few with the fewest forks among those that pass a removed dam (Rogue page), offered as "Long run"
    LONG = out.filter((i) => pathDown(i).some((j) => remSeg.includes(j))).sort((a, b) => forks(a) - forks(b)).slice(0, 6);
    return (TGTS = short.length ? short : out);
  }
  const SAL = { on: false, seg: -1, tgt: -1, E: 0, E0: 0, log: [], over: false, won: false, anim: [], fish: null, tdot: null, opened: new Set() };
  const salLong = () => { salTargets(); return LONG; };
  function salStart(seed, long) {
    gStopAll("d4"); salStop(); const ts = long && salLong().length ? salLong() : salTargets(); if (!ts.length || OUTSEG < 0) return false;
    const r = rng(hash32(`d4|${D.key}|${seed === undefined ? Date.now() + Math.random() : seed}`)); const tgt = ts[Math.floor(r() * ts.length)];
    const p = pathDown(tgt); let c = 0; for (const j of p) c += segPass(j).cost;
    Object.assign(SAL, { on: true, seg: OUTSEG, tgt, E0: 1.5 * c + 5, log: [], keep: [], over: false, won: false, anim: [], opened: new Set(), path: p });
    SAL.E = SAL.E0; const first = segPass(OUTSEG); SAL.E -= first.cost; salNote(OUTSEG, first);
    SAL.fish = makeFish(); salAnim(OUTSEG, 1, 0); salOn();
    const t = Y(), pl = (PASSED[D.key] || []).map((k) => REMOVED[k].n);
    if (pl.length) SAL.log.unshift(t.passed(pl.join(lang === "es" ? " y " : " and ")));
    const [u, v] = W.pointOnSeg(tgt, 0.5); SAL.tdot = gDot("#3ddc84", u, v, 1.2);
    SAL.rdots = remSeg.map((i, k) => { if (i < 0) return null; const [a, b] = W.lonlatToUV(REMOVED[k].lon, REMOVED[k].lat); return gDot("#35e0ff", a, b, 0.8); }).filter(Boolean);
    GM.active = "d4"; salCheck(); return true;
  }
  function salNote(i, ps) {
    const t = Y(); const k = remSeg.indexOf(i); if (k >= 0 && !SAL.opened.has(k)) { SAL.opened.add(k); SAL.keep.push(t.opened(REMOVED[k].n, REMOVED[k].y)); }
    const lp = (x) => { if (SAL.log[SAL.log.length - 1] !== x) SAL.log.push(x); };     // no repeats in a row
    for (const b of ps.part || []) lp(b[3] ? t.soft(b[5] || b[4] || t.bar) : t.part(b[5] || b[4] || t.bar));
    const tw = twAt(i); if (tw >= 16) lp(t.warm(W.US ? `${Math.round(tw * 1.8 + 32)} °F` : `${tw.toFixed(1)} °C`));
    if (W.state.Q[i] < 10) lp(t.low);
    SAL.log = SAL.log.slice(-6);
  }
  // the ways up from a fork: only branches with salmon mapped (ODFW) in them or above, when any has; else every branch
  let FUP = null;
  function fishUp() {
    if (FUP) return FUP; const m = salmonMask(); FUP = new Uint8Array(NIN);
    if (!S.fish || !m) { FUP.fill(1); return FUP; }
    for (const i of topo().ord) if (i < NIN) { if (S.fish[i] & m) FUP[i] = 1; const d = S.dn[i]; if (FUP[i] && d >= 0 && d < NIN) FUP[d] = 1; }
    return FUP;
  }
  const ways = (i) => { const u = upIn(i), f = fishUp(), w = u.filter((j) => f[j]); return w.length ? w : u; };
  const salChoices = () => SAL.on && !SAL.over ? ways(SAL.seg) : [];
  function salChoose(j) {        // swim up branch j from the fork at the top of SAL.seg
    if (!SAL.on || SAL.over || !ways(SAL.seg).includes(j)) return null; const t = Y(), ps = segPass(j);
    if (ps.block) {
      SAL.E -= ps.cost; SAL.log.push(ps.lake !== undefined ? t.lakeB(place(ps.lake)) : t.block(ps.bar[5] || ps.bar[4] || t.bar)); salAnim(j, 1, ps.f); salAnim(j, ps.f, 1);
    } else { SAL.E -= ps.cost; SAL.seg = j; salNote(j, ps); salAnim(j, 1, 0); salOn(); }
    return salCheck();
  }
  function salBack() {
    if (!SAL.on || SAL.over || SAL.seg === OUTSEG) return null;
    let g = 0; do { const i = SAL.seg; SAL.E -= 0.2 * segCost(i); salAnim(i, 0, 1); SAL.seg = S.dn[i]; } while (SAL.seg !== OUTSEG && ways(SAL.seg).length === 1 && SAL.E > 0 && g++ < 5000);
    return salCheck();
  }
  // no choice to make: keep swimming up the only way (stops at the target, a fork, a headwater, a block ahead or no energy)
  // a long reach also pauses after a seventh of the energy, so a wrong branch can still be left in time
  function salOn() {
    let g = 0; const e0 = SAL.E;
    while (SAL.seg !== SAL.tgt && SAL.E > 0 && ways(SAL.seg).length === 1 && e0 - SAL.E < SAL.E0 / 7 && g++ < 5000) {
      const j = ways(SAL.seg)[0], ps = segPass(j); if (ps.block) break;
      SAL.E -= ps.cost; SAL.seg = j; salNote(j, ps); salAnim(j, 1, 0);
    }
  }
  function salCheck() {
    if (SAL.seg === SAL.tgt && SAL.E > 0) { SAL.over = true; SAL.won = true; SAL.log.push(Y().win(salPct())); badge("d", "d4"); }
    else if (SAL.E <= 0) { SAL.E = 0; SAL.over = true; SAL.log.push(Y().lose); }
    else if (!upIn(SAL.seg).length) SAL.log.push(Y().dead);
    SAL.log = SAL.log.slice(-6); gRedraw("gd-d4"); return { seg: SAL.seg, E: SAL.E, over: SAL.over, won: SAL.won };
  }
  const salPct = () => Math.max(0, Math.round(100 * SAL.E / Math.max(SAL.E0, 1e-9)));
  function salStop() { gUndot(SAL.tdot); SAL.tdot = null; for (const d of SAL.rdots || []) gUndot(d); SAL.rdots = []; if (SAL.fish) { W.scene.remove(SAL.fish); SAL.fish.material.map.dispose(); SAL.fish.material.dispose(); SAL.fish = null; } SAL.on = false; SAL.anim = []; if (GM.active === "d4") GM.active = ""; }
  function makeFish() {
    const c = document.createElement("canvas"); c.width = 96; c.height = 48; const g = c.getContext("2d");
    if (g) { g.fillStyle = "#ff6f61"; g.strokeStyle = "#111"; g.lineWidth = 4; g.beginPath(); g.ellipse ? g.ellipse(42, 24, 30, 13, 0, 0, 2 * Math.PI) : g.arc(42, 24, 16, 0, 2 * Math.PI); g.moveTo(70, 24); g.lineTo(92, 8); g.lineTo(92, 40); g.closePath(); g.fill(); g.stroke(); g.fillStyle = "#111"; g.beginPath(); g.arc(22, 20, 3.5, 0, 2 * Math.PI); g.fill(); }
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
    m.renderOrder = 31; const k = Math.max(W.leafSprite.scale.x * 1.1, span * 0.014); m.scale.set(k, k / 2, 1); W.scene.add(m); return m;
  }
  function salAnim(i, f0, f1) { SAL.anim.push({ i, f0, f1, t: 0, dur: clamp(S.len[i] / Math.max(span * 0.02, 0.05), 0.4, 2.5) * (reduceMotion ? 2 : 1) }); }
  function salFrame(dt) {
    if (!SAL.on || !SAL.fish || !SAL.anim.length) return; const a = SAL.anim[0]; a.t += dt;
    const f = a.f0 + (a.f1 - a.f0) * clamp(a.t / a.dur, 0, 1); const [u, v] = W.pointOnSeg(a.i, f); const [x, z] = toXZ(u, v);
    SAL.fish.position.copy(toWorld(x, z, span * 0.007));
    if (a.t >= a.dur) { SAL.anim.shift(); if (!SAL.anim.length) gRedraw("gd-d4"); }
  }
  const segName = (i) => place(D.names[S.n[i]] || Y().unnamed);
  const d4HTML = () => { const t = Y(), m = salmonMask(); const startN = OUTSEG >= 0 && S.dn[OUTSEG] < 0 ? t.sea : t.edge;
    const go = `<button type="button" id="g4go" class="gmain">${esc(SAL.on ? t.d4New : t.d4Go)}</button>${salLong().length ? `<button type="button" id="g4long" class="gwide">${esc(t.d4Long)}</button>` : ""}`, all = SAL.keep ? SAL.keep.concat(SAL.log) : [];
    let body = "";
    if (!SAL.on) body = `<p>${esc(t.s4(startN))}</p>${go}`;
    else {
      const pct = salPct(), busy = SAL.anim.length > 0, last = SAL.log[SAL.log.length - 1] || "";
      body = `<div class="gstat"><label for="g4e">${esc(t.energy)}: ${pct}%</label><meter id="g4e" min="0" max="100" low="25" high="60" optimum="100" value="${pct}"></meter><button type="button" id="g4stop">${esc(t.endRun)}</button></div>`;
      if (SAL.over) body += `<p role="status"><b>${esc(last)}</b></p>${go}`;
      else {
        const ch = salChoices();
        body += `<p class="small">${esc(t.here(segName(SAL.seg)))} ${esc(t.goal(segName(SAL.tgt)))}</p>${last ? `<p class="small gev" role="status">${esc(last)}</p>` : ""}<p><b>${esc(t.fork)}</b></p><div class="gways">${ch.map((j) => `<button type="button" data-sal="${j}"${busy ? " disabled" : ""}><b>${esc(segName(j))}</b> <span>${esc(W.UN.q(W.state.Q[j]))}${S.fish && m && S.fish[j] & m ? ` · ${esc(t.fishH)}` : ""}</span></button>`).join("")}</div>
          ${SAL.seg !== OUTSEG ? `<button type="button" id="g4back" class="gquiet"${busy ? " disabled" : ""}>${esc(t.back)}</button>` : ""}`;
      }
    }
    const rl = remSeg.map((i, k) => i >= 0 ? t.remY(REMOVED[k].n, REMOVED[k].y) : "").filter(Boolean);
    return body + (SAL.on && all.length ? more("d4log", t.soFar, `<ul class="small">${all.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`) : "") + howBox("d4", t.d4I(startN), ...(rl.length ? [t.rem(rl.join("; "))] : [])) + dataBox("d4", noteBox("model", t.noteM) + sm(t.d4N)); };
  function d4Wire() {
    const show = () => { gRedraw("gd-d4"); if (SAL.on) gFrame(SAL.path.flatMap((i) => [0, 0.5, 1].map((f) => W.pointOnSeg(i, f)))); }, a = $("g4go"); if (a) a.addEventListener("click", () => { salStart(); show(); });
    const lg = $("g4long"); if (lg) lg.addEventListener("click", () => { salStart(undefined, true); show(); });
    const s = $("g4stop"); if (s) s.addEventListener("click", () => { salStop(); gRedraw("gd-d4"); });
    const box = $("gd-d4"); if (box) box.querySelectorAll("button[data-sal]").forEach((b) => b.addEventListener("click", () => salChoose(+b.dataset.sal)));
    const bk = $("g4back"); if (bk) bk.addEventListener("click", salBack);
  }

  // ---- D5 dam operator: a dam's daily release through a storm or a dry summer (what-if hook) ----
  // Flood flows from NOAA NWPS (read 12 7 26): GRAO3 Rogue River at Grants Pass (USGS 14361500): flood stage (minor) 20 ft,
  // 58,510 cfs; ARWO3 Applegate River near Wilderville (14369500): 13 ft, 19,320 cfs. Lake sizes: usable capacity in this
  // page's conditions list (Lost Creek 315,000 af, Applegate 75,200 af). Fish flow: game threshold, the lowest monthly normal.
  const DAMOP = [{ lake: "Lost Creek Lake", res: "Lost Creek", g: "14361500", lid: "GRAO3", stage: 20, flood: 58510 }, { lake: "Applegate Lake", res: "Applegate", g: "14369500", lid: "ARWO3", stage: 13, flood: 19320 }];
  const AFD = 1.98347;          // acre-feet in 1 cfs for a day
  function damSetup() {
    for (const o of DAMOP) {
      const dm = DAMS.find((x) => x.name === o.lake), G = D.gauges.find((g) => g.id === o.g); if (!dm || !G || !(G.seg >= 0) || G.seg >= NIN) continue;
      let j = dm.out, k = 0, ok = false; while (j >= 0 && k++ < 5000) { if (j === G.seg) { ok = true; break; } j = S.dn[j]; } if (!ok) continue;
      const rs = ((D.conditions || {}).res || []).find((r) => r.name === o.res); if (!rs || !(rs.usable > 0)) continue;
      const set = new Set(dm.segs), inS = []; for (let i = 0; i < S.dn.length; i++) if (!set.has(i) && set.has(S.dn[i])) inS.push(i);
      const nm = (G.n || G.q || []).slice(1, 13).filter((x) => x > 0);     // [annual, Jan..Dec], as engine.js reads g.n[month]
      return Object.assign({}, o, { dm, G, cap: rs.usable, inS, fish: nm.length ? Math.min(...nm) : 0, nw: G.n ? G.nw || "1991-2020" : "NHDPlus EROM" });
    }
    return null;
  }
  // gauge flow with no release (A) and the lake's inflow (I) for weather factors f; the release adds to A one for one
  function damMeasure(P, f) {
    Object.assign(WI, { storm: f.storm || 1, melt: 1, dry: f.dry || 1, rel: { [P.dm.name]: 0 } }); W.refresh();
    let I = 0; for (const i of P.inS) I += W.state.Q[i]; return { A: W.state.Q[P.G.seg], I };
  }
  function damPlan(P, kind) {
    const saved = { storm: WI.storm, melt: WI.melt, dry: WI.dry, rel: Object.assign({}, WI.rel) }; const days = [];
    try {
      if (kind === "storm") {
        const SH = [1, 1.6, 3, 5, 7, 4.5, 2.5, 1.5], m1 = damMeasure(P, { storm: 1 }), m2 = damMeasure(P, { storm: 2 });
        const a = m2.A - m1.A, i = m2.I - m1.I, F = P.flood;       // linear in the storm factor
        let s = Math.min((1.2 * F - m1.A - m1.I) / Math.max(a + i, 1e-6), (0.85 * F - m1.A) / Math.max(a, 1e-6)) + 1;
        s = clamp(s, 1, 60);
        for (const x of SH) { const m = damMeasure(P, { storm: Math.max(1, 1 + (s - 1) * x / 7) }); days.push({ A: m.A, I: m.I, f: Math.max(1, 1 + (s - 1) * x / 7) }); }
        return { kind, days, S0: 0.5 * P.cap, cap: P.cap, flood: P.flood, fish: P.fish, k: 0, S: 0.5 * P.cap, pts: 0, log: [] };
      }
      const m1 = damMeasure(P, { dry: 1 }); const d = clamp(0.7 * P.fish / Math.max(m1.A + m1.I, 1e-6), 0.05, 1);
      const m = damMeasure(P, { dry: d }); for (let k = 0; k < 8; k++) days.push({ A: m.A, I: m.I, f: d });
      let need = 0; for (const x of days) need += Math.max(0, P.fish * 1.05 - x.A - x.I) * AFD;
      const S0 = Math.min(P.cap, 1.25 * need + 0.02 * P.cap);
      return { kind, days, S0, cap: P.cap, flood: P.flood, fish: P.fish, k: 0, S: S0, pts: 0, log: [] };
    } finally { Object.assign(WI, saved); W.refresh(); }
  }
  // one day: release r (cfs) from the lake; the lake cannot go below empty or above full (the extra spills)
  function damDay(st, r) {
    if (st.k >= st.days.length) return null; const d = st.days[st.k]; let rel = Math.max(0, +r || 0), note = "";
    const avail = st.S + d.I * AFD;
    if (rel * AFD > avail) { rel = avail / AFD; note = "empty"; }
    let S1 = avail - rel * AFD; if (S1 > st.cap) { rel += (S1 - st.cap) / AFD; S1 = st.cap; note = "spill"; }
    const q = d.A + rel, band = q >= st.flood ? "over" : q < st.fish ? "under" : "ok", p = band === "ok" ? 10 : band === "over" ? -10 : 0;
    st.S = S1; st.pts += p; const rec = { k: st.k, rel, q, I: d.I, band, note, S: S1 }; st.log.push(rec); st.k++;
    return rec;
  }
  const damScore = (st) => Math.max(0, Math.round(100 * st.pts / (10 * st.days.length)));
  const G5 = { P: undefined, st: null, rel: 0, saved: null };
  function d5Start(kind) {
    gStopAll("d5");
    if (G5.P === undefined) G5.P = damSetup(); if (!G5.P) return false;
    if (!G5.saved) G5.saved = { storm: WI.storm, melt: WI.melt, dry: WI.dry, rel: Object.assign({}, WI.rel) };
    G5.st = damPlan(G5.P, kind); G5.rel = Math.round(G5.st.days[0].I); d5Show(); return true;
  }
  function d5Show() {      // the map shows the day's what-if flows with the chosen release (orange WHAT IF banner)
    const st = G5.st; if (!st) return; const d = st.days[Math.min(st.k, st.days.length - 1)];
    Object.assign(WI, { storm: st.kind === "storm" ? d.f : 1, melt: 1, dry: st.kind === "storm" ? 1 : d.f, rel: { [G5.P.dm.name]: Math.round(G5.rel) } }); W.refresh(); drawWIBan();
  }
  function d5Run(r) { const st = G5.st; if (!st) return null; const rec = damDay(st, r === undefined ? G5.rel : r); if (st.k >= st.days.length) badge("d", "d5"); else d5Show(); return rec; }
  function d5End() { if (G5.saved) { Object.assign(WI, G5.saved); G5.saved = null; W.refresh(); drawWIBan(); } G5.st = null; }
  const d5HTML = () => { const t = Y(); if (G5.P === undefined) G5.P = damSetup(); const P = G5.P;
    if (!P) return `<p>${esc(t.d5None)}</p><div class="opts">${(window.SHEDS_NAV || []).filter((n) => n.key === "rogue" || n.key === "applegate").sort((a) => (a.key === "rogue" ? -1 : 1)).map((n) => `<a class="golink gbtnlink" href="${esc(n.href)}#mode=play">${esc(t.d5Go(place(n.key === "rogue" ? "Lost Creek Lake" : "Applegate Lake"), n.name))}</a>`).join("")}</div>`;
    const gN = P.G.name.replace(/, (OR|CA)$/, ""), st = G5.st;
    const go = `<button type="button" data-d5="storm" class="gmain">${esc(t.storm)}</button><button type="button" data-d5="summer" class="gwide">${esc(t.summer)}</button>`;
    let h = st ? "" : `<p>${esc(t.s5(place(P.lake), gN))}</p>${go}`;
    if (st) {
      const last = st.log[st.log.length - 1], done = st.k >= st.days.length, d = st.days[Math.min(st.k, st.days.length - 1)];
      h += `<p class="small">${esc(t.flood)} ${esc(W.UN.q(st.flood))} · ${esc(t.fish)} ${esc(W.UN.q(st.fish))} · ${esc(t.full(Math.round(100 * st.S / st.cap)))}</p>`;
      if (last) h += `<p role="status">${esc(t.day(last.k + 1, st.days.length))}: ${esc(t.atG)} ${esc(W.UN.q(last.q))} · <b>${esc(last.band === "over" ? t.over : last.band === "under" ? t.under : t.ok)}</b>${last.note ? ` ${esc(last.note === "spill" ? t.spill : t.empty)}` : ""}</p>`;
      if (!done) { const hi = Math.max(5 * d.I, st.flood * 0.6, 100);
        h += `<p><b>${esc(t.day(st.k + 1, st.days.length))}</b> · ${esc(t.inflow)} ${esc(W.UN.q(d.I))}</p><label for="g5r">${esc(t.rel)}: <output id="g5o" class="gbig">${esc(W.UN.q(G5.rel))}</output></label>
          <input type="range" id="g5r" min="0" max="${Math.round(hi)}" step="${Math.max(1, Math.round(hi / 400))}" value="${Math.round(G5.rel)}"><button type="button" id="g5run" class="gmain">${esc(t.run)}</button>`; }
      else h += `<p class="gbig">${esc(t.score(damScore(st)))}</p>${go}`;
      h += `<button type="button" id="g5end" class="gquiet">${esc(t.quit)}</button>`;
    }
    return h + howBox("d5", t.d5I(place(P.lake), gN)) + dataBox("d5", noteBox("model", t.noteM) + sm(t.d5N(P.stage, W.UN.q(P.flood), W.UN.q(P.fish), P.nw))); };
  function d5Wire() {
    const box = $("gd-d5"); if (!box) return;
    box.querySelectorAll("button[data-d5]").forEach((b) => b.addEventListener("click", () => { d5Start(b.dataset.d5); gRedraw("gd-d5"); }));
    const e = $("g5end"); if (e) e.addEventListener("click", () => { d5End(); gRedraw("gd-d5"); });
    const r = $("g5r"); if (r) r.addEventListener("input", (ev) => { G5.rel = +ev.target.value; const o = $("g5o"); if (o) o.textContent = W.UN.q(G5.rel); });
    if (r) r.addEventListener("change", d5Show);
    const run = $("g5run"); if (run) run.addEventListener("click", () => { d5Run(); gRedraw("gd-d5"); });
  }

  // ---- D7 spill detective: find a hidden spill upstream of a detection point ----
  const G7 = { on: false, src: null, det: null, obs: 0, cp: 0, n: 0, msg: "", found: false, dots: [], ddot: null, sdot: null };
  const KG7 = 500;
  function d7Case(seed) {       // source spot and the detection point: at least 3 h of peak travel and 2 forks below the source
    const r = rng(hash32(`d7|${D.key}|${seed === undefined ? Date.now() + Math.random() : seed}`));
    for (let k = 0; k < 60; k++) {
      const sp = spotFrom(`d7s|${r()}`); if (!sp) return null; const tr = plumeFrom(sp.seg, sp.f, KG7); if (!tr || tr.segT.length < 3) continue;
      let forks = 0, det = null;
      for (let j = 1; j < tr.segT.length; j++) { const st = tr.segT[j]; if (upIn(st.seg).length > 1) forks++; if (forks >= 2 && st.T1 >= 3 * 3600 && S.lake[st.seg] < 0) { det = st; break; } }
      if (!det) continue;
      const p = tr.pts.filter((x) => x.seg === det.seg); const cp = p.length ? p[p.length - 1].cp : 0;
      const [u, v] = W.pointOnSeg(det.seg, 1); return { src: sp, det: { seg: det.seg, u, v }, obs: det.T1, cp };
    }
    return null;
  }
  function d7Start(seed) {
    gStopAll("d7"); d7Stop(); const c = d7Case(seed); if (!c) return false;
    Object.assign(G7, { on: true, src: c.src, det: c.det, obs: c.obs, cp: c.cp, n: 0, msg: "", found: false });
    G7.ddot = gDot("#b04dff", c.det.u, c.det.v, 1.2); GM.active = "d7"; try { W.flyTo([c.det.u, c.det.v]); } catch (e) { /* camera */ } return true;
  }
  function d7Stop() { for (const d of G7.dots) gUndot(d); G7.dots = []; gUndot(G7.ddot); gUndot(G7.sdot); G7.ddot = G7.sdot = null; G7.on = false; if (GM.active === "d7") GM.active = ""; }
  const onLine = (a, b) => { let i = a, g = 0; while (i >= 0 && g++ < 5000) { if (i === b) return true; i = S.dn[i]; } return false; };   // b is a or below it
  // judge a guess at (seg, f): never (does not reach the marker), near / far (peak early / late), branch, or found
  function d7Judge(seg, f) {
    if (!onLine(seg, G7.det.seg)) return { k: "never" };
    const tr = plumeFrom(seg, f, KG7); const st = tr && tr.segT.find((x) => x.seg === G7.det.seg); if (!st) return { k: "never" };
    const dT = st.T1 - G7.obs, same = seg === G7.src.seg, line = onLine(seg, G7.src.seg) || onLine(G7.src.seg, seg);
    if (same || (line && Math.abs(dT) <= Math.max(0.06 * G7.obs, 1200))) return { k: "found", dT };
    if (!line && Math.abs(dT) <= Math.max(0.1 * G7.obs, 1800)) return { k: "branch", dT };
    return { k: dT < 0 ? "near" : "far", dT };
  }
  const d7Pts = (n) => Math.max(10, 100 - 15 * (n - 1));
  function d7Guess() {
    const L = W.state.leaf, t = Y(); if (!G7.on || G7.found || !L) return null;
    G7.n++; const j = d7Judge(L.start, L.startF || 0); G7.dots.push(gDot("#cfd8dc", L.u0, L.v0, 0.7));
    G7.msg = j.k === "never" ? t.never : j.k === "near" ? t.near(W.fmtT(-j.dT)) : j.k === "far" ? t.far(W.fmtT(j.dT)) : j.k === "branch" ? t.branch : t.found(G7.n, d7Pts(G7.n));
    if (j.k === "found") { G7.found = true; d7Reveal(); badge("d", "d7"); }
    gRedraw("gd-d7"); return j;
  }
  function d7Reveal() { if (!G7.src || G7.sdot) return; G7.sdot = gDot("#ff3b30", G7.src.u, G7.src.v, 1.1); }
  const d7HTML = () => { const t = Y();
    const on = G7.on && !G7.found;
    return `${G7.on ? "" : `<p>${esc(t.s7)}</p>`}${G7.on ? `<p>${esc(t.d7C(W.fmtT(G7.obs), mgL(G7.cp)))}</p>` : ""}${G7.msg ? `<p role="status"><b>${esc(G7.msg)}</b></p>` : G7.on ? `<p><b>${esc(t.s7b)}</b></p>` : ""}${G7.on ? sm(t.tries(G7.n)) : ""}
      ${on ? "" : `<button type="button" id="g7go" class="gmain">${esc(t.d7Go)}</button>`}${G7.on ? `<div class="row">${on ? `<button type="button" id="g7give">${esc(t.give)}</button>` : ""}<button type="button" id="g7stop">${esc(t.stop)}</button></div>` : ""}
      ${sm(t.d7P)}${howBox("d7", t.d7I)}${dataBox("d7", noteBox("model", t.noteM) + sm(t.d7N))}`; };
  function d7Wire() {
    const a = $("g7go"); if (a) a.addEventListener("click", () => { d7Start(); gRedraw("gd-d7"); });
    const g = $("g7give"); if (g) g.addEventListener("click", () => { d7Reveal(); G7.msg = Y().was; gRedraw("gd-d7"); });
    const s = $("g7stop"); if (s) s.addEventListener("click", () => { d7Stop(); G7.msg = ""; gRedraw("gd-d7"); });
  }

  // ---- the Play panel and the mode (shell.js contract) ----
  const css4 = document.createElement("style");
  css4.textContent = `
    #gpanel { position: absolute; inset: .6rem .6rem auto auto; inline-size: min(24rem, calc(100% - 1.2rem)); max-block-size: calc(100% - 1.2rem); overflow: auto; z-index: 4; }
    #gpanel p { margin-block: .5rem; } #gpanel label { display: block; margin-block-start: .6rem; } #gpanel input[type=range], #gpanel select { inline-size: 100%; min-block-size: 2.75rem; }
    /* rows of a list of things to open: Play's games and Explore's tools */
    .gsec, #xpanel > details { border-block-start: 1px solid var(--line); padding-block: 0; }
    .gsec > summary, #xpanel > details > summary { display: flex; align-items: center; gap: .8rem; min-block-size: 4.25rem; padding-block: .4rem; list-style: none; cursor: pointer; }
    .gsec > summary::-webkit-details-marker, #xpanel > details > summary::-webkit-details-marker { display: none; }
    .gsec > summary svg { flex: none; inline-size: 2rem; block-size: 2rem; fill: none; stroke: var(--accent); stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
    .grow { flex: 1; min-inline-size: 0; } .grow b { display: block; font-size: 1.05rem; line-height: 1.3; } .grow .gds { display: block; font-size: .9rem; font-weight: 400; line-height: 1.35; color: var(--muted); }
    .gsec > summary::after, #xpanel > details > summary::after { content: ""; flex: none; inline-size: .55rem; block-size: .55rem; margin-inline-end: .3rem; border: solid var(--muted); border-width: 2px 2px 0 0; rotate: 45deg; }
    #xpanel > details > summary::after { rotate: 135deg; } #xpanel > details[open] > summary::after { rotate: -45deg; }
    /* one game at a time: an open game takes the place of the list, and its own row is the way back */
    #gpanel:has(.gsec[open]) :is(.gsec:not([open]), .gintro, .glast) { display: none; }
    /* an open game has one title row: its own, with Close at the end of it */
    #gpanel:has(.gsec[open]) .panelhead { position: absolute; inset: .35rem .6rem auto auto; margin: 0; padding: 0; background: none; z-index: 2; } #gpanel:has(.gsec[open]) .panelhead h2 { display: none; } #gpanel:has(.gsec[open]) .gsec[open] > summary { padding-inline-end: 5.5rem; } #gpanel.playing.playing .gsec[open] > summary { padding-inline-end: 5.5rem; }
    .gsec[open] { border: 0; } .gsec[open] > summary { min-block-size: 2.75rem; padding-block: 0; border-block-end: 1px solid var(--line); } .gsec[open] > summary::after { order: -1; rotate: -135deg; margin-inline: .3rem -.2rem; border-color: var(--text); }
    .gsec[open] > summary svg { inline-size: 1.6rem; block-size: 1.6rem; } .gsec[open] > summary .gds { display: none; } .gsec[open] > summary b { font-size: 1.25rem; } .gsec:not([open]) > summary .vh { display: none; }
    #gpanel .gbody { padding-block: .6rem .2rem; line-height: 1.45; }
    #gpanel .gmain, #gpanel .gwide, #gpanel .gquiet, #gpanel .gbtnlink { display: flex; align-items: center; justify-content: center; inline-size: 100%; min-block-size: 3rem; margin-block-start: .5rem; text-align: center; }
    #gpanel .row > .gmain { inline-size: auto; flex: 1 1 auto; margin: 0; } #gpanel .gmain { background: var(--accent); border-color: var(--accent); color: #111; font-weight: 700; }
    #gpanel .gquiet { background: transparent; min-block-size: 2.75rem; } #gpanel .gbtnlink { border: 1px solid var(--line); border-radius: .5rem; background: #1b2731; color: var(--text); text-decoration: none; }
    #gpanel .gbig { font-size: 1.25rem; font-weight: 700; color: var(--accent); }
    #gpanel .gmore { border-block-start: 1px solid var(--line); margin-block-start: .6rem; } #gpanel .gmore + .gmore { margin-block-start: 0; } #gpanel .gmore > summary { min-block-size: 2.75rem; padding-block: .6rem; font-size: .95rem; list-style: none; } #gpanel .gmore > summary::after { content: ""; inline-size: .5rem; block-size: .5rem; margin-inline: auto .4rem; border: solid var(--muted); border-width: 2px 2px 0 0; rotate: 135deg; } #gpanel .gmore[open] > summary::after { rotate: -45deg; }
    #gpanel #gbld[aria-pressed] { background: #1b2731; border-color: var(--line); color: var(--text); font-weight: 400; }
    #gpanel .gstat { display: flex; align-items: center; gap: .6rem; } #gpanel .gstat label { margin: 0; white-space: nowrap; font-weight: 700; } #gpanel .gstat meter { flex: 1; min-inline-size: 3rem; block-size: 1rem; } #gpanel .gstat button { min-block-size: 2.75rem; white-space: nowrap; }
    #gpanel .gways { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; } #gpanel .gways button { min-block-size: 3.25rem; padding: .3rem .5rem; line-height: 1.25; } #gpanel .gways button:only-child { grid-column: 1 / -1; } #gpanel .gways :is(b, span) { display: block; overflow-wrap: anywhere; } #gpanel .gways span { font-size: .85rem; color: var(--muted); }
    #gpanel .opts button { display: block; inline-size: 100%; text-align: start; margin-block-start: .3rem; min-block-size: 2.75rem; } #gpanel .opts .gmain { text-align: center; }
    #gpanel ul { margin: .3rem 0; padding-inline-start: 1.2rem; } #gpanel .gnote { border-inline-start: 3px solid #f4a51c; padding-inline-start: .4rem; }
    body.flying #gpanel { display: none !important; }
    @media (max-width: 40em) { #gpanel { position: fixed; inset: auto 0 0 0; inline-size: auto; max-block-size: 70vh; border-radius: .9rem .9rem 0 0; z-index: 6; }
      /* while a game is on, the map keeps most of a phone's screen */
      html #gpanel.playing.playing { max-block-size: max(42vh, 15rem); padding: .3rem .75rem .5rem; } #gpanel.playing .panelhead { display: none; } #gpanel.playing p { margin-block: .3rem; } #gpanel.playing .gbody { padding-block: .3rem 0; } }`;
  document.head.appendChild(css4);
  const gbtn = mkEl("button", "gbtn"); gbtn.type = "button"; gbtn.setAttribute("aria-expanded", "false"); gbtn.setAttribute("aria-controls", "gpanel");
  if (xbtn.parentNode) xbtn.parentNode.insertBefore(gbtn, xbtn);
  const gp = mkEl("aside", "gpanel", "box"); gp.hidden = true; stage.appendChild(gp);
  const DE = document.documentElement || {};
  const MODE = { shell: false };
  const dsMode = () => (DE.dataset && DE.dataset.mode) || "";
  const shellOn = () => MODE.shell || !!(DE.dataset && DE.dataset.shell);
  function setMode(m) {          // ask for a mode: through the shell when it is there, else set it here and tell everyone
    if (window.__shell && typeof window.__shell.setMode === "function") { try { window.__shell.setMode(m); return; } catch (e) { /* fall through */ } }
    if (DE.dataset) DE.dataset.mode = m;
    try { window.dispatchEvent(new CustomEvent("wsmode", { detail: { mode: m, from: "play" } })); } catch (e) { onMode(m); }
  }
  // with the shell, its view switch is the way into Play: the Play button only reopens the panel while in play mode
  function onMode(m) { gbtn.hidden = shellOn() && m !== "play"; if (m === "play") openG(true, true); else { openG(false, true); gStopAll(); } }
  // stop every game but one (all when none is named): markers, circle, salmon, the dam game's what-if flows, tap routing
  function gStopAll(keep) {
    if (keep !== "d1") { gUndot(G1.dot); G1.dot = null; G1.spot = null; G1.res = null; }
    if (keep !== "d3") d3Stop(); if (keep !== "d4") salStop(); if (keep !== "d5") d5End(); if (keep !== "d7") d7Stop();
    if (!keep) GM.active = "";
  }
  window.addEventListener("wsmode", (e) => { const d = (e && e.detail) || {}; if (d.from !== "play") MODE.shell = true; onMode(d.mode || dsMode()); });
  // phone bottom sheet: sit above the shell's view switch (#shdock) when it is docked at the bottom of the screen
  function dockPad() {
    const d = $("shdock"); let pad = "";
    if (narrow() && d && !d.hidden && d.getBoundingClientRect) { const r = d.getBoundingClientRect(), h = window.innerHeight || 0; if (r.height > 0 && h && r.bottom >= h - 2) pad = `${Math.max(0, Math.round(h - r.top))}px`; }
    gp.style.bottom = pad;
  }
  window.addEventListener("resize", () => { if (!gp.hidden) dockPad(); });
  window.addEventListener("wsshell", () => { if (!gp.hidden) dockPad(); });
  function openG(open, fromMode) {
    gp.hidden = !open; gbtn.setAttribute("aria-expanded", String(open)); if (open) dockPad();
    if (open) { if (!xp.hidden) openX(false); const p = $("panel"); if (p && !p.hidden) { p.hidden = true; if (ptog) ptog.setAttribute("aria-expanded", "false"); } drawG(); const c = $("gclose"); if (c && c.focus && !fromMode) c.focus(); }
    // no shell: opening the panel is entering Play; closing it only hides it (a game in progress keeps its map pieces)
    if (!fromMode && open && !shellOn() && DE.dataset && dsMode() !== "play") setMode("play");
  }
  gbtn.addEventListener("click", () => { if (gp.hidden && shellOn() && dsMode() !== "play") setMode("play"); else openG(gp.hidden); });
  if (ptog) ptog.addEventListener("click", () => { if (!gp.hidden) { gp.hidden = true; gbtn.setAttribute("aria-expanded", "false"); } });
  xbtn.addEventListener("click", () => { if (!gp.hidden) { gp.hidden = true; gbtn.setAttribute("aria-expanded", "false"); } });
  // Escape: out of a game to the list, then out of the panel
  document.addEventListener("keydown", (e) => { if (e.key !== "Escape" || F || gp.hidden) return; const d = gp.querySelector(".gsec[open]"), s = d && d.querySelector("summary"); if (s) { s.click(); s.focus(); } else openG(false); });
  const GSEC = [["gd-d4", "d4", d4HTML, d4Wire], ["gd-d1", "d1", d1HTML, d1Wire], ["gd-d3", "d3", d3HTML, d3Wire], ["gd-d7", "d7", d7HTML, d7Wire], ["gd-d2", "d2", d2HTML, d2Wire], ["gd-d5", "d5", d5HTML, d5Wire], ["gd-d6", "d6", d6HTML, d6Wire]];
  const WAVE = (y) => `M3 ${y}c3-2.4 3 2.4 6 0s3 2.4 6 0 3 2.4 6 0`, ICON = { ride: "M5 19C5 9 11 4 20 4c0 10-5 15-15 15zM5 19l8-8", d1: "M12 3a9 9 0 1 0 .01 0zM12 7v5l3.5 2", d2: WAVE(7) + WAVE(12) + WAVE(17), d3: "M6 21V4h12l-2.5 4L18 12H6",
    d4: "M3 12c3-5 9-6 13-2l5-3.5v11L16 14c-4 4-10 3-13-2zM7.5 11v.01", d5: "M3 20h18M7 20V5h4l4 15M15 9h6M16 13h5", d6: "M12 3a5.5 5.5 0 1 0 .01 0zM8.5 13L7 21l5-3 5 3-1.5-8", d7: "M10 3a7 7 0 1 0 .01 0zM15 15l6 6M10 6.5c-1.6 2-2.4 3-2.4 4.2a2.4 2.4 0 0 0 4.8 0c0-1.2-.8-2.2-2.4-4.2z" };
  const GOPEN = new Set(), gHead = (id, k) => { const t = Y(); return `<details class="gsec" name="wsgame" id="${id}"${GOPEN.has(id) ? " open" : ""}><summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg><span class="grow"><b>${esc(t[k])}</b> <span class="gds">${esc(t.ds[k])}</span><span class="vh">${esc(t.backG)}</span></span></summary>`; };
  const gIsOn = { "gd-d1": () => !!G1.spot, "gd-d3": () => G3.on, "gd-d4": () => SAL.on, "gd-d5": () => !!G5.st, "gd-d7": () => G7.on };
  function gMark() { if (!gp.classList || !gp.querySelector) return; const d = gp.querySelector(".gsec[open]"); gp.classList.toggle("playing", !!d && !!gIsOn[d.id] && gIsOn[d.id]()); }
  // shows these places in the free part of the map, once the panel has its new size
  function gFrame(uvs) { const go = () => { const f = window.__shell && window.__shell.follow; if (f && f.frame) try { f.frame(uvs); } catch (e) { /* camera */ } }; if (window.requestAnimationFrame) requestAnimationFrame(go); }
  gp.addEventListener("toggle", (e) => { const d = e.target; if (!d.classList) return; if (d.classList.contains("gmore")) { if (!d.isConnected) return; if (d.open) GMORE.add(d.dataset.k); else GMORE.delete(d.dataset.k); } else gMark(); }, true);
  // a press on an open game's own row goes back to the list and stops the game
  gp.addEventListener("click", (e) => { const s = e.target.closest && e.target.closest(".gsec > summary"); if (!s) return; const d = s.parentNode; if (!d.open) { gp.querySelectorAll(".gsec[open]").forEach((x) => { x.open = false; }); return; } gStopAll(); G3.msg = G7.msg = ""; if (d.id !== "gd-ride") gRedraw(d.id); });
  function drawG() {
    gbtn.textContent = Y().play;
    if (gp.hidden) return;
    gp.querySelectorAll(".gsec").forEach((d) => { if (d.open) GOPEN.add(d.id); else GOPEN.delete(d.id); });
    const t = Y(), bl = $("showbuildings");
    gp.setAttribute("aria-label", t.playT);
    gp.innerHTML = `<div class="panelhead"><h2>${esc(t.play)}</h2><button type="button" id="gclose">${esc(X().close)}</button></div>
      <p class="gintro">${esc(t.playS)}</p>
      ${gHead("gd-ride", "ride")}<div class="opts"><button type="button" id="gfly" class="gmain">${esc(t.fly)}</button><button type="button" id="gexp">${esc(t.explore)}</button>${bl ? `<button type="button" id="gbld" aria-pressed="${!!bl.checked}">${esc(t.bld(!!bl.checked))}</button>` : ""}</div><p class="small" id="gridemsg" role="status"></p></details>` +
      GSEC.map(([id, k, html]) => `${gHead(id, k)}<div class="gbody">${html()}</div></details>`).join("") +
      `<div class="row glast"><button type="button" id="glang" lang="${lang === "en" ? "es" : "en"}">${esc(X().langB)}</button></div>`;
    $("gclose").addEventListener("click", () => { openG(false); if (gbtn.focus) gbtn.focus(); });
    $("glang").addEventListener("click", () => { setLang(lang === "en" ? "es" : "en"); const b = $("glang"); if (b && b.focus) b.focus(); });
    $("gfly").addEventListener("click", () => { if (!W.state.leaf) { const m = $("gridemsg"); if (m) m.textContent = t.flyNeed; return; } openG(false); start(); });
    $("gexp").addEventListener("click", () => { openG(false); openX(true); });
    const gb = $("gbld"); if (gb && bl) gb.addEventListener("click", () => { bl.checked = !bl.checked; try { bl.dispatchEvent(new Event("change")); } catch (e) { /* old browser */ } drawG(); });
    for (const [, , , wire] of GSEC) wire(); gMark();
  }
  // redraw one game's section in place (keeps the rest of the panel, and the scroll position)
  function gRedraw(id) {
    if (gp.hidden) return; const sec = GSEC.find((s) => s[0] === id); const el = $(id); if (!sec || !el || !el.querySelector) { drawG(); return; }
    const b = el.querySelector(".gbody"); if (!b) { drawG(); return; } b.innerHTML = sec[2](); sec[3](); gMark();
  }
  LANGF.push(drawG);
  drawG();
  // no shell after load: a 2.7.0-style page; the Play button sets mode=play itself (above). Shell already there: follow it.
  if (dsMode() === "play") openG(true, true);

  // every frame: race, plume, tilt, salmon
  W.HOOKS.frame.push((dt) => { raceFrame(dt); plumeFrame(dt); tiltFrame(); salFrame(dt); });
  drawX();

  window.__play = { meshY, parseLink, makeLink, restore, buildRoute, camAt, leafAt, groundTop, groundY, start, stop, activeMark, title, sub, markW,
    get flight() { return F; }, get lang() { return lang; }, set lang(x) { lang = x === "es" ? "es" : "en"; }, setLang, drawX, openX,
    RC, racerFrom, racePos, raceOrder, addRacer, startRace, clearRace, raceFrame,
    WI, DAMS, applyWI, setWI, resetWI, wiOn, DAYS, loadDay, setFlowMode,
    plumeTrack, plumeC, frontIdx, plumeStart, plumeStop, plumeFrame, get plume() { return PL; },
    pctRank, flowClass, dayStats, gaugeSummary, gaugeAt, openGauge, visGauges, GC,
    addrInfo, get addr() { return AC; }, tiltOffsets, TL, tiltFrame,
    buildTours, tourOpen, tourAnswer, tourNext, tourEnd, highPoint, get tour() { return TR; },
    games: { GM, MODE, onMode, setMode, openG, drawG, get panel() { return gp; }, hash32, rng, pacDay, spotFrom, cands, logScore, arrival, store, plumeFrom,
      G1, dailySpot, d1Pick, d1Lock, G2, d2Reveal, g2Def, medToday, G3, d3Area, inArea, d3Start, d3Stop, d3Drop, d3Best, d3Record,
      LB, lbLoad, lbSend, lbFair, lbHTML, nickOk, nickGet, nickName, repHref, drawX, get EP() { return EP; }, set EP(v) { EP = String(v || ""); },
      SAL, OUTSEG, upIn, segCost, segPass, salTargets, salStart, salChoose, salBack, salStop, salChoices, ways, salFrame, pathDown, twAt, blocks, remSeg, REMOVED, PASSED, BARS, salLong, gStopAll,
      G5, damSetup, damPlan, damDay, damScore, d5Start, d5Run, d5End, AFD, G7, d7Case, d7Start, d7Stop, d7Judge, d7Guess, d7Pts, onLine, badge, bget, badgeCounts, PAGES, GAMES },
    bld: { BL, HX, meshH, decodeTile, prepTile, buildTile, readyTris, roofTris, roofPoint, insideRing, ringArea, pmUV, init: bldInit, update: bldUpdate, build: bldBuild, frame: bldFrame, stats: bldStats, pick: bldPick, select: bldSelect, deselect: bldDeselect, info: bldInfo, roofDrop } };
})();
