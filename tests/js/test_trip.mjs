// "See the whole trip": a spot dropped on a smaller map, opened on the Rogue River map from the smaller map's link. The leaf must be on
// the same stream there, and the whole time to the Pacific (spot to sea, lakes not counted on either map) must agree.
// In dry months the two maps scale streams without a gauge down by different amounts (the flow balance of each map's own area), so a
// typical August differs more; the Rogue map's card says so when the times are over 5% apart.
//   node test_trip.mjs <root>      root holds src/ and the built pages (for their "rr" table)
import fs from "node:fs"; import path from "node:path"; import { loadEngine } from "./load_engine.mjs";
const root = process.argv[2]; let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; let bad = 0; const out = [];
const page = (n) => fs.readdirSync(root).find((f) => new RegExp(`^Watershed ${n} \\d+ \\d+ \\d+\\.html$`).test(f));
const NAMES = { ashland: "Ashland Creek", wagner: "Wagner Creek", bear: "Bear Creek", applegate: "Applegate River", illinois: "Illinois River", littlebutte: "Little Butte Creek", evans: "Evans Creek" };
const RE = loadEngine(root, "rogue"), R = RE.api, total = (A) => { const L = A.state.leaf, m = A.travel(L.start, L.startF).ms; return m[m.length - 1].t + A.ovSec(L); };
const set = (E, mode, mult) => { E.api.state.mult = mult; if (mode === "live") { const r = {}; for (const g of E.data.gauges) r[g.id] = (g.q[12] || 1) * 1.6; E.setLive(r); } else { E.api.state.mode = mode; E.api.computeFlow(); } };
for (const [k, name] of Object.entries(NAMES)) {
  const E = loadEngine(root, k), A = E.api; if (!A.rogueTrip) { console.log(`FAIL ${k}: this map has no way to put the same spot on the Rogue map`); bad++; out.push({ test: `${k}: same stream and time on the Rogue map`, ok: false, detail: "no link" }); continue; }
  A.D.rr = JSON.parse(/"rr":(\[[-\d,]*\])/.exec(fs.readFileSync(path.join(root, page(name)), "utf8"))[1]);
  let n = 0, none = 0, off = 0; const d = [], names = [], joins = [];
  for (const [mode, mult] of [["live", 1], [8, 1], [12, 0.25]]) { set(E, mode, mult); set(RE, mode, mult);
    for (let g = 0; g < 160; g++) { const u = rnd(), v = rnd(); if (!A.insideBoundary(u, v)) continue; A.dropLeaf(u, v); if (!A.state.leaf) continue; n++;
      const t = A.rogueTrip(); if (!t) { none++; continue; }
      const uv = (p) => R.lonlatToUV(...A.uvToLonLat(p[0], p[1])), at = uv([u, v]); R.state.leaf = null; R.dropLeaf(at[0], at[1], "", { ...t, on: uv(t.on), via: t.via.map(uv), name });
      const L = R.state.leaf; if (!L || !L.trip || L.start !== t.rs) { off++; continue; }
      let j = A.state.leaf.start; while (A.D.rr[j] < 0) j = A.S.dn[j]; if (A.D.names[A.S.n[j]] !== R.D.names[R.S.n[L.start]]) names.push(j); if (j !== A.state.leaf.start) joins.push(1);
      const a = total(A), b = total(R); d.push([b / a - 1, (b - a) / 3600, a / 86400, mode]); } }
  if (process.env.BY_MODE) for (const m of ["live", 8, 12]) { const z = d.filter((x) => x[3] === m).sort((x, y) => Math.abs(y[0]) - Math.abs(x[0])); console.log(`     ${k} ${m}: ${z.length} spots, over 5% apart ${z.filter((x) => Math.abs(x[0]) > .05).length}; worst`, z.slice(0, 3).map((x) => `${(100 * x[0]).toFixed(1)}% (${x[1].toFixed(1)} h on ${x[2].toFixed(1)} d)`).join(", ")); }
  d.sort((x, y) => x[0] - y[0]); const worst = Math.max(...d.filter((x) => x[3] !== 8).map((x) => Math.abs(x[0]))), aug = Math.max(...d.filter((x) => x[3] === 8).map((x) => Math.abs(x[0]))), q = (p) => (100 * d[Math.floor(p * (d.length - 1))][0]).toFixed(1) + "%";
  const ok = !none && !off && !names.length && worst < 0.05 && aug < 0.35; if (!ok) bad++; out.push({ test: `${k}: same stream and time on the Rogue map`, ok, detail: `worst ${(100 * worst).toFixed(1)}%, August ${(100 * aug).toFixed(1)}%` });
  console.log(`${ok ? "ok  " : "FAIL"} ${k}: ${n} spots, no link ${none}, wrong place ${off}, other stream name ${names.length}, joined further down ${joins.length}; times to the Pacific apart by at most ${(100 * worst).toFixed(1)}% with live-type and December flow, ${(100 * aug).toFixed(1)}% in a typical August; all: lowest ${q(0)}, middle ${q(.5)}, highest ${q(1)}, most ${Math.max(...d.map((x) => Math.abs(x[1]))).toFixed(1)} h`);
}
if (process.env.PROP_RESULTS) fs.writeFileSync(process.env.PROP_RESULTS, JSON.stringify({ results: out }));
process.exit(bad ? 1 : 0);
