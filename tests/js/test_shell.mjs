// Property tests for src/shell.js (v2.8 layout shells and views), fast-check.
//   node test_shell.mjs <root> [keys]      root holds src/shell.js (+ engine.js, extras.js, build/data_<key>.json); the built
//                                          shell.js beside the pages is checked too when there is one
// Env: PROP_EXAMPLES (runs per property, default 80), PROP_RESULTS.
// S1 shell table: the 8 test sizes x pointers give the planned shell and layout; any size gives one of the three; a width at
//    or under 40em is always a phone; widening a window never goes back from desktop to tablet or phone (same pointer).
// S2 link: #mode= round-trips beside #at=, #drop= and &fly=1 (other parts kept, in order); Standard writes none; junk never
//    throws and never reads as a view that does not exist.
// S3 first view: link before stored before Standard; Play falls back to Standard when play.js is missing.
// S4 sheet snaps: steps stay in peek/half/full; press cycles all three; a drag snaps to the nearest height, a flick one step.
// S5 CSV: any cells (commas, quotes, line breaks) come back unchanged through a CSV reader.
// S6 page logic only: without a map page shell.js only sets window.__shell (no DOM needed).
// S7 per page (engine + extras + shell.js in a stub page): the Science speed formula with this stream's numbers gives the
//    engine's own speed for every sampled stream; discharge, gauge reading, % of daily median and the travel times equal
//    the engine's; gauge CSV has every gauge; route CSV has every leaf-path point; accuracy lines carry D.valid's numbers;
//    setMode sets data-mode, storage, the hash and fires wsmode; the start fires wsshell and wsmode once.
// S9 (2.8.1) sheet: a new or closed card is at peek, a new leaf takes full to peek (half stays); the address pill shows the drop's
//    label, else keeps its text; a pointer moved over 8 px is a drag (folds), under it a tap (does not fold).
// S8 built shell.js: the monthly-flow accuracy numbers equal the methods page's (n, median error, within a factor of 2).
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import fc from "fast-check";
import { loadEngine } from "./load_engine.mjs";

const root = process.argv[2];
const KEYS = (process.argv[3] || "ashland,wagner,bear,rogue,applegate,illinois,littlebutte,evans").split(",");
const RUNS = +(process.env.PROP_EXAMPLES || 80);
const results = [];
function check(name, fn) {
  try { const detail = fn(); results.push({ test: name, ok: true, detail: detail || "" }); console.log("  ok  ", name, detail || ""); }
  catch (e) { const d = String(e && e.message || e).split("\n").slice(0, 6).join(" | ").slice(0, 600); results.push({ test: name, ok: false, detail: d }); console.log("  FAIL", name, "->", d.slice(0, 300)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const SRC = path.join(root, "src", "shell.js");
const logicOnly = (file) => { const ctx = { window: {} }; ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: path.basename(file) }); return ctx.window.__shell; };

if (!fs.existsSync(SRC)) {
  results.push({ test: "shell.js present", ok: true, detail: "no src/shell.js in this copy (before v2.8): nothing to test" });
} else {
  const L = logicOnly(SRC);
  check("S6 without a map page: logic only", () => { assert(L && typeof L.pick === "function" && typeof L.setMode === "undefined", "expected only the pure logic"); return "window.__shell has pick, readMode, writeMode, ... and no page actions"; });
  check("S1 shell table", () => {
    const narrow = (w) => w <= 640;
    const want = [[390, 844, false, "phone", "sheet"], [390, 844, true, "phone", "sheet"], [768, 1024, false, "tablet", "sheet"], [768, 1024, true, "tablet", "sheet"],
      [1024, 768, true, "tablet", "side"], [1024, 768, false, "desktop", "fixed"], [1440, 900, false, "desktop", "fixed"], [1440, 900, true, "desktop", "fixed"],
      [844, 390, true, "phone", "sheet"], [1366, 1024, true, "tablet", "side"], [1024, 1366, true, "tablet", "sheet"]];
    for (const [w, h, c, s, l] of want) { const got = L.pick(w, h, c, narrow(w)); assert(got === s && L.layFor(got, w, h) === l, `${w}x${h} ${c ? "coarse" : "fine"}: ${got}/${L.layFor(got, w, h)}, want ${s}/${l}`); }
    const rank = { phone: 0, tablet: 1, desktop: 2 };
    fc.assert(fc.property(fc.integer({ min: 200, max: 4000 }), fc.integer({ min: 200, max: 3000 }), fc.integer({ min: 0, max: 2000 }), fc.boolean(), (w, h, dw, c) => {
      const s = L.pick(w, h, c, narrow(w)); if (!(s in rank)) return false; if (narrow(w) && s !== "phone") return false;
      if (!["sheet", "side", "fixed"].includes(L.layFor(s, w, h))) return false;
      return rank[L.pick(w + dw, h, c, narrow(w + dw))] >= rank[s];
    }), { numRuns: RUNS * 5 });
    return `${want.length} fixed cases, ${RUNS * 5} random sizes`;
  });
  check("S2 #mode= in the link", () => {
    const part = fc.oneof(fc.constant("at=42.32650,-122.87560"), fc.constant("drop=42.1,-123.2"), fc.constant("fly=1"), fc.constant("x=y"), fc.constant("modex=1"), fc.constant("mymode=play"));
    fc.assert(fc.property(fc.array(part, { maxLength: 4 }), fc.constantFrom(...L.MODES), fc.constantFrom(...L.MODES), (parts, m0, m) => {
      const h0 = parts.length ? "#" + parts.join("&") : "";
      const h1 = L.writeMode(L.writeMode(h0, m0), m);
      if (L.readMode(h1) !== (m === "standard" ? null : m)) return false;
      const kept = h1.replace(/^#/, "").split("&").filter((p) => p && !/^mode=/.test(p));
      if (kept.join("&") !== parts.join("&")) return false;            // other parts kept, in order
      return L.writeMode(h1, m) === h1;                                  // idempotent
    }), { numRuns: RUNS * 5 });
    assert(L.readMode("#at=1,2&mode=science") === "science" && L.readMode("#mode=play&fly=1") === "play" && L.readMode("#mymode=play") === null && L.readMode("#mode=sciencex") === null, "boundaries");
    fc.assert(fc.property(fc.string({ maxLength: 60 }), (s) => { const r = L.readMode(s); return r === null || L.MODES.includes(r); }), { numRuns: RUNS * 5 });
    return `${RUNS * 5} hashes x views`;
  });
  check("S3 first view: link, then stored, then Standard", () => {
    assert(L.firstMode("#mode=science", "play", true) === "science", "link first");
    assert(L.firstMode("", "science", true) === "science" && L.firstMode("#at=1,2", "play", true) === "play", "then stored");
    assert(L.firstMode("", null, true) === "standard" && L.firstMode("", "junk", true) === "standard", "else Standard");
    assert(L.firstMode("#mode=play", null, false) === "standard" && L.firstMode("", "play", false) === "standard", "Play needs play.js");
  });
  check("S4 sheet snaps", () => {
    fc.assert(fc.property(fc.constantFrom(...L.SNAPS), fc.integer({ min: -3, max: 3 }), (s, d) => L.SNAPS.includes(L.snapStep(s, d))), { numRuns: RUNS });
    for (const s of L.SNAPS) assert(L.snapCycle(L.snapCycle(L.snapCycle(s))) === s && L.snapCycle(s) !== s, "cycle of three");
    const H = { peek: 104, half: 304, full: 726 };
    fc.assert(fc.property(fc.integer({ min: 40, max: 800 }), fc.constantFrom(...L.SNAPS), (px, from) => {
      const s = L.snapAfterDrag(px, H, 0, from); return L.SNAPS.every((o) => Math.abs(H[s] - px) <= Math.abs(H[o] - px));
    }), { numRuns: RUNS });
    assert(L.snapAfterDrag(300, H, -1, "half") === "full" && L.snapAfterDrag(300, H, 1, "half") === "peek" && L.snapAfterDrag(300, H, 1, "peek") === "peek", "flicks");
  });
  check("S9 2.8.1 phone card at peek and address fold rules", () => {
    for (const s of L.SNAPS) { assert(L.snapOn("show", s) === "peek" && L.snapOn("hide", s) === "peek", `a new or closed card is at peek (from ${s})`); }
    assert(L.snapOn("drop", "full") === "peek" && L.snapOn("drop", "half") === "half" && L.snapOn("drop", "peek") === "peek" && L.snapOn("drop", "junk") === "peek", "a new leaf: full -> peek, half stays");
    fc.assert(fc.property(fc.constantFrom("show", "hide", "drop"), fc.constantFrom(...L.SNAPS), (ev, s) => L.SNAPS.includes(L.snapOn(ev, s)) && L.snapOn(ev, s) !== "full"), { numRuns: RUNS });
    assert(L.pillLabel("20 E MAIN ST", "x") === "20 E MAIN ST" && L.pillLabel("", "Medford") === "Medford" && L.pillLabel(undefined, "") === "Search an address", "pill text: the label, else what it had");
    fc.assert(fc.property(fc.integer({ min: -40, max: 40 }), fc.integer({ min: -40, max: 40 }), (dx, dy) => L.isDrag(dx, dy) === (Math.hypot(dx, dy) > 8)), { numRuns: RUNS });
    assert(!L.isDrag(5, 6) && L.isDrag(6, 7), "a tap (under 8 px) does not fold, a drag does");
    return "show/hide -> peek, drop full -> peek, never opens full; pill label; 8 px tap/drag line";
  });
  check("S5 CSV cells round-trip", () => {
    const parse = (t) => { const rows = []; let row = [], cell = "", q = false; for (let i = 0; i < t.length; i++) { const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\r" && t[i + 1] === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; } else cell += c; }
      return rows; };
    fc.assert(fc.property(fc.array(fc.array(fc.string({ maxLength: 12 }), { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 5 }), (rows) => JSON.stringify(parse(L.toCSV(rows))) === JSON.stringify(rows)), { numRuns: RUNS * 3 });
  });

  for (const key of KEYS) {
    console.log(`== ${key}`);
    let E; try { E = loadEngine(root, key, { extras: true }); } catch (e) { results.push({ test: `${key}: load`, ok: false, detail: String(e.message).slice(0, 300) }); continue; }
    const { api, ctx, data: D } = E;
    // a stub page: documentElement with dataset, events and replaceState recorded
    const events = []; ctx.document.documentElement.dataset = {}; ctx.dispatchEvent = (ev) => { events.push([ev.type, ev.detail]); return true; };
    const hist = []; ctx.history = { replaceState: (s, t, u) => { hist.push(u); const i = String(u).indexOf("#"); ctx.location.hash = i >= 0 ? String(u).slice(i) : ""; }, state: null };
    ctx.location.hash = "#at=42.3,-122.8"; ctx.document.readyState = "complete";
    let S; try { vm.runInContext(fs.readFileSync(SRC, "utf8"), ctx, { filename: "shell.js" }); S = ctx.__shell; } catch (e) { results.push({ test: `${key}: shell.js in the page`, ok: false, detail: String(e.message).slice(0, 300) }); continue; }
    const segs = []; { let x = 12345; for (let k = 0; k < Math.min(RUNS, 60); k++) { x = (x * 1103515245 + 12345) % 2147483648; segs.push(x % api.NIN); } }
    check(`${key}: S7 Science numbers equal the engine's`, () => {
      let n = 0, maxRel = 0;
      for (const [mo, mult] of [[2, 1], [8, 1], [2, 0.25], [8, 4]]) {
        E.setMode(mo, mult);
        for (const seg of segs) {
          const s = S.streamSci(api, seg, 0.3); const v = api.state.V[seg];
          const rel = Math.abs(s.vCalc - v) / v; maxRel = Math.max(maxRel, rel); assert(rel < 1e-5, `seg ${seg} month ${mo} x${mult}: formula ${s.vCalc} vs engine ${v}`);
          const row = (k) => s.rows.find((r) => r.k === k);
          assert(Math.abs(row("discharge").value - api.state.Q[seg]) <= Math.abs(api.state.Q[seg]) * 1e-3 + 1e-9, `discharge ${row("discharge").value} vs ${api.state.Q[seg]}`);
          const tr = api.travel(seg, 0.3); const tRows = s.rows.filter((r) => r.k === "time");
          assert(tRows.length === Math.min(tr.ms.length, 2), `time rows ${tRows.length} vs ${tr.ms.length} milestones`);
          if (tr.ms.length) assert(Math.abs(tRows[0].value - tr.ms[0].t / 3600) <= tr.ms[0].t / 3600 * 1e-3 + 1e-9, "time to first milestone");
          for (const r of s.rows) assert(!/undefined|NaN|\[object/.test(`${r.value} ${r.alt} ${r.formula}`), `${r.k}: ${r.value} ${r.formula}`);
          n++;
        }
      }
      // live readings: gauge row and % of daily median
      const G = D.gauges[api.S.g[segs[0]]]; E.setLive({ [G.id]: 123.4 });
      const s = S.streamSci(api, segs[0], 0); const p50 = G.p50[api.doy()];
      assert(s.rows.find((r) => r.k === "live").value === 123.4, "gauge reading");
      if (p50 > 0) assert(s.rows.find((r) => r.k === "pctmed").value === Math.round(100 * 123.4 / p50), "% of median");
      E.setMode(2, 1);
      return `${n} streams x (Feb, Aug, x0.25, x4); speed formula max relative difference ${maxRel.toExponential(1)}`;
    });
    check(`${key}: S7 CSV gauges, route and stream`, () => {
      const g = S.gaugeRows(api); assert(g.length === D.gauges.length + 2, `gauge rows ${g.length} vs ${D.gauges.length} + 2`);
      assert(g.slice(2).every((r, k) => r[0] === D.gauges[k].id && r.length === g[1].length), "one row per gauge, full width");
      assert(S.routeRows(api) === null, "no route before a leaf");
      let dropped = 0; for (let k = 0; k < 40 && !api.state.leaf; k++) { const u = 0.2 + 0.6 * ((k * 37) % 40) / 40, v = 0.2 + 0.6 * ((k * 53) % 40) / 40; if (api.insideBoundary(u, v)) { api.dropLeaf(u, v); dropped++; } }
      assert(api.state.leaf, "no leaf dropped");
      const r = S.routeRows(api); const pts = api.leafPoints(); assert(r && r.length === pts.length + 2, `route rows ${r && r.length} vs ${pts.length} + 2`);
      const sr = S.streamRows(api, segs[0], 0); assert(sr.length >= 10 && sr[1][0] === "quantity", "stream rows");
      const txt = S.toCSV(g) + S.toCSV(r) + S.toCSV(sr); assert(!/undefined|NaN|\[object/.test(txt), "no undefined/NaN in CSV");
      return `${g.length - 2} gauges, ${pts.length} route points, ${sr.length - 2} stream rows`;
    });
    check(`${key}: S7 accuracy lines from D.valid`, () => {
      const a = S.accLines(D, null), C = D.valid && D.valid.calSpeed;
      if (C) assert(a.some((x) => x.what === "Water speed" && x.text.includes(`${C.within_2}%`) && x.text.includes(`${C.median}`)), "water speed line");
      const FT = D.valid && D.valid.flow; if (FT && FT.all) assert(a.some((x) => x.text.includes(`${Math.round(FT.all.between.E.medErr * 100)}%`)), "flow line");
      const b = S.accLines(D, { n: 896, medErr: 52, within2: 64.7, ver: "2.6.3", what: "x" }); assert(b[0].text.includes("896") && b[0].text.includes("64.7%"), "monthly line first");
      return a.map((x) => x.what).join("; ");
    });
    check(`${key}: S7 views: data-mode, storage, link, events`, () => {
      const H = ctx.document.documentElement.dataset;
      assert(H.mode === "standard" && ["phone", "tablet", "desktop"].includes(H.shell) && H.lay, `start: ${JSON.stringify(H)}`);
      S._start(); S._start();      // DOMContentLoaded (twice: still once)
      const startEv = events.filter((e) => e[0] === "wsshell" || e[0] === "wsmode");
      assert(startEv.length === 2 && startEv[0][0] === "wsshell" && startEv[1][0] === "wsmode" && startEv[1][1].mode === "standard", `start events ${JSON.stringify(startEv)}`);
      ctx.location.hash = "#at=42.3,-122.8"; events.length = 0; S.setMode("science");
      assert(H.mode === "science" && ctx.localStorage.getItem("wsMode") === "science" && ctx.location.hash === "#at=42.3,-122.8&mode=science", `science: ${H.mode} ${ctx.location.hash}`);
      assert(events.length === 1 && events[0][0] === "wsmode" && events[0][1].mode === "science", JSON.stringify(events));
      assert(api.state.srcOpen === true, "Science opens Sources and dates");
      ctx.location.hash = "#at=42.1,-122.5"; api.HOOKS.drop.forEach((f) => { try { f(0.5, 0.5, -122.5, 42.1, ""); } catch (e) { /* other hooks */ } });
      assert(/mode=science/.test(ctx.location.hash), `mode kept after a drop: ${ctx.location.hash}`);
      S.setMode("play"); assert(H.mode === "standard", "Play without play.js falls back to Standard");
      assert(ctx.location.hash.indexOf("mode=") < 0, `Standard writes no mode: ${ctx.location.hash}`);
      return `start: wsshell ${startEv[0][1].shell}, wsmode standard; ${hist.length} replaceState calls`;
    });
  }
  // S8: the built side file carries the methods page's numbers
  const built = path.join(root, "shell.js"), meth = path.join(root, "src", "methods.html");
  if (fs.existsSync(built) && fs.existsSync(meth)) check("S8 built shell.js: accuracy numbers from the methods page", () => {
    const A = logicOnly(built).ACC; assert(A && A.n > 0, "ACC missing in the built shell.js");
    const t = fs.readFileSync(meth, "utf8").replace(/<[^>]+>/g, "");
    assert(t.includes(`${A.n} measured monthly means`) && t.includes(`(${A.medErr}%)`) && t.includes(`(${A.within2}%)`) && t.includes(`${A.ver}, `), JSON.stringify(A));
    return JSON.stringify(A);
  });
}
console.log(`shell: ${results.filter((r) => r.ok).length}/${results.length} pass`);
if (process.env.PROP_RESULTS) fs.writeFileSync(process.env.PROP_RESULTS, JSON.stringify({ root, results }, null, 1));
