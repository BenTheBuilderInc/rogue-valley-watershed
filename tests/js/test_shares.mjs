// Round 4, step F: the range on travel times. All 8 maps, typical December and August.
// 1. each range end is the sum, stream by stream, of time x share (0.72 / 1.09 where 2,000 km2 or more drain there, 0.61 / 2.75 elsewhere), worked out here again;
// 2. the estimate is strictly inside its range at every named place and drinking-water intake, from 3 points along every stream;
// 3. the four spots of "Travel times against USGS measurements 12 28 26.md" read as in its table. Optional: node test_shares.mjs <root> <baseline.json> compares flow, speed and time.
import { loadEngine } from "./load_engine.mjs"; import fs from "node:fs";
const root = process.argv[2] || new URL("../..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"), base = process.argv[3] && JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const TABLE = [["ashland", 42.19699, -122.7151, "3.9 (2.7 to 5.8)", "6.4 (4.4 to 9.4)"], ["bear", 42.3226, -122.87602, "3.4 (2.4 to 4.4)", "5.6 (3.9 to 7.1)"], ["evans", 42.538213, -123.149054, "2.8 (2.0 to 3.5)", "5.3 (3.7 to 7.3)"], ["littlebutte", 42.476579, -122.793135, "3.3 (2.3 to 3.9)", "5.4 (3.8 to 6.4)"]];
const tests = []; const ok = (name, cond, d) => { tests.push({ name, ok: !!cond, detail: String(d ?? "") }); console.log(`${cond ? "  ok  " : "  FAIL"} ${name} ${d ?? ""}`); };
for (const k of ["ashland", "wagner", "bear", "rogue", "applegate", "illinois", "littlebutte", "evans"]) {
  const W = loadEngine(root, k).api, S = W.S; let n = 0, out = 0, off = 0, moved = 0, big = 0, least = 9, zero = 0; const lbl = {};
  for (const mon of [12, 8]) {
    W.state.mode = mon; W.state.mult = 1; W.computeFlow();
    for (let i = 0; i < W.NIN; i++) {
      if (S.da[i] >= 2000 && mon === 12) big++;
      for (const f of [0, 0.5, 0.98]) {
        const t = W.travel(i, f), all = [...t.ms, ...t.intakes.map((x) => ({ label: "intake", t: x.time, tl: x.tl, th: x.th }))];
        for (const x of all) { if (x.t === 0) { zero++; continue; } n++; lbl[x.label] = 1; if (!(x.tl < x.t && x.t < x.th)) out++; least = Math.min(least, x.th / x.t); }
        const z = t.ms[t.ms.length - 1], end = new Set(z ? W.D.milestones.filter((m) => m.label === z.label).map((m) => m.seg) : []);
        let j = i, a = 0, b = 0, c = 0, first = true; while (j >= 0) { const s = S.lake[j] >= 0 ? 0 : (first ? 1 - f : 1) * S.len[j] * 1000 / (W.state.V[j] * 0.3048); first = false; a += s; const q = S.da[j] >= 2000 ? [0.72, 1.09] : [0.61, 2.75]; b += s * q[0]; c += s * q[1]; if (end.has(j)) break; j = S.dn[j]; }
        if (z && z.t > 0 && (Math.abs(a / z.t - 1) > 1e-9 || Math.abs(b / z.tl - 1) > 1e-9 || Math.abs(c / z.th - 1) > 1e-9)) off++;
      }
      if (base) { const o = base[k + mon][i], t = W.travel(i, 0.5), now = [W.state.Q[i], W.state.V[i], ...t.ms.map((x) => x.t), ...t.intakes.map((x) => x.time)], nm = t.ms.length, was = [o[0], o[1]]; for (let q = 0; q < nm; q++) was.push(o[3 + 4 * q]); for (let q = 0; q < t.intakes.length; q++) was.push(o[2 + 4 * nm + 3 * q]); if (now.length !== was.length || now.some((x, q) => x !== was[q])) moved++; }
    }
  }
  ok(`${k}: the estimate is strictly inside its range`, n && !out, `${n} times to ${Object.keys(lbl).length} kinds of place, ${out} outside${zero ? `, ${zero} of no length` : ""}; lowest top ${least.toFixed(3)} of the estimate`);
  ok(`${k}: range ends are the shares added up stream by stream`, !off, `${off} differ; ${big} of ${W.NIN} streams use the large-river pair`);
  if (base) ok(`${k}: flow, speed and every time as before`, !moved, `${moved} of ${2 * W.NIN} differ`);
  const row = TABLE.find((x) => x[0] === k);
  if (row) for (const [mon, want] of [[12, row[3]], [8, row[4]]]) {
    W.state.mode = mon; W.computeFlow(); const [w, s, e, nn] = W.D.bbox; W.dropLeaf((row[2] - w) / (e - w), (nn - row[1]) / (nn - s), "test"); const L = W.state.leaf, m = W.travel(L.start, L.startF).ms.at(-1), ov = W.ovSec(L), d = (x) => (x / 86400).toFixed(1);
    ok(`${k} ${mon === 12 ? "December" : "August"}: as in the comparison report`, `${d(m.t + ov)} (${d(m.tl + ov * 0.5)} to ${d(m.th + ov * 2)})` === want, `${d(m.t + ov)} (${d(m.tl + ov * 0.5)} to ${d(m.th + ov * 2)}), report ${want}`);
  }
}
const bad = tests.filter((x) => !x.ok).length; if (process.env.PROP_RESULTS) fs.writeFileSync(process.env.PROP_RESULTS, JSON.stringify({ results: tests.map((x) => ({ test: x.name, ok: x.ok, detail: x.detail })) })); console.log(`${tests.length - bad}/${tests.length} pass`); process.exit(bad ? 1 : 0);
