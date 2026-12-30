// The opened card's times in words, and the line that names the way, at the middle of every stream on all 8 maps (typical August and
// December): the words are inside their range whenever the unrounded estimate is, never cut the range off, and show an end that is at
// or below the estimate as the estimate; the way holds each named stream of the path once, in order, and ends at the sea.   node test_card_words.mjs <root>
import fs from "node:fs"; import { loadEngine } from "./load_engine.mjs";
const root = process.argv[2], U = { minute: 60, hour: 3600, day: 86400 }, out = []; let bad = 0;
const parse = (s) => { const m = /^([\d.]+) (minute|hour|day)s? \(([\d.]+)(?: (minute|hour|day)s?)? to ([\d.]+) (minute|hour|day)s?\)$/.exec(s); return m && [m[1] * U[m[2]], m[3] * U[m[4] || m[6]], m[5] * U[m[6]]]; };
for (const k of ["ashland", "wagner", "bear", "rogue", "applegate", "illinois", "littlebutte", "evans"]) {
  const E = loadEngine(root, k), A = E.api, D = A.D, S = A.S; let n = 0, un = 0, on = 0, cut = 0, hid = 0, top = 0, way = 0, long = 0; const ex = [];
  if (!A.cardWords || !A.routeNames) { bad++; out.push({ test: `${k}: card times and way in words`, ok: false, detail: "no words on this build" }); console.log(`FAIL ${k}: no card words on this build`); continue; }
  for (const mon of [8, 12]) { A.state.mode = mon; A.state.mult = 1; A.computeFlow();
    for (let i = 0; i < A.NIN; i++) {
      const tr = A.travel(i, 0.5);
      for (const x of tr.ms) { const lo = Math.min(x.tl, x.t), hi = Math.max(x.th, x.t), w = A.cardWords(x.t, lo, hi), p = parse(w); n++;
        if (!p) { un++; ex.push(w); continue; }
        if (lo < x.t && x.t < hi) { if (!(p[1] < p[0] && p[0] < p[2])) { on++; ex.push(w); } if (p[1] > lo + 1 || p[2] < hi - 1) { cut++; ex.push(w); } }
        else { top++; if (hi === x.t && p[2] !== p[0]) { hid++; ex.push(w); } } }
      if (mon === 8) { const names = [], path = []; let j = i, g = 0; while (j >= 0 && g++ < 5000) { path.push(j); const q = D.names[S.n[j]]; if (q && !names.includes(q)) names.push(q); j = S.dn[j]; }
        const r = A.routeNames({ path }), more = r.findIndex((x) => /^\d+ more streams?$/.test(x)); long = Math.max(long, r.join(", ").length);
        const full = more < 0 ? r.slice(0, -1) : [...r.slice(0, more), ...names.slice(more, more + parseInt(r[more], 10)), ...r.slice(more + 1, -1)];
        if (r[r.length - 1] !== "Pacific" || full.join("|") !== names.join("|") || new Set(r).size !== r.length) { way++; ex.push(r.join(", ")); } }
    } }
  const f = un + on + cut + hid + way; bad += f; out.push({ test: `${k}: card times and way in words`, ok: !f && n > 0, detail: `${n} times` });
  console.log(`${f ? "FAIL" : "ok  "} ${k}: ${n} times, not parsed ${un}, on or outside an end ${on}, range cut off ${cut}, top at the estimate ${top} (hidden ${hid}); way wrong ${way}, longest ${long} characters${ex.length ? ` e.g. ${ex.slice(0, 3).join(" / ")}` : ""}`);
}
if (process.env.PROP_RESULTS) fs.writeFileSync(process.env.PROP_RESULTS, JSON.stringify({ results: out }));
process.exit(bad ? 1 : 0);
