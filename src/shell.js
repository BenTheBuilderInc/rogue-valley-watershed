/* shell.js, v2.8 (12 7 26): layout shells (phone, tablet, desktop) and views (Standard, Science, Play) for the watershed
   pages. A side file beside the pages, loaded after play.js with <script src="shell.js" defer>, with its styles in
   shell.css (<link rel="stylesheet" href="shell.css">). Every shell.css rule needs an attribute only this file sets, so a
   page opened without these two files works exactly as version 2.7.0. Written so the MapLibre pages can load the same
   two files: it depends only on what is listed here, and checks each before using it.

   Needs (the page):    #map (required: without it this file does nothing), #app, header.top
   Uses when present:   #stage, #cardwrap, #card, #cardclose, #spotbox, #q, #results, #leafstatus, #paneltoggle, #panel,
                        a[href*="methods"]; the address fold (2.8.1, the MapLibre pages' markup): #addrbar > button#addrpill
                        (span#addrpilltext) + div#addrcard; left to the page when it has window.__addr (MapLibre engine-ml.js);
                        play.js: window.__play (Play is offered only when it is there), #xbtn (Explore button), #xpanel
   window.__shed (engine; Science numbers, CSV and hover readouts need it, everything else works without it):
                        D (name, names, q, v, wkm, hkm, vex, gauges [id, name, u, v, p50, n, nw, yrs, rg, inShed], valid
                        [calSpeed, nSpeed, bHigh, flow]), S (n, o, g, off), NIN, XY, state (Q, V, live, liveAt, month, monthUsed,
                        mult, cardSeg, cardF, srcOpen, leaf), travel(seg, f), leafPoints(), heightUV(u, v), uvToLonLat(u, v),
                        doy(), MONTHS, fmtT(s), camera, HOOKS.drop
   Sets:                document.documentElement.dataset.mode = standard | science | play
                        document.documentElement.dataset.shell = phone | tablet | desktop
                        dataset.lay = sheet | side | fixed (the layout shell.css draws: phone and tablet portrait = sheet,
                        tablet landscape = side, desktop = fixed); dataset.fold = 1 while the tablet side sheet is folded away
   Events (window):     "wsmode" {detail: {mode}} and "wsshell" {detail: {shell}}, once at DOMContentLoaded (after every
                        deferred script, so play.js hears them whatever the order) and on every change
   Link and storage:    #mode=science or #mode=play in the link, kept beside #at=, #drop= and &fly=1; Standard writes no
                        mode= (the default); the last view is remembered in localStorage "wsMode"; shortcuts on/off in "wsKeys"
   Adds:                #shdock (view switch, help, side-sheet fold), .shhead (first child of #cardwrap: the sheet's header row,
                        holding #shgrip, the sheet handle, and the page's #cardclose, moved into it),
                        #shnote (Standard accuracy note) and #shsci (Science panel) in #cardwrap, #shtip (hover readout),
                        #shhelp (dialog: views, layouts, keyboard shortcuts)
                        window.__addr = {fold(label), open(focus)} and class "folded" on #addrbar (address fold, 2.8.1)
   Test handle:         window.__shell (pure logic below plus the live state)
   Shell table (pick):  width at or under 40em (the template's phone breakpoint, same as play.js) -> phone;
                        coarse pointer with the short side under 500 px (a phone on its side) -> phone;
                        coarse pointer under 1400 px wide, or fine pointer under 1024 px -> tablet; else desktop.
                        Tablet: taller than wide = portrait (sheet, like a phone), else landscape (side sheet).
                        Never by browser name. Rechecked on resize, rotation and pointer change. */
(function () {
  "use strict";
  const MODES = ["standard", "science", "play"], SNAPS = ["peek", "half", "full"];
  // ---------- pure logic (node-tested) ----------
  function pick(w, h, coarse, narrow) {
    if (narrow || (coarse && Math.min(w, h) < 500)) return "phone";
    if (coarse ? w < 1400 : w < 1024) return "tablet";
    return "desktop";
  }
  const layFor = (shell, w, h) => shell === "phone" ? "sheet" : shell === "tablet" ? (h > w ? "sheet" : "side") : "fixed";
  function readMode(hash) {
    const m = /(?:^|[#&?])mode=([a-z]+)(?=$|&)/i.exec(String(hash || ""));
    const v = m && m[1].toLowerCase(); return MODES.includes(v) ? v : null;
  }
  function writeMode(hash, mode) {   // keeps every other part of the hash, in order; Standard writes none
    const parts = String(hash || "").replace(/^#/, "").split("&").filter((p) => p && !/^mode=/i.test(p));
    if (MODES.includes(mode) && mode !== "standard") parts.push("mode=" + mode);
    return parts.length ? "#" + parts.join("&") : "";
  }
  const firstMode = (hash, stored, playOk) => { let m = readMode(hash) || (MODES.includes(stored) ? stored : "standard"); if (m === "play" && !playOk) m = "standard"; return m; };
  const snapStep = (s, d) => SNAPS[Math.min(Math.max(SNAPS.indexOf(s) + d, 0), SNAPS.length - 1)] || "peek";
  const snapCycle = (s) => SNAPS[(SNAPS.indexOf(s) + 1) % SNAPS.length];
  // a drag ends: a flick (over 0.5 px/ms) moves one step that way, else the snap height nearest the sheet's height
  function snapAfterDrag(px, heights, vel, from) {
    if (vel < -0.5) return snapStep(from, 1);
    if (vel > 0.5) return snapStep(from, -1);
    let best = "peek", bd = Infinity; for (const s of SNAPS) { const d = Math.abs(heights[s] - px); if (d < bd) { bd = d; best = s; } } return best;
  }
  // 2.8.1 phone sheet: a new card opens at peek (a short strip: the map and its top stay in view); a new leaf takes a full
  // sheet back to peek; half stays half (the visitor chose it); closing drops to peek. Events: show | drop | hide.
  const snapOn = (ev, s) => ev === "show" || ev === "hide" ? "peek" : ev === "drop" ? (s === "full" ? "peek" : SNAPS.includes(s) ? s : "peek") : s;
  // address fold: the pill shows the drop's label, else keeps what it had; a pointer that moved over 8 px is a drag (folds),
  // under that a tap (does not fold)
  const pillLabel = (label, prev) => label ? String(label) : (prev || "Search an address");
  const isDrag = (dx, dy) => Math.hypot(dx, dy) > 8;
  // accuracy of monthly flows: filled in by build_pages.py from the methods page's version history (the page data has no copy)
  const ACC = /*{{ACC}}*/null;
  const csvCell = (x) => { const s = x === null || x === undefined ? "" : String(x); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const r4 = (x) => (isFinite(x) ? +(+x).toPrecision(4) : "");
  const CMS = 0.0283168, MPS = 0.3048;
  // Science numbers for one stream segment, each with its unit, the formula with this stream's numbers and the source.
  // V is worked out again here from the same formula the engine uses (engine.js computeFlow); the node test checks it equals state.V.
  function streamSci(W, seg, f) {
    const D = W.D, S = W.S, st = W.state, m = st.monthUsed || st.month, M = (W.MONTHS || [])[m - 1] || "this month";
    const q = st.Q[seg], v = st.V[seg];
    const q0 = D.q[seg][m] || D.q[seg][0] || 0.01, v0 = D.v[seg][m] || D.v[seg][0] || 0.5;
    const ratio = q / q0, bHigh = (D.valid && D.valid.bHigh) || 0.34, b = ratio <= 1 ? 0.34 : bHigh;
    const vCalc = Math.min(Math.max(v0 * Math.pow(ratio, b), 0.1), 9);
    const G = D.gauges[S.g[seg]] || {}, live = st.live[G.id], at = st.liveAt[G.id], dy = W.doy ? W.doy() : null;
    const p50 = G.p50 && dy !== null ? G.p50[dy] : null, nrm = G.n && G.n[m] > 0 ? G.n[m] : null;
    const tr = W.travel ? W.travel(seg, f || 0) : { ms: [] }; const ms = tr.ms || [];
    const name = (D.names && D.names[S.n[seg]]) || "Unnamed stream";
    const rows = [
      { k: "stream", label: "Stream", value: name, unit: "", alt: `segment ${seg}, order ${S.o[seg]}`, altUnit: "", formula: "", source: "USGS NHDPlus stream lines" },
      { k: "discharge", label: "Discharge", value: r4(q), unit: "cfs", alt: r4(q * CMS), altUnit: "m3/s",
        formula: `EROM ${M} mean here ${r4(q0)} cfs; flow now = ${ratio.toFixed(3)} x that, re-based on USGS ${G.id || "-"} (${live > 0 ? `reading ${r4(live)} cfs` : nrm ? `normal ${r4(nrm)} cfs` : "no reading"}) and the streams above${st.mult !== 1 ? `, then x ${st.mult} on the flow slider` : ""}. Each step: Sources and dates on the stream card.`,
        source: "USGS NHDPlus V2 EROM monthly flow (1971-2000); USGS Water Data API (live, provisional)" },
      { k: "speed", label: "Mean speed", value: r4(v), unit: "ft/s", alt: r4(v * MPS), altUnit: "m/s",
        formula: `V = V_EROM x (Q / Q_EROM)^b = ${v0.toFixed(3)} x ${ratio.toFixed(3)}^${b} = ${vCalc.toFixed(3)} ft/s, kept within 0.1 to 9 ft/s; b = 0.34 at or below EROM flow, ${bHigh} above (fitted to storm peaks)`,
        source: "USGS NHDPlus V2 EROM velocity; exponent from calibrate.py (Methods)" },
      { k: "gauge", label: "Gauge this stream is scaled from", value: G.id ? `USGS ${G.id}` : "none", unit: "", alt: G.name || "", altUnit: "", formula: "", source: "USGS Water Data API" },
      { k: "live", label: "Gauge reading", value: live > 0 ? r4(live) : "", unit: "cfs", alt: live > 0 ? r4(live * CMS) : "", altUnit: "m3/s",
        formula: at ? `reading at ${at.toISOString ? at.toISOString() : at}` : "no reading loaded", source: "USGS Water Data API, provisional" },
      { k: "p50", label: "Daily median for this date (50th percentile)", value: p50 > 0 ? r4(p50) : "", unit: "cfs", alt: p50 > 0 ? r4(p50 * CMS) : "", altUnit: "m3/s",
        formula: `median of the daily means for this calendar day${G.yrs ? `, ${G.yrs}` : ""}`, source: "USGS daily statistics" },
      { k: "pctmed", label: "Reading as % of daily median", value: live > 0 && p50 > 0 ? Math.round(100 * live / p50) : "", unit: "%", alt: "", altUnit: "",
        formula: live > 0 && p50 > 0 ? `100 x ${r4(live)} / ${r4(p50)}` : "needs a reading and a median", source: "from the two rows above" },
      { k: "normal", label: `Normal ${M} mean at the gauge`, value: nrm ? r4(nrm) : "", unit: "cfs", alt: nrm ? r4(nrm * CMS) : "", altUnit: "m3/s",
        formula: `mean of ${M} monthly means, ${G.nw || "1991-2020"}`, source: "USGS (and OWRD for small streams) monthly records" },
      { k: "range", label: "Speed spread at the gauge (10th to 90th percentile, model / measured)", value: G.rg ? `${G.rg[0]} to ${G.rg[1]}` : "", unit: "", alt: "", altUnit: "",
        formula: "one gauge's own spread; the range on travel times uses the shares below", source: "USGS field measurements of water speed (Methods, model check)" },
      { k: "share", label: "Range of a travel time on this stream (share of the time)", value: `${W.RG(seg)[0]} to ${W.RG(seg)[1]}`, unit: "", alt: "", altUnit: "",
        formula: "0.72 to 1.09 where the river drains 2,000 square km or more, 0.61 to 2.75 elsewhere", source: "USGS speeds at single spots, not timed trips (Methods, travel time)" },
    ];
    for (const x of [ms[0], ms.length > 1 ? ms[ms.length - 1] : null]) if (x) rows.push({ k: "time", label: `Water reaches ${x.label} in`, value: r4(x.t / 3600), unit: "hours",
      alt: `${r4(Math.min(x.tl, x.t) / 3600)} to ${r4(Math.max(x.th, x.t) / 3600)}`, altUnit: "hours, range",
      formula: "t = sum over the streams below of length / V (time in a reservoir not counted); range: each stream's time x its two shares above, added up",
      source: "NHDPlus V2 lengths; speeds above" });
    return { seg, name, rows, vCalc, v, q, ratio, b };
  }
  function streamRows(W, seg, f) {
    const s = streamSci(W, seg, f);
    return [[`# ${W.D.name} watershed, one stream, Science view. Downloaded ${new Date().toISOString()}. Estimates from a model, not measurements, except the gauge rows.`],
      ["quantity", "value", "unit", "value_other_units", "other_unit", "formula", "source"], ...s.rows.map((r) => [r.label, r.value, r.unit, r.alt, r.altUnit, r.formula, r.source])];
  }
  function routeRows(W) {
    const pts = W.leafPoints ? W.leafPoints() : []; if (!pts.length) return null;
    const rows = [[`# ${W.D.name} watershed leaf route, Science view. Downloaded ${new Date().toISOString()}. Estimates only; we found no timed trip on these rivers to check them against.`],
      ["part", "distance_km", "lat", "lon", "elevation_m", "stream", "stream_order", "discharge_cfs", "discharge_m3s", "speed_ft_s", "speed_m_s", "hours_from_drop"]];
    for (const p of pts) rows.push([p.part, p.d.toFixed(3), p.lat.toFixed(6), p.lon.toFixed(6), (+p.h).toFixed(1), p.name, p.order,
      p.q === "" ? "" : r4(p.q), p.q === "" ? "" : r4(p.q * CMS), p.v === "" ? "" : (+p.v).toFixed(3), p.v === "" ? "" : (p.v * MPS).toFixed(3), (p.t / 3600).toFixed(3)]);
    return rows;
  }
  function gaugeRows(W) {
    const D = W.D, st = W.state, m = st.monthUsed || st.month, dy = W.doy ? W.doy() : null;
    const rows = [[`# ${D.name} watershed stream gauges, Science view. Downloaded ${new Date().toISOString()}. Live readings are provisional.`],
      ["usgs_id", "name", "lat", "lon", "reading_cfs", "reading_m3s", "reading_time", "daily_median_cfs", "percent_of_daily_median", "normal_month_cfs", "normal_period", "record_years", "speed_p10", "speed_p90", "inside_watershed", "source"]];
    for (const G of D.gauges) {
      const q = st.live[G.id], at = st.liveAt[G.id], p50 = G.p50 && dy !== null ? G.p50[dy] : null, n = G.n && G.n[m] > 0 ? G.n[m] : "";
      const ll = W.uvToLonLat ? W.uvToLonLat(G.u, G.v) : ["", ""];
      rows.push([G.id, G.name, ll[1] === "" ? "" : (+ll[1]).toFixed(5), ll[0] === "" ? "" : (+ll[0]).toFixed(5), q > 0 ? q : "", q > 0 ? r4(q * CMS) : "", at && at.toISOString ? at.toISOString() : "",
        p50 > 0 ? p50 : "", q > 0 && p50 > 0 ? Math.round(100 * q / p50) : "", n, G.nw || "", G.yrs || "", G.rg ? G.rg[0] : "", G.rg ? G.rg[1] : "", G.inShed === false ? "no" : "yes",
        "USGS Water Data API (readings); USGS daily statistics (median)"]);
    }
    return rows;
  }
  // accuracy lines: the page's own validation numbers (D.valid) and the monthly-mean check from the methods page (ACC)
  function accLines(D, acc) {
    const out = [], pc = (x) => `${Math.round(x * 100)}%`;
    if (acc) out.push({ what: "Monthly flows", text: `against ${acc.n} measured monthly means (${acc.what || "USGS and OWRD"}): median error ${acc.medErr}%, within a factor of 2 for ${acc.within2}%`, source: `Methods, version ${acc.ver} history` });
    const FT = D && D.valid && D.valid.flow;
    if (FT && FT.all && FT.all.between && FT.all.noUp) {
      out.push({ what: "Daily flow between gauges", text: `median error ${pc(FT.all.between.E.medErr)} at ${FT.all.between.n} gauges hidden one at a time (${FT.years})`, source: "flow_test.py (Methods, flow check)" });
      out.push({ what: "Daily flow with no gauge upstream", text: `median error ${pc(FT.all.noUp.F.medErr)} at ${FT.all.noUp.n} gauges (${FT.years})`, source: "flow_test.py (Methods, flow check)" });
    }
    const C = D && D.valid && D.valid.calSpeed;
    if (C) out.push({ what: "Water speed", text: `model / measured median ${C.median}; within 1.5 times for ${C.within_1_5}%, within 2 times for ${C.within_2}% of ${(D.valid.nSpeed || C.n).toLocaleString("en-US")} measurements`, source: "USGS field measurements (Methods, model check)" });
    return out;
  }
  const NOTE1 = "Times are estimates. We found no timed trip on these rivers to check them against.";
  const noteText = (acc) => acc ? `${NOTE1} In ${acc.within2}% of ${acc.n} checks, the monthly flow estimate was between half and twice the measured flow. The formula and source of every number are in Science view.`
    : `${NOTE1} The formula and source of every number are in Science view.`;
  const KEYS = [["?", "color key and this help"], ["/", "search an address"], ["1", "Standard view"], ["2", "Science view"], ["3", "Play view"], ["s", "Settings"], ["e", "Explore (Play)"],
    ["c", "close the stream card"], ["m", "go to the map (then arrow keys move it, Enter drops a leaf)"], ["p", "fold the side panel, or resize the bottom sheet"]];
  const L = { MODES, SNAPS, pick, layFor, readMode, writeMode, firstMode, snapStep, snapCycle, snapAfterDrag, snapOn, pillLabel, isDrag, ACC, toCSV, csvCell, streamSci, streamRows, routeRows, gaugeRows, accLines, noteText, KEYS };
  window.__shell = L;
  const doc = typeof document !== "undefined" ? document : null;
  if (!doc || !doc.getElementById || !doc.getElementById("map")) return;   // not a map page (or the node test): logic only

  // ---------- page ----------
  const $ = (i) => doc.getElementById(i), H = doc.documentElement, esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const mk = (tag, id, cls) => { const e = doc.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; return e; };
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } return null; };
  const W = () => window.__shed || null, playOk = () => !!window.__play;
  const mq = (q) => !!(window.matchMedia && matchMedia(q).matches);
  let mode = firstMode(location.hash, store("wsMode"), playOk()), shell = null, lay = null, started = false;
  const fire = (t, d) => { try { window.dispatchEvent(new CustomEvent(t, { detail: d })); } catch (e) { /* old browser */ } };

  // dock: view switch, help, side-sheet fold
  const dock = mk("div", "shdock"); dock.setAttribute("role", "toolbar"); dock.setAttribute("aria-label", "View");
  dock.innerHTML = `<div class="shmodes" role="group" aria-label="View">${MODES.map((m) => `<button type="button" data-mode="${m}" aria-pressed="false">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}</div>` +
    `<button type="button" id="shfold" aria-expanded="true" aria-label="Hide panel">Hide</button><button type="button" id="shhelpbtn" aria-haspopup="dialog" aria-label="Color key and help">?</button>`;
  doc.body.appendChild(dock);
  const hdr = doc.querySelector("header.top"); if (hdr && !hdr.id) hdr.id = "shside";
  if (hdr) $("shfold").setAttribute("aria-controls", hdr.id);
  // a press on the view already shown says it again (wsmode with again: true), so play.js reopens a closed Play panel:
  // on a sheet layout the dock is the one way into Play
  dock.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.mode === mode && started) fire("wsmode", { mode, again: true }); else pressMode(b.dataset.mode); }));
  // help dialog
  const help = mk("dialog", "shhelp"); help.setAttribute("aria-labelledby", "shhelpt");
  doc.body.appendChild(help);
  function drawHelp(kind) {
    const on = store("wsKeys") !== "0";
    // 2.10.0: the color key comes first, from the map's own list of what it is drawing (engine.js mapKey)
    const key = W() && W().mapKey ? W().mapKey() : [], st = W() ? W().state : {}, off = [["canals", "irrigation canals (violet)"], ["contours", "height lines (tan)"], ["cities", "city limits (white dashes)"]].filter(([k]) => !st[k] && ((W().D || {})[k] || []).length !== 0).map((x) => x[1]);
    const sw = (k) => { const g = k.c.length > 1 ? `linear-gradient(90deg,${k.c.join(",")})` : k.dash ? `repeating-linear-gradient(90deg,${k.c[0]} 0 .4rem,transparent .4rem .65rem)` : k.c[0]; return `<span class="sw${k.fill ? " fill" : ""}" aria-hidden="true" style="background:${esc(g)}${k.edge ? `;outline:.15rem solid ${esc(k.edge)}` : ""}"></span>`; };
    const legend = kind === "colors"; help.classList.toggle("legend", legend);
    const keyList = `<ul class="shkey">${key.map((k) => `<li>${sw(k)}<span>${esc(k.t)}</span></li>`).join("")}</ul>`, head = (t) => `<div class="dlghead"><h2 id="shhelpt">${t}</h2><button type="button" id="shhelpx">Close</button></div>`;
    // "Colors" is a legend and nothing more; "?" is the help
    if (legend) help.innerHTML = `${head("Map colors")}${keyList}<button type="button" id="shlayers">More map layers</button>`;
    else help.innerHTML = `${head("Help")}
      ${key.length ? `<h3 class="sub">Colors on the map now</h3>${keyList}<p class="small">${off.length ? `Off now, in Settings: ${off.join(", ")}. ` : ""}Other layers you turn on there add their own colors; each layer's note says what they mean.</p>` : ""}
      <h3 class="sub">Views</h3>
      <p><b>Standard</b>: the answer in plain words.</p><p><b>Science</b>: units, gauge numbers, accuracy checks, the formula and source of each number, and CSV downloads.</p><p><b>Play</b>: games, the flythrough and Explore${playOk() ? "" : " (not on this copy of the page)"}.</p><p class="small">The view is kept in the page link and remembered on this device.</p>
      <h3 class="sub">Moving the map</h3>
      <p>The map follows the leaf until you move it. "Follow the leaf" turns that back on. "See the whole trip" shows the whole path to the Pacific${(W() && W().D.key) === "rogue" ? "" : ", on the Rogue River map, which has a link back"}.</p>
      <p>The leaf's path is the pink line with a white edge. Dashes are the run downhill to the first stream.</p>
      <p>${lay === "sheet" ? "Drag the handle of the card at the bottom to make it taller or shorter." : lay === "side" ? "\"Hide\" folds the side panel away." : "Point at a stream to read its name and flow."}</p>
      <details><summary>Keyboard shortcuts${on ? "" : " (off)"}</summary>
      <dl class="facts">${KEYS.map(([k, t]) => `<div><dt><kbd>${esc(k)}</kbd></dt><dd>${esc(t)}</dd></div>`).join("")}</dl>
      <p class="small">Shortcuts work when the cursor is not in a text box. Esc closes this box.</p>
      <div class="row"><button type="button" id="shkeys" aria-pressed="${on}">Single-key shortcuts ${on ? "on" : "off"}</button></div></details>`;
    $("shhelpx").addEventListener("click", () => help.close());
    if (legend) $("shlayers").addEventListener("click", () => { help.close(); const p = $("panel"), t = $("paneltoggle"); if (p && p.hidden && t) t.click(); if (L.setTab) L.setTab("map"); });
    else $("shkeys").addEventListener("click", () => { store("wsKeys", on ? "0" : "1"); drawHelp(); help.querySelector("details").open = true; $("shkeys").focus(); });
  }
  const openHelp = (kind) => { drawHelp(kind); if (help.showModal) { if (!help.open) help.showModal(); } else help.setAttribute("open", ""); };
  $("shhelpbtn").addEventListener("click", () => openHelp()); help.addEventListener("click", (e) => { if (e.target === help && help.classList.contains("legend")) help.close(); }); L.openHelp = openHelp;

  // sheet (phone, upright tablet): #cardwrap is the sheet; #shgrip its handle
  const cw = $("cardwrap");
  const grip = mk("button", "shgrip"); grip.type = "button";
  const sci = mk("section", "shsci"); sci.setAttribute("aria-label", "Science view");
  const note = mk("p", "shnote", "small");
  let snap = "peek";
  const lowPx = () => parseFloat(H.style.getPropertyValue("--shlow")) || 0;          // the height the answer (time, range, way) needs on the low card (measure(), below)
  const snapPx = () => { const vh = innerHeight; return { peek: Math.min(Math.max(6.5 * rem(), lowPx()), vh * 0.34), half: vh * 0.36, full: vh * 0.86 }; };
  const rem = () => parseFloat(getComputedStyle(H).fontSize) || 16;
  function setSnap(s) {
    snap = SNAPS.includes(s) ? s : "peek"; if (!cw) return; cw.dataset.snap = snap;
    grip.setAttribute("aria-label", `Details sheet, ${snap === "peek" ? "small" : snap === "half" ? "half open" : "full"}. Press to resize; arrow keys up and down.`);
    grip.setAttribute("aria-expanded", String(snap !== "peek"));
  }
  if (cw) {
    const head = mk("div", null, "shhead"); head.appendChild(grip); const cx = $("cardclose"); if (cx && cx.parentNode === cw) head.appendChild(cx);
    cw.insertBefore(head, cw.firstChild); const sp = $("spotbox"); cw.insertBefore(note, sp || null); cw.appendChild(sci);
    grip.setAttribute("aria-controls", cw.id); setSnap("peek");
    grip.addEventListener("click", () => { if (!drag.moved) setSnap(snapCycle(snap)); });
    grip.addEventListener("keydown", (e) => {
      const to = e.key === "ArrowUp" ? snapStep(snap, 1) : e.key === "ArrowDown" ? snapStep(snap, -1) : e.key === "Home" ? "peek" : e.key === "End" ? "full" : null;
      if (to) { e.preventDefault(); setSnap(to); }
    });
    // drag the handle: the sheet follows the finger, then snaps (a flick goes one step)
    const drag = { on: false, moved: false };
    grip.addEventListener("pointerdown", (e) => {
      if (lay !== "sheet") return; drag.on = true; drag.moved = false; drag.y0 = e.clientY; drag.h0 = cw.getBoundingClientRect().height; drag.t = performance.now(); drag.y = e.clientY; drag.v = 0;
      try { grip.setPointerCapture(e.pointerId); } catch (x) { /* synthetic event */ }
    });
    grip.addEventListener("pointermove", (e) => {
      if (!drag.on) return; const dy = e.clientY - drag.y0; if (Math.abs(dy) > 6) drag.moved = true;
      const t = performance.now(); if (t > drag.t) { drag.v = (e.clientY - drag.y) / (t - drag.t); drag.t = t; drag.y = e.clientY; }
      if (drag.moved) cw.style.blockSize = `${Math.max(48, Math.min(innerHeight * 0.9, drag.h0 - dy))}px`;
    });
    const end = () => {
      if (!drag.on) return; drag.on = false;
      if (drag.moved) { const px = cw.getBoundingClientRect().height; cw.style.blockSize = ""; setSnap(snapAfterDrag(px, snapPx(), drag.v, snap)); setTimeout(() => { drag.moved = false; }, 0); }
    };
    grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
    // keyboard focus moving into a sheet at peek opens it, so the focused control is on screen
    cw.addEventListener("focusin", (e) => { if (lay === "sheet" && snap === "peek" && e.target !== grip) setSnap("half"); });
    // a new card opens the sheet at peek (2.8.1; was half); closing it drops back to peek
    let wasHidden = cw.hidden;
    new MutationObserver(() => { if (wasHidden && !cw.hidden) setSnap(snapOn("show", snap)); if (!wasHidden && cw.hidden) setSnap(snapOn("hide", snap)); wasHidden = cw.hidden; }).observe(cw, { attributes: true, attributeFilter: ["hidden"] });
  }
  // a new leaf (search, list pick, map tap, roof, shared link) takes a full sheet back to peek, so the map is in view
  // (2.8.1; was half); card updates while the leaf travels keep the size the visitor chose
  const dropSnap = () => { if (lay !== "sheet") return; setSnap(snapOn("drop", snap)); if (cw) cw.scrollTop = 0; };   // and from the top of the new card
  // one sheet at a time: on a sheet layout, a map tap or a search closes Settings and Explore so the stream card takes their
  // place (shell.css hides the card while one of them is open). The Play panel stays: its games are played by tapping the map.
  function sheetTake() {
    if (lay !== "sheet") return;
    const p = $("panel"), pc = $("panelclose"); if (p && !p.hidden) { if (pc) pc.click(); else p.hidden = true; }
    const x = $("xpanel"), xb = $("xbtn"); if (x && !x.hidden && xb) xb.click();
  }
  // ---------- address fold (2.8.1): the MapLibre pages' markup and rules (engine-ml.js foldAddr / openAddr) ----------
  // The search card folds to the pill (address and a pencil) on every leaf drop that carries a label (search hit, list pick,
  // Drop leaf, Use my location, a shared link, tour and roof drops) and on every map drag, pinch or two-finger turn while it is
  // open. On a phone a map tap that drops a leaf folds it too (2.10.0: with the card open the map kept 39% of the screen); on
  // tablets and computers a plain map tap does not fold. The input is blurred (a phone keyboard closes) and focus that was in the card moves
  // to the pill. The pill opens the card again with the cursor in the search box. The leaf status and clock lines are in the
  // card, so they fold away too; a tap outside the watershed (a message, no leaf) opens the card again, without the keyboard.
  // Without this file the pill stays hidden and the card stays open. MapLibre pages fold by themselves (window.__addr).
  const aBar = $("addrbar"), aCard = $("addrcard"), aPill = $("addrpill"), aPillT = $("addrpilltext");
  let foldAddr = () => {}, openAddr = () => {}, tapPending = false, fingers = false;          // fingers: more than one was down in this press
  if (aBar && aCard && aPill && !window.__addr) {
    foldAddr = (label) => {
      if (aPillT) aPillT.textContent = pillLabel(label, aPillT.textContent);
      if (aCard.hidden) return;
      const had = aCard.contains(doc.activeElement), q = $("q"), r = $("results");
      if (q) q.blur(); if (r) r.innerHTML = "";
      aCard.hidden = true; aPill.hidden = false; aBar.classList.add("folded"); aPill.setAttribute("aria-expanded", "false");
      if (had) aPill.focus({ preventScroll: true });   // keyboard users land on the pill; a button raises no phone keyboard
    };
    openAddr = (focus) => {
      aCard.hidden = false; aPill.hidden = true; aBar.classList.remove("folded"); aPill.setAttribute("aria-expanded", "true");
      const q = $("q"); if (focus !== false && q) { q.focus(); q.select(); }
    };
    aPill.addEventListener("click", () => openAddr());
    const ls = $("leafstatus");
    // a map tap marks itself before the engine's own pointerup runs (capture phase on window) and only until that event is
    // done (setTimeout 0); a drop clears it (its hook runs before the observer, which is a microtask), so only a tap that
    // wrote a message without dropping a leaf opens the card; leaf-travel messages never do
    addEventListener("pointerup", (e) => { const a = tapAt[e.pointerId]; if (e.target && e.target.id === "map" && a && !fingers && !isDrag(e.clientX - a[0], e.clientY - a[1])) { tapPending = true; setTimeout(() => { tapPending = false; }, 0); } }, true);
    if (ls && window.MutationObserver) new MutationObserver(() => { if (tapPending && aCard.hidden && ls.textContent) { tapPending = false; openAddr(false); } }).observe(ls, { childList: true, characterData: true, subtree: true });
    window.__addr = { fold: foldAddr, open: openAddr };
  }
  const tapAt = {};
  if ($("map")) {
    $("map").addEventListener("pointerdown", (e) => { tapAt[e.pointerId] = [e.clientX, e.clientY]; fingers = Object.keys(tapAt).length > 1; });
    $("map").addEventListener("pointerup", (e) => { const a = tapAt[e.pointerId]; delete tapAt[e.pointerId]; if (a && Object.keys(tapAt).length === 0 && Math.hypot(e.clientX - a[0], e.clientY - a[1]) < 8) sheetTake(); });
    addEventListener("pointercancel", (e) => { delete tapAt[e.pointerId]; }); addEventListener("pointerup", (e) => { delete tapAt[e.pointerId]; });   // ended elsewhere: forget it
    $("map").addEventListener("pointermove", (e) => { const a = tapAt[e.pointerId]; if (a && aCard && !aCard.hidden && isDrag(e.clientX - a[0], e.clientY - a[1])) foldAddr(); });   // drag, pinch, turn
  }
  if ($("searchform")) $("searchform").addEventListener("submit", () => sheetTake());
  if ($("results")) $("results").addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("button")) sheetTake(); });

  // ---------- shells ----------
  function measure() {
    const w = innerWidth, h = innerHeight, coarse = mq("(pointer: coarse)"), narrow = mq("(max-width: 40em)");
    const s = pick(w, h, coarse, narrow); return { shell: s, lay: layFor(s, w, h) };
  }
  let lastMap = "";
  function nudge() { const c = $("map"); const k = c ? `${c.clientWidth}x${c.clientHeight}` : ""; if (k !== lastMap) { lastMap = k; window.dispatchEvent(new Event("resize")); } }
  function applyShell() {
    const m = measure(); if (m.shell === shell && m.lay === lay) return;
    const changed = m.shell !== shell; shell = m.shell; lay = m.lay;
    H.dataset.shell = shell; H.dataset.lay = lay;
    if (lay !== "side") delete H.dataset.fold; drawFold(); measureTop();
    if (changed && started) fire("wsshell", { shell });
    requestAnimationFrame(nudge);    // the map's box may have changed: the engine sizes its canvas on "resize"
  }
  // desktop: where the side panel's own boxes end, the shortened answer included (Settings and Explore start there): --shtop on <html>
  function measureTop() {
    if (lay === "sheet" && hdr) {   // phone: where the top card ends (the race and plume read-outs go just under it): --shtopS
      let b = 0; for (const c of hdr.children) { if (c === cw || !c.offsetHeight) continue; b = Math.max(b, c.getBoundingClientRect().bottom); }
      H.style.setProperty("--shtopS", `${Math.round(Math.min(b, innerHeight * 0.5))}px`); return;
    }
    if (lay !== "fixed" || !hdr) return;
    let b = 0; for (const c of hdr.children) { if (!c.offsetHeight) continue; b = Math.max(b, c.offsetTop + c.offsetHeight); }   // content height, not moved by scrolling
    H.style.setProperty("--shtop", `${Math.round(Math.min(hdr.getBoundingClientRect().top + b + 8, innerHeight * 0.6))}px`);
  }
  if (hdr && window.ResizeObserver) { const ro = new ResizeObserver(() => measureTop()); const obs = () => { for (const c of hdr.children) ro.observe(c); }; obs(); new MutationObserver(() => { obs(); measureTop(); }).observe(hdr, { childList: true }); }
  function drawFold() {
    const f = H.dataset.fold === "1", b = $("shfold"); b.textContent = f ? "Show" : "Hide"; b.setAttribute("aria-label", f ? "Show panel" : "Hide panel"); b.setAttribute("aria-expanded", String(!f));
    if (hdr) { if (f) hdr.setAttribute("inert", ""); else hdr.removeAttribute("inert"); }
  }
  function toggleFold() { if (lay !== "side") return; if (H.dataset.fold === "1") delete H.dataset.fold; else H.dataset.fold = "1"; drawFold(); requestAnimationFrame(nudge); }
  $("shfold").addEventListener("click", toggleFold);
  addEventListener("resize", applyShell); addEventListener("orientationchange", applyShell);
  for (const q of ["(pointer: coarse)", "(max-width: 40em)", "(orientation: portrait)"]) { try { const l = matchMedia(q); (l.addEventListener ? l.addEventListener("change", applyShell) : l.addListener(applyShell)); } catch (e) { /* no matchMedia */ } }
  if (window.ResizeObserver && $("map")) new ResizeObserver(() => nudge()).observe($("map"));   // play.js hides the side panel while flying

  // ---------- modes ----------
  let srcWas = null;
  // a visitor's own press on Standard or Science shows that view, so Settings or Explore over it closes
  function pressMode(m) { const f = doc.activeElement; if (m !== "play") for (const [p, x] of [["panel", "panelclose"], ["xpanel", "xclose"]]) if ($(p) && !$(p).hidden && $(x)) $(x).click(); setMode(m); if (f && f.focus) f.focus(); }
  function setMode(m, how) {
    if (!MODES.includes(m) || (m === "play" && !playOk())) m = "standard";
    const changed = m !== mode; mode = m; H.dataset.mode = mode;
    if (!how || !how.noStore) store("wsMode", mode);
    if (!how || !how.noHash) { const nh = writeMode(location.hash, mode); if (nh !== location.hash && !(nh === "" && !location.hash)) { try { history.replaceState(history.state, "", location.pathname + location.search + nh); } catch (e) { /* file:// may refuse */ } } }
    dock.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    const w = W();
    if (w && w.state) {   // Science opens "Sources and dates" on the card (the formula and source of each number); leaving puts it back
      if (mode === "science") { if (srcWas === null) srcWas = !!w.state.srcOpen; w.state.srcOpen = true; }
      else if (srcWas !== null) { w.state.srcOpen = srcWas; srcWas = null; }
      const d = $("card") && $("card").querySelector("details.srcs"); if (d) d.open = !!w.state.srcOpen;
    }
    drawSci();
    if (changed && started) fire("wsmode", { mode });
  }
  // the drop hook of extras.js writes #at=lat,lon over the hash: put mode= back (replaceState only, so play.js sees no hashchange)
  function keepHash() { if (mode !== "standard" && readMode(location.hash) !== mode) { try { history.replaceState(history.state, "", location.pathname + location.search + writeMode(location.hash, mode)); } catch (e) { /* file:// */ } } }
  addEventListener("hashchange", () => { const m = readMode(location.hash); if (m && m !== mode) setMode(m, { noHash: true }); });

  // ---------- Science panel and Standard note ----------
  const n2 = (x, u) => x === "" || x === null || x === undefined ? "" : `${typeof x === "number" ? x.toLocaleString("en-US") : esc(x)}${u ? " " + esc(u) : ""}`;
  function save(name, rows) {
    const a = doc.createElement("a"); a.href = URL.createObjectURL(new Blob([toCSV(rows)], { type: "text/csv" })); a.download = name;
    doc.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  const stamp = () => { const d = new Date(); return `${d.getMonth() + 1} ${d.getDate()} ${String(d.getFullYear()).slice(2)}`; };
  let sciKey = "";
  function drawSci(force) {
    if (!note.firstChild) note.innerHTML = `<p>${esc(NOTE1)}</p><details><summary>How accurate are they?</summary><p>${esc(noteText(ACC).slice(NOTE1.length + 1))}</p></details>`;
    if (mode !== "science") return;
    const w = W(); const st = w && w.state; const seg = st && st.cardSeg !== undefined && cw && !cw.hidden ? st.cardSeg : -1;
    const key = [seg, st && st.cardF, st && st.mult, st && st.liveOk, st && Object.keys(st.live || {}).length, st && st.leaf ? 1 : 0, st && st.monthUsed, st && st.liveTime, st && st.past ? 1 : 0].join("|");
    if (!force && key === sciKey && sci.childElementCount) return; sciKey = key;
    if (!w || !w.D || !st) { sci.innerHTML = `<h2>Science view</h2><p class="small">The map engine is not running on this page, so there are no numbers to show.</p>`; return; }
    let html = `<h2>Science view</h2>`;
    if (seg >= 0) {
      let s = null; try { s = streamSci(w, seg, st.cardF); } catch (e) { s = null; }
      if (s) html += `<h3 class="sub">This stream: numbers, formula and source</h3><div class="shtab" role="region" aria-label="This stream" tabindex="0"><table><thead><tr><th scope="col">Quantity</th><th scope="col">Value</th><th scope="col">Formula and source</th></tr></thead><tbody>` +
        s.rows.map((r) => `<tr><th scope="row">${esc(r.label)}</th><td>${n2(r.value, r.unit)}${r.alt !== "" ? `<br><span class="small">${n2(r.alt, r.altUnit)}</span>` : ""}</td><td>${r.formula ? esc(r.formula) + "<br>" : ""}<span class="small">${esc(r.source)}</span></td></tr>`).join("") + `</tbody></table></div>`;
    } else html += `<p class="small">Tap or click a stream (or drop a leaf) for its numbers, formula and source.</p>`;
    const g = gaugeRows(w).slice(2);
    html += `<h3 class="sub">Gauges on this page (${g.length})</h3><div class="shtab" role="region" aria-label="Gauges" tabindex="0"><table><thead><tr><th scope="col">USGS gauge</th><th scope="col">Reading</th><th scope="col">Daily median, this date</th><th scope="col">% of median</th><th scope="col">Normal this month</th></tr></thead><tbody>` +
      g.map((r) => `<tr><th scope="row">${esc(r[0])}<br><span class="small">${esc(r[1])}</span></th><td>${r[4] !== "" ? `${n2(r[4], "cfs")}<br><span class="small">${n2(r[5], "m3/s")}</span>` : "no reading"}</td><td>${n2(r[7], "cfs")}</td><td>${n2(r[8], r[8] === "" ? "" : "%")}</td><td>${n2(r[9], "cfs")}${r[10] ? `<br><span class="small">${esc(r[10])}</span>` : ""}</td></tr>`).join("") +
      `</tbody></table></div><p class="small">Readings: USGS Water Data API, live and provisional. Daily median: the 50th percentile of the gauge's daily means for this calendar day (USGS daily statistics). Normal: mean of this month's monthly means over the period shown.</p>`;
    const acc = accLines(w.D, ACC), mh = doc.querySelector('a[href*="methods"]');
    html += `<h3 class="sub">Accuracy log</h3><ul class="shacc">${acc.map((a) => `<li><b>${esc(a.what)}:</b> ${esc(a.text)}. <span class="small">${esc(a.source)}</span></li>`).join("")}</ul>` +
      (mh ? `<p class="small"><a href="${esc(mh.getAttribute("href"))}">Methods: how each number is made and checked</a></p>` : "");
    html += `<h3 class="sub">Download (CSV)</h3><div class="row"><button type="button" id="shcsvs"${seg >= 0 ? "" : " disabled"}>This stream</button><button type="button" id="shcsvr"${st.leaf ? "" : " disabled"}>Leaf route</button><button type="button" id="shcsvg">Gauges</button></div>`;
    sci.innerHTML = html;
    const nm = w.D.name;
    $("shcsvs").addEventListener("click", () => { if (st.cardSeg !== undefined) save(`Watershed ${nm} stream science ${stamp()}.csv`, streamRows(w, st.cardSeg, st.cardF)); });
    $("shcsvr").addEventListener("click", () => { const r = routeRows(w); if (r) save(`Watershed ${nm} leaf route science ${stamp()}.csv`, r); });
    $("shcsvg").addEventListener("click", () => save(`Watershed ${nm} gauges science ${stamp()}.csv`, gaugeRows(w)));
  }
  if ($("card")) new MutationObserver(() => { if (mode === "science") { const w = W(), d = $("card").querySelector("details.srcs"); if (d && w && w.state && !d.open) d.open = true; drawSci(); } }).observe($("card"), { childList: true });
  if (cw) new MutationObserver(() => drawSci()).observe(cw, { attributes: true, attributeFilter: ["hidden"] });
  setInterval(() => { if (mode === "science" && !doc.hidden) drawSci(); }, 5000);   // live readings arrive after load

  // ---------- desktop hover readouts: gauges (projected) and streams (nearest drawn point on screen) ----------
  const tip = mk("div", "shtip"); tip.setAttribute("aria-hidden", "true"); tip.hidden = true; ($("stage") || doc.body).appendChild(tip);
  let proj = null, projKey = "";
  function project(w) {
    const c = $("map"), cam = w.camera, D = w.D; if (!cam || !window.THREE || !D || !w.XY) return null;
    const k = cam.matrixWorld.elements.join(",") + cam.projectionMatrix.elements[0] + c.clientWidth + "x" + c.clientHeight;
    if (k === projKey && proj) return proj; projKey = k;
    const v = new THREE.Vector3(), cwid = c.clientWidth, chei = c.clientHeight, vex = D.vex, n = w.XY.length / 2;
    const at = (u, vv, lift) => { v.set((u - 0.5) * D.wkm, w.heightUV(u, vv) / 1000 * vex + (lift || 0), (vv - 0.5) * D.hkm).project(cam); return v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 ? [(v.x + 1) / 2 * cwid, (1 - v.y) / 2 * chei] : null; };
    const pts = new Float32Array(n * 2).fill(NaN);
    for (let i = 0; i < n; i++) { const p = at(w.XY[2 * i], w.XY[2 * i + 1]); if (p) { pts[2 * i] = p[0]; pts[2 * i + 1] = p[1]; } }
    proj = { pts, gauges: D.gauges.map((G) => at(G.u, G.v)) }; return proj;
  }
  function segOf(w, k) { const off = w.S.off; let lo = 0, hi = Math.min(w.NIN, off.length - 1) - 1; if (k < off[0] || k >= off[hi + 1]) return -1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (off[m] <= k) lo = m; else hi = m - 1; } return lo; }
  let tipT = 0, tipLate = 0;
  const map = $("map");
  map.addEventListener("pointermove", hover);
  function hover(e) {
    if (e.pointerType !== "mouse" || e.buttons || shell !== "desktop") { tip.hidden = true; return; }
    const t = performance.now(); if (t - tipT < 80) { clearTimeout(tipLate); tipLate = setTimeout(() => hover(e), 90); return; } tipT = t; clearTimeout(tipLate);   // the last move always counts
    const w = W(); if (!w || !w.D || !w.state || doc.body.classList.contains("flying")) { tip.hidden = true; return; }
    let P; try { P = project(w); } catch (x) { P = null; } if (!P) return;
    const r = map.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, st = w.state, U = (a) => a.toLocaleString("en-US", { maximumFractionDigits: a < 10 ? 2 : a < 100 ? 1 : 0 });
    let html = "", gd = 14 * 14;
    P.gauges.forEach((p, k) => { if (!p) return; const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < gd) { gd = d; const G = w.D.gauges[k], q = st.live[G.id], p50 = G.p50 && w.doy ? G.p50[w.doy()] : 0;
      html = `<b>USGS ${esc(G.id)}</b> ${esc(G.name)}<br>${q > 0 ? `${U(q)} cfs now${p50 > 0 ? `, ${Math.round(100 * q / p50)}% of the daily median` : ""}` : "no reading"}`; } });
    if (!html) {
      let best = -1, bd = 10 * 10; const pts = P.pts;
      for (let i = 0; i < pts.length; i += 2) { const dx = pts[i] - x; if (dx > 10 || dx < -10) continue; const d = dx * dx + (pts[i + 1] - y) ** 2; if (d < bd) { bd = d; best = i / 2; } }
      const s = best >= 0 ? segOf(w, best) : -1;
      if (s >= 0) { const nm = (w.D.names && w.D.names[w.S.n[s]]) || "Unnamed stream", q = st.Q[s], v = st.V[s];
        html = `<b>${esc(nm)}</b><br>${U(q)} cfs (${U(q * CMS)} m3/s), ${U(v * 0.681818)} mph`; }
    }
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html; tip.hidden = false;
    const sr = ($("stage") || doc.body).getBoundingClientRect(); tip.style.left = `${Math.min(e.clientX - sr.left + 14, sr.width - tip.offsetWidth - 6)}px`; tip.style.top = `${Math.max(e.clientY - sr.top - tip.offsetHeight - 10, 4)}px`;
  }
  map.addEventListener("pointerleave", () => { clearTimeout(tipLate); tip.hidden = true; });

  // ---------- keyboard shortcuts ----------
  doc.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const t = e.target, tag = t && t.tagName; if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
    if (help.open && e.key !== "?") return;
    if (store("wsKeys") === "0" && e.key !== "?") return;
    const k = e.key, click = (id) => { const b = $(id); if (b && !b.disabled && b.offsetParent !== null) { b.click(); return true; } return false; };
    let done = true;
    if (k === "?") openHelp();
    else if (k === "/") { if (aBar && aBar.classList.contains("folded") && window.__addr) window.__addr.open(); else if ($("q")) $("q").focus(); }
    else if (k === "1" || k === "2" || k === "3") pressMode(MODES[+k - 1]);
    else if (k === "s" || k === "S") done = click("paneltoggle");
    else if (k === "e" || k === "E") done = click("xbtn");
    else if (k === "c" || k === "C") done = click("cardclose");
    else if (k === "m" || k === "M") map.focus();
    else if (k === "p" || k === "P") { if (lay === "side") toggleFold(); else if (lay === "sheet") setSnap(snapCycle(snap)); else done = false; }
    else done = false;
    if (done) e.preventDefault();
  });

  // ---------- start ----------
  if (W() && W().HOOKS && W().HOOKS.drop) W().HOOKS.drop.push((u, v, lon, lat, label) => { tapPending = false; keepHash(); const tapped = !label && shell === "phone"; dropSnap(); if (label || tapped) foldAddr(label || "Tapped spot"); });
  { const lf = W() && W().state && W().state.leaf; if (lf && lf.label) foldAddr(lf.label); }   // a shared link play.js opened before this file ran
  applyShell(); setMode(mode, { noStore: true });
  const go = () => {
    if (started) return; started = true;
    if (mode === "play" && !playOk()) setMode("standard", { noStore: true });
    dock.querySelector('[data-mode="play"]').hidden = !playOk();
    fire("wsshell", { shell }); fire("wsmode", { mode });
  };
  if (doc.readyState === "complete") setTimeout(go, 0); else { doc.addEventListener("DOMContentLoaded", go); addEventListener("load", go); }
  // test handle: live state and actions
  Object.defineProperties(L, { mode: { get: () => mode }, shell: { get: () => shell }, lay: { get: () => lay }, snap: { get: () => snap } });   // live (Object.assign would copy the values once)
  Object.assign(L, { setMode, setSnap, applyShell, toggleFold, drawSci, sheetTake, _start: go });
})();
/* 2.9.0 (12 12 26): phone test fixes. the MapLibre prototype was tested on an iPhone 17 in Safari (note of
   12 4 26); the same five fixes were made there (MapLibre prototype README, "Phone test fixes (12 12 26)") and are ported
   here. All of it lives in this side file, so a page opened without shell.js works exactly as 2.8.1.
   F1 Settings tabs: the long Settings panel becomes four tabs (Flow, Map, Conditions, About; every id and control kept, the
      nodes are moved, so their listeners stay); Map holds the map layers, contours, 3D buildings, reference layers and units,
      one tap from the top. The MapLibre pages build their tabs into the page (#settabs there), so this is skipped on them.
   F2 Boxes out of the way: on a sheet layout (phone, upright tablet) a drag, pinch or turn of the map sends the stream card
      to its peek at once and hides the bottom elevation strip when the move ends (html[data-shpan], [data-shpanend]); a tap
      on the sheet handle brings back what was there, "Elevation graph" (bottom left, when no card is open) brings the strip
      back, and a new leaf clears it. A plain tap changes nothing (OrbitControls fires "start" on every press, so a move of
      over 8 px or a second finger is what counts).
   F3 Map can't get lost: the point the map turns around (controls.target) stays over the page frame. While a finger or the
      mouse is down it may go a quarter frame past the edge; after that it eases back. Camera and target move together, so
      the view keeps its angle and zoom. Zoom out was already capped (maxDistance 2.2 frame widths). Skipped while play.js
      flies (it turns the controls off).
   F4 Strip names: engine.js (drawProfile).
   F5 Ground height and peaks: the height of a dropped leaf's spot is a line on the stream card (engine.js showSpot, the one
      USGS request of that tap; 2.10.0). A tap outside the red line drops no leaf, so there (Standard and Science) a box shows the
      height in m and ft: the map terrain at once, then the USGS 3DEP 1 m reading (EPQS, read live). Near a named peak
      both add the published summit height. Five peaks are labelled on the map with their heights. */
(function () {
  "use strict";
  const doc = typeof document !== "undefined" ? document : null;
  if (!doc || !doc.getElementById || !doc.getElementById("map") || !doc.body || !doc.body.appendChild) return;
  const $ = (i) => doc.getElementById(i), H = doc.documentElement, L = window.__shell || {}, W = () => window.__shed || null;
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } return null; };
  const f0 = (x) => (Math.round(x) || 0).toLocaleString("en-US"), mft = (m) => `${f0(m)} m (${f0(m * 3.28084)} ft)`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safe = (fn) => { try { fn(); } catch (e) { /* a fix must never stop the page */ } };

  // ---------- F1 Settings tabs ----------
  const TABS = [["flow", "Flow"], ["map", "Map"], ["cond", "Conditions"], ["about", "About"]];
  safe(() => {
    const p = $("panel"); if (!p || $("settabs") || !p.querySelector || !p.children) return;
    const head = p.querySelector(".panelhead"); if (!head || head.parentNode !== p) return;
    const kids = [...p.children], at = kids.indexOf(head), txt = (e) => (e.textContent || "").trim();
    // a section starts at its heading: "Map layers" (fieldset), "Floods and forecasts", "Units" (back to Map), "Download data"
    const mark = (e) => e.tagName === "FIELDSET" && e.querySelector("legend") && txt(e.querySelector("legend")) === "Map layers" ? "map"
      : e.tagName === "H2" ? ({ "Floods and forecasts": "cond", "Units": "map", "Download data": "about" })[txt(e)] || null : null;
    const box = { flow: [], map: [], cond: [], about: [] }; let cur = "flow"; const seen = new Set();
    for (const e of kids.slice(at + 1)) { const m = mark(e); if (m) { cur = m; seen.add(txt(e)); } box[cur].push(e); }
    if (seen.size < 4) return;          // not the panel this was written for: leave it as it is
    const h2 = head.querySelector("h2"); if (h2) h2.textContent = "Settings";
    const tl = doc.createElement("div"); tl.className = "settabs"; tl.id = "settabs"; tl.setAttribute("role", "tablist"); tl.setAttribute("aria-label", "Settings sections");
    tl.innerHTML = TABS.map(([k, n], i) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="tp-${k}" aria-selected="${i ? "false" : "true"}" tabindex="${i ? -1 : 0}">${n}</button>`).join("");
    head.after(tl); let prev = tl;
    TABS.forEach(([k], i) => {
      const tp = doc.createElement("div"); tp.className = "tabpanel"; tp.id = "tp-" + k; tp.setAttribute("role", "tabpanel"); tp.setAttribute("aria-labelledby", "tab-" + k); tp.hidden = i > 0; tp.tabIndex = 0;
      if (k === "flow") { const h = doc.createElement("h2"); h.textContent = "River flow"; tp.appendChild(h); }
      box[k].forEach((e) => tp.appendChild(e)); prev.after(tp); prev = tp;
    });
    const ns = ["contournote", "ovnote", "firenote", "mknote"].map($).filter((e) => e && $("tp-map").contains(e));
    if (ns.length) { const d = doc.createElement("details"); d.id = "shsources"; d.innerHTML = "<summary>Sources and dates</summary>"; ns.forEach((e) => d.appendChild(e)); $("tp-map").appendChild(d); }
    const tabs = [...tl.querySelectorAll('[role="tab"]')];
    function pickTab(t, focus) {
      for (const x of tabs) { const on = x === t; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; const q = $("tp-" + x.dataset.tab); if (q) q.hidden = !on; }
      if (focus) t.focus();
      const l = t.offsetLeft, r = l + t.offsetWidth; if (l < tl.scrollLeft) tl.scrollLeft = l - 8; else if (r > tl.scrollLeft + tl.clientWidth) tl.scrollLeft = r - tl.clientWidth + 8;
      p.scrollTop = 0; store("wsSetTab", t.dataset.tab);
    }
    tl.addEventListener("click", (e) => { const t = e.target.closest('[role="tab"]'); if (t) pickTab(t); });
    tl.addEventListener("keydown", (e) => {
      const i = tabs.indexOf(doc.activeElement); if (i < 0) return;
      const k = e.key, n = k === "ArrowRight" ? i + 1 : k === "ArrowLeft" ? i - 1 : k === "Home" ? 0 : k === "End" ? tabs.length - 1 : null;
      if (n === null) return; e.preventDefault(); pickTab(tabs[(n + tabs.length) % tabs.length], true);          // selection follows focus (Google tabs guide)
    });
    const st = tabs.find((x) => x.dataset.tab === store("wsSetTab")); if (st && st !== tabs[0]) pickTab(st);
    L.setTab = (k) => { const t = tabs.find((x) => x.dataset.tab === k); if (t) pickTab(t); };
  });

  // ---------- map pointers: drags (F2, F3) and taps (F5) ----------
  const map = $("map"), ptr = new Map(); let moved = false, multi = false, wheelT = 0;          // multi: a second finger touched in this gesture, so it is never a tap (review 12 17 26)
  const sheet = () => H.dataset.lay === "sheet";
  map.addEventListener("pointerdown", (e) => { ptr.set(e.pointerId, [e.clientX, e.clientY, performance.now()]); if (ptr.size === 1) moved = multi = false; else { multi = true; panStart(); } });
  map.addEventListener("pointermove", (e) => { const a = ptr.get(e.pointerId); if (a && !moved && Math.hypot(e.clientX - a[0], e.clientY - a[1]) > 8) { moved = true; panStart(); } });
  const up = (e) => {
    const a = ptr.get(e.pointerId); if (!a) return; ptr.delete(e.pointerId);
    if (ptr.size) return;
    if (moved || multi) { panEnd(); return; }
    if (e.type === "pointerup" && e.target === map && Math.hypot(e.clientX - a[0], e.clientY - a[1]) < 8 && performance.now() - a[2] < 500) safe(() => groundTap(e));
  };
  addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
  map.addEventListener("wheel", () => { panStart(); clearTimeout(wheelT); wheelT = setTimeout(panEnd, 350); }, { passive: true });

  // ---------- F2 boxes out of the way ----------
  let panOn = false, panSnap = null;
  function panStart() {
    if (L.follow) L.follow.stop();          // 2.10.0: the visitor took the map, so it stops following the leaf
    hideGround();          // also drops a USGS reading still on its way, so it can't reopen the box
    if (!sheet()) return;
    const cw = $("cardwrap");
    if (cw && !cw.hidden && L.snap && L.snap !== "peek" && L.setSnap) { panSnap = L.snap; L.setSnap("peek"); }
    if (!panOn) { panOn = true; H.dataset.shpan = "1"; }
  }
  function panEnd() { if (panOn && sheet()) H.dataset.shpanend = "1"; }          // the strip goes once the move ends (shell.js resizes the map)
  function panClear() { panOn = false; panSnap = null; delete H.dataset.shpan; delete H.dataset.shpanend; }
  function panBack() { const s = panSnap; panClear(); if (s && L.setSnap) L.setSnap(s); }
  safe(() => {
    const grip = $("shgrip");          // the sheet handle: the first press after a move brings the sheet back where it was
    if (grip) grip.addEventListener("click", (e) => { if (!panOn) return; const had = !!panSnap; panBack(); if (had) e.stopImmediatePropagation(); }, true);
    const b = doc.createElement("button"); b.type = "button"; b.id = "shstripshow"; b.textContent = "Elevation graph"; doc.body.appendChild(b);
    b.addEventListener("click", panBack);
    const w = W(); if (w && w.HOOKS && w.HOOKS.drop) w.HOOKS.drop.push(() => panClear());
    addEventListener("wsshell", () => { if (!sheet()) panClear(); });
    // the visitor opened the card another way (dragged the handle, a key, focus moved into it): the move is over, the strip comes back (review 12 28 26)
    const cw = $("cardwrap"); if (cw) new MutationObserver(() => { if (panOn && !cw.hidden && cw.dataset.snap !== "peek") panClear(); }).observe(cw, { attributes: true, attributeFilter: ["data-snap"] });
  });

  // ---------- F3 the map can't get lost ----------
  safe(() => {
    const w = W(); if (!w || !w.HOOKS || !w.HOOKS.frame || !w.controls || !w.camera || !w.D) return;
    const hx = w.D.wkm / 2, hz = w.D.hkm / 2;
    // 12 17 26: zoomed out, the limit closes in (a corner of the frame in the middle of a phone screen left 22% of the map in view)
    const lim = (dist) => { const cam = w.camera, V = dist * Math.tan((cam.fov || 45) * Math.PI / 360) * Math.min(1, cam.aspect || 1), cut = 0.7 * Math.max(0, V - 0.25 * hx); return [Math.max(0.35 * hx, hx - cut), Math.max(0.35 * hz, hz - cut)]; };
    L.reinLim = lim;          // also the limits of "follow the leaf"
    w.HOOKS.frame.push((dt) => {
      const c = w.controls, t = c.target; if (!c.enabled || !t) return;
      const [lx, lz] = lim(w.camera.position.distanceTo(t));
      const held = ptr.size > 0, k = held ? 1.25 : 1;          // held: a hard stop a quarter frame out; let go: ease back to the edge
      let dx = Math.min(lx * k, Math.max(-lx * k, t.x)) - t.x, dz = Math.min(lz * k, Math.max(-lz * k, t.z)) - t.z;
      if (!held) { const e = 1 - Math.exp(-6 * Math.min(dt || 0.016, 0.1)); if (Math.abs(dx) > 1e-3) dx *= e; if (Math.abs(dz) > 1e-3) dz *= e; }
      if (!dx && !dz) return;
      t.x += dx; t.z += dz; w.camera.position.x += dx; w.camera.position.z += dz;
    });
    L.rein = { hx, hz };
  });

  // ---------- F5 ground height and peaks ----------
  // Published summit heights (read 12 12 26 from the English Wikipedia infobox of each peak, which cites them; the same list
  // as the MapLibre prototype's PEAKS):
  //   Mount McLoughlin 42.444472, -122.315620 (GNIS); 9,493 ft / 2,893 m NAVD88, NGS datasheet NZ1067
  //   Mount Ashland 42.080739, -122.716878; 7,532 ft / 2,296 m NAVD88, NGS datasheet NZ1080 ("Ashland Pk Reset")
  //   Grizzly Peak 42.269584, -122.616436 (GNIS 1121450); 5,922 ft / 1,805 m NGVD29, BLM Grizzly Peak Trail page
  //   Pilot Rock 42.030560, -122.560830 (GNIS 1125380); 5,910 ft / 1,801 m, BLM "Pilot Rock"
  //   Wagner Butte 42.118330, -122.774440; 7,251 ft / 2,210 m, GNIS 1158534
  // https://en.wikipedia.org/wiki/Mount_McLoughlin , /Mount_Ashland , /Grizzly_Peak_(Oregon) , /Pilot_Rock_(Oregon) , /Wagner_Butte
  const PEAKS = [{ n: "Mt. McLoughlin", lon: -122.315620, lat: 42.444472, m: 2893, ft: 9493, src: "NGS" }, { n: "Mt. Ashland", lon: -122.716878, lat: 42.080739, m: 2296, ft: 7532, src: "NGS" },
    { n: "Wagner Butte", lon: -122.774440, lat: 42.118330, m: 2210, ft: 7251, src: "USGS GNIS" }, { n: "Grizzly Peak", lon: -122.616436, lat: 42.269584, m: 1805, ft: 5922, src: "BLM" },
    { n: "Pilot Rock", lon: -122.560830, lat: 42.030560, m: 1801, ft: 5910, src: "BLM" }];
  const nearPeak = (lon, lat, within) => {
    let best = null, bd = within;
    for (const P of PEAKS) { const d = Math.hypot((P.lon - lon) * 111320 * Math.cos(lat * Math.PI / 180), (P.lat - lat) * 110574); if (d < bd) { bd = d; best = P; } }
    return best ? { P: best, d: bd } : null;
  };
  Object.assign(L, { PEAKS, nearPeak });
  let gBox = null, gText = null, gSeq = 0, terrain = null, ray = null;
  safe(() => {
    gBox = doc.createElement("div"); gBox.id = "shground"; gBox.className = "box"; gBox.setAttribute("role", "status"); gBox.hidden = true;
    gText = doc.createElement("div"); gText.className = "shground-text"; gBox.appendChild(gText);
    const x = doc.createElement("button"); x.type = "button"; x.textContent = "X"; x.setAttribute("aria-label", "Close the ground height"); gBox.appendChild(x);
    x.addEventListener("click", () => { hideGround(); map.focus({ preventScroll: true }); });          // a USGS reading that lands after Close does not reopen the box
    doc.body.appendChild(gBox);
    addEventListener("wsmode", (e) => { if (e.detail && e.detail.mode === "play") hideGround(); });
    map.addEventListener("keydown", (e) => { if (/^(Arrow|Page)|^[+=-]$/.test(e.key)) hideGround(); });
    const w = W(); if (w && w.HOOKS && w.HOOKS.drop) w.HOOKS.drop.push(hideGround);          // a new leaf: its height is on the card, and the box is about the old spot
    if (w && w.HOOKS && w.HOOKS.ground) w.HOOKS.ground.push((lon, lat) => { const k = nearPeak(lon, lat, peakR()); return k ? `${k.P.n} summit: ${f0(k.P.ft)} ft (${f0(k.P.m)} m, ${k.P.src}), ${f0(k.d)} m from here.` : ""; });
  });
  function pick(e) {          // the engine's own raycast (pickUV), against its terrain mesh: u, v of the page frame
    const w = W(), T = window.THREE; if (!w || !T || !w.scene || !w.camera) return null;
    if (terrain && terrain.parent !== w.scene) terrain = null;          // the terrain mesh was replaced
    if (!terrain) terrain = w.scene.children.find((o) => o.isMesh && o.geometry && o.geometry.type === "PlaneGeometry" && o.geometry.parameters && Math.abs(o.geometry.parameters.width - w.D.wkm) < 1e-6) || null;
    if (!terrain) return null; if (!ray) ray = new T.Raycaster();
    const r = map.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), w.camera);
    const hit = ray.intersectObject(terrain)[0]; return hit && hit.uv ? [hit.uv.x, 1 - hit.uv.y] : null;
  }
  const cellM = () => { const w = W(); return w && w.D && w.D.mesh ? w.D.wkm * 1000 / Math.max(1, w.D.mesh.w - 1) : 0; }, peakR = () => Math.max(600, cellM() * 1.5);
  function hideGround() { gSeq++; if (gBox) gBox.hidden = true; }
  function groundTap(e) {
    if (!gBox || L.mode === "play") return;
    const w = W(), uv = pick(e); if (!uv || !w.uvToLonLat || !w.heightUV) return;
    if (w.insideBoundary && w.insideBoundary(uv[0], uv[1])) { hideGround(); return; }          // 2.10.0: this tap drops a leaf (or opens a building card); its height is on the card
    const [lon, lat] = w.uvToLonLat(uv[0], uv[1]), mesh = w.heightUV(uv[0], uv[1]), seq = ++gSeq;
    const cell = cellM(), pk = nearPeak(lon, lat, peakR());
    const peak = pk ? `<p class="small">${esc(pk.P.n)} summit: ${f0(pk.P.m)} m (${f0(pk.P.ft)} ft, ${esc(pk.P.src)}), ${f0(pk.d)} m from your tap.</p>` : "";
    const meshLine = `map terrain ${mft(mesh)} (USGS 3DEP resampled to cells about ${f0(cell)} m, so peaks read low)`;
    const draw = (main, how) => { gText.innerHTML = `<p class="shground-main">Ground here: <b>${f0(main)} m</b> (${f0(main * 3.28084)} ft)</p><p class="small">${how}</p>` + peak; gBox.hidden = false; };
    draw(mesh, `True height, not exaggerated: ${meshLine}. Reading USGS 3DEP 1 m...`);
    window.__ground = { lon, lat, mesh, epqs: null, peak: pk && pk.P.n, d: pk && pk.d, on: "box" };
    fetch(`https://epqs.nationalmap.gov/v1/json?x=${lon.toFixed(6)}&y=${lat.toFixed(6)}&wkid=4326&units=Feet&includeDate=false`)
      .then((r) => r.json()).then((j) => {
        const ft = parseFloat(j.value); if (seq !== gSeq || !(ft > -1000)) throw new Error("no value");
        const m = ft * 0.3048; window.__ground.epqs = m;
        draw(m, `True height, not exaggerated: USGS 3DEP 1 m (EPQS), read live ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}, NAVD88. ${meshLine[0].toUpperCase() + meshLine.slice(1)}.`);
      }).catch(() => { if (seq === gSeq) draw(mesh, `True height, not exaggerated: ${meshLine}. The USGS 1 m reading could not be loaded.`); });
  }
  // peak labels: drawn like the engine's place names (#labels), with their published height; hidden with Place names, and placed by the
  // engine's own no-overlap pass (after towns, before reservoirs, snow, roads, lakes and streams)
  safe(() => {
    const w = W(), T = window.THREE, lb = $("labels"); if (!w || !T || !lb || !w.addLabels || !w.lonlatToUV || !w.heightUV || !w.D) return;
    const pk = [], up = 0.45 * (parseFloat(getComputedStyle(H).fontSize) || 16);          // .lbl.pk translate in shell.css: the triangle sits on the point
    for (const P of PEAKS) {
      const uv = w.lonlatToUV(P.lon, P.lat); if (!uv || uv[0] < 0 || uv[0] > 1 || uv[1] < 0 || uv[1] > 1) continue;
      const el = doc.createElement("span"); el.className = "lbl pk"; el.textContent = P.n;
      const s = doc.createElement("span"); s.className = "pkel"; s.textContent = `${P.m.toLocaleString("en-US")} m · ${P.ft.toLocaleString("en-US")} ft`; el.appendChild(s);
      lb.appendChild(el); pk.push({ el, k: "pk", up, p: new T.Vector3((uv[0] - 0.5) * w.D.wkm, w.heightUV(uv[0], uv[1]) / 1000 * w.D.vex, (uv[1] - 0.5) * w.D.hkm), P });
    }
    if (!pk.length) return;
    window.__peakLabels = pk;
    w.addLabels(pk);
  });
  window.__pan = { start: panStart, end: panEnd, back: panBack, clear: panClear, state: () => ({ panOn, panSnap }) };
})();
/* 2.10.0 (12 28 26): follow the leaf. After a drop the map moves with the leaf, keeping it in the middle of the part of the map
   nothing covers (the top card, the stream card and the strip are left out), until the visitor moves the map: a drag, a pinch or
   turn, the wheel or a map key (shell.js panStart and the keydown below; a plain press or tap does not count). Two buttons over
   the map: "Follow the leaf" (on or off) and "See the whole trip" (the whole path on this page in view).
   The camera and the point it turns around move together, so the angle and zoom stay the visitor's. It works in HOOKS.frame, after
   "the map can't get lost" and inside the same limits (L.reinLim), so the two never pull against each other; it sends no pointer
   events, so the stream card does not drop out of the way. A jump to a place with no leaf drop (flyTo: tours, games) ends it.
   It does not start in Play or while a tour, race, plume or game is open, and waits while play.js flies. With "reduce motion" on,
   the map does not glide: it steps when the leaf nears the edge, and the whole trip appears at once. */
(function () {
  "use strict";
  const doc = typeof document !== "undefined" ? document : null, W = window.__shed, T = window.THREE, L = window.__shell;
  if (!doc || !doc.body || !doc.body.appendChild || !W || !T || !L || !W.HOOKS || !W.HOOKS.fly || !W.HOOKS.frame || !W.leafSprite || !W.leafLines || !W.controls || !W.camera) return;
  const $ = (i) => doc.getElementById(i), H = doc.documentElement, map = $("map"); if (!map || !map.getBoundingClientRect) return;
  const bar = doc.createElement("div"); bar.id = "shfollow"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "Leaf view"); bar.hidden = true;
  const pJoin = doc.createElement("p"); pJoin.id = "shjoin"; pJoin.setAttribute("role", "status"); pJoin.appendChild(doc.createElement("span")); pJoin.hidden = true; bar.appendChild(pJoin);          // at a smaller map's edge: what the creek joins
  const mkb = (id, t) => { const b = doc.createElement("button"); b.type = "button"; b.id = id; b.textContent = t; bar.appendChild(b); return b; };
  const bFollow = mkb("shfollowleaf", "Follow the leaf"), bTrip = mkb("shwholetrip", "See the whole trip"); bFollow.setAttribute("aria-pressed", "false");
  // a smaller map ends where its creek does: there "the whole trip" is a link to the Rogue River map, which reaches the Pacific, with the same
  // spot and flow; that map gets a link back. Where no link can be made, the button names the place this map's path ends.
  const mka = (id, t) => { const a = doc.createElement("a"); a.id = id; a.className = "shbtn"; a.textContent = t; a.hidden = true; bar.appendChild(a); return a; };
  const aTrip = mka("shtrip", "See the whole trip on the Rogue River map"), aBack = mka("shback", W.backLink ? `Back to the ${W.backLink.name} map` : "");
  const putTrip = () => { const h = W.tripLink ? W.tripLink() : ""; aTrip.hidden = !h; if (h) aTrip.href = h; bTrip.hidden = !!h; if (W.D.key !== "rogue") bTrip.textContent = `See the path to ${W.D.milestones[0].label}`; };
  for (const e of ["pointerdown", "focus", "click"]) { aTrip.addEventListener(e, putTrip, true); if (W.backLink) aBack.addEventListener(e, () => { aBack.href = W.backLink.href(); }, true); }
  if (W.backLink) { aBack.href = W.backLink.href(); aBack.hidden = false; }
  ($("stage") || doc.body).appendChild(bar);
  // "Colors" at the top right of the free part of the map: opens the color key
  const bKey = doc.createElement("button"); bKey.type = "button"; bKey.id = "shcolors"; bKey.textContent = "Colors"; bKey.setAttribute("aria-haspopup", "dialog"); bKey.setAttribute("aria-label", "Colors: what the map colors mean"); bKey.hidden = true;
  bKey.addEventListener("click", () => L.openHelp && L.openHelp("colors")); ($("stage") || doc.body).appendChild(bKey);
  // north arrow: on every view, turning with the map. It takes the first free corner of the open part of the map and takes no presses
  const north = doc.createElement("div"); north.id = "shnorth"; north.setAttribute("role", "img"); north.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><g><path d="M20 3 L26.5 19 L20 15.6 L13.5 19 Z"/><text x="20" y="33.5" text-anchor="middle">N</text></g></svg>'; ($("stage") || doc.body).appendChild(north);
  const needle = north.querySelector("g"); let turn = null, said = "";
  const AVOID = ["cardwrap", "panel", "xpanel", "gpanel", "gchart", "tourbox", "bldcard", "racehud", "plumehud", "flybar", "flycap", "shground", "shtaphint", "shcolors", "shstripshow", "shdock", "strip", "wiban"];
  function putNorth(a) {
    const s = 40, g = 8, own = [...AVOID.map($), ...bar.children, ...(doc.querySelector("header.top") || { children: [] }).children].filter(shown).map((e) => e.getBoundingClientRect()), k = $("shcolors"), kr = shown(k) ? k.getBoundingClientRect() : null;
    const lf = W.state.leaf && W.leafSprite.visible ? (() => { v.copy(W.leafSprite.position).project(W.camera); const x = a.m.left + (v.x + 1) / 2 * a.m.width, y = a.m.top + (1 - v.y) / 2 * a.m.height; return [{ left: x - 14, right: x + 14, top: y - 14, bottom: y + 14 }]; })() : [], all = own.concat(lf);
    const spots = kr ? [[kr.left - g - s, kr.top + (kr.height - s) / 2], [kr.right - s, kr.bottom + g]] : []; for (const x of [a.r - g - s, a.l + g]) for (let y = a.m.top + g; y + s + g <= Math.min(a.m.bottom, innerHeight); y += 12) spots.push([x, y]);
    const p = spots.find(([x, y]) => x >= a.m.left && y >= a.m.top && x + s <= a.m.right && y + s <= Math.min(a.m.bottom, innerHeight) && !all.some((r) => x < r.right + 4 && x + s > r.left - 4 && y < r.bottom + 4 && y + s > r.top - 4));
    north.hidden = !p; if (p) { north.style.insetInlineStart = `${Math.round(p[0])}px`; north.style.insetBlockStart = `${Math.round(p[1])}px`; }
  }
  function turnNorth() {
    // the way north runs on screen at the middle of the view (the map is seen at a slant, so not simply the compass turn)
    const c = W.controls.target, cam = W.camera; v.copy(c).project(cam); const x = v.x, y = v.y; v.copy(c); v.z -= cam.position.distanceTo(c) * 0.05; v.project(cam);
    const d = Math.round(Math.atan2((v.x - x) * cam.aspect, v.y - y) * 180 / Math.PI); if (d === turn) return; turn = d;
    needle.setAttribute("transform", `rotate(${d} 20 20)`); const w = ["up", "up and to the right", "to the right", "down and to the right", "down", "down and to the left", "to the left", "up and to the left"][((Math.round(d / 45) % 8) + 8) % 8]; if (w !== said) { said = w; north.setAttribute("aria-label", `North arrow: north is ${w} on the map`); }
  }
  let low = 0, on = false, anim = null, area = null, areaT = -1e9;
  const calm = () => !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const shown = (e) => !!e && !e.hidden && e.getBoundingClientRect().height > 0;
  const busy = () => L.mode === "play" || ["tourbox", "racehud", "plumehud", "gpanel"].some((i) => shown($(i)));
  const alive = () => { const f = W.state.leaf; return !!f && !f.done && !f.left && W.leafSprite.visible; };
  const flying = () => doc.body.classList.contains("flying") || !W.controls.enabled;
  function set(v) { on = v; bFollow.setAttribute("aria-pressed", String(v)); }
  function stop() { anim = null; if (on) set(false); }
  // the whole-trip look (engine.js tripView) lasts while the whole path is what the visitor is looking at: Follow, zooming in, moving off,
  // a tour, a game, the flythrough, a map setting or a new leaf ends it
  let view = null;
  const leave = () => { if (view) { view = null; W.tripView(0); } };
  // the part of the map nothing covers, in page px, and the buttons' place at its bottom
  function measure() {
    const m = map.getBoundingClientRect(), a = { l: m.left, t: m.top, r: m.right, b: m.bottom }, lay = H.dataset.lay, hdr = doc.querySelector("header.top"), cw = $("cardwrap");
    if (lay === "sheet") {
      if (hdr) for (const c of hdr.children) if (c !== cw && shown(c)) a.t = Math.max(a.t, c.getBoundingClientRect().bottom);
      for (const e of [cw, $("panel"), $("xpanel"), $("gpanel"), $("gchart"), $("tourbox"), $("bldcard"), $("shstripshow"), $("shdock")]) if (shown(e)) a.b = Math.min(a.b, e.getBoundingClientRect().top);
    } else {
      if (lay === "side" && H.dataset.fold !== "1" && hdr) a.l = Math.max(a.l, hdr.getBoundingClientRect().right);
      for (const i of ["panel", "xpanel", "gpanel", "gchart"]) if (shown($(i))) { const q = $(i).getBoundingClientRect(); if (q.left > a.l + 150 && q.top < a.t + 80) a.r = Math.min(a.r, q.left); }          // Settings, Explore or a chart open at the right
    }
    if (lay === "sheet" && shown(cw)) {          // the low card is as high as its answer, so the way there is never cut off
      const e = [...doc.querySelectorAll("#card > :is(.lead, .leadr, .leadn, .leadw)")].pop(), h = e ? Math.ceil(e.getBoundingClientRect().bottom - cw.getBoundingClientRect().top + cw.scrollTop + 8) : 0;
      if (h !== low) { low = h; H.style.setProperty("--shlow", `${h}px`); }
    }
    bar.hidden = !W.state.leaf || a.b - a.t < 130; bFollow.disabled = !alive();
    if (!bar.hidden) { bar.style.insetInlineStart = `${Math.round(a.l + 8)}px`; bar.style.insetBlockEnd = `${Math.round(innerHeight - a.b + 8)}px`; bar.style.maxInlineSize = `${Math.round(a.r - a.l - 16)}px`; const h = bar.getBoundingClientRect().height; if (h) a.b -= h + 8; }
    const gb = $("shground"); bKey.hidden = a.b - a.t < 110;
    if (!bKey.hidden) { const top = lay === "sheet" && shown(gb) ? Math.max(a.t, gb.getBoundingClientRect().bottom) : a.t; bKey.style.insetInlineEnd = `${Math.round(doc.documentElement.clientWidth - a.r + 8)}px`; bKey.style.insetBlockStart = `${Math.round(top + 8)}px`; }
    a.m = m; putNorth(a);
    W.state.clear = [bKey, bar, north].filter(shown).flatMap((e) => (e === bar ? [...bar.children].filter(shown) : [e])).map((e) => { const r = e.getBoundingClientRect(); return [r.left - m.left, r.top - m.top, r.right - m.left, r.bottom - m.top]; });          // no map label under a button (engine.js placeLabels)
    W.state.view = [a.l - m.left, a.t - m.top, a.r - m.left, a.b - m.top];          // where names of the leaf's streams may stand (engine.js placeNames)
    a.x = (a.l + a.r) / 2; a.y = (a.t + a.b) / 2; a.hold = W.state.clear.map((r) => [r[0] + m.left, r[1] + m.top, r[2] + m.left, r[3] + m.top]); return a;
  }
  const v = new T.Vector3(), g = new T.Vector3(), ndc = (px, py, m) => [(px - m.left) / m.width * 2 - 1, 1 - (py - m.top) / m.height * 2];
  // how far to move the camera over the ground so that the point p (world) is drawn at px, py
  function shift(cam, p, px, py, m) {
    const n = ndc(px, py, m); v.set(n[0], n[1], 0.5).unproject(cam).sub(cam.position).normalize(); if (v.y > -0.03) return null;
    g.copy(v).multiplyScalar((p.y - cam.position.y) / v.y).add(cam.position); return [p.x - g.x, p.z - g.z];
  }
  const clampT = (x, z, dist) => { const l = L.reinLim ? L.reinLim(dist) : null; return l ? [Math.min(l[0], Math.max(-l[0], x)), Math.min(l[1], Math.max(-l[1], z))] : [x, z]; };
  // where the leaf is drawn, as a share of the way from the middle of the free part to its edge (1 = at the edge)
  function offset(p) { v.copy(p).project(W.camera); const m = area.m, x = m.left + (v.x + 1) / 2 * m.width, y = m.top + (1 - v.y) / 2 * m.height; return Math.max(Math.abs(x - area.x) / Math.max(1, (area.r - area.l) / 2), Math.abs(y - area.y) / Math.max(1, (area.b - area.t) / 2)); }
  function frame(dt) {
    const c = W.controls, cam = W.camera, now = performance.now();
    if (now - areaT > 200) { areaT = now; area = measure(); if (view && !anim && !flying() && view.fit && moved(view.fit, area)) { if (++view.again > 1) wholeTrip(); } else if (view) view.again = 0; } turnNorth();
    const f = W.state.leaf;
    if (f && f.left && !f.atEdge) { f.atEdge = true; edge(f); }
    if (view && (view.leaf !== f || flying() || busy())) leave();
    if (flying()) return;
    if (view && !anim) { const d = cam.position.distanceTo(c.target); if (d < view.d * 0.8 || Math.hypot(c.target.x - view.t.x, c.target.z - view.t.z) > view.d * 0.3) leave(); }
    if (anim) {
      anim.k = Math.min(1, anim.k + dt / 0.9); const e = anim.k * anim.k * (3 - 2 * anim.k);
      c.target.lerpVectors(anim.t0, anim.t1, e); cam.position.lerpVectors(anim.p0, anim.p1, e); cam.lookAt(c.target); if (anim.k >= 1) anim = null; return;
    }
    if (!on || !alive() || busy()) return;
    const p = W.leafSprite.position; cam.updateMatrixWorld(); const off = offset(p), still = calm(); if (still && off < 0.6) return;
    const d = shift(cam, p, area.x, area.y, area.m) || [p.x - c.target.x, p.z - c.target.z], to = clampT(c.target.x + d[0], c.target.z + d[1], cam.position.distanceTo(c.target));
    const e = still ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * (2.5 + 6 * Math.min(off, 2)));
    const dx = (to[0] - c.target.x) * e, dy = (p.y - c.target.y) * e, dz = (to[1] - c.target.z) * e;
    c.target.x += dx; c.target.y += dy; c.target.z += dz; cam.position.x += dx; cam.position.y += dy; cam.position.z += dz; cam.updateMatrixWorld();
  }
  function start() { anim = null; leave(); set(true); }
  // the leaf has come to the edge of a smaller map: say what its creek joins, and if the view was following it, show its whole path instead of the map's empty edge
  function edge(f) {
    const n = W.joins(f); pJoin.firstChild.textContent = n ? `Joins ${/ River$/.test(n) ? "the " : ""}${n} at the edge of this map` : "Leaves this map here"; pJoin.hidden = false; bFollow.hidden = true; areaT = -1e9;
    if (on && !busy() && !flying()) wholeTrip();
  }
  // "tap the map" on phones and upright tablets, until the first leaf; it takes no presses
  const hint = doc.createElement("p"); hint.id = "shtaphint"; hint.textContent = "Tap the map to see where its water goes"; ($("stage") || doc.body).appendChild(hint);
  W.HOOKS.drop.push(() => hint.remove());
  // the whole path on this page (the downhill run and the streams), tilted down enough to see it: from the direction the visitor is
  // looking, unless the path does not fit that way or the map turned (up to a quarter turn) shows it much larger
  const moved = (p, q) => Math.max(Math.abs(p.l - q.l), Math.abs(p.t - q.t), Math.abs(p.r - q.r), Math.abs(p.b - q.b)) > 6;          // the open part of the map changed since the path was framed (the card grew, a panel closed): frame it again
  function fit(uv) {          // the closest view that shows all these places in the free part of the map: [middle, distance, direction]
    const D = W.D; area = measure(); const step = Math.max(1, Math.floor(uv.length / 700)), pts = uv.filter((_, i) => i % step === 0 || i === uv.length - 1).map((q) => new T.Vector3((q[0] - 0.5) * D.wkm, W.heightUV(q[0], q[1]) / 1000 * D.vex, (q[1] - 0.5) * D.hkm));
    const box = new T.Box3().setFromPoints(pts), mid = box.getCenter(new T.Vector3()), c = W.controls, cam = W.camera.clone();
    const az0 = Math.atan2(W.camera.position.x - c.target.x, W.camera.position.z - c.target.z), tilt = area.m.width < area.m.height ? 1.15 : 0.95, dir = new T.Vector3();
    const pad = 22, padR = 46, full = area, t = mid.clone(), hold = full.hold; let a = full; let best = null, first = null;
    const place = (d) => { cam.position.copy(t).addScaledVector(dir, d); cam.lookAt(t); cam.updateMatrixWorld(); };
    const bounds = () => { const b = [1e9, 1e9, -1e9, -1e9]; for (const p of pts) { v.copy(p).project(cam); const x = a.m.left + (v.x + 1) / 2 * a.m.width, y = a.m.top + (1 - v.y) / 2 * a.m.height; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return b; };
    // clear of every button and the north arrow: no point of the path within 16 px of one (its start marker is about 9 px in radius)
    const clear = () => pts.every((p) => { v.copy(p).project(cam); const x = full.m.left + (v.x + 1) / 2 * full.m.width, y = full.m.top + (1 - v.y) / 2 * full.m.height; return !hold.some((r) => x > r[0] - 16 && x < r[2] + 16 && y > r[1] - 16 && y < r[3] + 16); });
    // the whole open part, the part under the buttons at its top, and the part beside them
    const tops = hold.filter((r) => r[3] < (full.t + full.b) / 2), part = (l, t0, r) => ({ ...full, l, t: t0, r, x: (l + r) / 2, y: (t0 + full.b) / 2 }), parts = [full];
    if (tops.length) { parts.push(part(full.l, Math.max(full.t, ...tops.map((r) => r[3]) ), full.r)); const x = Math.min(...tops.map((r) => r[0])); if (x > full.l + 120) parts.push(part(full.l, full.t, x)); }
    for (a of parts) for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.57]) {
    const az = az0 + turn; dir.set(Math.sin(az) * Math.cos(tilt), Math.sin(tilt), Math.cos(az) * Math.cos(tilt)); let got = null;
    for (let d = Math.max(c.minDistance * 1.2, W.D.wkm * 0.01); d <= c.maxDistance * 0.98; d *= 1.07) {
      t.copy(mid); place(d); let b = bounds();
      for (let k = 0; k < 4; k++) {
        const n0 = ndc((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, a.m), hit = v.set(n0[0], n0[1], 0.5).unproject(cam).sub(cam.position).normalize(); if (hit.y > -0.03) break;
        const q = hit.clone().multiplyScalar((mid.y - cam.position.y) / hit.y).add(cam.position), s = shift(cam, q, a.x, a.y, a.m); if (!s) break;
        [t.x, t.z] = clampT(t.x + s[0], t.z + s[1], d); place(d); b = bounds();
      }
      if (b[0] >= a.l + pad && b[2] <= a.r - padR && b[1] >= a.t + pad && b[3] <= a.b - pad && clear()) { got = [t.clone(), d, dir.clone()]; break; }
      if (!turn && a === full) first = [t.clone(), d, dir.clone()];
    }
    if (got && (!best || got[1] < best[1] * (best[3] ? 0.6 : 0.95))) best = got.concat(!turn);
    }
    return best || first;
  }
  function glide(best, now) {
    const c = W.controls, p1 = best[0].clone().addScaledVector(best[2], best[1]);
    if (now || calm()) { anim = null; c.target.copy(best[0]); W.camera.position.copy(p1); W.camera.lookAt(c.target); }
    else anim = { k: 0, t0: c.target.clone(), p0: W.camera.position.clone(), t1: best[0], p1 };
  }
  function wholeTrip(now) {          // now: at once, without the glide (a leaf that arrives from a smaller map)
    const f = W.state.leaf; if (!f || flying()) return; stop(); const best = fit(f.overland.concat(...W.leafLines())); if (!best) return;
    view = { d: best[1], t: best[0].clone(), leaf: f, fit: area, again: 0 }; glide(best, now === true);
    W.tripView(area.m.height / (2 * best[1] * Math.tan(W.camera.fov * Math.PI / 360)));
  }
  // a game's places (play.js): the same search, without the whole-trip look
  function frameAll(uv) { if (!uv || !uv.length || flying()) return; stop(); leave(); const best = fit(uv); if (best) glide(best); }
  bFollow.addEventListener("click", () => { if (on) stop(); else start(); }); bTrip.addEventListener("click", () => wholeTrip());
  map.addEventListener("keydown", (e) => { if (/^(Arrow|Page)|^[+=-]$/.test(e.key)) stop(); });
  doc.addEventListener("change", (e) => { if (view && e.target && /^(checkbox|radio)$/.test(e.target.type) && e.target.closest("#panel, #xpanel")) leave(); });          // a map layer switched in Settings is shown at once
  W.HOOKS.fly.push(() => { stop(); leave(); }); const dropped = () => { view = null; pJoin.hidden = true; bFollow.hidden = false; areaT = -1e9; if (busy()) stop(); else start(); putTrip(); if (W.state.leaf && W.state.leaf.trip) { stop(); arrive(W.state.leaf); } }; W.HOOKS.drop.push(dropped);
  addEventListener("wsmode", () => { if (L.mode === "play") stop(); }); addEventListener("resize", () => { areaT = -1e9; });
  // Play: an opened game comes to the top of its panel, so its first lines and buttons are in view
  doc.addEventListener("click", (e) => {
    const s = e.target.closest && e.target.closest("#gpanel .gsec > summary, #xpanel > details > summary"), id = s && s.parentElement.id; if (!s) return;
    // looked at again when the scroll should be over: a panel that is still drawing (or folding another game) can move it. A visitor's own touch ends it
    const h = hands, go = (k) => { const d = (id && $(id)) || s.parentElement, p = d.closest("#gpanel, #xpanel"); if (!p || !d.open || !d.isConnected || (k && hands !== h)) return;
      const hd = p.querySelector(".panelhead"), top = Math.max(p.getBoundingClientRect().top, hd && getComputedStyle(hd).position === "sticky" ? hd.getBoundingClientRect().bottom : -1e9), by = d.getBoundingClientRect().top - top;
      if (Math.abs(by) > 2) p.scrollTo({ top: p.scrollTop + by, behavior: "auto" }); };          // at once, with or without reduced motion: a smooth scroll left the game out of view for up to a second
    setTimeout(() => go(0), 0); requestAnimationFrame(() => go(0)); setTimeout(() => go(1), 600); setTimeout(() => go(2), 1200);
  });
  W.HOOKS.frame.push(frame);
  // a leaf that came from a smaller map opens on its whole trip. It is tried again if it did not take,
  // unless the visitor has touched the page since
  let hands = 0; for (const e of ["pointerdown", "wheel", "keydown"]) doc.addEventListener(e, () => hands++, { capture: true, passive: true });
  function arrive(f) { const h = hands; [0, 700, 1900, 3100].forEach((ms, k) => setTimeout(() => { if (W.state.leaf === f && !view && !busy() && (!k || hands === h)) wholeTrip(true); }, ms)); }
  L.follow = { start, stop, wholeTrip, frame: frameAll, state: () => ({ on, trip: !!view, moving: !!anim, area: area && { l: area.l, t: area.t, r: area.r, b: area.b, x: area.x, y: area.y } }) };
  if (W.state.leaf) dropped();          // on a slow load the leaf from the address is dropped before this part is ready: take it up now (12 29 26; it used to stay zoomed in, about once in 30 openings)
})();
