// Property tests for the watershed engine (fast-check), one per bug in the history (D) plus the invariants (E).
//   node test_engine_props.mjs <root> [keys]      root holds src/engine.js and build/data_<key>.json (a sandbox copy or an
//                                                 extracted archive version); keys default to all 8 pages.
// Env: PROP_EXAMPLES (runs per property, default 80), PROP_RESULTS (JSON file to write), WS_DATA (data folder with
// normals.json and validation.json; default: the scratch copy of the original).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { loadEngine } from "./load_engine.mjs";
import { samplePoints, floatToOutlet } from "./time_engine.mjs";

const root = process.argv[2];
const KEYS = (process.argv[3] || "ashland,wagner,bear,rogue,applegate,illinois,littlebutte,evans").split(",");
const RUNS = +(process.env.PROP_EXAMPLES || 80);
const DATA = process.env.WS_DATA || (fs.existsSync(path.join(root, "data")) ? path.join(root, "data") : path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "data"));
const results = [];
const seeded = (seed) => { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; };
function check(name, fn) {
  try { const detail = fn(); results.push({ test: name, ok: true, detail: detail || "" }); console.log("  ok  ", name, detail || ""); }
  catch (e) { const d = String(e && e.message || e).split("\n").slice(0, 6).join(" | ").slice(0, 600); results.push({ test: name, ok: false, detail: d }); console.log("  FAIL", name, "->", d.slice(0, 300)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const prop = (arb, f) => fc.assert(fc.property(arb, f), { numRuns: RUNS });
const near = (a, b, rel = 1e-6, abs = 1e-6) => Math.abs(a - b) <= abs + rel * Math.max(Math.abs(a), Math.abs(b));
const normals = fs.existsSync(path.join(DATA, "normals.json")) ? Object.fromEntries(JSON.parse(fs.readFileSync(path.join(DATA, "normals.json"), "utf8")).nodes.map((n) => [n.id, n])) : null;
const calib = fs.existsSync(path.join(DATA, "calibration.json")) ? JSON.parse(fs.readFileSync(path.join(DATA, "calibration.json"), "utf8")) : null;
const valid = fs.existsSync(path.join(DATA, "validation.json")) ? JSON.parse(fs.readFileSync(path.join(DATA, "validation.json"), "utf8")) : null;
const MEAS = valid ? [Math.min(...valid.speed_rows.map((r) => r.meas)), Math.max(...valid.speed_rows.map((r) => r.meas))] : [0.02, 11.6];

for (const key of KEYS) {
  console.log(`== ${key}`);
  let E; try { E = loadEngine(root, key); } catch (e) { results.push({ test: `${key}: load`, ok: false, detail: String(e.message).slice(0, 300) }); console.log("  FAIL load", e.message); continue; }
  const { api } = E, D = E.data, S = api.S, NIN = api.NIN, NSEG = S.n.length;
  const pts = samplePoints(api, 30);
  const lonOf = (i) => { const [a] = api.segPts(i); return D.bbox[0] + api.XY[2 * a] * (D.bbox[2] - D.bbox[0]); };
  const latOf = (i) => { const [a] = api.segPts(i); return D.bbox[3] - api.XY[2 * a + 1] * (D.bbox[3] - D.bbox[1]); };
  const upOf = []; for (let i = 0; i < NSEG; i++) { const d = S.dn[i]; if (d >= 0) (upOf[d] = upOf[d] || []).push(i); }
  const setTypical = (m, mult = 1) => { api.state.mode = m; api.state.mult = mult; api.state.live = {}; api.state.liveOk = false; api.computeFlow(); };
  const setLive = (readings, mult = 1) => { api.state.mult = mult; E.setLive(readings); };
  const q0 = (i, m) => D.q[i][m] || D.q[i][0] || 0.01;
  const rndReadings = (rnd, lo = 0.1, hi = 10, m = 6) => { const r = {}; for (const g of D.gauges) r[g.id] = (g.q[m] || 1) * (lo + rnd() * (hi - lo)); return r; };

  // ---------- D. one property per bug in the history ----------
  // speeds are held to 0.1 ft/s at least; V is a Float32Array, so a held speed reads 0.100000001 and must not count as free
  const VMIN = 0.1 + 1e-6;
  // D1 (v1.7): above normal flow the speed-flow exponent is the calibrated one from calibration.json, below it 0.34
  check(`${key}: D1 calibrated speed exponent above normal flow`, () => {
    assert(D.valid && D.valid.bHigh, "data carries no calibrated exponent (valid.bHigh): speeds above normal flow use 0.34");
    if (calib) assert(near(D.valid.bHigh, calib.chosen.b_high, 1e-9), `page exponent ${D.valid.bHigh} is not calibration.json's ${calib.chosen.b_high}`);
    let tested = 0;
    prop(fc.integer({ min: 0, max: NSEG - 1 }), (i) => {
      setTypical(6, 1); const r0 = api.state.Q[i] / q0(i, 6); const m1 = Math.max(1.05 / r0, 1.05);
      setTypical(6, m1); const r1 = api.state.Q[i] / q0(i, 6), v1 = api.state.V[i];
      setTypical(6, m1 * 1.5); const r2 = api.state.Q[i] / q0(i, 6), v2 = api.state.V[i];
      fc.pre(r1 > 1 && v1 > VMIN && v2 < 9);
      const b = Math.log(v2 / v1) / Math.log(r2 / r1); tested++;
      assert(near(b, D.valid.bHigh, 1e-4), `seg ${i}: exponent ${b.toFixed(4)} above normal flow, expected ${D.valid.bHigh}`);
      setTypical(6, 0.25); const r3 = api.state.Q[i] / q0(i, 6), v3 = api.state.V[i];
      setTypical(6, 0.5); const r4 = api.state.Q[i] / q0(i, 6), v4 = api.state.V[i];
      if (r4 < 1 && v3 > VMIN) assert(near(Math.log(v4 / v3) / Math.log(r4 / r3), 0.34, 1e-4), `seg ${i}: exponent below normal flow is not 0.34`);
    });
    setTypical(6, 1); return `bHigh ${D.valid.bHigh}, ${tested} segments`;
  });
  // D2 (v1.7): time text never shows "60 min" or "N d 24 h", and never goes backwards. Times under 48 h are shown in hours
  // and minutes, so "24 h 0 min" to "24 h 59 min" (86,370 to 89,969 s) is right; until 2.6.2 the test also refused those,
  // which made it fail on about 1 page in 12 (80 draws, 3,600 of 3,456,000 s each).
  check(`${key}: D2 fmtT rounding`, () => {
    const mins = (t) => { let m; if ((m = t.match(/^(\d+) min$/))) return +m[1]; if ((m = t.match(/^(\d+) h (\d+) min$/))) return +m[1] * 60 + +m[2]; if ((m = t.match(/^(\d+) d (\d+) h$/))) return (+m[1] * 24 + +m[2]) * 60; throw new Error(`unexpected time text "${t}"`); };
    prop(fc.tuple(fc.integer({ min: 0, max: 40 * 86400 }), fc.integer({ min: 0, max: 7200 })), ([s, ds]) => {
      const a = api.fmtT(s), b = api.fmtT(s + ds);
      assert(!/\b60 min\b|\bd 24 h$/.test(a), `"${a}" for ${s} s`);
      const m = a.match(/^(\d+) h (\d+) min$/); if (m) assert(+m[2] < 60, `"${a}"`);
      const d = a.match(/^(\d+) d (\d+) h$/); if (d) assert(+d[2] < 24, `"${a}"`);
      assert(mins(b) >= mins(a), `"${a}" (${s} s) then "${b}" (${s + ds} s) goes backwards`);
    });
  });
  // D3 (v1.8): Rogue main stem below Lost Creek has no flat-slope EROM speed left (about 1.1 ft/s), the estuary excepted
  if (key === "rogue") check(`${key}: D3 Rogue flat-slope speeds replaced`, () => {
    const rn = D.names.indexOf("Rogue River");
    const main = []; for (let i = 0; i < NIN; i++) if (S.n[i] === rn && S.lake[i] < 0 && latOf(i) < 42.66 && lonOf(i) > -124.30) main.push(i);
    const slow = main.filter((i) => D.v[i][0] < 1.2);
    assert(slow.length === 0, `${slow.length} of ${main.length} main-stem segments below Lost Creek (outside the estuary) have annual speed under 1.2 ft/s, e.g. seg ${slow[0]} at ${slow[0] !== undefined ? D.v[slow[0]][0] : ""} ft/s`);
    return `${main.length} main-stem segments checked`;
  });
  // D4 (v1.8): the leaf's clock when it reaches the end equals the card's travel time, at any time step
  check(`${key}: D4 leaf clock matches the card`, () => {
    setTypical(6, 1);
    prop(fc.tuple(fc.integer({ min: 0, max: pts.length - 1 }), fc.array(fc.constantFrom(60, 600, 3600, 21600, 86400, 7, 12345), { minLength: 1, maxLength: 6 })), ([k, steps]) => {
      const [u, v] = pts[k]; api.dropLeaf(u, v, "t"); const L = api.state.leaf; fc.pre(!!L);
      const tr = api.travel(L.start, L.startF); const card = tr.ms[tr.ms.length - 1].t + api.ovSec(L);
      let n = 0; while (!L.done && n++ < 4e6) api.stepLeaf(steps[n % steps.length], 0.016);
      assert(L.done, "leaf never finished");
      assert(near(L.simT, card, 1e-6, 1), `leaf clock ${(L.simT / 3600).toFixed(2)} h, card ${(card / 3600).toFixed(2)} h at steps ${steps}`);
    });
  });
  // D5 (v1.9): with a live reading at a gauge, every stream from that gauge down to the next gauge (no dam between)
  // carries at least that reading: upstream gauges are added in, not just scaled from downstream
  check(`${key}: D5 upstream gauge flow is added in`, () => {
    const gsegs = new Set(D.gauges.filter((g) => g.seg >= 0).map((g) => g.seg));
    let tested = 0;
    prop(fc.integer({ min: 1, max: 1e9 }), (seed) => {
      const rnd = seeded(seed); setLive(rndReadings(rnd));
      for (const g of D.gauges) {
        if (g.seg < 0) continue; const q = api.state.live[g.id]; let i = S.dn[g.seg];
        while (i >= 0 && !gsegs.has(i) && S.lake[i] < 0) {
          tested++; assert(api.state.Q[i] >= q * (1 - 1e-6), `seg ${i} carries ${api.state.Q[i].toFixed(2)} cfs below gauge ${g.id} reading ${q.toFixed(2)}`);
          i = S.dn[i];
        }
      }
    });
    setTypical(6, 1); return `${tested} segment checks`;
  });
  // D6 (v1.9): the card says "measured at" only on the gauge's own segment
  check(`${key}: D6 card "measured at" only at the gauge`, () => {
    const gsegs = new Set(D.gauges.filter((g) => g.seg >= 0).map((g) => g.seg));
    setLive(rndReadings(seeded(7)));
    prop(fc.integer({ min: 0, max: NSEG - 1 }), (i) => {
      api.showCard(i, 0, false); const html = E.els.card.innerHTML;
      assert(/measured at/.test(html) === gsegs.has(i), `seg ${i} (${D.names[S.n[i]] || "unnamed"}): card ${/measured at/.test(html) ? "says" : "does not say"} "measured at" but the gauge is ${gsegs.has(i) ? "" : "not "}on this segment`);
    });
    setTypical(6, 1);
  });
  // D7 (v2.0): in typical-month mode a gauge's own stream carries the gauge's 1991-2020 monthly mean from normals.json
  check(`${key}: D7 typical month re-based on gauge normals`, () => {
    assert(normals, "normals.json not found");
    let tested = 0;
    prop(fc.integer({ min: 1, max: 12 }), (m) => {
      setTypical(m, 1);
      for (const g of D.gauges) {
        const n = normals[g.id]; if (g.seg < 0 || !n || !(n.N[m - 1] > 0)) continue; tested++;
        assert(near(api.state.Q[g.seg], n.N[m - 1], 0.006), `gauge ${g.id} month ${m}: page ${api.state.Q[g.seg].toFixed(1)} cfs, 1991-2020 mean ${n.N[m - 1].toFixed(1)} (EROM ${g.q[m]})`);
      }
    });
    return `${tested} gauge-month checks`;
  });
  // D8 (v2.0): the small-stream correction is held within x3
  check(`${key}: D8 small-stream correction within x3`, () => {
    assert(api.LB, "no small-stream correction in this version (pre-2.0): nothing to cap");
    let n = 0; for (let k = 0; k < api.LB.length; k++) { const x = api.LB[k]; if (x === x) { n++; assert(Math.abs(x) <= Math.log(3) + 1e-6, `correction ${Math.exp(x)} at entry ${k}`); } }
    return `${n} corrections`;
  });

  // ---------- E. invariants ----------
  // E1 a dropped leaf reaches the outlet from every segment: every downstream walk passes every milestone and ends
  check(`${key}: E1 every segment drains through the milestones to the end`, () => {
    const ms = D.milestones.map((m) => m.seg); const last = ms[ms.length - 1];
    for (let i = 0; i < NIN; i++) {
      const seen = new Set(); let j = i; const hit = new Set();
      while (j >= 0) { assert(!seen.has(j), `cycle at seg ${j} from ${i}`); seen.add(j); if (ms.includes(j)) hit.add(j); j = S.dn[j]; }
      assert(hit.size === ms.length, `seg ${i} (${D.names[S.n[i]] || "unnamed"}) misses milestone ${ms.find((m) => !hit.has(m))}`);
      assert([...seen].pop() === last, `seg ${i} ends at ${[...seen].pop()} not the last milestone ${last}`);
    }
    return `${NIN} segments, ${ms.length} milestones`;
  });
  // E2 travel time never rises when flow rises (slider, and all gauges scaled together)
  check(`${key}: E2 travel time falls or holds as flow rises`, () => {
    prop(fc.tuple(fc.integer({ min: 0, max: NIN - 1 }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0.25, max: 4, noNaN: true }), fc.double({ min: 1, max: 4, noNaN: true }), fc.integer({ min: 1, max: 1e9 })), ([i, f, m1, k, seed]) => {
      setTypical(6, m1); const t1 = api.travel(i, f).ms.slice(-1)[0].t;
      setTypical(6, m1 * k); const t2 = api.travel(i, f).ms.slice(-1)[0].t;
      assert(t2 <= t1 * (1 + 1e-9), `slider ${m1.toFixed(2)} -> ${(m1 * k).toFixed(2)}: travel ${t1.toFixed(0)} -> ${t2.toFixed(0)} s at seg ${i}`);
      const r = rndReadings(seeded(seed)); setLive(r); const t3 = api.travel(i, f).ms.slice(-1)[0].t;
      const r2 = {}; for (const id in r) r2[id] = r[id] * k; setLive(r2); const t4 = api.travel(i, f).ms.slice(-1)[0].t;
      assert(t4 <= t3 * (1 + 1e-9), `all gauges x${k.toFixed(2)}: travel ${t3.toFixed(0)} -> ${t4.toFixed(0)} s at seg ${i}`);
    });
    setTypical(6, 1);
  });
  // E2b one stream rises: one gauge reads more, and every gauge below it (by the gauges' "ud" lists) carries the same extra
  // cfs (the others stay). No travel time may rise. Until 2.6.2 this test held the gauges below fixed, which says the extra
  // water was lost between the gauges; the model then rightly lowered the inflow between them (mass balance), so some
  // times rose and the test failed by its own premise.
  const gaugeAt = {}; D.gauges.forEach((G) => { if (G.seg >= 0) gaugeAt[G.seg] = G.id; });
  check(`${key}: E2b travel time with one stream rising`, () => {
    let n = 0;
    prop(fc.tuple(fc.integer({ min: 0, max: NIN - 1 }), fc.integer({ min: 0, max: D.gauges.length - 1 }), fc.double({ min: 1.1, max: 5, noNaN: true }), fc.integer({ min: 1, max: 1e9 })), ([i, g, k, seed]) => {
      const r = rndReadings(seeded(seed)); setLive(r); const t1 = api.travel(i, 0).ms.slice(-1)[0].t;
      const G = D.gauges[g], dq = r[G.id] * (k - 1), r2 = { ...r }; r2[G.id] += dq; const below = [];
      const add = (gi) => D.gauges.forEach((H, h) => { if ((H.ud || []).includes(gi) && !below.includes(H.id)) { r2[H.id] += dq; below.push(H.id); add(h); } });   // gauges below, on or off the map
      add(g);
      setLive(r2); const t2 = api.travel(i, 0).ms.slice(-1)[0].t; n++;
      assert(t2 <= t1 * (1 + 1e-6), `gauge ${G.id} +${dq.toFixed(1)} cfs (also at ${below.join(", ") || "no gauge below"}): travel from seg ${i} ${(t1 / 3600).toFixed(2)} h -> ${(t2 / 3600).toFixed(2)} h`);
    });
    setTypical(6, 1); return `${n} cases, none rose`;
  });
  // E3 flow is non-negative everywhere, and at every confluence the flow below is at least the sum above (reported)
  check(`${key}: E3 flow non-negative`, () => {
    for (const m of [1, 4, 7, 10]) { setTypical(m, 1); for (let i = 0; i < NSEG; i++) assert(api.state.Q[i] >= 0 && api.state.V[i] >= 0, `seg ${i} month ${m}: Q ${api.state.Q[i]} V ${api.state.V[i]}`); }
    setLive(rndReadings(seeded(3))); for (let i = 0; i < NSEG; i++) assert(api.state.Q[i] >= 0, `seg ${i} live: Q ${api.state.Q[i]}`);
    setTypical(6, 1); return `${NSEG} segments x 4 months + live`;
  });
  // Required wherever EROM's own monthly flows add up there (within 2%): the model's scaling must not break the sum.
  // Where EROM's flows themselves fall short (a third of the checks on the Rogue page), the page follows EROM: forcing the
  // sum there moved flows further from 896 measured monthly means (CHANGELOG 2.6.2), so those are counted, not failed.
  // A confluence at a gauge whose reading is less than the gauges above it already deliver is a measured loss (August
  // diversions): also counted, not failed.
  check(`${key}: E3b flow adds up at confluences`, () => {
    let worst = null, n = 0, bad = 0, eShort = 0; const lost = [];
    const gauged = (j) => gaugeAt[j] !== undefined || S.lake[j] >= 0 ? api.state.Q[j] : (upOf[j] || []).filter((u) => S.lake[u] < 0 || gaugeAt[u] !== undefined).reduce((s, u) => s + gauged(u), 0);
    for (const m of [2, 8]) {
      setTypical(m, 1);
      for (let d = 0; d < NSEG; d++) {
        const ups = (upOf[d] || []).filter((u) => S.lake[u] < 0); if (ups.length < 2 || S.lake[d] >= 0) continue; n++;
        const sum = ups.reduce((s, u) => s + api.state.Q[u], 0), below = api.state.Q[d];
        if (below < sum * 0.98) {
          const e0 = (i) => D.q[i][m] || D.q[i][0] || 0.01; if (e0(d) < 0.98 * ups.reduce((s, u) => s + e0(u), 0)) { eShort++; continue; }
          if (gaugeAt[d] !== undefined) { const f = (upOf[d] || []).reduce((s, u) => s + gauged(u), 0); if (f >= below) { lost.push(`gauge ${gaugeAt[d]} month ${m}: ${below.toFixed(1)} cfs, gauges above ${f.toFixed(1)}`); continue; } }
          bad++; const r = below / sum; if (!worst || r < worst.r) worst = { r, d, m, sum, below, ups };
        }
      }
    }
    setTypical(6, 1);
    if (!bad) return `${n} confluences; ${eShort} short as in EROM${lost.length ? `; measured losses: ${lost.join("; ")}` : ""}`;
    if (bad) assert(false, `${bad} of ${n} confluences carry less than the streams above add up to; worst: seg ${worst.d} (${D.names[S.n[worst.d]] || "unnamed"}) month ${worst.m} carries ${worst.below.toFixed(1)} cfs below ${worst.ups.map((u) => `${u} (${D.names[S.n[u]] || "unnamed"}, ${api.state.Q[u] === undefined ? "" : ""}gauge ${D.gauges[S.g[u]].id})`).join(" + ")} = ${worst.sum.toFixed(1)} cfs`);
    return `${n} confluences`;
  });
  // E4 at a gauge the estimated flow equals the reading
  check(`${key}: E4 flow at a gauge equals its reading`, () => {
    const segs = D.gauges.filter((g) => g.seg >= 0).map((g) => g.seg);
    assert(new Set(segs).size === segs.length, `two gauges share a segment: ${segs.filter((s, k) => segs.indexOf(s) !== k)}`);
    prop(fc.tuple(fc.integer({ min: 1, max: 1e9 }), fc.double({ min: 0.25, max: 4, noNaN: true })), ([seed, mult]) => {
      setLive(rndReadings(seeded(seed), 0.01, 20), mult);
      for (const g of D.gauges) if (g.seg >= 0) assert(near(api.state.Q[g.seg], api.state.live[g.id] * mult, 1e-6), `gauge ${g.id}: ${api.state.Q[g.seg]} vs reading ${api.state.live[g.id]} x ${mult}`);
    });
    setTypical(6, 1); return `${segs.length} gauges on the page`;
  });
  // E5 every speed stays inside the measured range from validate_travel.py
  check(`${key}: E5 speeds inside the measured range ${MEAS[0]} to ${MEAS[1]} ft/s`, () => {
    let lo = Infinity, hi = -Infinity;
    for (const m of [1, 7]) for (const mult of [0.25, 1, 4]) { setTypical(m, mult); for (let i = 0; i < NSEG; i++) { lo = Math.min(lo, api.state.V[i]); hi = Math.max(hi, api.state.V[i]); } }
    prop(fc.integer({ min: 1, max: 1e9 }), (seed) => { setLive(rndReadings(seeded(seed), 0.03, 30), 4); for (let i = 0; i < NSEG; i++) { lo = Math.min(lo, api.state.V[i]); hi = Math.max(hi, api.state.V[i]); } });
    setTypical(6, 1); assert(lo >= MEAS[0] && hi <= MEAS[1], `speeds span ${lo} to ${hi} ft/s`); return `page speeds span ${lo.toFixed(2)} to ${hi.toFixed(2)} ft/s`;
  });
  // E6 segment ids are unique and consistent
  check(`${key}: E6 segment indexes unique and consistent`, () => {
    assert(S.off.length === NSEG + 1, "off length"); for (let i = 0; i < NSEG; i++) { assert(S.off[i] <= S.off[i + 1], `off not monotone at ${i}`); assert(S.dn[i] !== i, `seg ${i} drains to itself`); assert(S.dn[i] < NSEG, `dn out of range at ${i}`); assert(S.n[i] < D.names.length, `name index at ${i}`); }
    assert(S.off[NSEG] * 2 === D.xy.length, "xy length"); for (let i = NIN; i < NSEG; i++) assert(S.off[i] === S.off[i + 1], `chain seg ${i} has coordinates`);
    const gs = D.gauges.filter((g) => g.seg >= 0).map((g) => g.seg); assert(new Set(gs).size === gs.length, "gauge segments repeat");
    return `${NSEG} segments, ${NIN} inside`;
  });
  // E7 no two map labels overlap, from any camera
  check(`${key}: E7 no two visible labels overlap`, () => {
    const span = Math.max(D.wkm, D.hkm);
    const labels = api.allLabels; assert(labels && labels.length, "no labels"); assert(api.camera && api.controls, "camera not exposed");
    prop(fc.tuple(fc.integer({ min: 1, max: 1e9 }), fc.double({ min: 0.05, max: 2.2, noNaN: true }), fc.double({ min: 0.1, max: 1.3, noNaN: true }), fc.double({ min: 0, max: 6.283, noNaN: true })), ([seed, dist, polar, az]) => {
      const rnd = seeded(seed);
      for (const L of labels) { L.w = 0; L.el.offsetWidth = 30 + Math.floor(rnd() * 90); L.el.offsetHeight = 14 + Math.floor(rnd() * 6); }
      const r = span * dist; E.setCamera(r * Math.sin(polar) * Math.cos(az), r * Math.cos(polar), r * Math.sin(polar) * Math.sin(az), (rnd() - 0.5) * D.wkm, 0, (rnd() - 0.5) * D.hkm);
      api.placeLabels();
      const rects = [];
      for (const L of labels) {
        if (L.el.style.display === "none") continue; const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(L.el.style.transform || ""); if (!m) continue;
        const x = +m[1], y = +m[2]; rects.push([x - L.w / 2, y - L.h / 2, x + L.w / 2, y + L.h / 2, L.el.textContent]);
      }
      for (let a = 0; a < rects.length; a++) for (let b = a + 1; b < rects.length; b++) { const p = rects[a], q = rects[b]; assert(!(p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1]), `"${p[4]}" overlaps "${q[4]}"`); }
    });
    return `${labels.length} labels`;
  });
  // E8 contour labels sit on their contour (each label anchor is on an index-contour polyline, in texture pixels)
  check(`${key}: E8 contour labels on their contour`, () => {
    const g = { translates: E.translates }; g.translates.length = 0; api.state.contours = true; api.drawTexture();
    const W = D.texW, Hh = D.texH; const idx = (api.CONT || []).filter((c) => c.idx); assert(idx.length, "no index contours");
    const onLine = (x, y) => idx.some((c) => { const a = c.a; for (let k = 2; k < a.length; k += 2) { const x1 = a[k - 2] * W, y1 = a[k - 1] * Hh, x2 = a[k] * W, y2 = a[k + 1] * Hh; const dx = x2 - x1, dy = y2 - y1; const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / Math.max(dx * dx + dy * dy, 1e-12))); if (Math.hypot(x - x1 - t * dx, y - y1 - t * dy) < 0.01) return true; } return false; });
    assert(g.translates.length, "no contour labels drawn");
    for (const [x, y] of g.translates) assert(onLine(x, y), `label anchor (${x.toFixed(1)}, ${y.toFixed(1)}) is off every index contour`);
    return `${g.translates.length} labels`;
  });
  // E9 no network request at load except the declared live feeds (engine alone, and with the add-ons)
  check(`${key}: E9 network at load only to declared feeds`, () => {
    const hosts = (list) => [...new Set(list.map((u) => { try { return new URL(u).host; } catch (e) { return u.slice(0, 40); } }))];
    const ok = new Set(["api.waterdata.usgs.gov", "wcc.sc.egov.usda.gov", "api.water.noaa.gov", "api.weather.gov"]);
    const h1 = hosts(E.fetchesAtLoad); for (const h of h1) assert(ok.has(h), `engine fetches ${h} at load`);
    const E2 = loadEngine(root, key, { extras: true }); const h2 = hosts(E2.fetchesAtLoad); for (const h of h2) assert(ok.has(h), `add-ons fetch ${h} at load`);
    const imgs = E2.images.map((im) => im.src).filter((s) => s && !s.startsWith("data:")); assert(imgs.length === 0, `images loaded at start: ${hosts(imgs)}`);
    return `engine: ${h1.join(", ")}; with add-ons: ${h2.join(", ")}`;
  });
  // E10 address index: every encoded address is found by the binary search, in order
  check(`${key}: E10 address search finds every address`, () => {
    const n = D.addr.n; if (!n) return "no addresses on this page";
    const ST = D.addr.cities ? D.addr.cities.flatMap(([c, k]) => Array(k).fill(c)).map((c, i) => (c ? `${D.addr.streets[i]}, ${c}` : D.addr.streets[i])) : D.addr.streets;
    prop(fc.integer({ min: 0, max: n - 1 }), (k) => {
      const AP = api.AP; fc.pre(!!AP); const st = AP[4 * k], num = AP[4 * k + 1];
      const res = api.search(`${num} ${ST[st]}`); assert(res.some((r) => r.t === `${num} ${ST[st]}`), `${num} ${ST[st]} not found`);
      // 2.8.0: a ZIP and state typed after the address do not hide it ("20 E Main St, Medford 97501")
      for (const tail of [" 97501", ", OR 97501", ", Oregon 97501-1234", " or", ", OR, USA"]) { const r2 = api.search(`${num} ${ST[st]}${tail}`); assert(r2.some((r) => r.t === `${num} ${ST[st]}`), `${num} ${ST[st]}${tail} not found`); }
    });
    return `${n} addresses, also with a ZIP and state after them`;
  });
  // E11 (2.8.0) Census geocoder fallback: an address with no state is asked for in Oregon (and California on pages that reach
  // it), and the first match inside this page's map is taken. Real answer of the geocoder (12 7 26) to "20 E Main St, Medford":
  // Medford, Maine first, then Medford, Oregon
  check(`${key}: E11 geocoder asks in Oregon and keeps matches on this map`, () => {
    const E2 = loadEngine(root, key, { extras: true }), G = E2.api.geo; assert(G && G.geoQs && G.geoPick, "extras.js gives no W.geo");
    const south = D.bbox[1] < 42;
    const qa = G.geoQs("20 E Main St, Medford 97501", south), qb = G.geoQs("20 E Main St, Medford", south);
    assert(qa[0] === "20 E Main St, Medford, OR 97501" && qb[0] === "20 E Main St, Medford, OR", `Oregon not asked first: ${qa} / ${qb}`);
    assert(qa[qa.length - 1] === "20 E Main St, Medford 97501" && qa.length === (south ? 3 : 2) && (!south || qa[1] === "20 E Main St, Medford, CA 97501"), `queries ${qa}`);
    assert(G.geoQs("100 Main St, Ashland, OR", south).length === 1 && G.geoQs("1 Main St Yreka California", south).length === 1, "an address naming the state is asked as typed");
    const ME = { matchedAddress: "20 E MAIN ST, MEDFORD, ME, 04463", coordinates: { x: -68.986638879707, y: 45.252510296799 } };
    const OR = { matchedAddress: "20 E MAIN ST, MEDFORD, OR, 97501", coordinates: { x: -122.873289600504, y: 42.325937182093 } };
    const mid = { matchedAddress: "MIDDLE OF THIS MAP", coordinates: { x: (D.bbox[0] + D.bbox[2]) / 2, y: (D.bbox[1] + D.bbox[3]) / 2 } };
    assert(G.geoPick([ME]) === null && G.geoPick([]) === null && G.geoPick(undefined) === null, "a match off this map was taken");
    assert(G.geoPick([ME, mid]) === mid, "the match on this map was not taken");
    const medHere = OR.coordinates.x > D.bbox[0] && OR.coordinates.x < D.bbox[2] && OR.coordinates.y > D.bbox[1] && OR.coordinates.y < D.bbox[3];
    assert(G.geoPick([ME, OR]) === (medHere ? OR : null), `Medford OR case: ${JSON.stringify(G.geoPick([ME, OR]))}`);
    return `queries ${qa.join(" | ")}; Medford, OR ${medHere ? "picked over Maine" : "is off this map"}`;
  });
}
if (process.env.PROP_RESULTS) fs.writeFileSync(process.env.PROP_RESULTS, JSON.stringify({ root, results }, null, 1));
const ok = results.filter((r) => r.ok).length; console.log(`${ok}/${results.length} pass`);
