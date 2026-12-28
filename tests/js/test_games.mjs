// v2.8 Play view and games (12 7 26): property tests for src/play.js section 14, run from test_play.mjs for every page.
// G0 mode: the panel follows wsmode (play shows it, other modes hide it); without the shell the Play button sets
//    dataset.mode itself, with the shell it does not. G1 seeds and D1: the daily spot is the same for a date and page,
//    inside the watershed on an in-map stream, differs between days, the Pacific-time date rolls at 08:00 UTC in winter;
//    the score is 100 at the answer, symmetric in the ratio, falls with it, 0 at 4x; picking does not drop a leaf (no
//    answer shown before the guess); locking drops it and scores against travel(). D2: the reveal reads USGS only when
//    asked; success, 429 (busy), offline (falls back to the reading from page load, else a message). D3: the circle,
//    drops inside count and keep the lower time on this device, drops outside do not, junk storage is safe. D4 salmon:
//    targets are reachable from the outlet with no block or lake, every move is to an upstream neighbour, the autopilot
//    wins with energy left and energy never rises, wrong branches and turning back cost energy, barrier and lake rules,
//    warm and low water factors, removed dams. D5 dam operator: only the Rogue and Applegate pages; storage balance; run
//    of the river floods in the storm and runs short in the dry summer, a sensible operator scores >= 75; the player's
//    what-if settings and the flows come back unchanged. D6 badges: stored once, junk-safe, counts. D7 detective: cases
//    have the detection point downstream, at least 3 h and 2 forks; the source is "found", other spots are judged
//    never / near / far / branch consistently with the Jobson times; scores fall with guesses. Text EN/ES has no NaN.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function gameChecks({ key, E, P, api, D, check, assert, words, pts }) {
  const Gm = P.games; if (!Gm) { check(`${key}: G0 games present`, () => { throw new Error("__play.games missing"); }); return; }
  const S = api.S, NIN = api.NIN, store = E.ctx.localStorage;
  const draw = (lg) => { P.lang = lg; Gm.openG(true, true); const h = Gm.panel.innerHTML; Gm.openG(false, true); P.lang = "en"; return h; };
  const allText = () => { for (const lg of ["en", "es"]) { const h = draw(lg); assert(h && words(h), `${lg} panel text: ${(h.match(/.{0,60}(undefined|NaN|null|\[object).{0,40}/) || [""])[0]}`); } };

  check(`${key}: G0 Play mode (wsmode contract)`, () => {
    const DE = E.ctx.document.documentElement; const had = DE.dataset; DE.dataset = {};
    Gm.onMode("play"); assert(!Gm.panel.hidden, "play mode did not show the panel");
    Gm.onMode("standard"); assert(Gm.panel.hidden, "standard mode did not hide the panel");
    Gm.onMode("science"); assert(Gm.panel.hidden, "science mode showed the panel");
    Gm.openG(true); assert(DE.dataset.mode === "play", `no shell: Play did not set mode=play (${DE.dataset.mode})`);
    Gm.openG(false); assert(Gm.panel.hidden && DE.dataset.mode === "play", "no shell: closing the panel should only hide it");
    DE.dataset = { shell: "phone", mode: "play" }; Gm.openG(false); assert(DE.dataset.mode === "play", "with the shell, closing the panel changed the mode");
    DE.dataset = had;
    // leaving Play stops every game: no circle, markers or salmon left, drops no longer routed, flows back to before
    const Q0 = Float64Array.from(api.state.Q);
    Gm.onMode("play"); Gm.d3Start(); const nd = api.scene.children.length; Gm.d5Start("storm"); Gm.salStart(1); Gm.d7Start(1);
    assert(Gm.G7.on && !Gm.SAL.on && !Gm.SAL.fish && !Gm.G5.st && !Gm.G3.on && !Gm.G3.ring, "starting a game did not stop the one before");
    Gm.onMode("standard");
    assert(!Gm.G3.on && !Gm.G3.ring && !Gm.SAL.on && !Gm.SAL.fish && !Gm.G7.on && !Gm.G7.ddot && !Gm.G5.st && Gm.GM.active === "", "a game kept running after leaving Play");
    const n0 = Gm.G7.n, t0 = Gm.G3.tries.length; api.dropLeaf(pts[0][0], pts[0][1], "after"); assert(Gm.G7.n === n0 && Gm.G3.tries.length === t0, "a drop was routed to a stopped game");
    for (let i = 0; i < Q0.length; i++) assert(Math.abs(api.state.Q[i] - Q0[i]) <= 1e-9 * Math.max(1, Q0[i]), `flow ${i} not restored after leaving Play`);
    assert(api.scene.children.length <= nd, "map pieces left behind");
    allText(); return "panel shows only in play; fallback sets dataset.mode on open, close only hides; leaving Play stops every game; EN/ES text clean";
  });

  check(`${key}: G1 daily seeds and D1 guess the arrival`, () => {
    assert(Gm.pacDay(new Date("2026-12-08T07:30:00Z")) === "2026-12-07" && Gm.pacDay(new Date("2026-12-08T08:30:00Z")) === "2026-12-08", "Pacific date");
    assert(Gm.pacDay(new Date("2026-07-04T06:59:00Z")) === "2026-07-03" && Gm.pacDay(new Date("2026-07-04T07:01:00Z")) === "2026-07-04", "Pacific summer date");
    const segs = new Set(); let n = 0;
    for (let k = 0; k < 20; k++) {
      const day = new Date(Date.UTC(2026, 11, 1 + k, 20)).toISOString().slice(0, 10);
      const a = Gm.dailySpot(day), b = Gm.dailySpot(day); assert(a && b && a.seg === b.seg && a.u === b.u && a.v === b.v, `${day}: not the same spot twice`);
      assert(a.seg >= 0 && a.seg < NIN && S.lake[a.seg] < 0 && api.insideBoundary(a.u, a.v), `${day}: spot off the map's streams`);
      segs.add(a.seg); n++;
    }
    assert(segs.size >= 12, `only ${segs.size} different spots in 20 days`);
    const r = Gm.rng(Gm.hash32("x")); for (let k = 0; k < 200; k++) { const x = r(); assert(x >= 0 && x < 1, "rng range"); }
    for (const [g, t] of [[1, 1], [3600, 3600]]) assert(Gm.logScore(g, t, 4) === 100, "exact is 100");
    for (const f of [1.1, 1.5, 2, 3, 3.9]) { const s = Gm.logScore(3600 * f, 3600, 4); assert(s === Gm.logScore(3600 / f, 3600, 4) && s < 100 && s > 0, `ratio ${f}: ${s}`); }
    assert(Gm.logScore(3600 * 4, 3600, 4) === 0 && Gm.logScore(3600 * 9, 3600, 4) === 0 && Gm.logScore(0, 3600, 4) === 0 && Gm.logScore(NaN, 3600, 4) === 0, "zero at 4x and junk");
    let prev = 101; for (const f of [1, 1.2, 1.5, 2, 3, 4]) { const s = Gm.logScore(3600 * f, 3600, 4); assert(s <= prev, "score not falling"); prev = s; }
    // play: pick (no leaf yet), lock (leaf dropped, scored against travel()), on 6 days
    const out = [];
    for (let k = 0; k < 6; k++) {
      Gm.GM.now = new Date(Date.UTC(2026, 11, 3 + k, 20)); const before = api.state.leaf;
      const sp = Gm.d1Pick(true); assert(sp && api.state.leaf === before, "picking a spot dropped a leaf (answer visible before the guess)");
      const g = 3600 * (2 + 5 * k); const res = Gm.d1Lock(g); assert(res && !res.err && res.t > 0, `lock: ${JSON.stringify(res)}`);
      const L = api.state.leaf; const a = Gm.arrival(L); assert(Math.abs(a.t - res.t) < 1e-6 && res.s === Gm.logScore(g, res.t, 4), "score not against travel()");
      assert(Math.hypot((L.u0 - sp.u) * D.wkm, (L.v0 - sp.v) * D.hkm) < 1e-6, "leaf not at the daily spot");
      const best = Gm.store.get("wsDaily", {})[`${Gm.pacDay()}|${D.key}`]; assert(best >= res.s, "daily best not kept");
      out.push(`${api.fmtT(res.t)}:${res.s}`);
    }
    Gm.GM.now = null;
    return `${n} days, ${segs.size} different spots; ${out.join(" ")}`;
  });

  await (async () => {
    const name = `${key}: D2 guess today's flow (live USGS)`;
    try {
      const id = Gm.g2Def(); const G = D.gauges.find((g) => g.id === id); assert(G, "no gauge");
      const f0 = E.fetches.length; Gm.G2.id = id; Gm.G2.guess = 1000; draw("en"); assert(E.fetches.length === f0, "drawing the game fetched USGS before the reveal");
      const keepLive = api.state.live[id]; delete api.state.live[id];
      Gm.GM.reader = async () => ({ [id]: { v: 1234, at: new Date("2026-12-07T10:00:00") } });
      let r = await Gm.d2Reveal(); assert(r && r.q === 1234 && r.s === Gm.logScore(1000, 1234, 3), `success ${JSON.stringify(r)}`);
      Gm.GM.reader = async () => { throw new Error("USGS latest-continuous 429"); };
      r = await Gm.d2Reveal(); assert(r && r.err && /limiting/.test(r.err), `429 ${JSON.stringify(r)}`);
      Gm.GM.reader = async () => { throw new TypeError("Failed to fetch"); };
      r = await Gm.d2Reveal(); assert(r && r.err && /offline/.test(r.err), `offline ${JSON.stringify(r)}`);
      api.state.live[id] = 777; r = await Gm.d2Reveal(); assert(r && r.q === 777 && r.note, `offline with a page-load reading ${JSON.stringify(r)}`);
      if (keepLive === undefined) delete api.state.live[id]; else api.state.live[id] = keepLive;
      Gm.GM.reader = null; Gm.G2.res = null; allText();
      const b = Gm.bget(); assert(b.g[id] && b.d.d2, "gauge and game badges not given");
      results(name, true, `gauge ${id} ${G.name}; success, 429, offline, page-load fallback`);
    } catch (e) { results(name, false, String(e && e.message || e)); }
  })();
  function results(name, ok, detail) { check(name, () => { if (!ok) throw new Error(detail); return detail; }); }

  check(`${key}: D3 fastest to the sea`, () => {
    store.setItem("wsFast", "{{not json"); assert(Gm.store.get("wsFast", {}) && !Object.keys(Gm.store.get("wsFast", {})).length, "junk storage");
    Gm.GM.now = new Date("2026-12-07T20:00:00Z");
    assert(Gm.d3Start() && Gm.G3.on, "no circle"); const A = Gm.G3.area; assert(A.r > 0 && api.insideBoundary(A.u, A.v), "circle centre");
    api.dropLeaf(A.u, A.v, "d3"); assert(Gm.G3.tries.length === 1, `drop inside did not count (${Gm.G3.tries.length})`);
    const t1 = Gm.G3.tries[0], b1 = Gm.d3Best(A); assert(b1 && Math.abs(b1.t - t1) < 1e-6, "best not stored");
    assert(Gm.d3Record(A, t1 * 2, 42, -122) === false && Gm.d3Best(A).t === b1.t, "a slower time replaced the best");
    assert(Gm.d3Record(A, t1 / 2, 42, -122) === true && Gm.d3Best(A).t === t1 / 2, "a faster time did not replace the best");
    // a drop well outside the circle (farthest of the sample points) does not count
    let far = null, fd = 0; for (const [u, v] of pts) { const d = Math.hypot((u - A.u) * D.wkm, (v - A.v) * D.hkm); if (d > fd) { fd = d; far = [u, v]; } }
    let outN = 0; if (far && fd > A.r * 1.5) { api.dropLeaf(far[0], far[1], "d3"); assert(Gm.G3.tries.length === 1, "drop outside counted"); outN = 1; }
    Gm.d3Stop(); api.dropLeaf(A.u, A.v, "after"); assert(Gm.G3.tries.length === 1, "drops counted after Stop");
    Gm.GM.now = null;
    return `circle ${A.r.toFixed(1)} km, time ${api.fmtT(t1)}, outside drop tested ${outN}`;
  });

  // L1 (12 7 26) shared leaderboard and report link behind the endpoint switch (EP, set by build_pages.py REPORTS_ENDPOINT).
  // Empty: no score request, no list, no report link, the local-only note. Set (fake fetch): the day's list is read and
  // shown escaped; a new best is posted with only ws/day/t/lat/lon/nick; what-if, past-day or no live flows -> not sent;
  // 429 -> message; Explore links this page's report form (EN/ES). Also: the Worker's circle table (../Watershed visitor
  // reports 12 3 26/worker/src/d3table.js) still matches d3Area here (it is made from this play.js; skipped if absent).
  await (async () => {
    const name = `${key}: L1 leaderboard and report link (endpoint switch)`;
    const wait = async () => { for (let k = 0; k < 6; k++) await new Promise((r) => setImmediate(r)); };
    let drift = "worker table not found (skipped)"; const Q0 = Float64Array.from(api.state.Q), st0 = { live: api.state.live, liveAt: api.state.liveAt, liveOk: api.state.liveOk, liveTried: api.state.liveTried, mode: api.state.mode };
    try {
      const xpan = () => (E.els.stage.children || []).find((c) => c.id === "xpanel");
      // endpoint empty
      assert(Gm.EP === "", `EP not empty in src (${Gm.EP})`);
      const f0 = E.fetches.length; Gm.GM.now = new Date("2026-12-07T20:00:00Z"); store.removeItem("wsFast");
      Gm.d3Start(); const A = Gm.G3.area; api.dropLeaf(A.u, A.v, "d3"); await wait();
      assert(!E.fetches.slice(f0).some((u) => /api\/scores/.test(u)), "empty endpoint fetched scores");
      let h = draw("en"); assert(!/Top 20/.test(h) && /not built yet/.test(h) && !/g3nick/.test(h), "empty endpoint: leaderboard shown or local note missing");
      P.openX(true); let xh = (xpan() || {}).innerHTML || ""; assert(xh && !/xrep|report form/i.test(xh), "empty endpoint: report link shown"); P.openX(false);
      Gm.d3Stop();
      // endpoint set, fake service
      const calls = []; let status = 201;
      Gm.GM.fetch = async (u, o) => { calls.push({ u, o }); if (o && o.method === "POST") return { ok: status < 300, status, json: async () => (status < 300 ? { ok: true, id: "x", rank: 3 } : { ok: false, error: "rate_limit" }) };
        return { ok: true, status: 200, json: async () => ({ ok: true, scores: [{ rank: 1, t: 3600, nick: [0, 1] }, { rank: 2, t: 7200, nick: null }, { rank: 3, t: "<b>x</b>", nick: ["<i>", 2] }, { rank: 4, t: 9000, nick: [99, 0] }] }) }; };
      Gm.EP = "https://lb.test"; store.removeItem("wsFast"); store.removeItem("wsNick");
      const live = {}; for (const G of D.gauges) { const m = Gm.medToday(G); if (m > 0) live[G.id] = m; } E.setLive(live);
      assert(Object.keys(live).length === 0 || Gm.lbFair(), "live flows not counted as fair");
      Gm.d3Start(); await Gm.lbLoad(Gm.G3.area);
      const g = calls.find((c) => !c.o || c.o.method !== "POST"); assert(g && g.u === `https://lb.test/api/scores?ws=${key}&day=2026-12-07`, `list URL ${g && g.u}`);
      h = draw("en"); assert(/Top 20 on 2026-12-07/.test(h) && /Swift Salmon/.test(h) && !/<b>x<\/b>|<i>/.test(h), "list not shown or not escaped");
      assert(Gm.LB.list.length === 3 && Gm.LB.list[2].nick === null, "junk rows not dropped / bad nick kept");
      const hes = draw("es"); assert(/Salmón Veloz/.test(hes) && /Los 20 mejores/.test(hes), "Spanish list");
      store.setItem("wsNick", JSON.stringify({ n: [2, 3] }));
      const fair = Gm.lbFair();
      if (fair) {
        const n0 = calls.length; api.dropLeaf(Gm.G3.area.u, Gm.G3.area.v, "d3"); await wait();
        const p = calls.slice(n0).find((c) => c.o && c.o.method === "POST"); assert(p, "new best not posted");
        const b = JSON.parse(p.o.body); assert(p.u === "https://lb.test/api/scores" && Object.keys(b).sort().join() === "day,lat,lon,nick,t,ws", `post ${p.u} ${p.o.body}`);
        assert(b.ws === key && b.day === "2026-12-07" && Number.isInteger(b.t) && b.t > 0 && Math.abs(b.t - Gm.G3.tries[Gm.G3.tries.length - 1]) <= 0.5 && b.nick.join() === "2,3", `body ${p.o.body}`);
        assert(/number 3 today/.test(Gm.LB.sent), `sent message ${Gm.LB.sent}`);
        const n1 = calls.length; api.dropLeaf(Gm.G3.area.u, Gm.G3.area.v, "d3"); await wait();
        assert(!calls.slice(n1).some((c) => c.o && c.o.method === "POST"), "a time that is not a new best was posted");
        status = 429; store.removeItem("wsFast"); api.dropLeaf(Gm.G3.area.u, Gm.G3.area.v, "d3"); await wait(); assert(/Too many/.test(Gm.LB.sent), `429 message ${Gm.LB.sent}`); status = 201;
        P.setWI("storm", 3); const n2 = calls.length; store.removeItem("wsFast"); api.dropLeaf(Gm.G3.area.u, Gm.G3.area.v, "d3"); await wait();
        assert(!calls.slice(n2).some((c) => c.o && c.o.method === "POST") && /live flows/.test(Gm.LB.sent), "what-if time was posted"); P.resetWI();
      }
      api.state.liveOk = false; assert(!Gm.lbFair(), "typical-month flows counted as fair");
      P.openX(true); xh = (xpan() || {}).innerHTML || ""; const href = "reports/" + encodeURIComponent(`Watershed visitor reports ${D.name} 12 3 26.html`);
      assert(xh.includes(`href="${href}"`) && /Report a creek/.test(xh), `report link ${href}`);
      P.lang = "es"; assert(Gm.repHref().endsWith(encodeURIComponent(" Spanish 12 3 26.html")), "Spanish report link"); P.lang = "en"; P.openX(false);
      // the Worker's circle table
      const tbl = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "Watershed visitor reports 12 3 26", "worker", "src", "d3table.js");
      if (fs.existsSync(tbl)) {
        const { D3 } = await import(pathToFileURL(tbl).href); const P3 = D3.pages[key]; assert(P3, "page not in the worker table");
        let n = 0; for (let k = 0; k < D3.days; k += 37) { const day = new Date(Date.parse(D3.from + "T00:00:00Z") + k * 864e5).toISOString().slice(0, 10); const A2 = Gm.d3Area(day); const [lon, lat] = api.uvToLonLat(A2.u, A2.v);
          assert(Math.abs(P3.c[2 * k] / 1e5 - lat) < 2e-5 && Math.abs(P3.c[2 * k + 1] / 1e5 - lon) < 2e-5 && Math.abs(P3.r - A2.r) < 1e-4, `worker circle for ${day} differs: run worker/scripts/make_d3_table.mjs`); n++; }
        drift = `worker table matches ${n} sampled days`;
      }
      results(name, true, `empty: no request, no list, no link; set: list read and escaped, ${fair ? "new best posted, repeats/what-if/429 handled" : "NO live gauges: posting not exercised"}, report link; ${drift}`);
    } catch (e) { results(name, false, String(e && e.message || e)); }
    finally { Gm.GM.fetch = null; Gm.EP = ""; Gm.d3Stop(); Gm.GM.now = null; Gm.LB.list = null; Gm.LB.sent = ""; store.removeItem("wsNick"); P.resetWI(); Object.assign(api.state, st0); api.computeFlow();
      check(`${key}: L1 flows restored after the leaderboard test`, () => { for (let i = 0; i < Q0.length; i++) assert(Math.abs(api.state.Q[i] - Q0[i]) <= 1e-9 * Math.max(1, Q0[i]), `flow ${i}`); return ""; }); }
  })();

  check(`${key}: D4 salmon run`, () => {
    const O = Gm.OUTSEG; assert(O >= 0 && O < NIN && (S.dn[O] < 0 || S.dn[O] >= NIN), "outlet");
    const T = Gm.salTargets(); assert(T.length > 0, "no spawning targets");
    for (const tg of T) { const p = Gm.pathDown(tg); assert(p && p[p.length - 1] === O && p[0] === tg, `target ${tg} not connected`); for (let k = 0; k + 1 < p.length; k++) assert(Gm.upIn(p[k + 1]).includes(p[k]), "path not upstream neighbours"); for (const j of p) assert(S.lake[j] < 0 && !(Gm.BARS.get(j) || []).some((b) => Gm.blocks(j, b)), `target ${tg}: blocked path`); }
    // barrier, lake and cost rules on every in-map segment
    let nb = 0, np = 0, nl = 0, warm = 0, soft = 0;
    for (let i = 0; i < NIN; i++) {
      const ps = Gm.segPass(i), bs = Gm.BARS.get(i) || [];
      if (S.lake[i] >= 0) { assert(ps.block && ps.lake !== undefined, `lake ${i} passable`); nl++; continue; }
      if (bs.some((b) => Gm.blocks(i, b))) { assert(ps.block && ps.cost >= 0 && ps.cost <= Gm.segCost(i) * 1.2 + 3 * bs.length + 1e-9, `blocked ${i}`); nb++; }
      else { assert(!ps.block && Math.abs(ps.cost - Gm.segCost(i) - 3 * bs.length) < 1e-9, `partial ${i}`); if (bs.length) np++; if (bs.some((b) => b[3])) { soft++; assert(Gm.upIn(i).some((j) => S.fish[j]), `blocked barrier on ${i} softened with no fish above`); } }
      const V = api.state.V[i], base = S.len[i] * (1 + (V / 3) ** 2) * (api.state.Q[i] < 10 ? 1.5 : 1), tw = Gm.twAt(i);
      assert(Math.abs(Gm.segCost(i) - base * (tw >= 20 ? 1.8 : tw >= 16 ? 1.3 : 1)) < 1e-9 * Math.max(1, base), `cost ${i}`); if (tw >= 16) warm++;
    }
    // removed dams: on the Rogue page on the main stem; elsewhere named only for pages whose outlet is upstream of them
    if (key === "rogue") assert(Gm.remSeg.every((s) => s >= 0 && S.o[s] >= 5), `removed dams not on the Rogue: ${Gm.remSeg}`);
    else assert(Gm.remSeg.every((s) => s < 0), "a removed dam inside a tributary page");
    // autopilot along the direct path: wins, energy never rises
    const done = [];
    for (const seed of [1, 2, 3]) {
      assert(Gm.salStart(seed), "start"); const onP = new Set(Gm.SAL.path); let E0 = Gm.SAL.E, clicks = 0;
      assert(onP.has(Gm.SAL.seg), "not on the way to the creek after the start");
      while (!Gm.SAL.over && clicks++ < 5000) {
        const ch = Gm.salChoices(), nx = ch.find((j) => onP.has(j)); assert(nx !== undefined, `no choice on the path at ${Gm.SAL.seg}`);
        const r = Gm.salChoose(nx); assert(r && r.E <= E0 + 1e-9 && onP.has(r.seg), "energy rose or left the path"); E0 = r.E;
        
      }
      assert(Gm.SAL.won && Gm.SAL.over && Gm.SAL.E > 0, `autopilot lost (E ${Gm.SAL.E})`);
      let f = 0; while (Gm.SAL.anim.length && f++ < 20000) Gm.salFrame(0.1); assert(!Gm.SAL.anim.length, "animation did not finish");
      done.push(`${Gm.SAL.tgt}:${Math.round(100 * Gm.SAL.E / Gm.SAL.E0)}% in ${clicks} forks of ${Gm.SAL.path.length} segments`);
    }
    // a wrong branch at the first real fork, then turning back, both cost energy and end at the same fork
    Gm.salStart(1); const onP1 = new Set(Gm.SAL.path); let wrong = "none";
    for (let k = 0; k < 5000 && !Gm.SAL.over; k++) {
      const ch = Gm.salChoices(), right = ch.find((j) => onP1.has(j)), w = ch.find((j) => !onP1.has(j));
      if (w !== undefined) {
        const at = Gm.SAL.seg, e0 = Gm.SAL.E, ps = Gm.segPass(w); Gm.salChoose(w); assert(Gm.SAL.E < e0 || ps.cost === 0, "wrong branch was free");
        if (ps.block) assert(Gm.SAL.seg === at, "blocked branch did not send the fish back");
        else { assert(Gm.onLine(Gm.SAL.seg, w), "did not swim up the branch"); const e1 = Gm.SAL.E; let g2 = 0; while (!Gm.SAL.over && Gm.SAL.seg !== at && g2++ < 500) Gm.salBack(); assert(Gm.SAL.over || (Gm.SAL.seg === at && Gm.SAL.E < e1), "turning back"); }
        wrong = ps.block ? "blocked" : Gm.SAL.over ? "ran out of energy" : "up and back"; break;
      }
      Gm.salChoose(right);
    }
    assert(Gm.salChoose(-5) === null, "a non-neighbour was accepted");
    // long run past the removed dams (Rogue page): the autopilot swims past them and says so
    let longR = "none on this page";
    if (Gm.salLong().length) {
      assert(key === "rogue", "long runs on a page without the removed dams");
      assert(Gm.salStart(7, true), "long start"); const onL = new Set(Gm.SAL.path); let c2 = 0, said = 0;
      const seenLog = new Set(); while (!Gm.SAL.over && c2++ < 5000) { const nx = Gm.salChoices().find((j) => onL.has(j)); assert(nx !== undefined, "long run: no choice on the path"); Gm.salChoose(nx); }
      for (const l of Gm.SAL.keep.concat(Gm.SAL.log)) seenLog.add(l);
      for (const l of seenLog) if (/removed in 20(09|10)/.test(l)) said++;
      assert(Gm.SAL.won && Gm.SAL.opened.size >= 1 && said >= 1, `long run: won ${Gm.SAL.won}, opened ${[...Gm.SAL.opened]}, said ${said}`);
      longR = `${Gm.salLong().length} long targets; won with ${Math.round(100 * Gm.SAL.E / Gm.SAL.E0)}% in ${c2} forks, past ${[...Gm.SAL.opened].map((k) => Gm.REMOVED[k].n).join(" and ")}`;
    } else assert(key !== "rogue", "no long run on the Rogue page");
    allText(); Gm.salStop(); assert(!Gm.SAL.on && !Gm.SAL.fish, "stop");
    return `${T.length} targets; long: ${longR}; blocked ${nb}, partial ${np} (${soft} blocked with salmon above), lakes ${nl}, warm ${warm} segments; wins ${done.join(" ")}; wrong branch: ${wrong}`;
  });

  check(`${key}: D5 dam operator`, () => {
    const P5 = Gm.damSetup();
    if (!["rogue", "applegate"].includes(key)) { assert(!P5, "dam operator on a page without its dam"); const h = draw("en"); assert(/plays on the Rogue River and Applegate River pages/.test(h), "no 'not on this page' note"); return "not on this page (note shown)"; }
    assert(P5 && P5.cap > 0 && P5.fish > 0 && P5.flood > 0, "setup");
    const Q0 = Float64Array.from(api.state.Q), wi0 = JSON.stringify(P.WI);
    const same = (m) => { for (let i = 0; i < Q0.length; i++) assert(Math.abs(api.state.Q[i] - Q0[i]) <= 1e-9 * Math.max(1, Q0[i]), `${m}: flow ${i} changed`); assert(JSON.stringify(P.WI) === wi0, `${m}: what-if settings changed`); };
    const play = (kind, pol) => {
      const st = Gm.damPlan(P5, kind); same(`plan ${kind}`); const recs = [];
      while (st.k < st.days.length) {
        const S0 = st.S, d = st.days[st.k], r = Gm.damDay(st, pol(d, st)); recs.push(r);
        assert(r.q >= d.A - 1e-6 && st.S >= -1e-6 && st.S <= st.cap + 1e-6, "lake out of range");
        assert(Math.abs(st.S - (S0 + (d.I - r.rel) * Gm.AFD)) < 1e-6 * Math.max(1, st.cap), "storage does not balance");
      }
      return { st, recs, score: Gm.damScore(st) };
    };
    const ror = (d) => d.I;
    const stormRoR = play("storm", ror), stormOp = play("storm", (d, st) => Math.max(0, Math.min(0.95 * st.flood - d.A, d.I + st.S / Gm.AFD)));
    const sumRoR = play("summer", ror), sumOp = play("summer", (d, st) => Math.max(0, 1.05 * st.fish - d.A));
    assert(stormRoR.recs.some((r) => r.band === "over"), "the storm never floods with the river left alone");
    assert(stormOp.score >= 75 && !stormOp.recs.some((r) => r.band === "over"), `operator storm score ${stormOp.score}`);
    assert(sumRoR.recs.some((r) => r.band === "under"), "the dry summer never runs short with the river left alone");
    assert(sumOp.score >= 75, `operator summer score ${sumOp.score}`);
    assert(stormOp.score > stormRoR.score && sumOp.score > sumRoR.score, "operating does not beat leaving the river alone");
    // through the UI functions: start, run every day, end: flows and settings come back
    assert(Gm.d5Start("storm"), "d5Start"); allText(); while (Gm.G5.st.k < Gm.G5.st.days.length) Gm.d5Run(0); Gm.d5End(); same("after the game");
    return `${P5.lake} -> ${P5.G.name}: flood ${P5.flood}, fish ${P5.fish} cfs, lake ${P5.cap} af; storm peak factor ${Math.max(...stormRoR.st.days.map((d) => d.f)).toFixed(1)}: alone ${stormRoR.score}, operated ${stormOp.score}; summer x${sumRoR.st.days[0].f.toFixed(2)}: alone ${sumRoR.score}, operated ${sumOp.score}`;
  });

  check(`${key}: D6 badges`, () => {
    store.setItem("wsBadges", "[1,2"); let b = Gm.bget(); assert(b.g && b.p && b.d && !Object.keys(b.d).length, "junk badges");
    store.setItem("wsBadges", JSON.stringify({ g: [1], p: "x" })); b = Gm.bget(); assert(!Array.isArray(b.g) && typeof b.p === "object", "wrong shapes");
    store.removeItem("wsBadges");
    assert(Gm.badge("d", "d1") === true && Gm.badge("d", "d1") === false, "badge given twice"); assert(Gm.badge("x", "y") === false && Gm.badge("d", "") === false, "bad badge kinds");
    for (const k of Gm.PAGES) Gm.badge("p", k); for (const g of D.gauges) Gm.badge("g", g.id); for (const k of Gm.GAMES) Gm.badge("d", k);
    const c = Gm.badgeCounts(); assert(c.pages[0] === 8 && c.pages[1] === 8 && c.gauges[0] === c.gauges[1] && c.games[0] === 6, `counts ${JSON.stringify(c)}`);
    assert(JSON.parse(store.getItem("wsBadges")).d.d7 === 1, "not stored"); allText(); store.removeItem("wsBadges");
    return `pages 8/8, gauges ${c.gauges[0]}/${c.gauges[1]}, games 6/6`;
  });

  check(`${key}: D7 spill detective`, () => {
    // the shared Jobson track equals the plume's track from the leaf (refactor check)
    api.dropLeaf(pts[0][0], pts[0][1], "d7"); const L = api.state.leaf, a = P.plumeTrack(1000), b = Gm.plumeFrom(L.start, L.startF || 0, 1000);
    assert(a && b && a.segT.length === b.segT.length && a.segT.every((s, k) => s.T1 === b.segT[k].T1), "plumeFrom differs from plumeTrack");
    const cases = []; let judged = { never: 0, near: 0, far: 0, branch: 0, found: 0 };
    for (const seed of [1, 2, 3, 4, 5]) {
      const c = Gm.d7Case(seed); if (!c) continue; cases.push(c);
      assert(Gm.onLine(c.src.seg, c.det.seg) && c.obs >= 3 * 3600 && c.cp > 0, `case ${seed}: detection not below the source`);
      const tr = Gm.plumeFrom(c.src.seg, c.src.f, 500); assert(tr.segT.find((s) => s.seg === c.det.seg).T1 === c.obs, "observed time differs from Jobson");
      Gm.d7Start(seed); assert(Gm.G7.on && Gm.G7.det.seg === c.det.seg, "start");
      assert(Gm.d7Judge(c.src.seg, c.src.f).k === "found", "the source itself not found");
      for (let i = 0; i < NIN; i += Math.max(1, Math.floor(NIN / 150))) {
        if (S.lake[i] >= 0) continue; const j = Gm.d7Judge(i, 0.5); judged[j.k]++;
        if (j.k === "never") assert(!Gm.onLine(i, c.det.seg) || !Gm.plumeFrom(i, 0.5, 500).segT.some((s) => s.seg === c.det.seg), `never wrong at ${i}`);
        if (j.k === "near") assert(j.dT < 0, "near with a late peak"); if (j.k === "far") assert(j.dT > 0, "far with an early peak");
      }
      // a full round: a guess at the source by tapping (dropLeaf) is judged and counted
      const n0 = Gm.G7.n; api.dropLeaf(c.src.u, c.src.v, "guess"); assert(Gm.G7.n === n0 + 1 && Gm.G7.msg, "tap not judged");
      allText(); Gm.d7Stop();
    }
    assert(cases.length >= 3, `only ${cases.length} cases`);
    for (let n = 1; n < 10; n++) assert(Gm.d7Pts(n + 1) <= Gm.d7Pts(n) && Gm.d7Pts(n) >= 10, "score not falling");
    return `${cases.length} cases (obs ${cases.map((c) => api.fmtT(c.obs)).join(", ")}); judged ${JSON.stringify(judged)}`;
  });
}
