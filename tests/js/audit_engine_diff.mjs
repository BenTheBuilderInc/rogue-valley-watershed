// Loads two copies of the engine with the same data inputs and compares their outputs on the same drop points and flows:
//   node audit_engine_diff.mjs <rootA> <rootB> [out.json]
// Per page: Q and V for every segment (typical months 2 and 8, live with seeded readings), travel times and paths for
// 40 seeded drop points, the leaf clock after floating to the end, the card HTML, and the search results.
import fs from "node:fs";
import { loadEngine } from "./load_engine.mjs";
import { samplePoints, floatToOutlet } from "./time_engine.mjs";

const [A, B, outPath] = process.argv.slice(2);
const KEYS = ["ashland", "wagner", "bear", "rogue", "applegate", "illinois", "littlebutte", "evans"];
const seeded = (seed) => { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; };
const out = {};
for (const key of KEYS) {
  const EA = loadEngine(A, key), EB = loadEngine(B, key);
  const diffs = [];
  const cmpArr = (name, a, b, tol = 1e-6) => { let n = 0, worst = 0, at = -1; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]) / Math.max(Math.abs(a[i]), 1e-9); if (d > tol) { n++; if (d > worst) { worst = d; at = i; } } } if (n) diffs.push(`${name}: ${n} of ${a.length} differ, worst ${(worst * 100).toFixed(3)}% at ${at} (${a[at]} vs ${b[at]})`); };
  const run = (E, mode, readings) => { E.api.state.mult = 1; if (readings) E.setLive(readings); else { E.api.state.mode = mode; E.api.state.live = {}; E.api.state.liveOk = false; E.api.computeFlow(); } return [Array.from(E.api.state.Q), Array.from(E.api.state.V)]; };
  const rnd = seeded(99); const readings = {}; for (const g of EA.data.gauges) readings[g.id] = (g.q[6] || 1) * (0.2 + rnd() * 3);
  for (const [label, mode, r] of [["typical Feb", 2, null], ["typical Aug", 8, null], ["live", null, readings]]) {
    const [qa, va] = run(EA, mode, r), [qb, vb] = run(EB, mode, r); cmpArr(`${label} Q`, qa, qb); cmpArr(`${label} V`, va, vb);
  }
  run(EA, 6, null); run(EB, 6, null);
  const pts = samplePoints(EA.api, 40);
  let nTravel = 0, nClock = 0, nPath = 0, nCard = 0;
  for (const [u, v] of pts) {
    EA.api.dropLeaf(u, v, "a"); EB.api.dropLeaf(u, v, "a"); const LA = EA.api.state.leaf, LB = EB.api.state.leaf;
    if (!LA || !LB) { if (!!LA !== !!LB) diffs.push(`drop at ${u.toFixed(4)},${v.toFixed(4)}: one copy dropped, the other did not`); continue; }
    if (LA.path.join() !== LB.path.join() || Math.abs(LA.ovKm - LB.ovKm) > 1e-9) nPath++;
    const ta = EA.api.travel(LA.start, LA.startF), tb = EB.api.travel(LB.start, LB.startF);
    if (ta.ms.some((m, k) => Math.abs(m.t - tb.ms[k].t) > 1e-6 * m.t + 1e-6)) nTravel++;
    EA.api.state.speedIdx = EB.api.state.speedIdx = 4; floatToOutlet(EA.api); floatToOutlet(EB.api);
    if (Math.abs(LA.simT - LB.simT) > 0.5) { nClock++; if (nClock === 1) diffs.push(`leaf clock differs at ${u.toFixed(4)},${v.toFixed(4)}: ${(LA.simT / 3600).toFixed(4)} h vs ${(LB.simT / 3600).toFixed(4)} h (card ${((ta.ms[ta.ms.length - 1].t + EA.api.ovSec(LA)) / 3600).toFixed(4)} h)`); }
    EA.api.showCard(LA.start, LA.startF, true); EB.api.showCard(LB.start, LB.startF, true);
    if (EA.els.card.innerHTML !== EB.els.card.innerHTML) nCard++;
  }
  if (nPath) diffs.push(`${nPath} of ${pts.length} drop paths differ`);
  if (nTravel) diffs.push(`${nTravel} of ${pts.length} travel times differ`);
  if (nClock) diffs.push(`${nClock} of ${pts.length} leaf clocks differ`);
  if (nCard) diffs.push(`${nCard} of ${pts.length} cards differ`);
  for (const q of ["20 E Main", "Bear", "1000 Biddle", "Ash"]) { const a = JSON.stringify(EA.api.search(q)), b = JSON.stringify(EB.api.search(q)); if (a !== b) diffs.push(`search "${q}" differs`); }
  out[key] = diffs; console.log(key.padEnd(12), diffs.length ? diffs.join("; ") : "no differences");
}
if (outPath) fs.writeFileSync(outPath, JSON.stringify(out, null, 1));
