// Times the engine's core functions in Node for every page of one copy:  node time_engine.mjs <root> [out.json]
// route to stream (overland + nearestSeg), travel time (travel on every in-shed segment), flow (computeFlow, typical and
// live with synthetic readings), drop a leaf (dropLeaf), float to the outlet (stepLeaf with 1 h steps until done).
// Medians of repeated runs, in ms. Points are 50 seeded pseudo-random spots inside the watershed line.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { loadEngine } from "./load_engine.mjs";

const [root, outPath] = process.argv.slice(2);
const KEYS = ["ashland", "wagner", "bear", "rogue", "applegate", "illinois", "littlebutte", "evans"];
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const timeit = (fn, reps) => { const ts = []; for (let r = 0; r < reps; r++) { const t = performance.now(); fn(); ts.push(performance.now() - t); } return med(ts); };
export function samplePoints(api, n, seed0 = 12345) {
  let seed = seed0; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pts = []; let guard = 0;
  while (pts.length < n && guard++ < 1e6) { const u = rnd(), v = rnd(); if (api.insideBoundary(u, v)) pts.push([u, v]); }
  return pts;
}
export function floatToOutlet(api, maxSteps = 2e6) {        // steps the leaf by 1 h of river time until it is done
  let steps = 0;
  while (api.state.leaf && !api.state.leaf.done && steps++ < maxSteps) api.stepLeaf(3600, 0.016);
  return steps;
}
const results = {};
const MAIN = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;   // the helpers above are imported by the tests
if (MAIN) for (const key of KEYS) {
  const t0 = performance.now();
  const E = loadEngine(root, key);
  const loadMs = performance.now() - t0;
  const { api } = E; const D = E.data, S = api.S, NIN = api.NIN;
  const span = Math.max(D.wkm, D.hkm);
  const pts = samplePoints(api, 50);
  const routeMs = timeit(() => { for (const [u, v] of pts) { const ov = api.overland(u, v); const e = ov[ov.length - 1]; api.nearestSeg(e[0], e[1], span) || api.nearestSeg(u, v, span); } }, 5) / pts.length;
  const travelMs = timeit(() => { for (let i = 0; i < NIN; i++) api.travel(i, 0); }, 3) / NIN;
  api.state.mode = 6; const flowTypMs = timeit(() => api.computeFlow(), 20);
  const live = {}; for (const g of D.gauges) live[g.id] = (g.q[6] || 1) * 1.5;
  E.setLive(live); const flowLiveMs = timeit(() => api.computeFlow(), 20);
  const [u, v] = pts[0]; let dropMs, floatMs, steps;
  { const t = performance.now(); api.dropLeaf(u, v, "perf"); dropMs = performance.now() - t; }
  api.state.speedIdx = 4;
  { const t = performance.now(); steps = floatToOutlet(api); floatMs = performance.now() - t; }
  const L = api.state.leaf;
  results[key] = { loadMs: +loadMs.toFixed(1), routeMs: +routeMs.toFixed(3), travelMs: +travelMs.toFixed(4), flowTypMs: +flowTypMs.toFixed(2), flowLiveMs: +flowLiveMs.toFixed(2),
    dropMs: +dropMs.toFixed(2), floatMs: +floatMs.toFixed(1), steps, simH: L ? +(L.simT / 3600).toFixed(1) : null, done: !!(L && L.done), nseg: S.n.length, nIn: NIN, fetchesAtLoad: E.fetches.length };
  console.log(key.padEnd(12), JSON.stringify(results[key]));
}
if (MAIN && outPath) fs.writeFileSync(outPath, JSON.stringify(results, null, 1));
