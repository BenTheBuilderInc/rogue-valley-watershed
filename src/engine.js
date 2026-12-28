/* Watershed leaf simulator engine. One engine, four data files (window.SHED, window.SHEDS_NAV).
   Flow: NHDPlus V2 EROM monthly mean flow and velocity per segment, scaled by live USGS gauge readings and re-based on
   1991-2020 gauge records (USGS, and OWRD for small streams; v2.0). */
(function () {
  "use strict";
  const D = window.SHED;
  const $ = (id) => document.getElementById(id);
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December"];
  const SPEEDS = [{ s: 60, t: "1 min/s" }, { s: 600, t: "10 min/s" }, { s: 3600, t: "1 hr/s" },
    { s: 21600, t: "6 hr/s" }, { s: 86400, t: "1 day/s" }];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- decode data ----------
  const S = D.segs, NIN = S.nIn, NSEG = S.n.length;
  if (S.uS && !S.u) { S.u = new Uint8Array(NSEG); for (let k = 0, at = 0; k < S.uS.length; k += 2) { at += S.uS[k]; S.u[at] = S.uS[k + 1]; } }   // sparse upstream-gauge sets
  const mw = D.mesh.w, mh = D.mesh.h;
  const hbytes = Uint8Array.from(atob(D.mesh.b64), (c) => c.charCodeAt(0));
  const hraw = new Uint16Array(hbytes.buffer);
  const H = new Float32Array(mw * mh);
  for (let i = 0; i < H.length; i++) H[i] = hraw[i] - 100;   // metres
  const XY = new Float32Array(D.xy.length);
  for (let i = 0; i < D.xy.length; i++) XY[i] = D.xy[i] / 65535;
  const segPts = (i) => [S.off[i], S.off[i + 1]];
  const wkm = D.wkm, hkm = D.hkm, VEX = D.vex;
  const now = new Date();
  const state = {
    month: now.getMonth() + 1, mode: "live", mult: 1, speedIdx: D.timescale, colorBy: "discharge",
    live: {}, liveAt: {}, liveTime: null, liveOk: false, Q: new Float32Array(NSEG), V: new Float32Array(NSEG), bal: new Int8Array(NSEG),
    leaf: null, hoverSeg: -1, labels: true, contours: true, cities: true, roads: true, canals: true, swarm: true, fires: false, snow: true, res: true, rain: "off",
  };
  const OVL = [];                     // image overlays added by extras.js: {img, on, alpha}
  // v2.7: frame hooks run every frame after the map controls, before labels and render (play.js flythrough camera);
  // flow hooks run in computeFlow after the flows add up, before speeds: f(Q) may change Q (play.js "what if");
  // tap hooks run on a map tap before the leaf drop: f(ev) returning true takes the tap (play.js buildings card)
  const HOOKS = { drop: [], card: [], frame: [], flow: [], tap: [] };
  // contour lines: delta + zigzag varint packed uv (0..65535), one array per line
  const CONT = (() => {
    const C = D.contours; if (!C) return [];
    const bin = atob(C.b64); let p = 0, x = 0, y = 0;
    const rd = () => { let r = 0, s = 0, b; do { b = bin.charCodeAt(p++); r += (b & 127) * 2 ** s; s += 7; } while (b & 128); return r % 2 ? -(r + 1) / 2 : r / 2; };
    return C.lv.map((lv, k) => { const a = new Float32Array(C.np[k] * 2); for (let j = 0; j < C.np[k]; j++) { x += rd(); y += rd(); a[2 * j] = x / 65535; a[2 * j + 1] = y / 65535; } return { lv, a, idx: lv % C.ix === 0 }; });
  })();

  function heightUV(u, v) {
    const x = Math.min(Math.max(u, 0), 1) * (mw - 1), y = Math.min(Math.max(v, 0), 1) * (mh - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(x0 + 1, mw - 1), y1 = Math.min(y0 + 1, mh - 1);
    const fx = x - x0, fy = y - y0;
    const a = H[y0 * mw + x0], b = H[y0 * mw + x1], c = H[y1 * mw + x0], d = H[y1 * mw + x1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  const world = (u, v, lift) => new THREE.Vector3((u - 0.5) * wkm, heightUV(u, v) / 1000 * VEX + (lift || 0), (v - 0.5) * hkm);
  const kmPerU = wkm, kmPerV = hkm;

  // segment polyline lengths in map km (for placing things along a segment)
  const segCum = [];
  for (let i = 0; i < NIN; i++) {
    const [a, b] = segPts(i); const cum = [0];
    for (let k = a + 1; k < b; k++) {
      const du = (XY[2 * k] - XY[2 * k - 2]) * kmPerU, dv = (XY[2 * k + 1] - XY[2 * k - 1]) * kmPerV;
      cum.push(cum[cum.length - 1] + Math.hypot(du, dv));
    }
    segCum.push(cum);
  }
  function pointOnSeg(i, f) {           // f 0..1 along the segment, returns [u, v]
    const [a, b] = segPts(i); const cum = segCum[i]; const L = cum[cum.length - 1];
    if (b - a < 2 || L === 0) return [XY[2 * a], XY[2 * a + 1]];
    const t = Math.min(Math.max(f, 0), 1) * L;
    let k = 1; while (k < cum.length - 1 && cum[k] < t) k++;
    const g = (t - cum[k - 1]) / Math.max(cum[k] - cum[k - 1], 1e-9);
    const p = a + k - 1;
    return [XY[2 * p] + (XY[2 * p + 2] - XY[2 * p]) * g, XY[2 * p + 1] + (XY[2 * p + 3] - XY[2 * p + 1]) * g];
  }

  // ---------- flow model ----------
  function gaugeRatio(g) {
    if (state.mode !== "live") return 1;
    const G = D.gauges[g]; const q = state.live[G.id]; const base = G.q[state.month];
    if (!(q > 0) || !(base > 0)) return 1;
    return Math.min(Math.max(q / base, 0.03), 30);
  }
  const B_HIGH = (D.valid && D.valid.bHigh) || 0.34;
  // v2.0: each gauge's recent monthly normal (1991-2020 mean; G.n) and, for streams under 100 km2 with no gauge upstream,
  // ln(recent normal / EROM) from the 4 nearest small-stream gauges (USGS and OWRD records; D.bn), held within x3.
  const SMALL = 100, LBCAP = Math.log(3);
  const gN = (g, m) => { const n = D.gauges[g].n; return n && n[m] > 0 ? n[m] : 0; };
  const LB = (() => {
    const B = D.bn; if (!B || !B.length) return null;
    const out = new Float32Array(NSEG * 13).fill(NaN);
    for (let i = 0; i < NIN; i++) {
      const [a, b] = segPts(i); if (!(S.da[i] < SMALL) || b <= a) continue;
      const k = (a + b) >> 1, u = XY[2 * k], v = XY[2 * k + 1];
      const near = B.map((n) => [Math.hypot((n[0] - u) * wkm, (n[1] - v) * hkm), n]).sort((p, q) => p[0] - q[0]);
      for (let m = 1; m <= 12; m++) {
        let sw = 0, sx = 0, c = 0;
        for (const [dk, n] of near) { const x = n[1 + m]; if (x === null) continue; const w = 1 / (dk * dk + 4); sw += w; sx += w * x; if (++c === 4) break; }
        if (sw) out[i * 13 + m] = Math.min(Math.max(sx / sw, -LBCAP), LBCAP);
      }
    }
    return out;
  })();
  // Flow on a stream: flow from the nearest gauges upstream (not across storage dams) is added in, and only the local
  // inflow below them is scaled, by the downstream gauge's local-inflow ratio. With no gauge upstream, the stream's normal
  // (EROM, corrected on small streams) is scaled by the downstream gauge's reading ÷ its recent normal. Live mode uses
  // readings; typical-month mode uses each gauge's recent normal in place of a reading. Leave-one-out test: flow_test.py.
  // v2.6.2: flow adds up where streams meet. Each stream was scaled on its own (small streams by the nearby small-stream
  // gauges, larger ones by the gauge downstream), so a stream could carry less than the streams flowing into it. Streams
  // are now walked from the top down: where EROM's own monthly flows add up (within 2%), a stream carries at least what
  // flows into it (a lake or reservoir counts only where a gauge measures its release); a gauge's own stream keeps its
  // reading. Where EROM's flows themselves fall short (Little Butte Creek below the forks: 105 + 77 cfs above, 25.8 below,
  // February), the page follows EROM: adding up there moved flows further from 896 measured monthly means.
  // v2.6.3: below the last gauge (the lower Rogue below Agness, where S.g falls back to the Agness gauge, which is then
  // upstream), the inflow below the gauge is EROM's own, times the gauge's reading ÷ its normal (1 in a typical month).
  // Until 2.6.2 it took the gauge's local-inflow ratio, which is measured/EROM for the inflow between the gauges above
  // and this one: 7.2 at Agness in February (3,535 cfs measured, 490 EROM, because EROM's Agness segment is not gauge-
  // adjusted: 6,720 cfs, the next segment 10,200), so the lower Rogue showed 69,000 to 76,000 cfs against about 16,000.
  // In a typical month a gauge with no 1991-2020 normal (Illinois River near Agness) now counts with its EROM flow
  // instead of being left out, so the river below it is not scaled again by another gauge's ratio.
  const GSEG = new Set(D.gauges.map((G) => G.seg));                     // a gauge on a lake segment measures the release
  const UPS = []; for (let i = 0; i < NSEG; i++) { const d = S.dn[i]; if (d >= 0 && (S.lake[i] < 0 || GSEG.has(i))) (UPS[d] = UPS[d] || []).push(i); }
  // v2.6.4: every segment's upstream segments, lakes included (for the flow just below a gauge, below).
  const UPA = []; for (let i = 0; i < NSEG; i++) { const d = S.dn[i]; if (d >= 0) (UPA[d] = UPA[d] || []).push(i); }
  const ORD = (() => {                                                    // segments ordered upstream first
    const nUp = new Int32Array(NSEG); for (let i = 0; i < NSEG; i++) if (S.dn[i] >= 0) nUp[S.dn[i]]++;
    const out = []; for (let i = 0; i < NSEG; i++) if (!nUp[i]) out.push(i);
    for (let k = 0; k < out.length; k++) { const d = S.dn[out[k]]; if (d >= 0 && !--nUp[d]) out.push(d); }
    return out;
  })();
  // At a gauge whose own reading is less than the streams above it add up to, the ungauged inflow above the gauge (up to
  // the next gauges) is scaled down to fit; flow from the gauges above is kept. The inflow is held to at least a quarter:
  // where the gauges above alone deliver more than the reading (August diversions on Bear Creek), the loss is on the main
  // stem, and the side streams keep flowing (as measured on Jackson and Griffin Creeks). Floors tried: 0.03, 0.1, 0.25, 0.5
  // against the measured means; 0.25 is the highest that keeps every property test passing.
  const EADD = new Uint8Array(NSEG * 13);                               // 1 where EROM's own monthly flow adds up (2%)
  for (let i = 0; i < NSEG; i++) for (let m = 0; m <= 12; m++) { let e = 0; for (const u of UPS[i] || []) e += D.q[u][m] || D.q[u][0] || 0.01; EADD[i * 13 + m] = (D.q[i][m] || D.q[i][0] || 0.01) >= 0.98 * e ? 1 : 0; }
  function balance(atG) {
    const Q = state.Q, B = state.bal; B.fill(0);
    for (const i of ORD) {
      const ups = UPS[i]; if (!ups || S.lake[i] >= 0) continue;
      let s = 0; for (const u of ups) s += Q[u];
      if (atG[i] < 0) { if (s > Q[i] && EADD[i * 13 + state.monthUsed]) { Q[i] = s; B[i] = 1; } continue; }
      if (s <= Q[i] * (1 + 1e-9)) continue;
      const tree = [], F = new Map();                                     // F: flow from gauges above, per segment
      const walk = (j) => {
        if (atG[j] >= 0 || S.lake[j] >= 0) { F.set(j, Q[j]); return; }
        let f = 0; for (const u of UPS[j] || []) { walk(u); f += F.get(u); }
        F.set(j, f); tree.push(j);
      };
      let fi = 0; for (const u of ups) { walk(u); fi += F.get(u); }
      const k = Math.max(Math.min((Q[i] - fi) / Math.max(s - fi, 1e-9), 1), 0.25);
      for (const j of tree) if (Q[j] > F.get(j)) { Q[j] = F.get(j) + k * (Q[j] - F.get(j)); B[j] = 2; }
    }
  }
  function computeFlow() {
    const live = state.mode === "live";
    const m = live ? state.month : state.mode;
    state.monthUsed = m;
    const gq = (g) => D.gauges[g].q[m] || D.gauges[g].q[0] || 0;                 // EROM at the gauge
    const nq = (g) => gN(g, m) || gq(g);                                          // recent normal at the gauge (EROM where none)
    const has = D.gauges.map((G, g) => live ? state.live[G.id] > 0 : gN(g, m) > 0);   // gauges without a value are left out of the sums
    const obs = D.gauges.map((G, g) => !has[g] ? nq(g) : live ? state.live[G.id] : gN(g, m));
    const ratios = obs.map((o, g) => Math.min(Math.max(o / Math.max(gq(g), 1e-6), 0.03), 30));
    const anom = obs.map((o, g) => Math.min(Math.max(o / Math.max(nq(g), 1e-6), 0.03), 30));
    const rInc = D.gauges.map((G, g) => {
      const ud = (G.ud || []).filter((k) => has[k]); const incE = gq(g) - ud.reduce((s, k) => s + gq(k), 0);
      const incO = obs[g] - ud.reduce((s, k) => s + obs[k], 0);
      return ud.length && incE > 0.05 * gq(g) && incO > 0 ? Math.min(Math.max(incO / incE, 0.03), 30) : ratios[g];
    });
    // v2.6.4: below the last gauge, EROM's flow at a gauge is taken just below it (the next segment less its other
    // inflows), because EROM's gauge segment may not be gauge-adjusted: Agness 6,720 cfs, the next segment 10,245 (February).
    const gqBelow = (g) => { const j = D.gauges[g].seg >= 0 ? S.dn[D.gauges[g].seg] : -1; if (j < 0) return gq(g);
      let e = D.q[j][m] || D.q[j][0] || 0.01; for (const x of UPA[j] || []) if (x !== D.gauges[g].seg) e -= D.q[x][m] || D.q[x][0] || 0.01;
      return Math.max(gq(g), e); };
    const US = D.usets || [[]];
    const atG = new Int16Array(NSEG).fill(-1); D.gauges.forEach((G, g) => { if (has[g] && G.seg >= 0) atG[G.seg] = g; });
    for (let i = 0; i < NSEG; i++) {
      const q0 = D.q[i][m] || D.q[i][0] || 0.01, v0 = D.v[i][m] || D.v[i][0] || 0.5;
      const u = US[(S.u && S.u[i]) || 0].filter((k) => has[k] || !live); const d = S.g[i];
      const lb = LB ? LB[i * 13 + m] : NaN;
      let q = lb === lb ? q0 * Math.exp(lb) * anom[d] : q0 * ratios[d];
      if (u.length) {
        const below = u.includes(d), eU = u.reduce((s, k) => s + (below ? gqBelow(k) : gq(k)), 0), oU = u.reduce((s, k) => s + obs[k], 0);
        q = Math.max(oU + (below ? anom[d] : rInc[d]) * Math.max(q0 - eU, 0), 0.01 * q0);
      }
      if (atG[i] >= 0) q = obs[atG[i]];                                   // a gauge's own stream carries its reading
      state.Q[i] = q * state.mult;
    }
    balance(atG);
    for (const f of HOOKS.flow) try { f(state.Q); } catch (e) { /* an add-on must not stop the flows */ }
    for (let i = 0; i < NSEG; i++) {
      const q0 = D.q[i][m] || D.q[i][0] || 0.01, v0 = D.v[i][m] || D.v[i][0] || 0.5;
      const r = state.Q[i] / q0;
      // ft/s; v ~ Q^0.34 at and below normal flow (hydraulic geometry); above it, the exponent fitted to 350 storm peaks (calibrate.py)
      state.V[i] = Math.min(Math.max(v0 * Math.pow(r, r <= 1 ? 0.34 : B_HIGH), 0.1), 9);
    }
  }
  const crossSec = (i) => S.lake[i] >= 0 ? 0 : S.len[i] * 1000 / (state.V[i] * 0.3048);

  // v2.1 reference data: intakes by segment, and NorWeST August stream temperature (2 bytes a segment: baseline in
  // tenths of a degree C, 0 = no value; the 2080s rise in tenths)
  const INTAKE_AT = {}; (D.intakes || []).forEach((x, k) => (INTAKE_AT[x.seg] = INTAKE_AT[x.seg] || []).push(k));
  const TW = D.tw ? Uint8Array.from(atob(D.tw), (c) => c.charCodeAt(0)) : null;
  const twAt = (i) => TW && TW[2 * i] ? { base: TW[2 * i] / 10, rise: TW[2 * i + 1] / 10 } : null;
  // v2.3: reservoir hold time (mean residence time) = storage now ÷ release now, where both are read live; not in replay
  const HOLD = { "Lost Creek Lake": ["Lost Creek", "14337600"], "Applegate Lake": ["Applegate", "14362000"] };
  function holdDays(lake) {
    const h = HOLD[lake]; if (!h || state.past || !window.__condVals) return null;
    const st = (D.conditions ? D.conditions.res : []).find((x) => x.name === h[0]); const r = st && window.__condVals[st.id] && window.__condVals[st.id].RESC; const q = state.live[h[1]];
    if (!r || !(r.v > 0) || !(q > 0)) return null;
    return { days: r.v / (q * 1.98347), af: r.v, q, date: r.date };      // 1 cfs for a day = 1.98347 acre-feet
  }
  // walk downstream from (seg, fraction): times (s) to each milestone, lakes passed
  function travel(seg, f) {
    // tl and th: an 80% range, from the spread of model vs measured speed at the gauge each stream is scaled from
    const RG = (k) => { const G = D.gauges[S.g[k]]; return (G && G.rg) || (D.valid && D.valid.rgAll) || [0.5, 2]; };
    const out = { ms: [], lakes: [], intakes: [] }; let c0 = (1 - f) * crossSec(seg); let t = c0, tl = c0 * RG(seg)[0], th = c0 * RG(seg)[1]; let i = seg; let guard = 0;
    const msBySeg = {}; D.milestones.forEach((m) => (msBySeg[m.seg] = m.label));
    while (i >= 0 && guard++ < 5000) {
      if (S.lake[i] >= 0) { const n = D.names[S.lake[i]]; if (!out.lakes.includes(n)) out.lakes.push(n); }
      if (msBySeg[i] !== undefined) out.ms.push({ label: msBySeg[i], t, tl, th });
      // v2.1: public drinking-water intakes on the way (town or plant level; time to the end of the intake's segment).
      // Not on the starting segment: the intake's place along that segment is not known, so the leaf may be below it.
      if (i !== seg) for (const k of INTAKE_AT[i] || []) out.intakes.push({ time: t, tl, th, x: D.intakes[k] });
      const d = S.dn[i]; if (d < 0) break;
      const c = crossSec(d); t += c; tl += c * RG(d)[0]; th += c * RG(d)[1]; i = d;
    }
    return out;
  }
  function fmtT(s) {
    if (!isFinite(s)) return "n/a";
    const m = s / 60, h = m / 60, d = h / 24;
    if (m < 59.5) return `${Math.max(1, Math.round(m))} min`;
    if (h < 47.99) { const M = Math.round(m); return `${Math.floor(M / 60)} h ${M % 60} min`; }    // round first, so never "60 min"
    const Hr = Math.round(h); return `${Math.floor(Hr / 24)} d ${Hr % 24} h`;                       // or "24 h"
  }
  const fmtQ = (q) => q >= 100 ? Math.round(q).toLocaleString("en-US") : q >= 10 ? q.toFixed(1) : q >= 1 ? q.toFixed(2) : q > 0 ? q.toPrecision(2) : "0";
  // units: US customary or metric, switched in Settings; every number on screen goes through these
  let US = true;
  try { US = localStorage.getItem("wsUnits") !== "metric"; } catch (e) { /* storage blocked */ }
  const nf0 = (x) => Math.round(x).toLocaleString("en-US");
  const UN = {
    q: (cfs) => US ? `${fmtQ(cfs)} cfs` : `${fmtQ(cfs * 0.0283168)} m³/s`,
    spd: (fps) => US ? `${(fps * 0.681818).toFixed(2)} mph` : `${(fps * 1.09728).toFixed(2)} km/h`,
    km: (km) => US ? `${(km * 0.621371).toFixed(1)} mi` : `${km.toFixed(1)} km`,
    m: (m) => US ? `${nf0(m * 3.28084)} ft` : `${nf0(m)} m`,
    ft: (ft, dp) => US ? `${(+ft).toLocaleString("en-US", { maximumFractionDigits: dp || 0 })} ft` : `${(ft * 0.3048).toLocaleString("en-US", { maximumFractionDigits: dp || 0 })} m`,
    inch: (i, dp) => US ? `${(+i).toLocaleString("en-US", { minimumFractionDigits: dp ?? 1, maximumFractionDigits: dp ?? 1 })} in` : `${nf0(i * 25.4)} mm`,
    af: (a) => US ? `${nf0(a)} acre-feet` : `${nf0(a * 1.233482)} megalitres`,
    afs: (a) => US ? `${nf0(a)} af` : `${nf0(a * 1.233482)} ML`,
    area: (km2) => US ? `${nf0(km2 * 0.386102)} square miles` : `${nf0(km2)} km²`,
  };
  // station pages (checked 11 30 26) and short date formats for "source, date" on every number
  const LINK = {
    usgs: (id) => `https://waterdata.usgs.gov/monitoring-location/USGS-${id}/`,
    snotel: (tr) => `https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${tr.split(":")[0]}`,
    awdbRes: (tr) => `https://wcc.sc.egov.usda.gov/reportGenerator/view/customSingleStationReport/daily/${tr}%7Cid=%22%22%7Cname/-30,0/RESC::value`,
    rise: () => "https://data.usbr.gov/catalog/8144",
    owrd: (id) => `https://apps.wrd.state.or.us/apps/sw/hydro_near_real_time/display_hydro_graph.aspx?station_nbr=${id}`,
  };
  const A = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;
  const fmtWhen = (d) => d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const fmtDay = (ymd) => new Date(ymd + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const BUILT = fmtDay(D.built);
  const day = () => (state.past ? state.past.d : now);      // the day the flows are for: today, or a replayed past day (v2.3)
  const doy = () => { const now = day(); const s = new Date(now.getFullYear(), 0, 1); const leapFix = (now.getMonth() > 1 && (now.getFullYear() % 4)) ? 1 : 0; return Math.floor((now - s) / 864e5) + leapFix; };

  // ---------- three.js scene ----------
  const canvas = $("map");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0f14);
  scene.fog = new THREE.Fog(0x0b0f14, Math.max(wkm, hkm) * 1.6, Math.max(wkm, hkm) * 4);
  const camera = new THREE.PerspectiveCamera(40, 1, Math.max(wkm, hkm) / 2000, Math.max(wkm, hkm) * 10);
  const span = Math.max(wkm, hkm);
  const facing = D.view === "north" ? -1 : 1;     // north: look south from the town end of the valley
  camera.position.set(0, span * 0.62, facing * span * 0.78);
  const controls = new THREE.OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = 1.32;
  controls.minDistance = span * 0.04; controls.maxDistance = span * 2.2; controls.target.set(0, 0, facing * span * 0.03);
  controls.screenSpacePanning = false;

  const geo = new THREE.PlaneGeometry(wkm, hkm, mw - 1, mh - 1); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let r = 0; r < mh; r++) for (let c = 0; c < mw; c++) pos.setY(r * mw + c, H[r * mw + c] / 1000 * VEX);
  geo.computeVertexNormals();
  const texCanvas = document.createElement("canvas"); texCanvas.width = D.texW; texCanvas.height = D.texH;
  const tctx = texCanvas.getContext("2d");
  const texture = new THREE.CanvasTexture(texCanvas);
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if ("colorSpace" in texture) texture.colorSpace = THREE.SRGBColorSpace; else texture.encoding = THREE.sRGBEncoding;
  renderer.outputEncoding = THREE.sRGBEncoding;
  const terrain = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: texture }));
  scene.add(terrain);
  const baseImg = new Image();

  function streamColor(i) {
    if (state.colorBy === "order") { const o = S.o[i]; return `hsl(${200 - o * 6},${55 + o * 5}%,${55 + o * 4}%)`; }
    if (state.colorBy === "fish") { const m = S.fish ? S.fish[i] : 0; let n = 0; for (let b = m; b; b >>= 1) n += b & 1; return n ? `hsl(${40 - n * 5},95%,${50 + n * 4}%)` : "hsl(210,25%,45%)"; }
    if (state.colorBy === "speed") { const t = Math.min(Math.max(state.V[i] / 6, 0), 1); return `hsl(${190 - 160 * t},85%,${55 + t * 15}%)`; }
    const t = Math.min(Math.max(Math.log10(state.Q[i] + 0.1) / 4, 0), 1); return `hsl(${205 - 20 * t},90%,${52 + 38 * t}%)`;
  }
  function drawTexture() {
    const W = D.texW, Hh = D.texH, sc = W / 1600;
    tctx.drawImage(baseImg, 0, 0, W, Hh);
    for (const o of OVL) if (o.on && o.img) { tctx.globalAlpha = o.alpha; tctx.drawImage(o.img, 0, 0, W, Hh); tctx.globalAlpha = 1; }
    if (state.rain !== "off" && rainReady) { tctx.globalAlpha = 0.62; tctx.drawImage(rainCanvas || rainImg, 0, 0, W, Hh); tctx.globalAlpha = 1; }
    tctx.lineJoin = tctx.lineCap = "round";
    const path = (a, closed) => { tctx.beginPath(); for (let k = 0; k < a.length; k += 2) tctx[k ? "lineTo" : "moveTo"](a[k] * W, a[k + 1] * Hh); if (closed) tctx.closePath(); };
    if (state.fires) {         // wildfire perimeters since 2000 (NIFC): orange outline, light fill
      tctx.fillStyle = "rgba(255,120,40,.10)"; tctx.strokeStyle = "rgba(255,140,60,.85)"; tctx.lineWidth = Math.max(1, sc * 1.6);
      for (const f of D.fires || []) for (const r of f.r) { path(r, true); tctx.fill(); tctx.stroke(); }
    }
    if (state.contours) {
      for (const c of CONT) {
        tctx.strokeStyle = c.idx ? "rgba(255,226,170,.55)" : "rgba(255,226,170,.26)";
        tctx.lineWidth = Math.max(0.6, sc * (c.idx ? 1.5 : 0.8)); path(c.a); tctx.stroke();
      }
    }
    if (state.cities) {
      tctx.fillStyle = "rgba(255,255,255,.07)"; tctx.strokeStyle = "rgba(235,235,255,.75)"; tctx.lineWidth = Math.max(1, sc * 1.4);
      tctx.setLineDash([sc * 5, sc * 4]);
      for (const c of D.cities || []) for (const r of c.r) { path(r, true); tctx.fill(); tctx.stroke(); }
      tctx.setLineDash([]);
    }
    if (state.roads) {
      const rs = (D.roads || []).slice().sort((a, b) => a.c - b.c);
      for (const pass of [0, 1]) for (const r of rs) {
        const w = sc * (r.c === 2 ? 3.6 : 2.4) * (D.key === "rogue" ? 0.8 : 1);
        tctx.strokeStyle = pass ? (r.c === 2 ? "#f2c14e" : "#e9e2cf") : "rgba(0,0,0,.65)";
        tctx.lineWidth = Math.max(pass ? 1 : 2, pass ? w : w + sc * 2); path(r.l); tctx.stroke();
      }
    }
    if (state.canals) {          // irrigation canals and ditches: violet, so they read apart from natural streams
      tctx.strokeStyle = "#c9a2ff";
      for (const c of D.canals || []) { tctx.lineWidth = Math.max(1, sc * (c.n ? 1.8 : 1.1) * (D.key === "rogue" ? 0.8 : 1.3)); path(c.l); tctx.stroke(); }
    }
    // lakes
    tctx.fillStyle = "#2f74a8";
    for (const L of D.lakes) { tctx.beginPath(); for (let k = 0; k < L.r.length; k += 2) tctx[k ? "lineTo" : "moveTo"](L.r[k] * W, L.r[k + 1] * Hh); tctx.fill(); }
    // streams, small first
    const idx = Array.from({ length: NIN }, (_, i) => i).sort((a, b) => S.o[a] - S.o[b]);
    const leafSegs = state.leaf ? new Set(state.leaf.path) : null;
    for (const i of idx) {
      const [a, b] = segPts(i); if (b - a < 2) continue;
      tctx.beginPath();
      for (let k = a; k < b; k++) tctx[k === a ? "moveTo" : "lineTo"](XY[2 * k] * W, XY[2 * k + 1] * Hh);
      tctx.strokeStyle = streamColor(i); tctx.globalAlpha = 0.95;
      tctx.lineWidth = Math.max(1, sc * (0.7 + S.o[i] * 0.75) * (D.key === "rogue" ? 0.9 : 1.6));
      tctx.stroke();
    }
    tctx.globalAlpha = 1;
    if (leafSegs) {     // leaf path in gold
      tctx.strokeStyle = "#ffd34d"; tctx.lineWidth = Math.max(2, sc * 4.5);
      for (const i of state.leaf.path) {
        if (i >= NIN) continue; const [a, b] = segPts(i); tctx.beginPath();
        for (let k = a; k < b; k++) tctx[k === a ? "moveTo" : "lineTo"](XY[2 * k] * W, XY[2 * k + 1] * Hh);
        tctx.stroke();
      }
      const ov = state.leaf.overland;
      if (ov && ov.length > 1) {
        tctx.setLineDash([sc * 8, sc * 7]); tctx.beginPath();
        ov.forEach((p, k) => tctx[k ? "lineTo" : "moveTo"](p[0] * W, p[1] * Hh)); tctx.stroke(); tctx.setLineDash([]);
      }
    }
    // boundary
    tctx.strokeStyle = "#e5483b"; tctx.lineWidth = Math.max(2, sc * 3.2);
    for (const r of D.boundary) { tctx.beginPath(); for (let k = 0; k < r.length; k += 2) tctx[k ? "lineTo" : "moveTo"](r[k] * W, r[k + 1] * Hh); tctx.closePath(); tctx.stroke(); }
    if (state.contours) {         // elevation labels on index contours, spaced along each line
      const fs = Math.round(sc * 12); tctx.font = `600 ${fs}px Aptos, Calibri, Arial, sans-serif`;
      tctx.textAlign = "center"; tctx.textBaseline = "middle"; tctx.lineWidth = Math.max(2, fs / 4);
      tctx.strokeStyle = "rgba(0,0,0,.75)"; tctx.fillStyle = "#ffe2aa";
      const gap = W * 0.22;
      for (const c of CONT) {
        if (!c.idx) continue; let run = gap * 0.5;
        for (let k = 2; k < c.a.length; k += 2) {
          const dx = (c.a[k] - c.a[k - 2]) * W, dy = (c.a[k + 1] - c.a[k - 1]) * Hh; run += Math.hypot(dx, dy);
          if (run < gap || Math.hypot(dx, dy) < fs * 2) continue;
          run = 0; let ang = Math.atan2(dy, dx); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
          tctx.save(); tctx.translate((c.a[k] + c.a[k - 2]) / 2 * W, (c.a[k + 1] + c.a[k - 1]) / 2 * Hh); tctx.rotate(ang);
          const t = UN.ft(c.lv); tctx.strokeText(t, 0, 0); tctx.fillText(t, 0, 0); tctx.restore();
        }
      }
    }
    texture.needsUpdate = true;
  }

  // ---------- particles (river flow) ----------
  const minOrd = D.key === "rogue" ? 3 : 1;
  const pSegs = []; const pW = [];
  for (let i = 0; i < NIN; i++) if (S.o[i] >= minOrd && S.lake[i] < 0 && segPts(i)[1] - segPts(i)[0] >= 2) { pSegs.push(i); pW.push(S.len[i] * Math.sqrt(S.o[i])); }
  const pCum = []; pW.reduce((a, w, k) => (pCum[k] = a + w), 0);
  const NP = D.key === "rogue" ? 3500 : D.key === "bear" ? 2200 : 700;
  const pSeg = new Int32Array(NP), pF = new Float32Array(NP), pLife = new Float32Array(NP);
  const pGeo = new THREE.BufferGeometry(); const pPos = new Float32Array(NP * 3);
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  const dot = document.createElement("canvas"); dot.width = dot.height = 32;
  { const g = dot.getContext("2d"); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.5, "rgba(255,255,255,.8)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); }
  const pMat = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dot), color: 0xeaf6ff, size: 3.2 * Math.min(window.devicePixelRatio, 2), sizeAttenuation: false, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });
  const points = new THREE.Points(pGeo, pMat); scene.add(points);
  function spawn(k) {
    const r = Math.random() * pCum[pCum.length - 1]; let lo = 0, hi = pCum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pCum[m] < r) lo = m + 1; else hi = m; }
    pSeg[k] = pSegs[lo]; pF[k] = Math.random(); pLife[k] = 20 + Math.random() * 40;
  }
  for (let k = 0; k < NP; k++) spawn(k);
  const lift = span * 0.0015;
  function stepParticles(dtSim, dtReal) {
    for (let k = 0; k < NP; k++) {
      let i = pSeg[k];
      pF[k] += (state.V[i] * 0.3048 * dtSim / 1000) / Math.max(S.len[i], 0.01);
      pLife[k] -= dtReal;
      while (pF[k] > 1) {
        const d = S.dn[i];
        if (d < 0 || d >= NIN || S.lake[d] >= 0) { spawn(k); i = pSeg[k]; break; }
        pF[k] -= 1; i = pSeg[k] = d;
      }
      if (pLife[k] < 0) { spawn(k); i = pSeg[k]; }
      const [u, v] = pointOnSeg(i, pF[k]);
      pPos[3 * k] = (u - 0.5) * wkm; pPos[3 * k + 1] = heightUV(u, v) / 1000 * VEX + lift; pPos[3 * k + 2] = (v - 0.5) * hkm;
    }
    pGeo.attributes.position.needsUpdate = true;
  }

  // ---------- leaf ----------
  function spriteTex(draw) { const c = document.createElement("canvas"); c.width = c.height = 64; draw(c.getContext("2d")); const t = new THREE.CanvasTexture(c); return t; }
  const leafTex = spriteTex((g) => {
    g.translate(32, 32); g.rotate(-0.6); g.fillStyle = "#f4a51c"; g.strokeStyle = "#7a3b05"; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, -26); g.quadraticCurveTo(22, -6, 0, 24); g.quadraticCurveTo(-22, -6, 0, -26); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(0, -22); g.lineTo(0, 30); g.stroke();
  });
  const pinTex = spriteTex((g) => { g.fillStyle = "#fff"; g.strokeStyle = "#e5483b"; g.lineWidth = 6; g.beginPath(); g.arc(32, 32, 14, 0, 7); g.fill(); g.stroke(); });
  const leafSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: leafTex, sizeAttenuation: false, depthTest: false }));
  leafSprite.scale.set(0.06, 0.06, 1); leafSprite.visible = false; leafSprite.renderOrder = 10; scene.add(leafSprite);
  // v2.4: a swarm of 12 faint leaves at speeds spread evenly (in log terms) across the 80% travel-time range of the stream the
  // leaf starts on, so the spread of likely arrival times can be seen, not only read (frequency framing, after Hullman and others)
  const ghostMat = new THREE.SpriteMaterial({ map: leafTex, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.45 });
  const GHOSTS = Array.from({ length: 12 }, () => { const sp = new THREE.Sprite(ghostMat); sp.scale.set(0.036, 0.036, 1); sp.visible = false; sp.renderOrder = 9; scene.add(sp); return { sp }; });
  function ghostsStart(L) {
    const G = D.gauges[S.g[L.start]]; const rg = (G && G.rg) || (D.valid && D.valid.rgAll) || [0.5, 2];
    GHOSTS.forEach((g, k) => { const q = (k + 0.5) / GHOSTS.length; const tf = Math.exp(Math.log(rg[0]) + (Math.log(rg[1]) - Math.log(rg[0])) * q); Object.assign(g, { m: 1 / tf, pi: L.pi, f: L.f, done: false }); });
  }
  function stepGhosts(dtSim) {
    const L = state.leaf;
    for (const g of GHOSTS) {
      if (!state.swarm || !L || !L.gst || g.done) { g.sp.visible = false; continue; }
      let t = dtSim * g.m, i = L.path[g.pi];
      while (t > 0) {
        if (S.lake[i] >= 0) { g.pi++; g.f = 0; if (g.pi >= L.path.length) { g.done = true; break; } i = L.path[g.pi]; continue; }
        const segT = S.len[i] * 1000 / (state.V[i] * 0.3048), need = (1 - g.f) * segT;
        if (t < need) { g.f += t / segT; break; }
        t -= need; g.f = 0; g.pi++; if (g.pi >= L.path.length) { g.done = true; break; } i = L.path[g.pi];
      }
      if (!g.done && i < NIN) { const [u, v] = pointOnSeg(i, g.f); g.sp.position.copy(world(u, v, lift * 3)); g.sp.visible = true; } else g.sp.visible = false;
    }
  }
  const pinSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: pinTex, sizeAttenuation: false, depthTest: false }));
  pinSprite.scale.set(0.028, 0.028, 1); pinSprite.visible = false; pinSprite.renderOrder = 9; scene.add(pinSprite);

  // spatial index of segment vertices for nearest-stream lookups
  const GRID = 96; const cells = new Map();
  for (let i = 0; i < NIN; i++) { const [a, b] = segPts(i); for (let k = a; k < b; k++) { const key = Math.floor(XY[2 * k] * GRID) * 1000 + Math.floor(XY[2 * k + 1] * GRID); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(i, k); } }
  function nearestSeg(u, v, maxKm) {
    let best = -1, bd = Infinity, bk = 0; const cx = Math.floor(u * GRID), cy = Math.floor(v * GRID);
    const reach = Math.max(1, Math.ceil(maxKm / Math.min(kmPerU, kmPerV) * GRID));
    for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
      const L = cells.get((cx + dx) * 1000 + cy + dy); if (!L) continue;
      for (let n = 0; n < L.length; n += 2) { const k = L[n + 1]; const d = Math.hypot((XY[2 * k] - u) * kmPerU, (XY[2 * k + 1] - v) * kmPerV); if (d < bd) { bd = d; best = L[n]; bk = k; } }
    }
    if (best < 0 || bd > maxKm) return null;
    const [a] = segPts(best); const f = segCum[best][bk - a] / Math.max(segCum[best][segCum[best].length - 1], 1e-9);
    return { seg: best, f: isFinite(f) ? f : 0, dist: bd };
  }
  // overland: steepest descent on the terrain grid until close to a stream
  // stays inside the watershed line (the line is the drainage divide, so water inside drains to the outlet)
  function overland(u, v) {
    const pts = [[u, v]]; let x = Math.round(u * (mw - 1)), y = Math.round(v * (mh - 1));
    const near = Math.max(0.12, span / 400);
    for (let step = 0; step < 400; step++) {
      const s = nearestSeg(x / (mw - 1), y / (mh - 1), near); if (s) break;
      let bx = x, by = y, bh = H[y * mw + x];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= mw || ny >= mh) continue;
        const h = H[ny * mw + nx] + (dx && dy ? 0 : -1e-3);
        if (h < bh && insideBoundary(nx / (mw - 1), ny / (mh - 1))) { bh = h; bx = nx; by = ny; }
      }
      if (bx === x && by === y) break;   // pit or blocked at the divide: finish straight to the nearest stream
      x = bx; y = by; pts.push([x / (mw - 1), y / (mh - 1)]);
    }
    return pts;
  }
  const ovSpeed = (seg) => Math.min(Math.max(0.5 * Math.pow(gaugeRatio(S.g[seg]) * state.mult, 0.34), 0.15), 2);  // ft/s, unmapped gully
  function insideBoundary(u, v) {
    let inside = false;
    for (const r of D.boundary) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > v) !== (yj > v) && u < (xj - xi) * (v - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function dropLeaf(u, v, label) {
    if (!insideBoundary(u, v)) { say(`That spot drains to another watershed. Pick a point inside the red line.`); return; }
    const ov = overland(u, v); const end = ov[ov.length - 1];
    const s = nearestSeg(end[0], end[1], span) || nearestSeg(u, v, span);
    if (!s) return;
    const path = []; let i = s.seg; let g = 0;
    while (i >= 0 && g++ < 5000) { path.push(i); i = S.dn[i]; }
    const sp = pointOnSeg(s.seg, s.f); ov.push(sp);
    let ovKm = 0; for (let k = 1; k < ov.length; k++) ovKm += Math.hypot((ov[k][0] - ov[k - 1][0]) * kmPerU, (ov[k][1] - ov[k - 1][1]) * kmPerV);
    state.leaf = { path, pi: 0, f: s.f, start: s.seg, startF: s.f, overland: ov, ovKm, ovT: 0, simT: 0, hold: 0, done: false, label, profile: null, u0: u, v0: v };
    if (state.rain !== "off") rainAt(u, v);
    pinSprite.position.copy(world(u, v, lift * 2)); pinSprite.visible = true;
    leafSprite.visible = true;
    buildProfile(); drawTexture(); showCard(s.seg, s.f, true);
    if (!document.body.classList.contains("hasleaf")) { document.body.classList.add("hasleaf"); resize(); }   // the elevation strip appears with the first leaf
    $("leafstatus").textContent = ovKm > 0.05 ? `Leaf runs downhill ${UN.km(ovKm)} to ${D.names[S.n[s.seg]] || "the nearest mapped stream"}.` : "Leaf is in the stream.";
    showSpot(u, v); $("dlpath").disabled = false; $("dlgeo").disabled = false;
    const [lon, lat] = uvToLonLat(u, v); HOOKS.drop.forEach((f) => { try { f(u, v, lon, lat, label); } catch (e) { /* one add-on failing must not stop the rest */ } });
  }
  // coordinates and ground elevation of the drop point: USGS 3DEP 1 m elevation (EPQS), read live; map terrain if that fails
  const uvToLonLat = (u, v) => [D.bbox[0] + u * (D.bbox[2] - D.bbox[0]), D.bbox[3] - v * (D.bbox[3] - D.bbox[1])];
  const llText = (lon, lat) => `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? "E" : "W"}`;
  let spotSeq = 0;
  function showSpot(u, v) {
    const [lon, lat] = uvToLonLat(u, v); const seq = ++spotSeq; const L = state.leaf;
    const put = () => {
      const e = L.elevFt ? `ground ${UN.ft(L.elevFt)} (USGS 3DEP 1 m, read live ${fmtWhen(new Date())})` : `ground about ${UN.m(heightUV(u, v))} (map terrain, USGS 3DEP resampled)`;
      $("spot").textContent = `Your spot: ${llText(lon, lat)} (WGS84), ${e}.`;
    };
    L.lon = lon; L.lat = lat; put();
    fetch(`https://epqs.nationalmap.gov/v1/json?x=${lon.toFixed(6)}&y=${lat.toFixed(6)}&wkid=4326&units=Feet&includeDate=false`)
      .then((r) => r.json()).then((j) => { const z = parseFloat(j.value); if (seq === spotSeq && z > -1000) { L.elevFt = Math.round(z * 10) / 10; put(); } }).catch(() => {});
  }
  const ovSec = (L) => L && L.ovKm > 0.05 ? L.ovKm * 1000 / (ovSpeed(L.start) * 0.3048) : 0;
  function stepLeaf(dtSim, dtReal) {
    const L = state.leaf; if (!L || L.done) return;
    if (L.ovT < 1 && L.overland.length > 1) {        // overland run in river time, kept between 1.5 and 8 s on screen
      const tot = Math.max(ovSec(L), 1);
      const step = Math.min(Math.max(dtSim / tot, dtReal / 8), dtReal / 1.5, 1 - L.ovT);   // clipped: the clock must end exactly at the card's downhill time
      L.ovT += step; L.simT += step * ovSec(L);
      $("leafclock").textContent = `River time: ${fmtT(L.simT)}`;
      const n = L.overland.length - 1, x = L.ovT * n, k = Math.min(Math.floor(x), n - 1), g = x - k;
      const a = L.overland[k], b = L.overland[k + 1];
      leafSprite.position.copy(world(a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, lift * 3));
      return;
    }
    if (!L.gst) { ghostsStart(L); L.gst = true; }
    let i = L.path[L.pi];
    if (S.lake[i] >= 0) {
      if (L.hold === 0) $("leafstatus").textContent = `Leaf is held in ${D.names[S.lake[i]]}. Time in the lake is not counted; water leaves through the dam.`;
      L.hold += dtReal;
      if (L.hold < 3) return;
      while (L.pi < L.path.length - 1 && S.lake[L.path[L.pi]] >= 0) L.pi++;
      L.f = 0; L.hold = 0; i = L.path[L.pi];
      $("leafstatus").textContent = "Leaf is moving again below the dam.";
    }
    // advance by time, not by fraction: leftover time after a segment carries into the next at that segment's speed,
    // so the leaf's clock matches the card's travel time at any time speed
    let tLeft = dtSim;
    while (tLeft > 0) {
      const segT = S.len[i] * 1000 / (state.V[i] * 0.3048);          // s to cross the whole segment
      const need = (1 - L.f) * segT;
      if (tLeft < need) { L.f += tLeft / segT; L.simT += tLeft; tLeft = 0; break; }
      L.simT += need; tLeft -= need; L.f = 0; L.pi++;
      if (L.pi >= L.path.length) { L.done = true; break; }
      i = L.path[L.pi];
      if (i >= NIN && !L.left) { L.left = true; $("leafstatus").textContent = `Leaf has left the ${D.name} watershed and keeps going toward ${D.milestones[D.milestones.length - 1].label}.`; }
      if (S.lake[i] >= 0) break;
    }
    if (L.done) { $("leafstatus").textContent = `Leaf reached ${D.milestones[D.milestones.length - 1].label} after ${fmtT(L.simT)} of river time.`; leafSprite.visible = false; return; }
    if (i < NIN) { const [u, v] = pointOnSeg(i, L.f); leafSprite.position.copy(world(u, v, lift * 3)); }
    else leafSprite.visible = false;
    $("leafclock").textContent = `River time: ${fmtT(L.simT)}`;
  }

  // ---------- long profile strip ----------
  const prof = $("profile"), pctx = prof.getContext("2d");
  function buildProfile() {
    const L = state.leaf; const pts = []; let dist = 0;
    for (let n = 0; n < L.path.length; n++) {
      const i = L.path[n]; if (i >= NIN) break;
      const f0 = n === 0 ? L.startF : 0;
      for (let s = 0; s <= 8; s++) {
        const f = f0 + (1 - f0) * s / 8; const [u, v] = pointOnSeg(i, f);
        if (s > 0) dist += S.len[i] * (1 - f0) / 8;
        pts.push({ d: dist, h: heightUV(u, v), seg: i, n, f, lake: S.lake[i] >= 0, name: D.names[S.n[i]] });
      }
    }
    // water does not run uphill: the coarse terrain under a narrow canyon can read high, so keep a running minimum
    for (let k = 1; k < pts.length; k++) pts[k].h = Math.min(pts[k].h, pts[k - 1].h);
    L.profile = pts;
  }
  function drawProfile() {
    const dpr = Math.min(window.devicePixelRatio, 2); const w = prof.clientWidth, h = prof.clientHeight;
    if (prof.width !== w * dpr) { prof.width = w * dpr; prof.height = h * dpr; }
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0); pctx.clearRect(0, 0, w, h);
    const L = state.leaf;
    pctx.font = "12px Aptos, Calibri, 'Segoe UI', Arial, sans-serif"; pctx.fillStyle = "#c9d4de";
    if (!L || !L.profile || L.profile.length < 2) { pctx.fillText(w > 560 ? "Drop a leaf to see its path from your spot down to the edge of the watershed." : "Drop a leaf to see its path downhill.", 12, h / 2); return; }
    const P = L.profile, maxD = P[P.length - 1].d || 1; let hmin = Infinity, hmax = -Infinity;
    P.forEach((p) => { hmin = Math.min(hmin, p.h); hmax = Math.max(hmax, p.h); });
    const padL = 46, padB = 18, padT = 8, X = (d) => padL + (w - padL - 10) * d / maxD, Y = (hh) => padT + (h - padT - padB) * (1 - (hh - hmin) / Math.max(hmax - hmin, 1));
    pctx.beginPath(); pctx.moveTo(X(0), h - padB); P.forEach((p) => pctx.lineTo(X(p.d), Y(p.h))); pctx.lineTo(X(maxD), h - padB); pctx.closePath();
    pctx.fillStyle = "rgba(90,150,200,.25)"; pctx.fill();
    pctx.beginPath(); P.forEach((p, k) => pctx[k ? "lineTo" : "moveTo"](X(p.d), Y(p.h))); pctx.strokeStyle = "#9fd3ff"; pctx.lineWidth = 2; pctx.stroke();
    P.filter((p) => p.lake).forEach((p) => { pctx.fillStyle = "#2f74a8"; pctx.fillRect(X(p.d) - 2, padT, 4, h - padT - padB); });
    pctx.fillStyle = "#c9d4de";
    pctx.fillText(UN.m(hmax), 4, padT + 10);
    pctx.fillText(UN.m(hmin), 4, h - padB);
    const dl = `${UN.km(maxD)} to ${D.milestones[0].label}`;
    pctx.fillText(dl, Math.max(padL, w - 10 - pctx.measureText(dl).width), h - 4);
    // 2.9.0 (phone test 12 12 26): a name is drawn only where it clears the one before it and the distance label ("Bear CreeRogue River")
    let lastName = null, nameEnd = -Infinity; const dlX = Math.max(padL, w - 10 - pctx.measureText(dl).width), drawn = [];
    P.forEach((p) => { if (p.name && p.name !== lastName) { const x = X(p.d) + 3, tw = pctx.measureText(p.name).width;
      if (x >= nameEnd + 10 && x + tw <= dlX - 10) { pctx.fillStyle = "#8fb3c9"; pctx.fillText(p.name, x, h - 4); nameEnd = x + tw; drawn.push([Math.round(x), Math.round(x + tw), p.name]); } }
      if (p.name) lastName = p.name; });
    window.__stripLabels = { names: drawn, dist: [Math.round(dlX), Math.round(dlX + pctx.measureText(dl).width)] };
    // leaf marker
    let ld = null;
    if (L.ovT < 1 && L.overland.length > 1) ld = 0;
    else if (!L.left && !L.done) { const cur = P.find((p) => p.n === L.pi && p.f >= L.f) || P.filter((p) => p.n === L.pi).pop(); if (cur) ld = cur.d; }
    if (ld !== null) { const p = P.reduce((a, b) => Math.abs(b.d - ld) < Math.abs(a.d - ld) ? b : a); pctx.fillStyle = "#f4a51c"; pctx.beginPath(); pctx.arc(X(p.d), Y(p.h), 6, 0, 7); pctx.fill(); }
  }

  // ---------- info card ----------
  function showCard(seg, f, pinned) {
    const i = seg; const nm = D.names[S.n[i]]; const G = D.gauges[S.g[i]];
    const m = state.monthUsed; const tr = travel(i, f || 0);
    const L = state.leaf; const fromLeaf = pinned && L && L.start === i;
    const extra = fromLeaf ? ovSec(L) : 0;
    tr.ms.forEach((x) => { x.t += extra; x.tl += extra * 0.5; x.th += extra * 2; });     // the downhill run keeps a half-to-double range
    const p50 = G.p50[doy()]; const lq = state.live[G.id];
    const vsN = state.liveOk && lq > 0 && p50 > 0 ? `${Math.round(lq / p50 * 100)}%` : "n/a";
    const rows = [
      ["Discharge", UN.q(state.Q[i])],
      ["Mean speed", UN.spd(state.V[i])],
      [`${state.past ? "That day" : "Today"} vs. normal ${MONTHS[day().getMonth()].slice(0, 3)} ${day().getDate()}`, vsN],
    ];
    // travel time, with a rough range of half to double (the model's typical error)
    tr.ms.forEach((x, k) => rows.push([k === 0 ? `Water reaches ${x.label} in` : `Reaches ${x.label} in`, `${fmtT(x.t)} (${fmtT(Math.min(x.tl, x.t))} to ${fmtT(Math.max(x.th, x.t))})`]));
    if (S.fish && D.fishNames) { const m = S.fish[i]; const sp = D.fishNames.filter((_, b) => m & (1 << b)); rows.push(["Salmon, steelhead, lamprey (ODFW)", sp.length ? sp.join(", ") : "none mapped"]); }
    const tw = twAt(i); const cF = (c) => `${c.toFixed(1)} °C (${Math.round(c * 9 / 5 + 32)} °F)`;
    if (TW) rows.push(["August water temperature, modeled (NorWeST)", tw ? `${cF(tw.base)} in 1993-2011${tw.rise ? `; about ${cF(tw.base + tw.rise)} by the 2080s` : ""}` : "not modeled for this stream"]);
    // intakes on the same segment (three Shady Cove systems) are one stop
    const stops = []; tr.intakes.forEach((y) => { const l = stops[stops.length - 1]; if (l && l.time === y.time) l.xs.push(y.x); else stops.push({ time: y.time, tl: y.tl, th: y.th, xs: [y.x] }); });
    const nx = stops[0];
    const itT = (y) => { const t = y.time + extra; return `${fmtT(t)} (${fmtT(Math.min(y.tl + extra * 0.5, t))} to ${fmtT(Math.max(y.th + extra * 2, t))})`; };
    if (D.intakes) rows.push(["Next drinking-water intake downstream", nx ? `${[...new Set(nx.xs.map((x) => x.t))].join(", ")} (${nx.xs.map((x) => x.s).join("; ")}; ${nx.xs[0].w}): ${itT(nx)}` : "none mapped below this point"]);
    const notes = [];
    if (!nm) notes.push("No official name in USGS data.");
    if (extra) notes.push(`Times include ${UN.km(L.ovKm)} downhill from your spot to this stream, at an assumed ${UN.spd(ovSpeed(L.start))}.`);
    if (tr.lakes.length) {
      const hs = tr.lakes.map((n) => [n, holdDays(n)]);
      notes.push(`Passes ${tr.lakes.join(", ")}. Time held behind the dam is not counted in the times above.` +
        hs.filter((x) => x[1]).map(([n, h]) => ` At today's storage and release, water stays in ${n} about ${h.days < 2 ? `${Math.round(h.days * 24)} hours` : `${Math.round(h.days)} days`} on average (${UN.afs(h.af)} on ${new Date(h.date + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })} ÷ ${UN.q(h.q)} below the dam).`).join(""));
    }
    if (nx) nx.xs.filter((x) => /seasonal/i.test(x.ty)).forEach((x) => notes.push(`${x.s} draws from the ${x.w} mainly in summer.`));
    if (stops.length > 1) notes.push(`Other drinking-water intakes downstream: ${stops.slice(1).map((y) => `${[...new Set(y.xs.map((x) => x.t))].join(", ")}, ${fmtT(y.time + extra)}`).join("; ")}.`);
    const atGauge = G.seg === i;
    const mode = state.past ? `flow on ${state.past.label}` : state.mode === "live" && state.liveOk ? "live flow" : `typical ${MONTHS[m - 1]}`;
    // sources and dates for each number on the card
    const isLive = state.mode === "live" && lq > 0;
    const gl = `${A(LINK.usgs(G.id), "USGS " + G.id)} ${esc(G.name)}`;
    const uu = ((D.usets || [[]])[(S.u && S.u[i]) || 0]).filter((k) => state.live[D.gauges[k].id] > 0);
    const FT = D.valid && D.valid.flow; const pc = (x) => `${Math.round(x * 100)}%`;
    // tested error for this kind of estimate (flow_test.py): USGS and OWRD gauges hidden one at a time
    const ftNote = (cls, k) => FT && FT.all && FT.all[cls] && FT.all[cls][k] ? ` In a test that hid each of ${FT.all.all.n} gauges in turn (${FT.usgs.all.n} USGS, ${FT.nOwrd} OWRD) and estimated its daily flow from the USGS gauges (${esc(FT.years)}), estimates like this were off by a median ${pc(FT.all[cls][k].medErr)} (${FT.all[cls].n} gauges; ${pc(FT.usgs[cls][k].medErr)} at the ${FT.usgs[cls].n} USGS gauges${cls === "noUp" ? ", mostly larger streams" : ""}).` : "";
    const lbi = LB ? LB[i * 13 + m] : NaN; const small = lbi === lbi;
    const nw = (k) => esc(D.gauges[k].nw || "1991-2020");
    const nrm = small ? `this stream's normal ${esc(MONTHS[m - 1])} flow (EROM ${lbi >= 0 ? "×" : "÷"} ${Math.exp(Math.abs(lbi)).toFixed(2)}, from the 1991-2020 records, or shorter recent ones, of the nearest small-stream gauges, USGS and OWRD)` : "the EROM flow";
    const gn = gN(S.g[i], m);
    const how = !isLive ? (atGauge && gn > 0 ? `: the ${nw(S.g[i])} mean at ${gl}, ${esc(UN.q(gn))}.`
        : uu.length || !(gn > 0) ? `, re-based on the ${nw(S.g[i])} mean at ${gl} and the gauges above it, the same way as live flow.`
        : `: ${nrm}${small ? "" : `, times the ${nw(S.g[i])} mean ÷ EROM at ${gl}`}.`)
      : atGauge ? `: measured at ${gl}, ${esc(UN.q(lq))} at ${esc(fmtWhen(state.liveAt[G.id]))}.`
      : uu.length ? `. Estimated: live flow at ${uu.map((k) => A(LINK.usgs(D.gauges[k].id), "USGS " + D.gauges[k].id)).join(" and ")} upstream, plus the inflow below, scaled like the inflow measured between those gauges and ${gl} (${esc(UN.q(lq))} at ${esc(fmtWhen(state.liveAt[G.id]))}).` + ftNote("between", "E")
      : `. Estimated: no gauge upstream, so ${nrm} is scaled by today's flow ÷ ${gn > 0 ? `its ${nw(S.g[i])} ${esc(MONTHS[m - 1])} mean` : "EROM"} at ${gl} (${esc(UN.q(lq))} at ${esc(fmtWhen(state.liveAt[G.id]))}).` + ftNote("noUp", "F");
    const balNote = state.bal[i] === 1 ? " Raised to what the streams above it carry, so flow adds up where streams meet." : state.bal[i] === 2 ? ` Scaled down with the other ungauged inflow above the next gauge downstream, so the streams there add up to its ${isLive ? "reading" : "mean"} (by at most three quarters).` : "";
    const src = [
      `<b>Discharge and speed:</b> NHDPlus monthly flow model (EROM, 1971-2000) for ${esc(MONTHS[m - 1])}${how}` +
        `${balNote}${state.mult !== 1 ? ` Then set to ${Math.round(state.mult * 100)}% on the slider.` : ""} Speed scales with flow (exponent 0.34 at or below normal flow).`,
      `<b>Today vs. normal:</b> ` + (isLive && p50 > 0 ? `${gl} ${state.past ? `daily mean on ${esc(state.past.label)}` : "now"}, against its USGS daily median for ${esc(MONTHS[day().getMonth()].slice(0, 3))} ${day().getDate()} (${esc(UN.q(p50))}).` : "no live reading at this gauge."),
      `<b>Times:</b> length ÷ speed along NHDPlus stream lines, from the speeds above. The range in brackets is an 80% range: for each stream, it comes from the 10th to 90th percentile of model ÷ measured speed at the USGS gauge that stream is scaled from (all gauges pooled where a gauge has fewer than 30 measurements); the downhill run to the first stream uses half to double.` +
        (D.valid && D.valid.calSpeed ? ` Speeds above normal flow are calibrated to the timing of 350 storm peaks between USGS gauges (exponent ${D.valid.bHigh}, allowing flood waves to move ${D.valid.calC} times faster than the water). Checked against ${D.valid.nSpeed.toLocaleString("en-US")} USGS field measurements of water speed not used in the fit: the model's speed is a median ${D.valid.calSpeed.median} of measured, within 1.5 times for ${D.valid.calSpeed.within_1_5}% and within 2 times for ${D.valid.calSpeed.within_2}%. Flat-slope speeds on 80 Rogue main-stem segments (old dam pools, flat canyon reaches) were replaced with neighboring speeds. On the lower Rogue below Grants Pass, storm times may still run a little long.` : ""),
      `<b>Fish:</b> ODFW Fish Habitat Distribution (any use: spawning, rearing or migration), pulled Nov 30, 2026; matched to this stream line within about 100 m.`,
      `<b>Water temperature:</b> ${A("https://research.fs.usda.gov/rmrs/projects/norwest", "USFS NorWeST")} modeled August mean for this NHDPlus V2 reach (1993-2011 baseline and the 2080s A1B scenario), pulled Nov 30, 2026. Modeled, not measured; Oregon's limits are a 7-day average of daily highs, a different measure (13, 16 or 18 °C by use, OAR 340-041-0028).` +
        (i < NIN && (D.key === "ashland" || D.key === "wagner") ? " On this page's fine stream lines, only creeks with the same name as a V2 reach within 300 m get a value." : ""),
      `<b>Reservoir hold time:</b> mean residence time = storage now (NRCS AWDB) ÷ flow now at the USGS gauge just below the dam (Lost Creek Lake: ${A(LINK.usgs("14337600"), "USGS 14337600")}; Applegate Lake: ${A(LINK.usgs("14362000"), "USGS 14362000")}). It is an average for the whole lake: water near the outlet leaves sooner, and a lake that stratifies in summer holds its deep water longer. Other reservoirs have no live storage or no gauge below the dam.`,
      `<b>Drinking-water intakes:</b> public water systems that take water from a stream or lake, placed at town or plant level by the published river mile (Oregon DEQ) or the town (Oregon Health Authority), pulled Nov 30, 2026. Times run to the end of the stream segment holding the intake. Details: the reference page.`,
      `<b>Stream name, order and line:</b> USGS NHDPlus ${i < NIN && (D.key === "ashland" || D.key === "wagner") ? "HR (high resolution)" : "V2 (medium resolution)"}, pulled Nov 29 to 30, 2026.`,
    ];
    $("card").innerHTML = `<h2>${esc(nm || "Unnamed stream")}</h2><p class="sub">Stream order ${S.o[i]} &middot; ${esc(mode)}${state.mult !== 1 ? ` &middot; ${Math.round(state.mult * 100)}% flow` : ""}</p>
      <dl>${rows.map((r) => `<div><dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd></div>`).join("")}</dl>
      ${notes.map((n) => `<p class="note">${esc(n)}</p>`).join("")}
      <details class="srcs"><summary>Sources and dates</summary>${src.map((s) => `<p>${s}</p>`).join("")}</details>`;
    const det = $("card").querySelector("details"); det.open = !!state.srcOpen; det.addEventListener("toggle", () => (state.srcOpen = det.open));
    if (pinned) HOOKS.card.forEach((fn) => { try { fn(i, f || 0); } catch (e) { /* add-on failure must not break the card */ } });
    $("spotbox").hidden = !pinned;                      // the spot report belongs to the dropped leaf, not to a hovered stream
    $("cardwrap").hidden = false; state.cardSeg = i; state.cardF = f || 0; state.cardPinned = !!pinned;
  }
  function say(t) { $("leafstatus").textContent = t; }

  // ---------- labels ----------
  const labelEls = D.labels.map((l) => {
    const el = document.createElement("span"); el.className = `lbl ${l.k}`; el.textContent = l.t; $("labels").appendChild(el);
    return { el, p: world(l.u, l.v, lift * 4), k: l.k };
  });
  const gaugeEls = D.gauges.filter((g) => g.inShed && D.key !== "rogue" && g.u >= 0 && g.u <= 1 && g.v >= 0 && g.v <= 1).map((g) => {
    const el = document.createElement("span"); el.className = "lbl g"; el.textContent = "USGS " + g.id; $("labels").appendChild(el);
    return { el, p: world(g.u, g.v, lift * 4), k: "g" };
  });
  // ---------- live conditions: snowpack and reservoirs (NRCS AWDB), radar rain (NOAA MRMS) ----------
  // ---------- USGS Water Data API (OGC API), v2.4: replaces WaterServices, which USGS shuts off Feb 22, 2027 ----------
  const WDAPI = "https://api.waterdata.usgs.gov/ogcapi/v0/collections";
  async function usgsItems(col, q, signal) {
    const r = await fetch(`${WDAPI}/${col}/items?f=json&limit=50000&${q}`, { signal });
    if (!r.ok) throw new Error(`USGS ${col} ${r.status}`);
    return ((await r.json()).features || []).map((f) => f.properties);
  }
  const usgsIds = (ids) => ids.map((i) => "USGS-" + i).join(",");
  // latest reading per gauge for one parameter: { id: { v, at } }, the newest when a gauge has more than one sensor
  async function usgsLatest(ids, param, signal) {
    const out = {};
    for (const p of await usgsItems("latest-continuous", `monitoring_location_id=${usgsIds(ids)}&parameter_code=${param}`, signal)) {
      const id = p.monitoring_location_id.replace("USGS-", ""), v = parseFloat(p.value), at = new Date(p.time);
      if (v >= 0 && (!out[id] || at > out[id].at)) out[id] = { v, at };
    }
    return out;
  }
  const CND = D.conditions || { snow: [], res: [], rainLegend: {} };
  const condVals = {}; window.__condVals = condVals;
  const shortName = (n) => n.replace(/ Mountain$/, " Mtn").replace(/ Lake$/, "").replace(/\.$/, "");
  const condEls = CND.snow.concat(CND.res).filter((s) => s.u >= 0 && s.u <= 1 && s.v >= 0 && s.v <= 1).map((s) => {
    const el = document.createElement("span"); el.className = "lbl c " + (s.usable ? "cr" : "cs"); el.textContent = shortName(s.name); $("labels").appendChild(el);
    return { el, p: world(s.u, s.v, lift * 4), k: s.usable ? "cr" : "cs", s };
  });
  const DAYIDX = (d) => { const ml = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; let k = 0; for (let m = 0; m < d.getMonth(); m++) k += ml[m]; return k + d.getDate() - 1; };
  const medFor = (s, d) => { const i = DAYIDX(d); for (let k = 0; k < 4; k++) { const v = s.med[(i + k) % 366] ?? s.med[(i - k + 366) % 366]; if (v) return v; } return null; };
  const pctOf = (v, m) => (m > 0 ? `${Math.round(100 * v / m)}%` : "n/a");
  async function loadConditions() {
    const all = CND.snow.concat(CND.res);
    if (!all.length) { renderCond(); return; }
    const ymd = (d) => d.toISOString().slice(0, 10);
    const fresh = (date) => Date.now() - new Date(date + "T12:00") < 4 * 864e5;
    const awdb = all.filter((s) => !s.src);
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 15000);
    const jobs = [];
    if (awdb.length) jobs.push(fetch(`https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=${awdb.map((s) => s.id).join(",")}` +
      `&elements=WTEQ,SNWD,PREC,RESC&duration=DAILY&beginDate=${ymd(new Date(Date.now() - 8 * 864e5))}&endDate=${ymd(new Date())}&centralTendencyType=MEDIAN&returnFlags=false`, { signal: ctl.signal })
      .then((r) => r.json()).then((j) => {
        for (const st of j) {
          const o = {};
          for (const el of st.data || []) {
            const vs = el.values.filter((v) => v.value !== null && v.value !== undefined); const lv = vs[vs.length - 1];
            if (lv && fresh(lv.date)) o[el.stationElement.elementCode] = { v: lv.value, m: lv.median, date: lv.date };
          }
          condVals[st.stationTriplet] = Object.assign(condVals[st.stationTriplet] || {}, o);
        }
        state.condOk = true;
      }).catch(() => { state.condOk = false; }));
    // Agate (Reclamation RISE) and Willow Lake (OWRD) refuse browser reads: snapshots from the build date
    for (const s of CND.res.filter((x) => x.snap)) condVals[s.id] = { RESC: { v: s.snap.v, date: s.snap.date, snap: true } };
    const lk = CND.res.filter((x) => x.usgs);
    if (lk.length) jobs.push(usgsLatest(lk.map((s) => s.usgs), "62614", ctl.signal).then((L) => {
        for (const [id, x] of Object.entries(L)) {
          const s = lk.find((y) => y.usgs === id);
          if (s && Date.now() - x.at < 3 * 864e5) { condVals[s.id] = condVals[s.id] || {}; condVals[s.id].LVL = { v: x.v, at: x.at.toISOString() }; }
        }
      }).catch(() => {}));
    await Promise.all(jobs);
    clearTimeout(to); renderCond();
  }
  function condText(s) {
    const o = condVals[s.id] || {};
    if (s.usable) {
      const r = o.RESC; const rows = [];
      const medLabel = s.src === "owrd" ? "median for this date, OWRD record since 2012," : "1991 to 2020 median for this date";
      if (r) {
        const med = medFor(s, new Date(r.date + "T12:00"));
        rows.push(`${UN.af(r.v)}, ${pctOf(r.v, s.usable)} of ${s.src === "owrd" ? "full" : "usable capacity"} (${UN.afs(s.usable)})`,
          med ? `${pctOf(r.v, med)} of the ${medLabel} (${UN.afs(med)})` : "No median for this date");
        if (r.snap) rows.push(`Snapshot from ${new Date(r.date + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}, not live`);
      } else rows.push("No storage reading in the last 4 days");
      if (o.LVL) {       // independent USGS lake level
        const lm = s.lvlMed ? medFor({ med: s.lvlMed }, new Date()) : null; const dft = lm ? o.LVL.v - lm : null;
        rows.push(`Lake level ${UN.ft(o.LVL.v, 1)} (USGS ${s.usgs})` + (lm ? `, ${UN.ft(Math.abs(dft), 1)} ${dft < 0 ? "below" : "above"} the 1991 to 2020 median for this date (${UN.ft(lm, 1)})` : ""));
      }
      return { short: r ? `${pctOf(r.v, s.usable)} full${r.snap ? " (snapshot)" : ""}` : "no reading", date: r && !r.snap ? r.date : "", rows, r };
    }
    const w = o.WTEQ, sd = o.SNWD, p = o.PREC; const rows = [];
    if (w) rows.push(`Snow water ${UN.inch(w.v)}` + (w.m ? `, ${pctOf(w.v, w.m)} of median (${UN.inch(w.m)})` : w.v === 0 ? "" : ", no median for this date"));
    else rows.push("Snow water: no reading");
    if (sd) rows.push(`Snow depth ${UN.inch(sd.v, 0)}`);
    if (p) rows.push(`Precipitation since Oct 1: ${UN.inch(p.v)}` + (p.m ? `, ${pctOf(p.v, p.m)} of median (${UN.inch(p.m)})` : ""));
    return { short: w ? `${UN.inch(w.v)} SWE` : sd ? `${UN.inch(sd.v, 0)} snow` : "no reading", date: (w || sd || p || {}).date, rows };
  }
  function renderCond() {
    const box = $("condlist"); const parts = []; let latest = "";
    const item = (s) => {
      const t = condText(s); if (t.date && t.date > latest) latest = t.date;
      const tag = s.inShed ? "" : `<span class="small"> (outside the watershed line)</span>`;
      const o = condVals[s.id] || {}; const srcs = [];
      if (s.usable) {
        const r = o.RESC; const d = r ? `, ${fmtDay(r.date)}` : "";
        if (s.src === "rise") srcs.push(`${A(LINK.rise(), "Reclamation RISE, Agate")}${d}, snapshot; median 1991 to 2020 from RISE; capacity from Reclamation`);
        else if (s.src === "owrd") srcs.push(`${A(LINK.owrd(s.id.split(":")[1]), "OWRD " + s.id.split(":")[1])}${d}, snapshot`);
        else srcs.push(`${A(LINK.awdbRes(s.id), "NRCS AWDB " + s.id)}${d}, provisional; capacity from AWDB`);
        if (o.LVL) srcs.push(`${A(LINK.usgs(s.usgs), "USGS " + s.usgs)}, ${esc(fmtWhen(new Date(o.LVL.at)))}, provisional`);
      } else srcs.push(`${A(LINK.snotel(s.id), "NRCS SNOTEL " + s.id.split(":")[0])}${t.date ? `, ${fmtDay(t.date)}` : ""}, provisional; medians NRCS 1991 to 2020`);
      return `<li><strong>${esc(s.name)}</strong>${s.usable ? "" : ` <span class="small">${esc(UN.ft(s.elev))}</span>`}${tag}<br>${t.rows.map(esc).join("<br>")}${s.note ? `<br><span class="small">${esc(s.note)}</span>` : ""}<br><span class="small">Source: ${srcs.join("; ")}</span></li>`;
    };
    if (CND.res.length) parts.push(`<h3>Reservoirs</h3><ul>${CND.res.map(item).join("")}</ul>`);
    if (CND.snow.length) parts.push(`<h3>Snowpack (SNOTEL)</h3><ul>${CND.snow.map(item).join("")}</ul>`);
    box.innerHTML = parts.join("") || "<p class=\"small\">No snow or reservoir stations near this watershed.</p>";
    for (const L of condEls) { const t = condText(L.s); L.el.textContent = `${shortName(L.s.name)}: ${t.short}`; L.w = 0; }
    $("condsource").textContent = state.condOk === false ? "NRCS data could not be loaded right now." :
      `NRCS Air and Water Database, daily, provisional${latest ? `, latest ${new Date(latest + "T12:00").toLocaleDateString([], { month: "short", day: "numeric" })}` : ""}. Snow and precipitation medians are NRCS's; reservoir medians are 1991 to 2020 from the same database.` +
      (CND.res.some((s) => s.src === "rise") ? " Agate Reservoir: Bureau of Reclamation RISE, snapshot from the build date." : "") +
      (CND.res.some((s) => s.src === "owrd") ? " Willow Lake: Oregon Water Resources Department, snapshot from the build date." : "") +
      (CND.res.some((s) => s.usgs) ? " Lake levels: USGS Water Data API, live, a second check on the storage numbers." : "");
  }
  // radar rain overlay
  const MRMS = "https://mapservices.weather.noaa.gov/raster/rest/services/obs/mrms_qpe/ImageServer";
  const rainImg = new Image(); rainImg.crossOrigin = "anonymous"; let rainReady = false; let rainPix = null; let rainCanvas = null;
  const rng = (t) => { t = t.replace(" - ", " to "); return US ? t : t.replace(/\d*\.?\d+/g, (n) => String(Math.round(parseFloat(n) * 25.4 * 10) / 10)); };
  function loadRain() {
    rainReady = false; rainPix = null; rainCanvas = null; drawTexture(); $("rainhere").textContent = "";
    const lg = CND.rainLegend[state.rain];
    $("rainlegend").innerHTML = state.rain === "off" || !lg ? "" : lg.slice(0, 12).map((e) => `<span><i style="background:${esc(e.c)}"></i>${esc(rng(e.t))}</span>`).join("") + `<span>${US ? "inches" : "millimetres"}</span>`;
    $("rainnote").textContent = state.rain === "off" ? "" : "Loading radar rain...";
    if (state.rain === "off") return;
    const [x0, y0, x1, y1] = D.bbox; const w = Math.min(1024, Math.round(D.texW / 2)), h = Math.round(w * D.texH / D.texW);
    rainImg.onload = () => {
      rainReady = true; drawTexture();
      try {        // keep the raw pixels for the spot reading; fade the lightest class so the terrain shows through
        const c = document.createElement("canvas"); c.width = rainImg.width; c.height = rainImg.height; const x = c.getContext("2d"); x.drawImage(rainImg, 0, 0);
        rainPix = x.getImageData(0, 0, c.width, c.height);
        const lg = CND.rainLegend[state.rain] || []; const c0 = lg.length ? parseInt(lg[0].c.slice(1), 16) : -1;
        const out = new ImageData(new Uint8ClampedArray(rainPix.data), c.width, c.height); const d = out.data;
        for (let k = 0; k < d.length; k += 4) if (d[k + 3] && Math.abs(d[k] - (c0 >> 16)) + Math.abs(d[k + 1] - ((c0 >> 8) & 255)) + Math.abs(d[k + 2] - (c0 & 255)) < 30) d[k + 3] = 50;
        x.putImageData(out, 0, 0); rainCanvas = c; drawTexture();
      } catch (e) { rainPix = null; }
      state.rainAt = fmtWhen(new Date());
      $("rainnote").textContent = `NOAA MRMS radar estimate, last ${state.rain} hours, loaded ${state.rainAt}. Radar only: mountains block the beam in places, so it can read low there.`;
      if (state.leaf) rainAt(state.leaf.u0, state.leaf.v0);
    };
    rainImg.onerror = () => { $("rainnote").textContent = "Radar rain could not be loaded right now."; };
    rainImg.src = `${MRMS}/exportImage?bbox=${x0},${y0},${x1},${y1}&bboxSR=4326&imageSR=4326&size=${w},${h}&format=png&transparent=true` +
      `&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: `rft_${state.rain}hr` }))}&f=image&_=${Math.floor(Date.now() / 6e5)}`;
  }
  function rainAt(u, v) {
    if (!rainPix || u === undefined) return;
    const x = Math.min(rainPix.width - 1, Math.max(0, Math.round(u * (rainPix.width - 1)))), y = Math.min(rainPix.height - 1, Math.max(0, Math.round(v * (rainPix.height - 1))));
    const k = 4 * (y * rainPix.width + x), d = rainPix.data;
    let txt = US ? "under 0.01 in" : "under 0.3 mm";
    if (d[k + 3] > 0) {
      let best = null, bd = 1e9;
      for (const e of CND.rainLegend[state.rain] || []) { const c = parseInt(e.c.slice(1), 16); const dd = Math.abs((c >> 16) - d[k]) + Math.abs(((c >> 8) & 255) - d[k + 1]) + Math.abs((c & 255) - d[k + 2]); if (dd < bd) { bd = dd; best = e; } }
      if (best) txt = `${rng(best.t)} ${US ? "in" : "mm"}`;
    }
    state.rainSpot = txt;
    $("rainhere").textContent = `Radar rain at your spot, last ${state.rain} hours: ${txt} (NOAA MRMS, radar only, loaded ${state.rainAt || "now"}).`;
  }

  const PRI = { t: 0, pk: 0.5, cr: 1, cs: 1, r: 2, l: 3, s: 4, k: 4, g: 5 };
  const allLabels = labelEls.concat(gaugeEls, condEls).sort((a, b) => PRI[a.k] - PRI[b.k]);
  window.addEventListener("resize", () => allLabels.forEach((L) => (L.w = 0)));
  // 2.9.0: shell.js adds its peak labels here, so they take part in the same no-overlap pass. L.up: px from the label's top to its map point
  const addLabels = (a) => { allLabels.push(...a); allLabels.sort((x, y) => PRI[x.k] - PRI[y.k]); };
  const tmpV = new THREE.Vector3();
  function placeLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight; const placed = [];
    for (const L of allLabels) {         // priority order; a label that would overlap one already placed is hidden
      tmpV.copy(L.p).project(camera);
      let vis = (L.k === "cs" ? state.snow : L.k === "cr" ? state.res : state.labels && (L.k !== "r" || state.roads) && (L.k !== "k" || state.canals)) && tmpV.z < 1 && Math.abs(tmpV.x) < 1.05 && Math.abs(tmpV.y) < 1.05;
      const x = (tmpV.x + 1) / 2 * w, y = (1 - tmpV.y) / 2 * h;
      if (vis) {
        if (!L.w) { L.el.style.display = ""; L.w = L.el.offsetWidth + 4; L.h = L.el.offsetHeight + 2; }
        const up = L.up === undefined ? L.h / 2 : L.up, r = [x - L.w / 2, y - up, x + L.w / 2, y - up + L.h];
        if (placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) vis = false; else placed.push(r);
      }
      L.el.style.display = vis ? "" : "none";
      if (vis) L.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }

  // ---------- input ----------
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  function pickUV(ev) {
    const r = canvas.getBoundingClientRect(); ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); const hit = ray.intersectObject(terrain)[0];
    return hit ? [hit.uv.x, 1 - hit.uv.y] : null;
  }
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener("pointerup", (e) => {
    if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); const dt = performance.now() - down.t; down = null;
    if (moved < 8 && dt < 500) {
      for (const f of HOOKS.tap) { let took = false; try { took = f(e) === true; } catch (x) { /* an add-on must not stop the drop */ } if (took) return; }
      const uv = pickUV(e); if (uv) dropLeaf(uv[0], uv[1]);
    }
  });
  let hoverT = 0;
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || down) return;
    const t = performance.now(); if (t - hoverT < 90) return; hoverT = t;
    const uv = pickUV(e);
    if (uv) { const [lon, lat] = uvToLonLat(uv[0], uv[1]); $("cursor").textContent = `Pointer: ${llText(lon, lat)}, about ${UN.m(heightUV(uv[0], uv[1]))}`; }
    if (!uv || state.leaf && !state.leaf.done && state.cardPinned) return;
    const s = nearestSeg(uv[0], uv[1], span / 150);
    if (s && s.seg !== state.hoverSeg) { state.hoverSeg = s.seg; showCard(s.seg, s.f, false); }
  });
  $("cardclose").addEventListener("click", () => { $("cardwrap").hidden = true; state.cardPinned = false; });
  // keyboard: Tab to the map, arrow keys pan (OrbitControls), Enter or Space drops a leaf at the center of the view
  canvas.tabIndex = 0;
  if (controls.listenToKeyEvents) controls.listenToKeyEvents(canvas);
  canvas.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault(); const r = canvas.getBoundingClientRect(); const uv = pickUV({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    if (uv) dropLeaf(uv[0], uv[1]);
  });

  // search: addresses, streams, towns
  const ABBR = { east: "e", west: "w", north: "n", south: "s", northwest: "nw", northeast: "ne", southwest: "sw", southeast: "se", street: "st", avenue: "ave", road: "rd", drive: "dr", lane: "ln",
    boulevard: "blvd", court: "ct", place: "pl", highway: "hwy", terrace: "ter", circle: "cir", mount: "mt", parkway: "pkwy", loop: "lp", trail: "trl" };
  const norm = (s) => s.toLowerCase().replace(/[.,#]/g, " ").split(/\s+/).filter(Boolean).map((w) => ABBR[w] || w).join(" ");
  const streets = D.addr.cities ? D.addr.cities.flatMap(([c, k]) => Array(k).fill(c)).map((c, i) => (c ? `${D.addr.streets[i]}, ${c}` : D.addr.streets[i])) : D.addr.streets;
  const sLow = streets.map(norm);
  const nAddr = D.addr.n, AP = new Int32Array(nAddr * 4), AQ = D.addr.q || 1;   // AQ: stored coordinate step in 1e-5 degrees (build_data.py addr_q)
  (function decodeAddr() {     // delta + zigzag varint (see build_data.py)
    const b = Uint8Array.from(atob(D.addr.b64), (c) => c.charCodeAt(0)); let p = 0; const prev = [0, 0, 0, 0];
    const rd = () => { let z = 0, s = 0, x; do { x = b[p++]; z += (x & 0x7f) * Math.pow(2, s); s += 7; } while (x & 0x80); return (z % 2) ? -(z + 1) / 2 : z / 2; };
    for (let k = 0; k < nAddr; k++) {
      const st = prev[0] + rd(); const num = rd() + (st === prev[0] ? prev[1] : 0); const x = prev[2] + rd(); const y = prev[3] + rd();
      AP[4 * k] = st; AP[4 * k + 1] = num; AP[4 * k + 2] = x * AQ; AP[4 * k + 3] = y * AQ; prev[0] = st; prev[1] = num; prev[2] = x; prev[3] = y;
    }
  })();
  function findAddr(st, num) {
    let lo = 0, hi = nAddr - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; const a = AP[4 * m], b = AP[4 * m + 1]; if (a < st || a === st && b < num) lo = m + 1; else hi = m; }
    return AP[4 * lo] === st ? lo : -1;
  }
  const lonlatToUV = (lon, lat) => [(lon - D.bbox[0]) / (D.bbox[2] - D.bbox[0]), (D.bbox[3] - lat) / (D.bbox[3] - D.bbox[1])];
  function search(q) {
    const raw = q.trim().toLowerCase(); q = norm(q); const res = []; if (q.length < 2) return res;
    const m = q.match(/^(\d+)\s*(.*)$/);
    if (m && m[2].length >= 2) {
      const num = +m[1], rest = m[2].replace(/( (\d{5}(-\d{4})?|or|oregon|ca|california|usa))+$/, "") || m[2];   // a ZIP or state at the end is not part of the street
      for (let st = 0; st < streets.length && res.length < 8; st++) {
        if (!sLow[st].startsWith(rest) && !sLow[st].includes(" " + rest)) continue;
        const k = findAddr(st, num); if (k < 0) continue;
        if (AP[4 * k + 1] !== num) continue;
        const lon = D.bbox[0] + AP[4 * k + 2] / 1e5, lat = D.bbox[1] + AP[4 * k + 3] / 1e5;
        res.push({ t: `${num} ${streets[st]}`, uv: lonlatToUV(lon, lat) });
      }
    } else if (!m) {
      const seen = new Set();
      D.labels.forEach((l) => { if (l.t.toLowerCase().includes(raw) && !seen.has(l.t) && res.length < 5) { seen.add(l.t); res.push({ t: l.t + (l.k === "t" ? " (town)" : l.k === "l" ? " (lake)" : l.k === "r" ? " (highway)" : l.k === "k" ? " (canal)" : " (stream)"), uv: [l.u, l.v] }); } });
      for (let st = 0; st < streets.length && res.length < 8; st++) if (sLow[st].startsWith(q)) { const k = findAddr(st, 0); if (k >= 0) res.push({ t: streets[st], uv: lonlatToUV(D.bbox[0] + AP[4 * k + 2] / 1e5, D.bbox[1] + AP[4 * k + 3] / 1e5) }); }
    }
    return res;
  }
  const sbox = $("q"), slist = $("results");
  function renderResults(res) {
    slist.innerHTML = ""; res.forEach((r) => { const li = document.createElement("li"); const b = document.createElement("button"); b.type = "button"; b.textContent = r.t; b.addEventListener("click", () => { slist.innerHTML = ""; sbox.value = r.t; flyTo(r.uv); dropLeaf(r.uv[0], r.uv[1], r.t); }); li.appendChild(b); slist.appendChild(li); });
    $("searchmsg").textContent = sbox.value.trim().length >= 2 && !res.length ? "No match in this watershed. Try a street number and name, or tap the map." : "";
  }
  sbox.addEventListener("input", () => renderResults(search(sbox.value)));
  $("searchform").addEventListener("submit", (e) => { e.preventDefault(); const r = search(sbox.value); if (r[0]) { slist.innerHTML = ""; flyTo(r[0].uv); dropLeaf(r[0].uv[0], r[0].uv[1], r[0].t); } else renderResults(r); });
  function flyTo(uv) {
    const p = world(uv[0], uv[1]); const d = Math.max(span * 0.18, controls.minDistance * 3);
    controls.target.copy(p); camera.position.set(p.x, p.y + d * 0.75, p.z + facing * d * 0.85); controls.update();
  }
  $("locate").addEventListener("click", () => {
    if (!navigator.geolocation) { say("Location is not available in this browser."); return; }
    say("Finding your location...");
    navigator.geolocation.getCurrentPosition((p) => {
      const uv = lonlatToUV(p.coords.longitude, p.coords.latitude);
      if (uv[0] < 0 || uv[0] > 1 || uv[1] < 0 || uv[1] > 1 || !insideBoundary(uv[0], uv[1])) { say(`You are outside the ${D.name} watershed. Try another watershed or tap the map.`); return; }
      flyTo(uv); dropLeaf(uv[0], uv[1], "Your location");
    }, () => say("Location was not shared. Search an address or tap the map instead."), { timeout: 10000 });
  });

  // controls panel
  const flowSel = $("flowmode");
  flowSel.innerHTML = `<option value="live">Live now (USGS gauges)</option><option value="past">A past day (USGS daily records)</option>` + MONTHS.map((n, k) => `<option value="${k + 1}">Typical ${n}</option>`).join("");
  flowSel.addEventListener("change", () => {
    $("pastbox").hidden = flowSel.value !== "past";
    if (flowSel.value === "past") { $("pastdate").focus(); return; }       // flows change once a day is chosen
    endPast(); state.mode = flowSel.value === "live" ? "live" : +flowSel.value; refresh();
  });
  // ---------- past-date replay (v2.3): USGS daily mean flow at every gauge on one day, read live from USGS ----------
  const saved = {};
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  $("pastdate").max = isoDay(new Date(Date.now() - 864e5));
  async function loadPast(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) { $("pastmsg").textContent = "Pick a day first."; return; }
    $("pastmsg").textContent = `Loading USGS daily flows for ${iso}...`;
    const vals = {}, at = {}; const d = new Date(iso + "T12:00");
    try {
      for (const p of await usgsItems("daily", `monitoring_location_id=${usgsIds(D.gauges.map((g) => g.id))}&parameter_code=00060&statistic_id=00003&time=${iso}`)) {
        const id = p.monitoring_location_id.replace("USGS-", ""), q = parseFloat(p.value);
        if (q >= 0) { vals[id] = q; at[id] = d; }
      }
    } catch (e) { $("pastmsg").textContent = "USGS daily values did not load. Try again in a moment."; return; }
    const n = Object.keys(vals).length;
    if (!n) { $("pastmsg").textContent = `No USGS daily flows for ${iso} at this page's gauges. Most records start between 1910 and 1990.`; return; }
    if (!state.past) { saved.live = state.live; saved.liveAt = state.liveAt; saved.liveOk = state.liveOk; }
    const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    Object.assign(state, { past: { iso, d, n, label }, live: vals, liveAt: at, liveOk: true, month: d.getMonth() + 1, mode: "live" });
    $("pastdate").value = iso;
    $("pastmsg").textContent = `${label}: ${n} of ${D.gauges.length} gauges have a daily mean; gauges without one are left out, as in live mode.`;
    refresh();
  }
  function endPast() {
    if (!state.past) return;
    Object.assign(state, { live: saved.live, liveAt: saved.liveAt, liveOk: saved.liveOk, month: now.getMonth() + 1, past: null });
  }
  $("pastgo").addEventListener("click", () => loadPast($("pastdate").value));
  $("pastdate").addEventListener("keydown", (e) => { if (e.key === "Enter") loadPast($("pastdate").value); });
  $("pastpresets").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const d = b.dataset.day === "lastyear" ? isoDay(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())) : b.dataset.day;
    loadPast(d);
  });
  const mult = $("mult");
  mult.addEventListener("input", () => { state.mult = Math.pow(2, +mult.value); $("multout").textContent = `${Math.round(state.mult * 100)}%`; refresh(); });
  const spWrap = $("speeds");
  SPEEDS.forEach((s, k) => { const b = document.createElement("button"); b.type = "button"; b.textContent = s.t; b.setAttribute("aria-pressed", k === state.speedIdx); b.addEventListener("click", () => { state.speedIdx = k; spWrap.querySelectorAll("button").forEach((x, j) => x.setAttribute("aria-pressed", j === k)); }); spWrap.appendChild(b); });
  document.querySelectorAll('input[name="colorby"]').forEach((r) => r.addEventListener("change", () => { state.colorBy = r.value; drawTexture(); }));
  $("showlabels").addEventListener("change", (e) => { state.labels = e.target.checked; });
  for (const k of ["snow", "res"]) $("show" + k).addEventListener("change", (e) => { state[k] = e.target.checked; });
  $("rainmode").addEventListener("change", (e) => { state.rain = e.target.value; loadRain(); });
  for (const k of ["contours", "cities", "roads", "canals"]) $("show" + k).addEventListener("change", (e) => { state[k] = e.target.checked; drawTexture(); });
  $("showswarm").addEventListener("change", (e) => { state.swarm = e.target.checked; });
  const setContourNote = () => {
    $("contournote").textContent = (D.contours ? `Contours every ${UN.ft(D.contours.iv)}, labeled every ${UN.ft(D.contours.ix)}${US ? "" : " (traced at whole-foot levels)"}. ` : "") +
      `Contours and terrain: USGS 3DEP elevation, pulled Nov 29, 2026. City limits and highways: US Census TIGERweb (current), pulled Nov 30, 2026. Irrigation canals and ditches (violet): Jackson County GIS, pulled Nov 30, 2026, Jackson County only; the leaf does not follow them. Watershed line: USGS Watershed Boundary Dataset. Page built ${BUILT}.`;
  };
  setContourNote();
  // units switch: redraw everything that shows a number
  const unitSel = $("units"); unitSel.value = US ? "us" : "metric";
  unitSel.addEventListener("change", () => {
    US = unitSel.value === "us"; try { localStorage.setItem("wsUnits", US ? "us" : "metric"); } catch (e) { /* storage blocked */ }
    setArea(); setContourNote(); updateSourceLine(); renderCond(); drawTexture();
    if (state.rain !== "off") { const lg = CND.rainLegend[state.rain]; if (lg) $("rainlegend").innerHTML = lg.slice(0, 12).map((e) => `<span><i style="background:${esc(e.c)}"></i>${esc(rng(e.t))}</span>`).join("") + `<span>${US ? "inches" : "millimetres"}</span>`; if (state.leaf) rainAt(state.leaf.u0, state.leaf.v0); }
    if (state.cardSeg !== undefined && !$("cardwrap").hidden) showCard(state.cardSeg, state.cardF, state.cardPinned);
    if (state.leaf) { showSpot(state.leaf.u0, state.leaf.v0); }
  });

  // ---------- data download (CSV and GeoJSON, made in the browser) ----------
  const stamp = () => `${now.getMonth() + 1} ${now.getDate()} ${String(now.getFullYear()).slice(2)}`;
  const csvCell = (x) => { const s = x === null || x === undefined ? "" : String(x); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  function save(name, text, type) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function leafPoints() {       // overland run, then the stream path inside the watershed, with times from the drop point
    const L = state.leaf; const out = []; if (!L) return out;
    const ovS = ovSec(L); let d = 0;
    L.overland.forEach((p, k) => {
      if (k) d += Math.hypot((p[0] - L.overland[k - 1][0]) * kmPerU, (p[1] - L.overland[k - 1][1]) * kmPerV);
      const [lon, lat] = uvToLonLat(p[0], p[1]);
      out.push({ part: "downhill", d, lon, lat, h: heightUV(p[0], p[1]), name: "", order: "", q: "", v: "", t: L.ovKm > 0 ? ovS * d / L.ovKm : 0 });
    });
    let t = ovS, d0 = d;
    for (const p of L.profile || []) {
      const i = p.seg; const segT = crossSec(i);
      const f0 = p.n === 0 ? L.startF : 0; const tt = t + segT * (p.f - f0);
      const [u, v] = pointOnSeg(i, p.f); const [lon, lat] = uvToLonLat(u, v);
      out.push({ part: S.lake[i] >= 0 ? "reservoir" : "stream", d: d0 + p.d, lon, lat, h: p.h, name: p.name || "", order: S.o[i], q: state.Q[i], v: state.V[i], t: tt });
      if (p.f >= 0.999) t += segT * (1 - f0);
    }
    return out;
  }
  $("dlpath").addEventListener("click", () => {
    const L = state.leaf; if (!L) return;
    const rows = [[`# ${D.name} watershed leaf path. Built ${D.built}, downloaded ${new Date().toISOString()}. Flow: ${state.mode === "live" && state.liveOk ? "live USGS" : "typical month"}, ${Math.round(state.mult * 100)}%. Elevation: map terrain (3DEP, resampled), running minimum along streams. Estimates only.`],
      ["part", "distance_km", "distance_mi", "lat", "lon", "elevation_m", "elevation_ft", "stream", "stream_order", "discharge_cfs", "discharge_m3s", "speed_ft_s", "speed_m_s", "hours_from_drop"]];
    for (const p of leafPoints()) rows.push([p.part, p.d.toFixed(3), (p.d * 0.621371).toFixed(3), p.lat.toFixed(6), p.lon.toFixed(6), p.h.toFixed(1), (p.h * 3.28084).toFixed(1), p.name, p.order,
      p.q === "" ? "" : r4(p.q), p.q === "" ? "" : r4(p.q * 0.0283168), p.v === "" ? "" : p.v.toFixed(3), p.v === "" ? "" : (p.v * 0.3048).toFixed(3), (p.t / 3600).toFixed(3)]);
    save(`Watershed ${D.name} leaf path ${stamp()}.csv`, toCSV(rows), "text/csv");
  });
  const r4 = (x) => +x.toPrecision(4);
  $("dlgeo").addEventListener("click", () => {
    const L = state.leaf; if (!L) return; const pts = leafPoints();
    const gj = { type: "FeatureCollection", features: [
      { type: "Feature", properties: { name: "Leaf path", watershed: D.name, flow: state.mode === "live" && state.liveOk ? "live" : "typical month", flowPercent: Math.round(state.mult * 100),
        hoursToEdge: pts.length ? +(pts[pts.length - 1].t / 3600).toFixed(2) : null, note: "Estimates only. Times often within a factor of two." },
        geometry: { type: "LineString", coordinates: pts.map((p) => [+p.lon.toFixed(6), +p.lat.toFixed(6), +p.h.toFixed(1)]) } },
      { type: "Feature", properties: { name: "Drop point", groundElevationFt: L.elevFt || null }, geometry: { type: "Point", coordinates: [+L.lon.toFixed(6), +L.lat.toFixed(6)] } }] };
    save(`Watershed ${D.name} leaf path ${stamp()}.geojson`, JSON.stringify(gj), "application/geo+json");
  });
  $("dlcond").addEventListener("click", () => {
    const rows = [[`# ${D.name} watershed conditions, downloaded ${new Date().toISOString()}. Provisional data from the sources named in each row.`],
      ["type", "name", "id", "source", "lat", "lon", "date", "value", "unit", "median_for_date", "percent_of_median", "capacity_af", "percent_full", "note"]];
    for (const g of D.gauges) {
      const q = state.live[g.id], at = state.liveAt[g.id], p50 = g.p50 ? g.p50[doy()] : null;
      const [glon, glat] = uvToLonLat(g.u, g.v);
      rows.push(["stream gauge", g.name, g.id, "USGS Water Data API", glat.toFixed(5), glon.toFixed(5), at ? at.toISOString() : "", q ?? "", "cfs", p50 ?? "", q > 0 && p50 > 0 ? Math.round(100 * q / p50) : "", "", "", g.inShed ? "" : "outside the watershed line"]);
    }
    for (const s of CND.res) {
      const o = condVals[s.id] || {}; const r = o.RESC; const med = r ? medFor(s, new Date(r.date + "T12:00")) : null;
      const src = s.src === "rise" ? "Bureau of Reclamation RISE (snapshot)" : s.src === "owrd" ? "Oregon Water Resources Department (snapshot)" : "NRCS AWDB";
      rows.push(["reservoir storage", s.name, s.id, src, s.lat, s.lon, r ? r.date : "", r ? r.v : "", "acre-feet", med ?? "", r && med ? Math.round(100 * r.v / med) : "", s.usable, r ? Math.round(100 * r.v / s.usable) : "", s.note || ""]);
      if (o.LVL) { const lm = s.lvlMed ? medFor({ med: s.lvlMed }, new Date()) : null; rows.push(["lake level", s.name, s.usgs, "USGS Water Data API", s.lat, s.lon, o.LVL.at, o.LVL.v, "ft NGVD29", lm ?? "", "", "", "", lm ? `${(o.LVL.v - lm).toFixed(1)} ft vs median` : ""]); }
    }
    for (const s of CND.snow) {
      const o = condVals[s.id] || {};
      for (const [k, nm, unit] of [["WTEQ", "snow water equivalent", "in"], ["SNWD", "snow depth", "in"], ["PREC", "precipitation since Oct 1", "in"]]) {
        const x = o[k]; rows.push([nm, s.name, s.id, "NRCS AWDB (SNOTEL)", s.lat, s.lon, x ? x.date : "", x ? x.v : "", unit, x && x.m != null ? x.m : "", x && x.m > 0 ? Math.round(100 * x.v / x.m) : "", "", "", `station ${s.elev} ft`]);
      }
    }
    if (state.rain !== "off" && state.leaf && state.rainSpot) rows.push([`radar rain, last ${state.rain} h`, "your spot", "", "NOAA MRMS QPE (radar only)", state.leaf.lat.toFixed(6), state.leaf.lon.toFixed(6), new Date().toISOString(), state.rainSpot, "", "", "", "", "", "legend range of the pixel color"]);
    save(`Watershed ${D.name} conditions ${stamp()}.csv`, toCSV(rows), "text/csv");
  });
  $("paneltoggle").addEventListener("click", () => { const p = $("panel"); const open = p.hidden; p.hidden = !open; $("paneltoggle").setAttribute("aria-expanded", open); });
  $("panelclose").addEventListener("click", () => { $("panel").hidden = true; $("paneltoggle").setAttribute("aria-expanded", "false"); $("paneltoggle").focus(); });
  if (window.matchMedia("(min-width: 60em)").matches) { $("panel").hidden = false; $("paneltoggle").setAttribute("aria-expanded", "true"); }

  let refreshT = 0;
  function refresh() {
    computeFlow(); updateSourceLine();
    if (state.cardSeg !== undefined && !$("cardwrap").hidden) showCard(state.cardSeg, state.cardF, state.cardPinned);
    clearTimeout(refreshT); refreshT = setTimeout(drawTexture, 120);
  }
  function updateSourceLine() {
    const main = D.gauges[S.g[D.milestones[0].seg]] || D.gauges[0];
    let t;
    if (state.past) {
      const q = state.live[main.id];
      t = `Replay of ${esc(state.past.label)}: USGS daily mean flow at ${state.past.n} of ${D.gauges.length} gauges (approved data, or provisional for recent days), spread to every stream the same way as live flow. ${A(LINK.usgs(main.id), "USGS " + main.id)} ${esc(main.name)}: ${q > 0 ? esc(UN.q(q)) : "no daily mean that day"}.`;
    } else if (state.mode === "live" && state.liveOk) {
      const q = state.live[main.id];
      t = `Live: ${A(LINK.usgs(main.id), "USGS " + main.id)} ${esc(main.name)}, ${q > 0 ? esc(UN.q(q)) : "no reading"}${state.liveAt[main.id] ? " at " + esc(fmtWhen(state.liveAt[main.id])) : ""}, provisional.`;
    } else if (state.mode === "live") t = state.liveTried ? "Live gauge data did not load. Showing typical " + MONTHS[state.month - 1] + "." : "Loading live USGS gauge data...";
    else t = `Typical ${MONTHS[state.mode - 1]}: NHDPlus EROM monthly mean flows, re-based on 1991-2020 gauge records (USGS, and OWRD on small streams).`;
    $("source").innerHTML = t;
    renderGauges();
  }
  // every gauge the page uses, with its reading, time, percent of normal and a link to its USGS page
  function renderGauges() {
    const box = $("gaugelist"); if (!box) return;
    const gs = D.gauges.map((g, k) => ({ g, k })).sort((a, b) => (b.g.inShed - a.g.inShed) || a.g.name.localeCompare(b.g.name));
    $("gaugecount").textContent = `${D.gauges.length}`;
    box.innerHTML = gs.map(({ g }) => {
      const q = state.live[g.id], at = state.liveAt[g.id], p50 = g.p50 ? g.p50[doy()] : 0;
      const now_ = q > 0 ? `${esc(UN.q(q))} at ${esc(fmtWhen(at))}` + (p50 > 0 ? `, ${Math.round(100 * q / p50)}% of the daily median for this date (${esc(UN.q(p50))})` : "") : state.past ? "No daily mean that day" : state.liveTried ? "No reading in the last 3 days" : "Loading...";
      const mo = state.mode === "live" ? state.month : state.mode, nm = g.n && g.n[mo] > 0 ? g.n[mo] : 0;
      return `<li>${A(LINK.usgs(g.id), g.name)} <span class="small">USGS ${esc(g.id)}${g.inShed ? "" : ", outside the watershed line"}</span><br>${now_}<br><span class="small">Typical ${esc(MONTHS[mo - 1])}: ${nm ? `${esc(UN.q(nm))} (${esc(g.nw || "1991-2020")} mean at this gauge; NHDPlus EROM 1971-2000: ${esc(UN.q(g.q[mo]))})` : `${esc(UN.q(g.q[mo]))} (NHDPlus EROM at this gauge)`}</span></li>`;
    }).join("") + (D.bi && D.bi.length ? `<li><b>Records only, not live:</b> on streams under 100 km² with no gauge upstream, normal flow is corrected from the 1991-2020 records (or shorter recent ones) of the nearest of these small-stream gauges: ${D.bi.map((s) => { const [src, id, nm] = s.split("|"); return A(src === "OWRD" ? LINK.owrd(id) : LINK.usgs(id), `${src} ${id}`) + " " + esc(nm); }).join("; ")}. OWRD gauges cannot be read live by a web page.</li>` : "");
  }

  async function loadLive() {
    const ids = D.gauges.map((g) => g.id).join(",");
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 12000);
    try {
      const L = await usgsLatest(D.gauges.map((g) => g.id), "00060", ctl.signal);
      for (const [id, x] of Object.entries(L)) {
        // ignore a reading older than 3 days (seasonal or broken gauge): that gauge falls back to typical flow
        if (Date.now() - x.at < 3 * 864e5) { state.live[id] = x.v; state.liveAt[id] = x.at; }
      }
      const main = D.gauges[S.g[D.milestones[0].seg]] || D.gauges[0];
      const at = state.liveAt[main.id] || Object.values(state.liveAt)[0];
      if (at) state.liveTime = at.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      state.liveOk = Object.keys(state.live).length > 0;
    } catch (e) { state.liveOk = false; }
    clearTimeout(to); state.liveTried = true; refresh();
  }

  // ---------- nav + titles ----------
  // short names on the tabs (the page title carries the full name); the full name is the tooltip and the accessible name
  $("nav").innerHTML = window.SHEDS_NAV.map((n) => `<a ${n.key === D.key ? 'aria-current="page" ' : ""}href="${esc(n.href)}" title="${esc(n.name)}" aria-label="${esc(n.name)} watershed">${esc(n.short || n.name)}</a>`).join("");
  const setArea = () => { $("arealine").textContent = `${UN.area(D.areaKm2)} (USGS NHDPlus). Water leaves at ${D.milestones[0].label}.`; };
  setArea();

  // ---------- loop ----------
  // fit the whole watershed: steeper, more overhead view on a tall phone screen
  let userMoved = false;
  controls.addEventListener("start", () => (userMoved = true));
  function frameCamera() {
    const a = camera.aspect, portrait = a < 0.9;
    const vf = camera.fov * Math.PI / 360, hf = Math.atan(Math.tan(vf) * a);
    const tilt = portrait ? 1.15 : 0.9;                          // radians above the horizon
    const d = Math.max((wkm / 2) / Math.tan(hf), (hkm / 2) / Math.tan(vf) * (portrait ? 1.25 : 1)) * (portrait ? 0.9 : 1.05);
    const tz = portrait ? -facing * hkm * 0.16 : facing * span * 0.03;   // portrait: push the map below the search box
    controls.target.set(0, 0, tz);
    camera.position.set(0, d * Math.sin(tilt), tz + facing * d * Math.cos(tilt));
    controls.update();
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix();
    if (!userMoved && !state.leaf) frameCamera();
  }
  window.addEventListener("resize", resize);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = performance.now(), profT = 0;
  function frame(t) {
    const dt = Math.min((t - last) / 1000, 0.1); last = t;
    const sim = dt * SPEEDS[state.speedIdx].s;
    if (!reduce || state.leaf) stepParticles(reduce ? 0 : sim, dt);
    stepLeaf(sim, dt); stepGhosts(sim);
    controls.update();
    for (const f of HOOKS.frame) try { f(dt); } catch (e) { /* an add-on must not stop the map */ }
    placeLabels();
    renderer.render(scene, camera);
    if (t - profT > 120) { drawProfile(); profT = t; }
    requestAnimationFrame(frame);
  }
  baseImg.onload = () => { computeFlow(); drawTexture(); resize(); updateSourceLine(); requestAnimationFrame(frame); loadLive(); loadConditions(); };
  baseImg.src = "data:image/jpeg;base64," + D.tex;
  // shared with extras.js and play.js (and handy for testing). v2.7 adds for play.js: camera, controls, scene, renderer,
  // leafSprite (the moving leaf), leafPoints() (the leaf's route with distance and time) and HOOKS.frame
  window.__shed = { addLabels, camera, controls, scene, renderer, leafSprite, leafPoints, D, S, NIN, state, dropLeaf, search, OVL, HOOKS, drawTexture, uvToLonLat, lonlatToUV, heightUV, insideBoundary, flyTo,
    UN, esc, A, LINK, fmtWhen, fmtDay, fmtT, travel, ovSec, MONTHS, doy, gaugeRatio,
    usgsItems, usgsLatest, usgsIds,
    snap: () => { renderer.render(scene, camera); return canvas.toDataURL("image/jpeg", 0.85); }, get US() { return US; }, refresh, showCard, pointOnSeg, segPts, XY, kmPerU, kmPerV, condVals, CND };
})();
