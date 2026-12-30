// Property tests for src/play.js (v2.7 flythrough, shareable link) and the engine hooks it uses, fast-check.
//   node test_play.mjs <root> [keys]      root holds src/engine.js, src/extras.js, src/play.js and build/data_<key>.json
// Env: PROP_EXAMPLES (runs per property, default 80; route properties use at most 12 drops per page), PROP_RESULTS.
// F1 hooks: engine exposes HOOKS.frame, camera, controls, scene, renderer, leafSprite, leafPoints; frames run with play.js.
// F2 link: #drop=lat,lon(&fly=1) round-trips, junk never throws and never parses out of range.
// F3 route sampling: even samples from the drop point, finite, time and distance never decrease, end time = leaf path,
//    landmarks sorted inside the route, starting with the drop and ending at the outlet or the page edge.
// F4 camera never below the terrain: anywhere on the rail, and frame by frame during a flight.
// F5 link restore: a #drop link inside the watershed drops the leaf and starts the flight; Exit restores the map view.
// F6 captions: every landmark has an English and a Spanish caption with no "undefined" or "NaN".
// v2.7 interactivity (12 4 26):
// v2.7 buildings (12 4 26): B1 every tile decodes to the index counts, vertices near their tile; B2 meshH equals the drawn
//    terrain (vertical rays), every sampled building's base is on the ground (never above it, at most 0.5 m below), roof =
//    highest ground + height x HX, triangle bookkeeping; B3 tiles load near the camera within the triangle budget (900k,
//    250k, 30k), far tiles unload, none when zoomed out or switched off, missing tiles skipped quietly; B4 a tap on a roof
//    picks that building (HOOKS.tap), card info, roof drop starts the leaf on the building and the route and flythrough from it.
//    B5 (12 7 26) the budget is a hard cap: phone 250k / desktop 900k (the page's own phone test), never exceeded after any
//    tile build at the 3 densest tiles and every zoom that loads tiles; the tile under the target always shows buildings.
// P1 leaf race: racers' time and distance never go back; standings put arrivals first (by arrival time), then by distance
//    left; a race runs to the end and finishes in arrival order. P2 what-if: neutral and reset leave every flow unchanged;
//    drought x0.4 gives exactly 0.4 x every flow; storm and snowmelt never lower a flow or a speed or slow the leaf; a set
//    dam release is the lake's outflow and adds (r - base) to the streams below. P3 flood and drought days: five checked
//    dates, every page lists the Grants Pass gauge. P4 spill plume: track times rise downstream and equal extras.js
//    spillCalc's peak times at every intake; strength within 0..peak and equal to the peak at the peak time; the front
//    never moves upstream; the animation runs to the end. P5 gauge charts: percentile and class monotone, record classes,
//    approved-only daily stats; a gauge drawn on the map is found where it is drawn. P6 your-spot card: shown after an
//    address, not after a tap; distance and time to the sea match travel(); nearest gauge; FEMA link. P7 tilt: zero at the
//    starting pose, bounded; the camera keeps its distance from the target. P8 tours: 3 to 5 per page, English and Spanish
//    text without undefined/NaN, three distinct options with the right one marked right, the flow mode restored at the end.
// v2.8 Play view and games (12 7 26): G0 mode contract, G1 daily seeds + D1, D2 live flow guess, D3 fastest, D4 salmon run,
//    D5 dam operator, D6 badges, D7 spill detective: see tests/js/test_games.mjs.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import fc from "fast-check";
import { loadEngine, dataRoot } from "./load_engine.mjs";
import { samplePoints } from "./time_engine.mjs";
import { gameChecks } from "./test_games.mjs";

const root = process.argv[2];
const KEYS = (process.argv[3] || "ashland,wagner,bear,rogue,applegate,illinois,littlebutte,evans").split(",");
const RUNS = +(process.env.PROP_EXAMPLES || 80);
const RROUTE = Math.min(RUNS, 12);
const results = [];
function check(name, fn) {
  try { const detail = fn(); results.push({ test: name, ok: true, detail: detail || "" }); console.log("  ok  ", name, detail || ""); }
  catch (e) { const d = String(e && e.message || e).split("\n").slice(0, 6).join(" | ").slice(0, 600); results.push({ test: name, ok: false, detail: d }); console.log("  FAIL", name, "->", d.slice(0, 300)); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const PLAY = path.join(root, "src", "play.js");

function load(key) {
  const E = loadEngine(root, key, { extras: true });
  vm.runInContext(fs.readFileSync(PLAY, "utf8"), E.ctx, { filename: "play.js" });
  return E;
}
const words = (s) => !/undefined|NaN|null|\[object/.test(s);

if (!fs.existsSync(PLAY)) {
  results.push({ test: "play.js present", ok: true, detail: "no src/play.js in this copy (before v2.7): nothing to test" });
} else {
  let linkDone = false;
  for (const key of KEYS) {
    console.log(`== ${key}`);
    let E; try { E = load(key); } catch (e) { results.push({ test: `${key}: load with play.js`, ok: false, detail: String(e.message).slice(0, 300) }); console.log("  FAIL load", e.message); continue; }
    const { api } = E, P = E.ctx.__play, D = E.data;
    const pts = samplePoints(api, RROUTE, 777);

    check(`${key}: F1 engine hooks and frames with play.js`, () => {
      for (const k of ["camera", "controls", "scene", "renderer", "leafSprite", "leafPoints"]) assert(api[k], `__shed.${k} missing`);
      assert(Array.isArray(api.HOOKS.frame), "HOOKS.frame missing"); assert(P, "window.__play missing");
      assert(api.HOOKS.frame.length >= 1, "play.js did not add a frame hook");
      const r0 = api.renderer.renders; for (let k = 0; k < 3; k++) E.frame(); assert(api.renderer.renders > r0, "frames did not render");
      return `${api.HOOKS.frame.length} frame hook(s)`;
    });

    if (!linkDone) {
      linkDone = true;
      check(`F2 link round trip and junk`, () => {
        fc.assert(fc.property(fc.double({ min: -90, max: 90, noNaN: true }), fc.double({ min: -180, max: 180, noNaN: true }), fc.boolean(), (lat, lon, fly) => {
          const p = P.parseLink("#" + P.makeLink("https://x.test/page.html#at=1,2", lat, lon, fly).split("#")[1]);
          assert(p && Math.abs(p.lat - lat) <= 5e-6 && Math.abs(p.lon - lon) <= 5e-6 && p.fly === fly, `round trip ${lat},${lon},${fly} -> ${JSON.stringify(p)}`);
        }), { numRuns: RUNS });
        fc.assert(fc.property(fc.string({ maxLength: 60 }), (s) => {
          const p = P.parseLink(s); assert(p === null || (Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180), `junk "${s}" -> ${JSON.stringify(p)}`);
          const q = P.parseLink("#drop=" + s); assert(q === null || (Math.abs(q.lat) <= 90 && Math.abs(q.lon) <= 180), `junk drop "${s}"`);
        }), { numRuns: RUNS * 3 });
        const cases = [["#drop=42.19,-122.71&fly=1", [42.19, -122.71, true]], ["#drop=42.19,-122.71", [42.19, -122.71, false]], ["#x=1&drop=42,-122&fly=1", [42, -122, true]],
          ["#drop=42.19,-122.71&flyx=1", [42.19, -122.71, false]], ["#at=42.19,-122.71", null], ["#drop=91,0", null], ["#drop=42,-181", null], ["#drop=42,-122.7abc", null], ["", null]];
        for (const [h, want] of cases) { const p = P.parseLink(h); assert(want === null ? p === null : p && p.lat === want[0] && p.lon === want[1] && p.fly === want[2], `${h} -> ${JSON.stringify(p)}`); }
        return `${RUNS} round trips, ${RUNS * 3} junk strings, ${cases.length} fixed cases`;
      });
    }

    const routes = [];
    check(`${key}: F3 route sampling`, () => {
      let n = 0, outs = 0;
      for (const [u, v] of pts) {
        api.dropLeaf(u, v, "test"); const L = api.state.leaf; if (!L) continue;
        const R = P.buildRoute(); assert(R, `no route from ${u.toFixed(4)},${v.toFixed(4)}`); n++;
        assert(R.N >= 201 && R.X.length === R.N, `N ${R.N}`);
        const step = R.Lg / (R.N - 1);
        assert(Math.abs(R.X[0] - (u - 0.5) * D.wkm) < 1e-6 && Math.abs(R.Z[0] - (v - 0.5) * D.hkm) < 1e-6, "route does not start at the drop point");
        for (let k = 0; k < R.N; k++) {
          assert(isFinite(R.X[k]) && isFinite(R.Y[k]) && isFinite(R.Z[k]) && isFinite(R.T[k]) && isFinite(R.DK[k]), `sample ${k} not finite`);
          if (k) {
            assert(R.T[k] >= R.T[k - 1], `time goes back at ${k}`); assert(R.DK[k] >= R.DK[k - 1] - 1e-9, `distance goes back at ${k}`);
            assert(Math.hypot(R.X[k] - R.X[k - 1], R.Z[k] - R.Z[k - 1]) <= step * 1.0001 + 1e-9, `uneven sample ${k}`);
          }
        }
        const lp = api.leafPoints(); const tEnd = lp[lp.length - 1].t;
        assert(Math.abs(R.T[R.N - 1] - tEnd) <= 1e-6 * Math.max(1, tEnd), `end time ${R.T[R.N - 1]} vs leaf path ${tEnd}`);
        const M = R.marks; assert(M.length >= 2 && M[0].kind === "start", "first landmark is not the drop");
        for (let k = 1; k < M.length; k++) assert(M[k].g >= M[k - 1].g && M[k].g >= 0 && M[k].g <= R.Lg + 1e-9, "landmarks out of order");
        const last = M[M.length - 1]; const out = L.path.some((i) => i >= api.NIN);
        assert(last.kind === (out ? "endOut" : "endIn") && Math.abs(last.g - R.Lg) < 1e-9, `last landmark ${last.kind} (leaves the map: ${out})`);
        if (out) { outs++; assert(R.end && R.end.km > 0 && R.end.t >= 0, `remaining to the sea ${JSON.stringify(R.end)}`); }
        routes.push({ u, v, R });
      }
      assert(n > 0, "no drops");
      return `${n} drops, ${outs} leave the map, landmarks ${routes.map((r) => r.R.marks.length).join("/")}`;
    });

    check(`${key}: F4 camera never below the terrain`, () => {
      let n = 0, minClear = Infinity;
      for (const { R } of routes) {
        const gs = []; for (let k = 0; k <= 400; k++) gs.push(R.Lg * k / 400);
        fc.sample(fc.double({ min: 0, max: R.Lg, noNaN: true }), { numRuns: RUNS, seed: 42 }).forEach((g) => gs.push(g));
        for (const g of gs) {
          const c = P.camAt(R, g); n++;
          assert(isFinite(c.pos.x + c.pos.y + c.pos.z + c.look.x + c.look.y + c.look.z) && Math.abs(c.bank) <= 0.3 + 1e-12, `bad pose at ${g}`);
          const top = P.groundTop(c.pos.x, c.pos.z); minClear = Math.min(minClear, c.pos.y - top);
          assert(c.pos.y > top, `camera ${c.pos.y.toFixed(4)} below terrain ${top.toFixed(4)} at g=${g.toFixed(3)} of ${R.Lg.toFixed(2)}`);
        }
      }
      // and in a flight, frame by frame (8x, 1/20 s frames, to the end)
      const r = routes[0]; let frames = 0;
      if (r) {
        api.dropLeaf(r.u, r.v, "test"); assert(P.start(), "flight did not start"); P.flight.speed = 8;
        while (P.flight && P.flight.playing && frames < 20000) {
          for (const f of api.HOOKS.frame) f(0.05); frames++;
          const C = api.camera.position; assert(C.y > P.groundTop(C.x, C.z), `frame ${frames}: camera below terrain`);
        }
        assert(P.flight && P.flight.g >= P.flight.R.Lg - 1e-9, `flight did not reach the end (${frames} frames)`);
        P.stop();
      }
      return `${n} rail poses, min clearance ${minClear.toFixed(3)} km (vertical, exaggerated x${D.vex}); ${frames} flight frames`;
    });

    check(`${key}: F5 link restore and exit`, () => {
      const [u, v] = pts[0]; const [lon, lat] = api.uvToLonLat(u, v);
      const p0 = api.camera.position.clone();
      assert(P.restore(`#drop=${lat.toFixed(6)},${lon.toFixed(6)}&fly=1`) === true, "restore refused a spot inside the watershed");
      const L = api.state.leaf; assert(L && Math.abs(L.u0 - u) < 1e-5 && Math.abs(L.v0 - v) < 1e-5, "leaf not dropped at the link's spot");
      assert(P.flight && P.flight.playing && api.controls.enabled === false, "flythrough did not start");
      for (const f of api.HOOKS.frame) f(0.1);
      const saved = P.flight.save.pos.clone(); P.stop();
      assert(!P.flight && api.controls.enabled === true, "exit did not end the flight");
      assert(api.camera.position.distanceTo(saved) < 1e-6, "exit did not restore the map view");
      assert(P.restore(`#drop=${lat.toFixed(6)},${lon.toFixed(6)}`) === true && !P.flight, "a link without fly=1 started a flight");
      assert(P.restore("#drop=0.5,0.5&fly=1") === false && !P.flight, "a spot outside the page was accepted");
      return `drop ${lat.toFixed(5)},${lon.toFixed(5)}; camera moved ${p0.distanceTo(saved).toFixed(2)} km by flyTo`;
    });

    check(`${key}: F6 captions in English and Spanish`, () => {
      let n = 0;
      for (const { R } of routes) for (const lg of ["en", "es"]) {
        P.lang = lg;
        for (const m of R.marks) { const t = P.title(m), s = P.sub(R, m.g, m); n++; assert(t && words(t) && words(s), `${lg} ${m.kind}: "${t}" / "${s}"`); }
      }
      P.lang = "es"; assert(/hoja/.test(P.title({ kind: "start", name: "" })), "Spanish start caption");
      P.lang = "en";
      return `${n} captions; kinds ${[...new Set(routes.flatMap((r) => r.R.marks.map((m) => m.kind)))].join(", ")}`;
    });

    // ---------- v2.7 interactivity (12 4 26) ----------
    check(`${key}: P1 leaf race`, () => {
      P.clearRace(); P.RC.picking = true;
      for (const [u, v] of pts.slice(0, 4)) api.dropLeaf(u, v, "race");
      const rs = P.RC.racers; assert(rs.length === Math.min(4, pts.length) && !P.RC.picking, `${rs.length} racers, picking ${P.RC.picking}`);
      for (const r of rs) {
        for (let j = 1; j < r.P.length; j++) assert(r.P[j].t >= r.P[j - 1].t && r.P[j].d >= r.P[j - 1].d, `racer ${r.k} time or distance goes back at ${j}`);
        const a = P.racePos(r, 0), b = P.racePos(r, r.tEnd * 2);
        assert(a.x === r.P[0].x && a.z === r.P[0].z && b.d === r.dEnd, `racer ${r.k} start/end`);
        fc.assert(fc.property(fc.double({ min: 0, max: r.tEnd * 1.1, noNaN: true }), fc.double({ min: 0, max: r.tEnd * 1.1, noNaN: true }), (t1, t2) => {
          const [lo, hi] = t1 <= t2 ? [t1, t2] : [t2, t1]; const p = P.racePos(r, lo), q = P.racePos(r, hi);
          assert(isFinite(p.x + p.z + p.d) && p.d <= q.d + 1e-9, `racer ${r.k}: distance ${p.d} at ${lo} > ${q.d} at ${hi}`);
        }), { numRuns: RUNS });
      }
      fc.assert(fc.property(fc.double({ min: 0, max: Math.max(...rs.map((r) => r.tEnd)) * 1.05, noNaN: true }), (tau) => {
        const o = P.raceOrder(rs, tau); assert(o.length === rs.length, "standings length");
        for (let j = 1; j < o.length; j++) {
          const a = o[j - 1], b = o[j];
          assert(a.done || !b.done, "a leaf still racing ranked above one that arrived");
          if (a.done && b.done) assert(a.r.tEnd <= b.r.tEnd, "arrivals out of order");
          if (!a.done && !b.done) assert(a.left <= b.left + 1e-9, "racing leaves not ordered by distance left");
        }
      }), { numRuns: RUNS });
      assert(P.startRace() === true, "race did not start"); let f = 0;
      while (!P.RC.run.over && f++ < 5000) P.raceFrame(0.05);
      const fin = P.raceOrder(rs, P.RC.run.tau);
      assert(P.RC.run.over && fin.every((s) => s.done), `race did not finish (${f} frames)`);
      const ends = rs.map((r) => r.tEnd).sort((x, y) => x - y); assert(fin.every((s, j) => s.r.tEnd === ends[j]), "final order is not by arrival time");
      P.clearRace(); assert(!P.RC.racers.length && !P.RC.run, "clear");
      return `${rs.length} racers, arrivals ${ends.map((t) => api.fmtT(t)).join(" / ")}, ${f} frames`;
    });

    check(`${key}: P2 what-if flows`, () => {
      const Q = api.state.Q, n = Q.length; const Q0 = Float64Array.from(Q); const V0 = Float64Array.from(api.state.V);
      const same = (msg) => { for (let i = 0; i < n; i++) assert(Q[i] === Q0[i], `${msg}: segment ${i} ${Q[i]} vs ${Q0[i]}`); };
      api.dropLeaf(pts[0][0], pts[0][1], "wi"); const L = api.state.leaf;
      const tOut = () => { const tr = api.travel(L.start, L.startF); return tr.ms.length ? tr.ms[tr.ms.length - 1].t : NaN; };
      const t0 = tOut();
      P.setWI("storm", 1); same("neutral");
      P.setWI("dry", 0.4); for (let i = 0; i < n; i++) assert(Math.abs(Q[i] - 0.4 * Q0[i]) <= 1e-5 * Q0[i] + 1e-6, `drought: segment ${i} ${Q[i]} vs 0.4 x ${Q0[i]}`);
      assert(!(tOut() < t0), `drought made the leaf faster: ${tOut()} < ${t0}`);
      P.resetWI(); same("reset after drought");
      for (const [k, x] of [["storm", 3], ["melt", 4]]) {
        P.setWI(k, x); let more = 0;
        for (let i = 0; i < n; i++) { assert(Q[i] >= Q0[i] * (1 - 1e-6) - 1e-9, `${k}: segment ${i} fell ${Q0[i]} -> ${Q[i]}`); if (Q[i] > Q0[i] * 1.001) more++; }
        assert(more > 0 || k === "melt", `${k} changed nothing`);
        assert(!(tOut() > t0 * (1 + 1e-9)), `${k} made the leaf slower: ${tOut()} > ${t0}`);
        for (let i = 0; i < n; i++) assert(api.state.V[i] >= V0[i] * (1 - 1e-6), `${k}: speed fell at ${i}`);
        P.resetWI(); same(`reset after ${k}`);
      }
      const dams = [];
      for (const dm of P.DAMS) {
        const base = dm.base, r = Math.max(Math.round(base * 3), 500); P.setWI("rel", { [dm.name]: r });
        for (const i of dm.segs) assert(Math.abs(Q[i] - r) <= 1e-3 * r, `${dm.name}: lake segment ${i} ${Q[i]} vs ${r}`);
        let j = api.S.dn[dm.out], k = 0;
        while (j >= 0 && k++ < 30) { const d = Q[j] - Q0[j]; assert(Math.abs(d - (r - base)) <= 2e-3 * Math.max(Q[j], 1), `${dm.name}: ${k} segments below, added ${d} vs ${r - base}`); j = api.S.dn[j]; }
        dams.push(`${dm.name} ${Math.round(base)} -> ${r} cfs`); P.resetWI(); same(`reset after ${dm.name}`);
      }
      return `storm/melt/drought/reset on ${n} segments; dams: ${dams.join(", ") || "none on this page"}`;
    });

    check(`${key}: P3 flood and drought days`, () => {
      const days = P.DAYS.map((x) => x.d); const today = new Date().toISOString().slice(0, 10);
      assert(days.length === 5 && new Set(days).size === 5 && days.every((d, j) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d < today && (!j || d > days[j - 1])), `dates ${days}`);
      for (const x of P.DAYS) assert(x.en && x.es && x.gp > 0 && x.bc > 0, `labels/values ${x.d}`);
      assert(D.gauges.some((g) => g.id === "14361500"), "this page does not list the Grants Pass gauge, so the replay may find no daily mean");
      assert(P.loadDay("1997-01-01") === true, "loadDay");
      P.setFlowMode("live"); assert(api.state.mode === "live", "back to live");
      return days.join(", ");
    });

    check(`${key}: P4 spill plume`, () => {
      let n = 0, hits = 0, frames = 0;
      for (const { u, v } of routes.slice(0, 6)) {
        api.dropLeaf(u, v, "spill"); const tr = P.plumeTrack(1000); if (!tr) continue; n++;
        for (let j = 1; j < tr.pts.length; j++) { const a = tr.pts[j - 1], b = tr.pts[j]; assert(b.T >= a.T && b.d >= a.d && b.cp > 0 && b.td > 0 && isFinite(b.x + b.z), `point ${j} of the plume track`); }
        const ref = api.spillCalc ? api.spillCalc(1000) : null;
        if (ref) for (const h of ref.hits) {
          const sg = h.x[0].seg; if (sg >= api.NIN) continue; const s = tr.segT.find((q) => q.seg === sg);
          assert(s && Math.abs(s.T1 / 3600 - h.Tp) <= 1e-9 * Math.max(h.Tp, 1), `intake on segment ${sg}: plume ${s && s.T1 / 3600} h vs spill planner ${h.Tp} h`); hits++;
        }
        fc.assert(fc.property(fc.integer({ min: 0, max: tr.pts.length - 1 }), fc.double({ min: 0, max: tr.end, noNaN: true }), fc.double({ min: 0, max: tr.end, noNaN: true }), (k, t1, t2) => {
          const p = tr.pts[k], c = P.plumeC(p, t1); assert(c >= 0 && c <= p.cp * (1 + 1e-12), `strength ${c} outside 0..${p.cp}`);
          assert(Math.abs(P.plumeC(p, p.T) - p.cp) <= 1e-12 * p.cp, "strength at the peak time is not the peak");
          const [lo, hi] = t1 <= t2 ? [t1, t2] : [t2, t1]; assert(P.frontIdx(tr.pts, lo) <= P.frontIdx(tr.pts, hi), "front moved upstream");
        }), { numRuns: RUNS });
        assert(P.plumeStart(1000) === true, "plume did not start");
        while (P.plume && P.plume.playing && frames < 20000) { P.plumeFrame(0.1); frames++; }
        assert(P.plume && P.plume.tau >= tr.end - 1e-6, "plume did not run to the end"); P.plumeStop(); assert(!P.plume, "stop");
      }
      assert(n > 0, "no plume tracks");
      return `${n} tracks, ${hits} intake times equal to the spill planner (extras.js), ${frames} frames`;
    });

    check(`${key}: P5 gauge charts`, () => {
      fc.assert(fc.property(fc.array(fc.double({ min: 0, max: 1e5, noNaN: true }), { minLength: 5, maxLength: 60 }), fc.double({ min: 0, max: 1e5, noNaN: true }), fc.double({ min: 0, max: 1e5, noNaN: true }), (a, v1, v2) => {
        a.sort((x, y) => x - y); const [lo, hi] = v1 <= v2 ? [v1, v2] : [v2, v1];
        const p = P.pctRank(a, lo), q = P.pctRank(a, hi); assert(p >= 0 && p <= 100 && p <= q, `percentile ${p} / ${q}`);
        const c = P.flowClass(a, lo), d = P.flowClass(a, hi); assert(c >= 0 && c <= 6 && c <= d, `class ${c} / ${d}`);
        if (lo < a[0]) assert(c === 0, "below every year is not the lowest class"); if (hi > a[a.length - 1]) assert(d === 6, "above every year is not the highest class");
      }), { numRuns: RUNS });
      const rows = []; for (let y = 1990; y < 2020; y++) rows.push({ time: `${y}-08-16`, value: String(y - 1989), approval_status: "Approved" }); rows.push({ time: "2021-08-16", value: "999", approval_status: "Provisional" });
      const by = P.dayStats(rows); assert(by["8-16"] && by["8-16"].length === 30, "daily stats keep approved values only");
      const G = D.gauges[0]; const s = P.gaugeSummary(G, [[Date.now(), 15.5]], by, new Date(2026, 7, 16));
      assert(Math.abs(s.pct - 50) < 1e-9 && s.cls === 3 && Math.abs(s.p50 - 15.5) < 1e-9 && s.n === 30, `summary ${JSON.stringify(s)}`);
      // a gauge drawn on the map is found where it is drawn (default view)
      const sp = Math.max(D.wkm, D.hkm); E.setCamera(0, sp * 1.1, sp * 0.45, 0, 0, 0); api.camera.updateMatrixWorld();
      let found = 0; const vg = P.visGauges();
      for (const g of vg) {
        const [x, z] = [(g.u - 0.5) * D.wkm, (g.v - 0.5) * D.hkm]; const p = new E.ctx.THREE.Vector3(x, P.groundY(x, z), z).project(api.camera);
        if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue;
        const hit = P.gaugeAt((p.x + 1) / 2 * 800, (1 - p.y) / 2 * 600, 14); assert(hit, `gauge ${g.id} not found at its own spot`); found++;
      }
      P.openGauge(G.id); assert(P.GC.id === G.id, "chart did not open");
      P.lang = "es"; P.setLang("es"); P.setLang("en");
      return `${RUNS} percentile cases; ${found} of ${vg.length} map gauges found by tap`;
    });

    check(`${key}: P6 your-spot card`, () => {
      let n = 0;
      for (const { u, v } of routes.slice(0, 6)) {
        api.dropLeaf(u, v, "123 Test St, Town"); const L = api.state.leaf; assert(P.addr.L === L, "card not shown after an address drop"); n++;
        const a = P.addrInfo(L); const tr = api.travel(L.start, L.startF); const last = tr.ms[tr.ms.length - 1];
        assert(isFinite(a.km) && a.km >= (L.ovKm > 0.05 ? L.ovKm : 0) && Math.abs(a.t - (last.t + api.ovSec(L))) < 1e-6 && a.tl <= a.t + 1e-9 && a.t <= a.th + 1e-9, `distance/time ${JSON.stringify([a.km, a.t, a.tl, a.th])}`);
        const dist = (G) => Math.hypot((G.u - L.u0) * D.wkm, (G.v - L.v0) * D.hkm); const best = Math.min(...D.gauges.map(dist));
        assert(a.g && Math.abs(a.gd - best) < 1e-12, "nearest gauge is not the nearest");
        assert(/^https:\/\/msc\.fema\.gov\/portal\/search\?AddressQuery=-?\d+\.\d{5}%2C-?\d+\.\d{5}$/.test(a.fema), `FEMA link ${a.fema}`);
      }
      api.dropLeaf(routes[0].u, routes[0].v); assert(!P.addr.L, "card stayed after a plain tap");
      return `${n} cards`;
    });

    check(`${key}: P7 tilt`, () => {
      fc.assert(fc.property(fc.double({ min: -180, max: 180, noNaN: true }), fc.double({ min: -90, max: 90, noNaN: true }), fc.double({ min: -180, max: 180, noNaN: true }), fc.double({ min: -90, max: 90, noNaN: true }), fc.constantFrom(0, 90, 180, 270, -90), (b0, g0, b, g, ang) => {
        const z = P.tiltOffsets(b0, g0, b0, g0, ang); assert(Math.abs(z.az) < 1e-12 && Math.abs(z.pol) < 1e-12, "not zero at the starting pose");
        const o = P.tiltOffsets(b0, g0, b, g, ang); assert(Math.abs(o.az) <= 45 * Math.PI / 180 * 0.9 + 1e-12 && Math.abs(o.pol) <= 40 * Math.PI / 180 * 0.6 + 1e-12, `offsets ${JSON.stringify(o)}`);
      }), { numRuns: RUNS });
      const C = api.camera, tg = api.controls.target; const d0 = C.position.distanceTo(tg);
      Object.assign(P.TL, { on: true, b0: 40, g0: 0, b: 40, g: 0, az: 0, pol: 0 });
      for (const [b, g] of [[60, 20], [10, -40], [80, 45], [40, 0]]) { P.TL.b = b; P.TL.g = g; P.tiltFrame(); const off = C.position.clone().sub(tg); const phi = Math.acos(off.y / off.length());
        assert(Math.abs(off.length() - d0) < 1e-6 * d0 && phi >= 0.05 - 1e-9 && phi <= 1.32 + 1e-9, `distance ${off.length()} vs ${d0}, polar ${phi}`); }
      P.TL.on = false;
      return "offsets bounded; camera keeps its distance and stays above the horizon limit";
    });

    check(`${key}: P8 classroom tours in English and Spanish`, () => {
      const out = [];
      for (const lg of ["en", "es"]) {
        P.lang = lg; const tours = P.buildTours();
        assert(tours.length >= 3 && tours.length <= 5, `${lg}: ${tours.length} tours`);
        for (let k = 0; k < tours.length; k++) {
          const mode0 = api.state.mode; assert(P.tourOpen(k), "tour did not open"); let qn = 0, steps = 0;
          do {
            steps++; const s = P.tour.tour.steps[P.tour.i]; assert(s.t && s.x && words(s.t) && words(s.x), `${lg} ${tours[k].id} step text "${s.t}" / "${s.x}"`);
            const q = P.tour.q; if (q) { qn++; assert(words(q.q) && q.opts.length === 3 && new Set(q.opts).size === 3 && q.opts.every(words) && q.ok >= 0 && q.ok < 3 && words(q.why), `${lg} ${tours[k].id} question ${JSON.stringify(q)}`); assert(P.tourAnswer(q.ok) === true, "the right answer is not marked right"); }
          } while (P.tourNext());
          assert(!P.tour.tour, "tour did not end"); assert(api.state.mode === mode0, `${tours[k].id}: flow mode ${api.state.mode}, was ${mode0}`);
          if (lg === "en") out.push(`${tours[k].id} ${steps}/${qn}`);
        }
      }
      P.lang = "en";
      return out.join(", ");
    });

    // ---------- v2.7 buildings (12 4 26): B1 tile decode, B2 ground placement, B3 load/unload budget, B4 tap card and roof drop ----------
    const BDIR = path.join(dataRoot(root), "build", "buildings", key);
    const B = P.bld;
    if (!B) { results.push({ test: `${key}: B buildings`, ok: false, detail: "__play.bld missing" }); continue; }
    if (!fs.existsSync(path.join(BDIR, "index.json"))) { results.push({ test: `${key}: B buildings`, ok: true, detail: "no build/buildings in this copy: feature stays hidden" }); continue; }
    const IDX = JSON.parse(fs.readFileSync(path.join(BDIR, "index.json"), "utf8"));
    const readTile = (k) => { const f = path.join(BDIR, `${k}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null; };

    check(`${key}: B1 tile decode = index counts`, () => {
      assert(!B.init(null) && !B.BL.idx, "init(null) must leave buildings off");
      let total = 0, verts = 0; const T = IDX.tile_m;
      for (const [ix, iy, cnt] of IDX.tiles) {
        const J = readTile(`${ix}_${iy}`); assert(J && J.t[0] === ix && J.t[1] === iy, `tile ${ix}_${iy} missing or mislabelled`);
        const bs = B.decodeTile(J, IDX); assert(bs.length === cnt, `tile ${ix}_${iy}: ${bs.length} decoded, index says ${cnt}`);
        for (const b of bs) {
          const n = b.p.length / 2; assert(n >= 3 && b.h > 0 && b.c >= 0 && b.c < IDX.classes.length, `tile ${ix}_${iy}: bad record n=${n} h=${b.h} c=${b.c}`);
          for (let k = 0; k < n; k++) { const x = b.p[2 * k], y = b.p[2 * k + 1]; assert(Number.isFinite(x) && Number.isFinite(y) && x > ix * T - 300 && x < (ix + 1) * T + 300 && y > iy * T - 300 && y < (iy + 1) * T + 300, `tile ${ix}_${iy}: vertex ${x},${y} far outside the tile`); }
          verts += n;
        }
        total += bs.length;
      }
      assert(total === IDX.count, `decoded ${total}, index count ${IDX.count}`);
      return `${IDX.tiles.length} tiles, ${total} buildings, ${verts} vertices`;
    });

    // tiles to sample: the densest, plus a seeded spread
    const byCount = IDX.tiles.slice().sort((a, b) => b[2] - a[2]);
    const sampleT = [byCount[0], ...fc.sample(fc.constantFrom(...IDX.tiles), { numRuns: 7, seed: 42 })];
    check(`${key}: B2 buildings sit on the drawn terrain`, () => {
      const terr = api.scene.children.find((o) => o.isMesh && o.geometry && o.geometry.type === "PlaneGeometry"); assert(terr, "terrain mesh not found");
      const ray = new E.ctx.THREE.Raycaster(); const VX = D.vex;
      // meshH equals the terrain triangles: a vertical ray at random spots
      fc.assert(fc.property(fc.double({ min: 0.001, max: 0.999, noNaN: true }), fc.double({ min: 0.001, max: 0.999, noNaN: true }), (u, v) => {
        const x = (u - 0.5) * D.wkm, z = (v - 0.5) * D.hkm; ray.set(new E.ctx.THREE.Vector3(x, 1000, z), new E.ctx.THREE.Vector3(0, -1, 0));
        const h = ray.intersectObject(terr, false)[0]; assert(h, "no terrain under the ray");
        const y = B.meshH(u, v) / 1000 * VX; assert(Math.abs(h.point.y - y) < 2e-5, `meshH ${y} vs drawn terrain ${h.point.y} at ${u},${v}`);
      }), { numRuns: RUNS });
      let n = 0, tris = 0;
      for (const [ix, iy] of sampleT) {
        const r = B.buildTile(readTile(`${ix}_${iy}`), IDX); tris += r.tris;
        assert(r.geo.attributes.position.count === r.tris * 3 && r.tri0[r.B.length] === r.tris, "triangle bookkeeping");
        for (let i = 0; i < r.B.length; i++) {
          const b = r.B[i], np = b.p.length / 2; let gmin = Infinity, gmax = -Infinity;
          for (let k = 0; k < np; k++) { const [u, v] = B.pmUV(b.p[2 * k], b.p[2 * k + 1]); const g = B.meshH(u, v) / 1000 * VX; gmin = Math.min(gmin, g); gmax = Math.max(gmax, g); }
          assert(r.base[i] <= gmin + 1e-6, `building ${ix}_${iy}/${i} floats: base ${r.base[i]} above ground ${gmin}`);
          assert(r.base[i] >= gmin - 0.6 / 1000 * VX - 1e-6, `building ${ix}_${iy}/${i} sunk: base ${r.base[i]}, ground ${gmin}`);
          assert(Math.abs(r.top[i] - gmax - b.h * B.HX / 1000) < 1e-5, `building ${ix}_${iy}/${i} roof ${r.top[i]} vs ${gmax} + ${b.h} m x ${B.HX}`);
          const nt = r.tri0[i + 1] - r.tri0[i]; assert(nt >= np * 2 + 1 && nt <= np * 2 + np - 2, `building ${ix}_${iy}/${i}: ${nt} triangles for ${np} corners`);   // 2 per wall, 1..n-2 roof (earcut drops slivers)
          // the DEM itself (bilinear) is within the drawn-terrain range under small footprints
          const [uc, vc] = B.pmUV(b.p[0], b.p[1]); assert(Math.abs(api.heightUV(uc, vc) / 1000 * VX - B.meshH(uc, vc) / 1000 * VX) < 0.2 * VX, "DEM and drawn terrain far apart");
          n++;
        }
        r.geo.dispose();
      }
      return `${n} buildings in ${sampleT.length} tiles (${tris} triangles): base on the ground, roof = ground + height x ${B.HX}`;
    });

    const flush = async () => { for (let k = 0; k < 4; k++) await new Promise((r) => setImmediate(r)); };
    const toWorld = (x, y) => [x / 1000 - D.wkm / 2, y / 1000 - D.hkm / 2];
    async function settle(rounds) { for (let k = 0; k < (rounds || 12); k++) { B.update(); await flush(); B.build(1e9); } B.update(); }
    function lookAt(xk, zk, d) { const y = B.meshH(xk / D.wkm + 0.5, zk / D.hkm + 0.5) / 1000 * D.vex; E.setCamera(xk + 0.0001, y + d, zk + 0.0002, xk, y, zk); }
    let rs = null; const budget0 = B.BL.budget;
    await (async () => {
      const name = `${key}: B3 load near the camera, unload far, triangle budget`;
      try {
        B.BL.src = (url) => Promise.resolve(readTile(String(url).split("/").pop().replace(/\.json$/, "")));
        assert(B.init(IDX) && B.BL.idx, "init failed");
        assert(api.controls.minDistance <= 0.25 + 1e-12, "camera cannot come down to street level");
        const [ix, iy] = byCount[0], T = IDX.tile_m;
        const [cx, cz] = toWorld((ix + 0.5) * T, (iy + 0.5) * T);
        const out = [];
        for (const budget of [900000, 250000, 30000]) {
          B.BL.budget = () => budget; lookAt(cx, cz, 2); await settle();
          const s = B.stats(); assert(s.active && s.tiles >= 1, `${budget}: nothing loaded ${JSON.stringify(s)}`);
          assert(s.tris <= budget && s.tris > 0, `${budget}: ${s.tris} triangles over budget (hard cap; the nearest tile is thinned)`);
          for (const t of B.BL.tiles.values()) { const [tx, tz] = toWorld((t.ix + 0.5) * T, (t.iy + 0.5) * T); assert(Math.hypot(tx - cx, tz - cz) <= 1.6 * s.R + T / 1000, `tile ${t.k} too far`); }
          out.push(`${budget / 1000}k: ${s.tiles} tiles ${s.tris} tris ${s.gpuMB} MB`);
        }
        B.BL.budget = () => 250000;
        // move 30 km (or across the page): the old tiles go
        const far = toWorld(clamp01(ix * T + 30000, D.wkm * 1000), clamp01(iy * T, D.hkm * 1000));
        lookAt(far[0], far[1], 2); await settle();
        for (const t of B.BL.tiles.values()) { const [tx, tz] = toWorld((t.ix + 0.5) * T, (t.iy + 0.5) * T); assert(Math.hypot(tx - far[0], tz - far[1]) <= 1.6 * B.stats().R + T / 1000, `tile ${t.k} kept after moving away`); }
        // zoomed out: nothing loaded, group hidden; switched off: nothing loaded
        lookAt(cx, cz, 20); await settle(2); assert(B.BL.tiles.size === 0 && !B.BL.group.visible, "zoomed out but tiles kept");
        lookAt(cx, cz, 2); await settle(); assert(B.stats().tiles > 0, "did not reload");
        B.BL.on = false; await settle(2); assert(B.BL.tiles.size === 0, "switched off but tiles kept"); B.BL.on = true;
        // a missing tile (404) is skipped quietly
        const src0 = B.BL.src; B.BL.src = () => Promise.resolve(null); lookAt(cx, cz, 2); await settle(3);
        assert(B.stats().tiles === 0 && [...B.BL.tiles.values()].every((t) => t.st === "failed"), "missing tiles not marked failed");
        for (const k of [...B.BL.tiles.keys()]) B.BL.tiles.delete(k);
        B.BL.src = src0; lookAt(cx, cz, 1.5); await settle();
        rs = { cx, cz };
        results.push({ test: name, ok: true, detail: out.join("; ") }); console.log("  ok  ", name, out.join("; "));
      } catch (e) { results.push({ test: name, ok: false, detail: String(e && e.message || e).slice(0, 600) }); console.log("  FAIL", name, "->", String(e && e.message || e).slice(0, 300)); }
    })();
    function clamp01(x, hi) { return Math.min(Math.max(x, 0), hi - 1); }

    check(`${key}: B4 tap a building, card, roof drop starts on the building`, () => {
      assert(rs, "no tiles loaded (B3 failed)");
      const tiles = [...B.BL.tiles.values()].filter((t) => t.st === "ready"); assert(tiles.length, "no ready tiles");
      const cand = []; for (const t of tiles) for (let i = 0; i < t.B.length; i++) cand.push([t, i]);
      const inS = ([t, i]) => { const [x, y] = B.roofPoint(t.B[i]); const [u, v] = B.pmUV(x, y); return api.insideBoundary(u, v); };
      const cin = cand.filter(inS), cout = cand.filter((c) => !inS(c));
      const picks = [...(cin.length ? fc.sample(fc.constantFrom(...cin), { numRuns: Math.min(10, RUNS), seed: 7 }) : []), ...(cout.length ? fc.sample(fc.constantFrom(...cout), { numRuns: 2, seed: 7 }) : [])];
      let n = 0, drops = 0, outside = 0;
      for (const [t, i] of picks) {
        const b = t.B[i], [x, y] = B.roofPoint(b); assert(B.insideRing(b.p, x, y), "roof point not on the roof");
        const [wx, wz] = toWorld(x, y); const yTop = t.top[i];
        E.setCamera(wx + 0.00005, yTop + 0.4, wz + 0.0001, wx, yTop, wz);
        const tookTap = api.HOOKS.tap.some((f) => f({ clientX: 400, clientY: 300 }) === true);
        assert(tookTap && B.BL.sel && B.BL.sel.t === t && B.BL.sel.i === i, `tap on the roof of ${t.k}/${i} picked ${B.BL.sel ? B.BL.sel.t.k + "/" + B.BL.sel.i : "nothing"}`);
        const I = B.info(B.BL.sel); assert(I.h === b.h && I.area > 0 && words(I.name), `card info ${JSON.stringify(I)}`);
        const [u, v] = B.pmUV(x, y);
        if (!api.insideBoundary(u, v)) { assert(!B.roofDrop(), "dropped outside the watershed"); outside++; n++; B.deselect(); continue; }
        assert(B.roofDrop(), "roof drop refused");
        const L = api.state.leaf; assert(L && Math.abs(L.u0 - u) < 1e-12 && Math.abs(L.v0 - v) < 1e-12, "leaf not dropped at the roof point");
        assert(B.insideRing(b.p, L.u0 * D.wkm * 1000, L.v0 * D.hkm * 1000), "leaf start is not on the building");
        const lp = api.leafPoints(); const [lon, lat] = api.uvToLonLat(u, v);
        assert(lp.length > 1 && Math.abs(lp[0].lon - lon) < 1e-6 && Math.abs(lp[0].lat - lat) < 1e-6, "route does not start at the roof");
        const R = P.buildRoute(); assert(R && R.N > 1, "no flythrough route from the roof");
        drops++; n++; B.deselect();
      }
      return `${n} buildings tapped, ${drops} roof drops on the building, ${outside} outside the watershed`;
    });

    // B5 hard triangle cap with the page's own budget: phone (narrow screen, coarse pointer) 250k, desktop 900k, checked
    // after every single tile build, from the densest tiles (Medford on Rogue and Bear) at every zoom that loads tiles;
    // the tile under the camera target always shows buildings; desktop -> phone drops to 250k at the next update.
    await (async () => {
      const name = `${key}: B5 hard triangle cap at the densest tiles, phone 250k / desktop 900k`;
      const mm0 = E.ctx.matchMedia;
      const setPhone = (on) => { E.ctx.matchMedia = (q) => ({ matches: on && /max-width: 40em|any-pointer: coarse/.test(q), addEventListener() {}, addListener() {} }); };
      try {
        B.BL.budget = budget0; B.BL.src = (url) => Promise.resolve(readTile(String(url).split("/").pop().replace(/\.json$/, "")));
        const T = IDX.tile_m, top = byCount.slice(0, 3), out = []; let maxSeen = { phone: 0, desktop: 0 }, steps = 0;
        const [lon0, lat0] = api.uvToLonLat((top[0][0] + 0.5) * T / (D.wkm * 1000), (top[0][1] + 0.5) * T / (D.hkm * 1000));
        const clearAll = () => { B.BL.on = false; B.update(); B.BL.on = true; B.BL.triN.clear(); };
        const capCheck = (cap, mode, where) => { const r = B.readyTris(), s = B.stats(); assert(r <= cap && s.tris <= cap, `${mode} ${where}: ${r} triangles drawn, cap ${cap}`); maxSeen[mode] = Math.max(maxSeen[mode], r); steps++; };
        async function load(cap, mode, where) {
          for (let k = 0; k < 16; k++) { B.update(); capCheck(cap, mode, where); await flush(); while (B.BL.q.length) { B.build(0); capCheck(cap, mode, where); } }
          B.update(); capCheck(cap, mode, where);
        }
        for (const [mode, cap, rmax] of [["phone", 250000, 3], ["desktop", 900000, 5]]) {
          setPhone(mode === "phone");
          assert(B.BL.budget() === cap && B.BL.radius(100) === rmax, `${mode}: budget ${B.BL.budget()}, radius ${B.BL.radius(100)}`);
          clearAll();
          for (const [ix, iy] of top) for (const d of [0.3, 1, 2, 3, 4.5, 5.9]) {
            const [cx, cz] = toWorld((ix + 0.5) * T, (iy + 0.5) * T); lookAt(cx, cz, d); await load(cap, mode, `${ix}_${iy} at ${d} km`);
            const t = B.BL.tiles.get(`${ix}_${iy}`); assert(t && t.st === "ready" && t.B.length > 0, `${mode} ${ix}_${iy} at ${d} km: no buildings under the camera`);
          }
          out.push(`${mode} max ${maxSeen[mode]} of ${cap / 1000}k`);
        }
        // desktop at 5.9 km, then the screen turns phone-sized: at most 250k after the next update, buildings still under the camera
        const [cx, cz] = toWorld((top[0][0] + 0.5) * T, (top[0][1] + 0.5) * T); lookAt(cx, cz, 5.9); await load(900000, "desktop", "before switch");
        const before = B.readyTris(); setPhone(true); B.update(); capCheck(250000, "phone", "after switch"); await load(250000, "phone", "after switch");
        const t0 = B.BL.tiles.get(`${top[0][0]}_${top[0][1]}`); assert(t0 && t0.st === "ready", "no buildings under the camera after the switch");
        out.push(`switch ${before} -> ${B.readyTris()}`);
        results.push({ test: name, ok: true, detail: `densest ${top[0][0]}_${top[0][1]} at ${lat0.toFixed(4)},${lon0.toFixed(4)} (${top[0][2]} buildings); ${out.join("; ")}; ${steps} checks` });
        console.log("  ok  ", name, `densest ${top[0][0]}_${top[0][1]} at ${lat0.toFixed(4)},${lon0.toFixed(4)}; ${out.join("; ")}; ${steps} checks`);
      } catch (e) { results.push({ test: name, ok: false, detail: String(e && e.message || e).slice(0, 600) }); console.log("  FAIL", name, "->", String(e && e.message || e).slice(0, 300)); }
      E.ctx.matchMedia = mm0;
    })();
    B.BL.on = false; B.update(); B.BL.on = true;
    // v2.8 Play view and games (12 7 26): tests/js/test_games.mjs
    await gameChecks({ key, E, P, api, D, check, assert, words, pts });
  }
}
if (process.env.PROP_RESULTS) fs.writeFileSync(process.env.PROP_RESULTS, JSON.stringify({ root, results }, null, 1));
const ok = results.filter((r) => r.ok).length; console.log(`${ok}/${results.length} pass`);
