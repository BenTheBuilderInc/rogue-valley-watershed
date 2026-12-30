// The estimate's words against its unrounded seconds, on every map: whenever the unrounded estimate is inside its range, the words
// are strictly inside too, and the range in words never cuts off the unrounded one.   node test_range.mjs <root>
import fs from "node:fs"; import { loadEngine } from "./load_engine.mjs";
const root = process.argv[2];
let s = 11; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; let bad = 0; const out = [];
const U = { minute: 60, hour: 3600, day: 86400 };
const parse = (html) => { const m = /in about <b>([\d.]+) (minute|hour|day)s?<\/b>.*?range: ([\d.]+)(?: (minute|hour|day)s?)? to ([\d.]+) (minute|hour|day)/.exec(html); return m && [m[1] * U[m[2]], m[3] * U[m[4] || m[6]], m[5] * U[m[6]]]; };
for (const k of ["ashland","wagner","bear","rogue","applegate","illinois","littlebutte","evans"]) {
  const E = loadEngine(root, k), A = E.api; let n = 0, raw = 0, on = 0, un = 0, cut = 0; const ex = [];
  for (const mult of [1, .25, 4]) for (const mon of [2, 8, 12]) { A.state.mode = mon; A.state.mult = mult; A.computeFlow();
    for (let g = 0; g < 250; g++) { const u = rnd(), v = rnd(); if (!A.insideBoundary(u, v)) continue; A.dropLeaf(u, v); if (!A.state.leaf) continue;
      const h = (/^.*?class="leadr">.*?<\/p>/s.exec(E.els.card.innerHTML) || [""])[0]; n++;
      const d = /data-t="(\d+)" data-lo="(\d+)" data-hi="(\d+)"/.exec(h), p = parse(h); const strict = +d[2] < +d[1] && +d[1] < +d[3]; if (strict) raw++;
      if (!p) { un++; continue; } if (strict && !(p[1] < p[0] && p[0] < p[2])) { on++; if (ex.length < 2) ex.push(h.replace(/<[^>]+>/g, " ").trim() + ` [${(d[1]/86400).toFixed(2)} in ${(d[2]/86400).toFixed(2)}..${(d[3]/86400).toFixed(2)} d]`); }
      if (p[1] > +d[2] + 1 || p[2] < +d[3] - 1) cut++; } }
  bad += on + un + cut; out.push({ test: `${k}: the estimate in words is inside its range`, ok: !(on + un + cut) && raw > 0, detail: `${n} drops, on an end ${on}, narrower ${cut}` }); console.log(`${k}: ${n} drops, unrounded estimate inside ${raw}, shown on or outside an end ${on}, not parsed ${un}, range narrower than the unrounded one ${cut}`, ex.join(" | "));
}
if (process.env.PROP_RESULTS) fs.writeFileSync(process.env.PROP_RESULTS, JSON.stringify({ results: out }));
process.exit(bad ? 1 : 0);
