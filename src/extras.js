/* Reference add-ons for the watershed pages (11 30 26). Runs after engine.js and uses window.__shed.
   Everything here is read live by the visitor's browser from public services that allow it (checked 11 30 26):
   NOAA NWPS and NWS alerts, USGS Water Data API and NLDI, NRCS AWDB forecasts and Soil Data Access, FEMA NFHL,
   DOGAMI SLIDO, Macrostrat, MRLC NLCD, Oregon DEQ drinking water source areas, OWRD water rights and wells. */
(function () {
  "use strict";
  const W = window.__shed; if (!W) return;
  const { D, S, NIN, state, esc, A } = W;
  const $ = (id) => document.getElementById(id);
  const [X0, Y0, X1, Y1] = D.bbox;
  const now = () => new Date();
  const when = (d) => W.fmtWhen(d instanceof Date ? d : new Date(d));
  // 2.10.1: an error can come inside a normal (200) answer. That, an answer that can't be read, no answer in time and a missing field all
  // throw here, so the caller says the service isn't answering. Only a valid, empty answer may say "none".
  const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
  const WAIT = 25000, bad = () => { throw new Error("unreadable answer"); };
  const jget = (url, opt, ms) => timeout(fetch(url, opt).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((j) => { if (!j || typeof j !== "object" || j.error || j.errors) bad(); return j; }), ms || WAIT);
  const feats = (j) => (Array.isArray(j.features) ? j.features : bad());
  const alertsOf = (j) => { const fs = feats(j); if (fs.some((f) => !f || !f.properties || !f.properties.event || !f.properties.areaDesc)) bad(); return fs; };
  // the attributes of each feature of a map-service answer; every one must carry the named fields
  const attrs = (j, ...need) => feats(j).map((f) => { const a = f && f.attributes; if (!a || need.some((k) => !(k in a))) bad(); return a; });
  const srcLine = (html) => `<span class="small">Source: ${html}</span>`;
  // counties each watershed touches (1% of its area or more; checked against Census TIGERweb county lines Dec 1, 2026)
  const COUNTIES = { rogue: ["Jackson", "Josephine", "Curry", "Klamath", "Douglas"], bear: ["Jackson"], ashland: ["Jackson"], wagner: ["Jackson"],
    applegate: ["Jackson", "Josephine", "Siskiyou"], illinois: ["Josephine", "Curry", "Del Norte"], littlebutte: ["Jackson", "Klamath"], evans: ["Jackson", "Josephine"] }[D.key] || ["Jackson"];

  // ---------- 1. image overlays (reference layers) ----------
  const texW = Math.min(2048, D.texW), texH = Math.round(texW * D.texH / D.texW);
  const arcExport = (base, extra) => `${base}/export?bbox=${X0},${Y0},${X1},${Y1}&bboxSR=4326&imageSR=4326&size=${texW},${texH}&format=png32&transparent=true&f=image${extra || ""}`;
  const wms = (base, layer, extra) => `${base}?service=WMS&version=1.1.1&request=GetMap&layers=${layer}&styles=&bbox=${X0},${Y0},${X1},${Y1}&srs=EPSG:4326&width=${texW}&height=${texH}&format=image/png&transparent=true${extra || ""}`;
  const LAYERS = [
    { k: "flood", t: "FEMA flood zones", a: 0.55, url: () => arcExport("https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer", "&layers=show:28"),
      src: () => `${A("https://msc.fema.gov/portal/home", "FEMA National Flood Hazard Layer")}, live. Blue: 1% annual chance (100-year) floodplain; light: 0.2% (500-year).` },
    // v2.4: NOAA flood inundation mapping (terrain-based, HAND), live: where the river would spread now and at the 5-day forecast peak
    { k: "fimnow", t: "Flooding now (NOAA, experimental)", a: 0.7, url: () => arcExport("https://maps.water.noaa.gov/server/rest/services/nwm/ana_inundation_extent/MapServer", "&layers=show:0"),
      src: () => `${A("https://water.noaa.gov/about/nwm", "NOAA National Water Model")} current inundation extent, live, experimental; terrain-based (height above nearest drainage), so it misses levees and channel detail. Empty unless a river is above its high-flow threshold.` },
    { k: "fim5", t: "Flooding forecast, next 5 days (NOAA)", a: 0.7, url: () => arcExport("https://maps.water.noaa.gov/server/rest/services/rfc/rfc_based_5day_max_inundation_extent/MapServer", "&layers=show:0"),
      src: () => `${A("https://www.weather.gov/owp/operations", "NOAA River Forecast Center")} 5-day maximum inundation extent, live, experimental. Empty unless a flood is forecast. For warnings use the National Weather Service alerts.` },
    { k: "slides", t: "Landslides (DOGAMI)", a: 0.75, url: () => arcExport("https://gis.dogami.oregon.gov/arcgis/rest/services/Public/SLIDO_Inventory/MapServer"),
      src: () => `${A("https://www.oregongeology.org/slido/", "DOGAMI SLIDO landslide inventory")}, live. Mapped deposits, scarps and historic slide points.` },
    { k: "geology", t: "Geology (Macrostrat)", a: 0.6, tiles: true,
      src: () => `${A("https://macrostrat.org/map", "Macrostrat")} geologic map (CC-BY 4.0, from state and USGS maps), live. Tap the map for the unit at your spot.` },
    { k: "soils", t: "Soil map units", a: 0.85, url: () => wms("https://SDMDataAccess.sc.egov.usda.gov/Spatial/SDM.wms", "mapunitpoly"),
      src: () => `${A("https://websoilsurvey.nrcs.usda.gov/", "NRCS SSURGO")} via Soil Data Access, live. Outlines only; tap for the soil at your spot.` },
    { k: "nlcd", t: "Land cover (NLCD 2021)", a: 0.55, url: () => wms("https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms", "NLCD_2021_Land_Cover_L48"),
      src: () => `${A("https://www.mrlc.gov/data", "MRLC NLCD 2021")}, live. Dark green forest, tan shrub, yellow pasture, red developed.` },
    { k: "dwsa", t: "Drinking water source areas", a: 0.5, url: () => arcExport("https://arcgis.deq.state.or.us/arcgis/rest/services/DEQ_Services/DrinkingWaterSourceAreas/MapServer", "&layers=show:5,7"),
      src: () => `${A("https://www.oregon.gov/deq/wq/programs/Pages/DWP-Maps.aspx", "Oregon DEQ drinking water source areas")}, live. Land that drains to a public water intake or well.` },
    { k: "wq", t: "Water quality status (DEQ)", a: 0.85, url: () => arcExport("https://arcgis.deq.state.or.us/arcgis/rest/services/WQ/WQ_Assessment_2018_2020/MapServer", "&layers=show:3"),
      src: () => `${A("https://www.oregon.gov/deq/wq/Pages/epaApprovedIR.aspx", "Oregon DEQ 2018/2020 Integrated Report")}, live. Red: impaired (Category 5, needs a cleanup plan); orange: impaired with a plan (Category 4); green: meets standards. Tap the map for the stream at your spot.` },
    { k: "lsus", t: "Landslide susceptibility (DOGAMI)", a: 0.55, url: () => arcExport("https://gis.dogami.oregon.gov/arcgis/rest/services/Public/SLIDO42_DetailedLSSus/MapServer"),
      src: () => `${A("https://www.oregongeology.org/slido/", "DOGAMI landslide susceptibility")}, live. Red and orange: high and very high; yellow: moderate. Tap the map for the class at your spot.` },
    { k: "debris", t: "Post-fire debris-flow hazard (USGS)", a: 0.85, url: () => arcExport("https://earthquake.usgs.gov/arcgis/rest/services/ls/pwfdf/MapServer", "&layers=show:5,4,9"),
      src: () => `${A("https://landslides.usgs.gov/hazards/postfire_debrisflow/", "USGS post-fire debris-flow hazard assessments")}, live. Shown only for recent fires USGS has assessed; often none here.` },
    { k: "wet", t: "Wetlands (NWI)", a: 0.7, url: () => arcExport("https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer"),
      src: () => `${A("https://www.fws.gov/program/national-wetlands-inventory", "US Fish and Wildlife Service National Wetlands Inventory")}, live. The service draws wetlands only at closer scales, so the Rogue page may show none; tap for wetlands near your spot.` },
    { k: "land", t: "Land manager (BLM, Forest Service, state)", a: 0.5, url: () => arcExport("https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_Cached_without_PriUnk/MapServer"),
      src: () => `${A("https://www.blm.gov/services/geospatial", "BLM Surface Management Agency")}, live. Yellow BLM, green Forest Service, blue state; private land is left clear.` },
    { k: "rights", t: "Water rights (points of diversion)", a: 0.9, url: () => arcExport("https://gis.wrd.state.or.us/server/rest/services/dynamic/PODs_By_Source_WGS84/MapServer"),
      src: () => `${A("https://apps.wrd.state.or.us/apps/wr/wrinfo/", "OWRD water rights")}, live. Each dot is a permitted diversion; tap for the ones near your spot.` },
  ];
  // Macrostrat tiles are Web Mercator: stitch them, then stretch row by row into the page's lat/lon frame
  function geologyCanvas() {
    const lonSpan = X1 - X0; let z = Math.floor(Math.log2(360 * texW / 256 / lonSpan)) - 1; z = Math.max(6, Math.min(12, z));
    const n = 2 ** z, tx = (lon) => (lon + 180) / 360 * n, ty = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2 * n;
    const ax = Math.floor(tx(X0)), bx = Math.floor(tx(X1)), ay = Math.floor(ty(Y1)), by = Math.floor(ty(Y0));
    const mos = document.createElement("canvas"); mos.width = (bx - ax + 1) * 256; mos.height = (by - ay + 1) * 256; const mc = mos.getContext("2d");
    const jobs = []; let got = 0;
    for (let x = ax; x <= bx; x++) for (let y = ay; y <= by; y++) jobs.push(new Promise((ok) => {
      const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => { mc.drawImage(im, (x - ax) * 256, (y - ay) * 256); got++; ok(); }; im.onerror = ok;
      im.src = `https://tiles.macrostrat.org/carto/${z}/${x}/${y}.png`;
    }));
    return Promise.all(jobs).then(() => {
      if (!got) bad();
      const out = document.createElement("canvas"); out.width = texW; out.height = texH; const oc = out.getContext("2d");
      const sx0 = (tx(X0) - ax) * 256, sx1 = (tx(X1) - ax) * 256; const step = 4;
      for (let r = 0; r < texH; r += step) {
        const latA = Y1 - (Y1 - Y0) * r / texH, latB = Y1 - (Y1 - Y0) * Math.min(texH, r + step) / texH;
        const syA = (ty(latA) - ay) * 256, syB = (ty(latB) - ay) * 256;
        oc.drawImage(mos, sx0, syA, sx1 - sx0, Math.max(0.5, syB - syA), 0, r, texW, Math.min(step, texH - r));
      }
      return out;
    });
  }
  function loadLayer(L) {
    $("ovnote").innerHTML = `Loading ${esc(L.t)}...`;
    const done = (img) => { L.obj.img = img; W.drawTexture(); $("ovnote").innerHTML = LAYERS.filter((x) => x.obj && x.obj.on).map((x) => `<b>${esc(x.t)}:</b> ${x.src()} Loaded ${esc(when(now()))}.`).join("<br>"); };
    if (L.tiles) { geologyCanvas().then(done).catch(() => ($("ovnote").textContent = `${L.t} could not be loaded right now.`)); return; }
    const im = new Image(); im.crossOrigin = "anonymous";
    im.onload = () => done(im); im.onerror = () => { $("ovnote").textContent = `${L.t} could not be loaded right now.`; };
    im.src = L.url();
  }
  $("overlays").innerHTML = LAYERS.map((L) => `<label class="check"><input type="checkbox" data-ov="${L.k}"> ${esc(L.t)}</label>`).join("") +
    `<label class="check"><input type="checkbox" id="showfires"> Burned areas since 2000 (MTBS)</label>`;
  LAYERS.forEach((L) => {
    L.obj = { img: null, on: false, alpha: L.a }; W.OVL.push(L.obj);
    document.querySelector(`[data-ov="${L.k}"]`).addEventListener("change", (e) => {
      L.obj.on = e.target.checked;
      if (L.obj.on && !L.obj.img) loadLayer(L); else { W.drawTexture(); $("ovnote").innerHTML = LAYERS.filter((x) => x.obj.on).map((x) => `<b>${esc(x.t)}:</b> ${x.src()}`).join("<br>"); }
    });
  });
  $("showfires").addEventListener("change", (e) => {
    state.fires = e.target.checked; W.drawTexture();
    $("firenote").innerHTML = state.fires ? (D.fires && D.fires.length ? `Burned areas (orange): ${D.fires.slice().sort((a, b) => b.y - a.y).map((f) => `${esc(f.n)} ${f.y} (${Math.round(f.ac).toLocaleString("en-US")} ac)`).join(", ")}. ` : "No fires of 1,000 acres or more since 2000 in or near this watershed. ") +
      `Source: ${A("https://www.mtbs.gov/", "MTBS burned area boundaries")} (USFS and USGS), wildfires 2000 to 2026, pulled Nov 30, 2026.` : "";
  });

  // ---------- 2. NOAA river forecasts and flood status, NWS alerts ----------
  const NW = {};             // USGS id -> NWPS gauge
  // NOAA gauge ids were matched to USGS ids at build time (NOAA's own usgsId field); the page asks for each gauge's record
  const nwps = Promise.all(D.gauges.filter((g) => g.lid).map((g) => jget(`https://api.water.noaa.gov/nwps/v1/gauges/${g.lid}`)
    .then((d) => { if (d.status && typeof d.status === "object") NW[g.id] = { lid: g.lid, status: d.status, pedts: d.pedts, detail: d }; }).catch(() => {})));
  const CAT = { no_flooding: "below flood stage", action: "at action stage (near flooding)", minor: "MINOR FLOODING", moderate: "MODERATE FLOODING", major: "MAJOR FLOODING", not_defined: "no flood stage set", obs_not_current: "reading not current", out_of_service: "out of service" };
  function nwsLine(id) {
    const n = NW[id]; if (!n) return "";
    const st = n.status || {}; const o = st.observed || {}, f = st.forecast || {};
    const fl = n.detail && n.detail.flood && n.detail.flood.categories; const fs = fl && fl.minor && fl.minor.stage > 0 ? fl.minor.stage : null;
    const parts = [`NOAA ${A(`https://water.noaa.gov/gauges/${n.lid}`, n.lid)}: ${esc(CAT[o.floodCategory] || o.floodCategory || "no status")}`];
    if (o.primary > -999) parts.push(`stage ${o.primary} ft at ${esc(when(o.validTime))}`);
    if (fs) parts.push(`flood stage ${fs} ft`);
    if (f.primary > -999 && f.validTime) parts.push(`NOAA forecast ${f.primary} ft at ${esc(when(f.validTime))} (${esc(CAT[f.floodCategory] || f.floodCategory || "")})`);
    return parts.join(", ");
  }
  function loadAlerts() {
    jget("https://api.weather.gov/alerts/active?area=OR,CA").then((j) => {
      const fs = alertsOf(j).filter((f) => COUNTIES.some((c) => (f.properties.areaDesc || "").includes(c)) && (f.properties.areaDesc || "").match(/OR|Jackson|Josephine|Curry|Klamath|Douglas|Siskiyou|Del Norte/));
      const box = $("alerts");
      const water = fs.filter((f) => /Flood|Hydrologic|Rain|Winter|Storm|Snow|Fire|Heat|Wind/i.test(f.properties.event));
      box.innerHTML = water.length ? `<ul class="stations">${water.map((f) => `<li><strong>${esc(f.properties.event)}</strong> <span class="small">${esc(f.properties.areaDesc)}</span><br>${esc(f.properties.headline || "")}<br>${srcLine(`${A(f.properties["@id"] || f.id, "National Weather Service")}, issued ${esc(when(f.properties.sent))}, until ${esc(when(f.properties.ends || f.properties.expires))}`)}</li>`).join("")}</ul>`
        : `<p class="small">No flood, storm, winter, fire or heat alerts for ${esc(COUNTIES.join(", "))} ${COUNTIES.length > 1 ? "counties" : "County"} right now. Source: ${A("https://www.weather.gov/mfr/", "National Weather Service, Medford")}, checked ${esc(when(now()))}.</p>`;
      const flood = water.find((f) => /Flood/i.test(f.properties.event));
      $("alertbar").hidden = !flood; if (flood) $("alertbar").innerHTML = `<strong>${esc(flood.properties.event)}</strong>: ${esc(flood.properties.headline || "")} ${A(flood.properties["@id"] || flood.id, "Details")}`;
    }).catch(() => { $("alerts").innerHTML = `<p class="small">The weather alert service isn't answering right now. ${srcLine(A("https://www.weather.gov/mfr/", "National Weather Service, Medford"))}</p>`; });
  }
  loadAlerts();

  // ---------- 3. gauge list add-ons: dam notes, water temperature, flood records, NOAA status, 30-day graph ----------
  const gaugeBox = $("gaugelist");
  const DAM = { "14335072": "Just below Lost Creek Dam: flow here is mostly the dam's release (Corps of Engineers).", "14337600": "Below Lost Creek Dam: flow is mostly the dam's release (Corps of Engineers).",
    "14362000": "Below Applegate Dam: flow is mostly the dam's release (Corps of Engineers).", "14332000": "Flow affected by upstream diversions (USGS peak-flow code 6)." };
  const TEMP = {};
  const tempLine = (id) => {
    const t = TEMP[id]; if (!t) return "";
    const crit = t.v > 18 ? " Above 18 °C, Oregon's limit for salmon rearing and migration." : t.v > 16 ? " Above 16 °C, Oregon's limit for core cold-water habitat." : t.v > 13 ? " Above 13 °C, Oregon's limit where salmon spawn." : "";
    return `Water temperature ${esc(degC(t.v))} at ${esc(when(t.at))}.${crit} <span>(Oregon's limits are 7-day averages of daily highs, OAR 340-041-0028; one reading is a guide only.)</span>`;
  };
  W.usgsLatest(D.gauges.map((g) => g.id), "00010").then((L) => {
    for (const [id, x] of Object.entries(L)) if (Date.now() - x.at < 3 * 864e5) TEMP[id] = { v: x.v, at: x.at.toISOString() };
    gaugeBox.querySelectorAll("li").forEach((li) => { const a = li.querySelector("a"); const id = a && (a.href.match(/USGS-(\d+)/) || [])[1]; const el = li.querySelector(".temp"); if (el && id) el.innerHTML = tempLine(id); });
  }).catch(() => {});
  function floodLine(G) {
    const f = G.fl; const r = f.top[0]; const q = W.state.live[G.id];
    let rp = "";
    if (f.T && q > 0) {
      const Ts = Object.keys(f.T).map(Number).sort((a, b) => a - b);
      const fn = W.state.past ? `Flow on ${W.state.past.label}` : "Flow now";
      if (q < f.T["2"]) rp = ` ${fn} is below the 2-year flood.`;
      else { let k = Ts.filter((t) => f.T[t] <= q).pop(); rp = ` ${fn} is about a ${k}-year flood or more.`; }
    }
    return `Flood record: ${esc(W.UN.q(r.q))} on ${esc(r.date)} (${f.n} annual peaks, ${esc(f.years[0])} to ${esc(f.years[1])}).` +
      (f.T ? ` Floods expected once in 2, 10 and 100 years on average: ${["2", "10", "100"].map((t) => esc(W.UN.q(f.T[t])) + (f.ci90 ? ` (90% range ${esc(W.UN.q(f.ci90[t][0]))} to ${esc(W.UN.q(f.ci90[t][1]))})` : "")).join(", ")}${f.regulatedFrom ? `, fitted to ${f.regulatedFrom} on, the years USGS marks as affected by dams or diversions` : ""}.${rp}` : "") +
      (G.pk ? ` USGS published (GageStats): ${["2", "10", "100"].filter((t) => G.pk[t]).map((t) => `${t}-year ${esc(W.UN.q(G.pk[t][0]))}`).join(", ")}, from ${G.pk[Object.keys(G.pk)[0]][1]} years of record${f.regulatedFrom ? ", which can include years before the dams" : ""}.` : "") +
      ` <span>(${A(W.LINK.usgs(G.id), "USGS annual peaks")}; flood sizes here are a station fit by moments, with a 90% range from a parametric bootstrap; the official USGS method is Bulletin 17C. See Methods.)</span>`;
  }
  function decorateGauges() {
    gaugeBox.querySelectorAll("li").forEach((li) => {
      const a = li.querySelector("a"); if (!a) return; const id = (a.href.match(/USGS-(\d+)/) || [])[1]; if (!id || li.dataset.done) return;
      li.dataset.done = "1";
      const G = D.gauges.find((x) => x.id === id);
      if (DAM[id]) { const dn = document.createElement("div"); dn.className = "small"; dn.textContent = DAM[id]; li.appendChild(dn); }
      const tp = document.createElement("div"); tp.className = "small temp"; tp.innerHTML = tempLine(id); li.appendChild(tp);
      if (G && G.fl) { const fd = document.createElement("div"); fd.className = "small"; fd.innerHTML = floodLine(G); li.appendChild(fd); }
      const n = document.createElement("div"); n.className = "small nws"; n.innerHTML = nwsLine(id); li.appendChild(n);
      const b = document.createElement("button"); b.type = "button"; b.textContent = "30-day graph"; b.className = "mini";
      b.setAttribute("aria-label", `30-day graph for ${G ? G.name : "USGS " + id}`); li.appendChild(b);
      b.addEventListener("click", () => { b.disabled = true; hydrograph(id, li).finally(() => (b.disabled = false)); });
    });
  }
  new MutationObserver(() => decorateGauges()).observe(gaugeBox, { childList: true });
  nwps.then(() => { gaugeBox.querySelectorAll("li").forEach((li) => { const a = li.querySelector("a"); const id = a && (a.href.match(/USGS-(\d+)/) || [])[1]; const el = li.querySelector(".nws"); if (el && id) el.innerHTML = nwsLine(id); }); });
  async function hydrograph(id, li) {
    let cv = li.querySelector("canvas.hg"); let note = li.querySelector(".hgnote");
    if (!cv) { cv = document.createElement("canvas"); cv.className = "hg"; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `Discharge at USGS ${id}, last 30 days, with normal range`); li.appendChild(cv); note = document.createElement("p"); note.className = "small hgnote"; li.appendChild(note); }
    note.textContent = "Loading 30 days of readings...";
    try {
      const [iv, dv] = await Promise.all([
        W.usgsItems("continuous", `monitoring_location_id=USGS-${id}&parameter_code=00060&time=P30D`),
        W.usgsItems("daily", `monitoring_location_id=USGS-${id}&parameter_code=00060&statistic_id=00003`),
      ]);
      iv.sort((a, b) => (a.time < b.time ? -1 : 1));
      const obs = iv.filter((_, k) => k % 4 === 0).map((v) => [new Date(v.time).getTime(), parseFloat(v.value)]).filter((p) => p[1] >= 0);
      // v2.4: USGS's new API has no daily statistics, so the bands are worked out here from the gauge's whole record of
      // approved daily means: for each calendar date, the 10th to 90th percentiles across years (USGS's own method uses the same daily means)
      const byDay = {};
      for (const p of dv) { if (p.approval_status !== "Approved") continue; const v = parseFloat(p.value); if (!(v >= 0)) continue; const k = `${+p.time.slice(5, 7)}-${+p.time.slice(8, 10)}`; (byDay[k] = byDay[k] || []).push(v); }
      const pct = (a, q) => { const i = (a.length - 1) * q, lo = Math.floor(i); return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo); };
      const stat = {}; let nYears = 0;
      for (const [k, a] of Object.entries(byDay)) { if (a.length < 5) continue; a.sort((x, y) => x - y); nYears = Math.max(nYears, a.length); stat[k] = { p10_va: pct(a, .1), p25_va: pct(a, .25), p50_va: pct(a, .5), p75_va: pct(a, .75), p90_va: pct(a, .9) }; }
      let fc = [];
      const n = NW[id];
      if (n && n.pedts && n.pedts.forecast) {
        try { const sf = await jget(`https://api.water.noaa.gov/nwps/v1/gauges/${n.lid}/stageflow`); fc = ((sf.forecast || {}).data || []).map((d) => [new Date(d.validTime).getTime(), d.secondary * 1000]).filter((p) => p[1] > 0); } catch (e) { /* no forecast */ }
      }
      drawHG(cv, obs, stat, fc);
      const lastObs = obs[obs.length - 1];
      note.innerHTML = `Line: discharge every hour, last 30 days${fc.length ? "; dashed: NOAA forecast" : ""}. Shading: 25th to 75th percentile (dark) and 10th to 90th (light) of the approved daily means for each date, up to ${nYears} years, worked out here. ` +
        `${srcLine(`${A(W.LINK.usgs(id), "USGS " + id)} readings and daily values from the USGS Water Data API${lastObs ? `, latest ${esc(when(new Date(lastObs[0])))}` : ""}, provisional${fc.length ? `; ${A(`https://water.noaa.gov/gauges/${n.lid}`, "NOAA NWRFC forecast")}` : ""}`)}`;
    } catch (e) { note.textContent = "The graph could not be loaded right now."; }
  }
  function drawHG(cv, obs, stat, fc) {
    const dpr = Math.min(window.devicePixelRatio, 2); const w = cv.clientWidth || 300, h = 150; cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + "px";
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const t0 = Date.now() - 30 * 864e5, t1 = Math.max(Date.now(), ...fc.map((p) => p[0]));
    const days = []; for (let t = t0; t <= t1; t += 864e5) { const d = new Date(t); const s = stat[`${d.getMonth() + 1}-${d.getDate()}`]; if (s) days.push({ t, p10: +s.p10_va, p25: +s.p25_va, p50: +s.p50_va, p75: +s.p75_va, p90: +s.p90_va }); }
    const all = obs.map((p) => p[1]).concat(fc.map((p) => p[1]), days.flatMap((d) => [d.p10, d.p90])).filter((v) => v > 0);
    if (!all.length) return;
    const lo = Math.log10(Math.min(...all) * 0.8), hi = Math.log10(Math.max(...all) * 1.2);
    const pl = 44, pr = 6, pt = 6, pb = 18;
    const X = (t) => pl + (w - pl - pr) * (t - t0) / (t1 - t0), Y = (v) => pt + (h - pt - pb) * (1 - (Math.log10(Math.max(v, 1e-3)) - lo) / (hi - lo));
    const band = (a, b, col) => { if (!days.length) return; g.beginPath(); days.forEach((d, k) => g[k ? "lineTo" : "moveTo"](X(d.t), Y(d[a]))); days.slice().reverse().forEach((d) => g.lineTo(X(d.t), Y(d[b]))); g.closePath(); g.fillStyle = col; g.fill(); };
    band("p10", "p90", "rgba(120,170,210,.18)"); band("p25", "p75", "rgba(120,170,210,.35)");
    g.strokeStyle = "rgba(200,220,235,.6)"; g.setLineDash([2, 3]); g.beginPath(); days.forEach((d, k) => g[k ? "lineTo" : "moveTo"](X(d.t), Y(d.p50))); g.stroke(); g.setLineDash([]);
    g.strokeStyle = "#ffd34d"; g.lineWidth = 2; g.beginPath(); obs.forEach((p, k) => g[k ? "lineTo" : "moveTo"](X(p[0]), Y(p[1]))); g.stroke();
    if (fc.length) { g.setLineDash([5, 4]); g.strokeStyle = "#ff9b5e"; g.beginPath(); fc.forEach((p, k) => g[k ? "lineTo" : "moveTo"](X(p[0]), Y(p[1]))); g.stroke(); g.setLineDash([]); }
    g.fillStyle = "#c9d4de"; g.font = "12px Aptos, Calibri, Arial, sans-serif"; g.lineWidth = 1;
    const f = (v) => W.UN.q(v).replace(/ (cfs|m³\/s)$/, "");
    g.fillText(f(10 ** hi / 1.2), 2, pt + 10); g.fillText(f(10 ** lo / 0.8), 2, h - pb); g.fillText(W.US ? "cfs" : "m³/s", 2, (h - pb) / 2 + 6);
    const d0 = new Date(t0); g.fillText(`${d0.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, pl, h - 4);
    const tN = "today"; g.fillText(tN, X(Date.now()) - g.measureText(tN).width / 2, h - 4);
  }

  // ---------- 4. NRCS water supply forecasts ----------
  // NRCS forecast points (USGS gauges); the four pages added 11 30 26 checked against AWDB's 2025 forecasts Dec 1, 2026
  // (Little Butte and Evans have none)
  const FCP = { rogue: ["14328000", "14337600", "14359000", "14361500", "14362000", "14372300", "14377100"], bear: ["14357500", "14359000"], ashland: ["14357500"], wagner: ["14357500"],
    applegate: ["14362000"], illinois: ["14375100", "14377100"] }[D.key] || [];
  function loadForecasts() {
    const wy = now().getMonth() >= 9 ? now().getFullYear() : now().getFullYear() - 1;
    const url = (a, b) => `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/forecasts?stationTriplets=${FCP.map((s) => s + ":OR:USGS").join(",")}&beginPublicationDate=${a}&endPublicationDate=${b}`;
    const box = $("forecasts"); if (!FCP.length) { box.textContent = ""; return; }
    const show = (j, label) => {
      const rows = []; if (!Array.isArray(j) || j.some((st) => !st || !Array.isArray(st.data))) bad();
      for (const st of j) {
        const fs = (st.data || []).filter((d) => d.elementCode === "SRVO" && d.forecastValues && d.forecastValues["50"] != null);
        if (!fs.length) continue;
        const lastPub = fs.map((d) => d.publicationDate).sort().pop(); const cur = fs.filter((d) => d.publicationDate === lastPub);
        const main = cur.find((d) => d.forecastPeriod[0] === "04-01" && d.forecastPeriod[1] === "09-30") || cur.find((d) => d.forecastPeriod[1] === "09-30") || cur[0];
        const v = main.forecastValues; const kaf = (x) => W.US ? `${Math.round(x).toLocaleString("en-US")},000 acre-feet` : `${Math.round(x * 1.233482).toLocaleString("en-US")} million m³`;
        rows.push(`<li><strong>${esc(st.forecastPointName)}</strong><br>${esc(main.forecastPeriod[0])} to ${esc(main.forecastPeriod[1])} volume: ${esc(kaf(v["50"]))} most likely, ${main.periodNormal ? `${Math.round(100 * v["50"] / main.periodNormal)}% of normal (${esc(kaf(main.periodNormal))})` : ""}. Range ${esc(kaf(v["90"]))} (90% chance of more) to ${esc(kaf(v["10"]))} (10% chance of more).<br>${srcLine(`${A(W.LINK.usgs(st.stationTriplet.split(":")[0]), "NRCS forecast point " + st.stationTriplet.split(":")[0])}, issued ${esc(W.fmtDay(main.issueDate.slice(0, 10)))}, ${esc(main.forecastStatus)}`)}</li>`);
      }
      return rows.length ? `${label}<ul class="stations">${rows.join("")}</ul>` : "";
    };
    jget(url(`${wy}-10-01`, `${wy + 1}-09-30`)).then((j) => {
      const h = show(j, "");
      if (h) { box.innerHTML = h; return; }
      return jget(url(`${wy - 1}-10-01`, `${wy}-09-30`)).then((k) => {
        box.innerHTML = `<p class="small">NRCS issues water supply forecasts January to June. None yet for water year ${wy + 1}; the last ones (water year ${wy}) are shown for reference.</p>` + show(k, "");
      });
    }).catch(() => { box.innerHTML = `<p class="small">The NRCS forecast service isn't answering right now. ${srcLine(A("https://www.nrcs.usda.gov/resources/data-and-reports/snow-and-water-interactive-map", "NRCS water supply forecasts"))}</p>`; });
  }
  loadForecasts();

  // ---------- 5. about your spot: flood zone, geology, soil, land cover, drinking water, water rights, wells, alerts, basin ----------
  const NLCD = [[11, "Open water", 0x466b9f], [12, "Perennial ice or snow", 0xd1def8], [21, "Developed, open space", 0xdec5c5], [22, "Developed, low intensity", 0xd99282], [23, "Developed, medium intensity", 0xeb0000],
    [24, "Developed, high intensity", 0xab0000], [31, "Barren land", 0xb3ac9f], [41, "Deciduous forest", 0x68ab5f], [42, "Evergreen forest", 0x1c5f2c], [43, "Mixed forest", 0xb5c58f], [52, "Shrub and scrub", 0xccb879],
    [71, "Grassland", 0xdfdfc2], [81, "Pasture and hay", 0xdcd939], [82, "Cultivated crops", 0xab6c28], [90, "Woody wetlands", 0xb8d9eb], [95, "Herbaceous wetlands", 0x6c9fb8]];
  const nlcdClass = (r, g, b) => { let best = null, bd = 1e9; for (const c of NLCD) { const d = Math.abs((c[2] >> 16) - r) + Math.abs(((c[2] >> 8) & 255) - g) + Math.abs((c[2] & 255) - b); if (d < bd) { bd = d; best = c; } } return bd < 60 ? best : null; };
  const nlcdImage = (x0, y0, x1, y1, w, h) => new Promise((ok, no) => {
    const im = new Image(); im.crossOrigin = "anonymous";
    im.onload = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.drawImage(im, 0, 0); try { ok(g.getImageData(0, 0, w, h)); } catch (e) { no(e); } };
    im.onerror = no;
    im.src = `https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms?service=WMS&version=1.1.1&request=GetMap&layers=NLCD_2021_Land_Cover_L48&styles=&bbox=${x0},${y0},${x1},${y1}&srs=EPSG:4326&width=${w}&height=${h}&format=image/png`;
  });
  const sec = {};
  function put(k, title, html) { sec[k] = `<div class="spotsec"><h3>${esc(title)}</h3>${html}</div>`; render(); }
  const ORDER = ["alerts", "flood", "clim", "geology", "slides", "lsus", "soil", "pave", "nlcd", "wet", "land", "wq", "samples", "dw", "rights", "wells", "fishpath", "boat", "basin", "spill", "ss"];
  // PRISM 1991-2020 normals at a point (4 km cells, nearest cell)
  const CL = D.clim;
  const climAt = (lon, lat) => {
    if (!CL) return null; const c = Math.floor((lon - CL.x0) / CL.dx), r = Math.floor((CL.y1 - lat) / CL.dy);
    if (c < 0 || r < 0 || c >= CL.w || r >= CL.h) return null; const k = r * CL.w + c;
    return CL.p[k] === null ? null : { p: CL.p[k], t: CL.t[k] / 10 };
  };
  const mmIn = (mm) => W.US ? `${Math.round(mm / 25.4).toLocaleString("en-US")} in` : `${Math.round(mm).toLocaleString("en-US")} mm`;
  const degC = (c) => W.US ? `${Math.round(c * 9 / 5 + 32)} °F` : `${(Math.round(c * 10) / 10).toFixed(1)} °C`;
  function render() { $("spotmore").innerHTML = ORDER.filter((k) => sec[k]).map((k) => sec[k]).join(""); }
  let seq = 0;
  // ---------- "if you pave or roof part of this lot" (v2.4): NRCS TR-55 curve-number runoff for one storm ----------
  // Curve numbers, TR-55 (USDA NRCS 1986) table 2-2a: impervious 98; open space in good condition (grass over 75%) A 39, B 61,
  // C 74, D 80; woods in good condition A 30, B 55, C 70, D 77. Runoff Q = (P - 0.2S)^2 / (P + 0.8S) for P > 0.2S, S = 1000/CN - 10, inches.
  // A dual soil group such as C/D is taken as the undrained group (the second letter), as TR-55 directs for undrained land.
  const PAVE = { hsg: null };
  const CN = { lawn: { A: 39, B: 61, C: 74, D: 80 }, woods: { A: 30, B: 55, C: 70, D: 77 } };
  const runoff = (P, cn) => { const S_ = 1000 / cn - 10; return P > 0.2 * S_ ? (P - 0.2 * S_) ** 2 / (P + 0.8 * S_) : 0; };
  function paveRender() {
    if (!PAVE.hsg || !CN.lawn[PAVE.hsg]) return;
    const a = parseFloat(($("pavearea") || {}).value) || 500, P = parseFloat(($("pavestorm") || {}).value) || 2, cov = ($("pavecov") || {}).value || "lawn";
    const before = runoff(P, CN[cov][PAVE.hsg]), after = runoff(P, 98);
    const gal = (q) => Math.round(q / 12 * a * 7.48052).toLocaleString("en-US");
    const vol = (q) => W.US ? `${gal(q)} gallons` : `${Math.round(q * 25.4 / 1000 * a * 0.092903 * 1000).toLocaleString("en-US")} litres`;
    put("pave", "If you pave or roof part of this spot", `<div class="row"><label for="pavearea">Area, sq ft</label><input id="pavearea" type="number" min="1" value="${a}" style="inline-size:6rem">
      <label for="pavecov">now</label><select id="pavecov"><option value="lawn"${cov === "lawn" ? " selected" : ""}>lawn or garden</option><option value="woods"${cov === "woods" ? " selected" : ""}>woods</option></select>
      <label for="pavestorm">storm, inches in 24 h</label><input id="pavestorm" type="number" min="0.1" step="0.1" value="${P}" style="inline-size:5rem"></div>
      <p>In that storm, ${a.toLocaleString("en-US")} sq ft of ${cov === "lawn" ? "lawn" : "woods"} on this soil (group ${esc(PAVE.hsg)}) sheds about <strong>${vol(before)}</strong>; as roof or pavement it sheds about <strong>${vol(after)}</strong>. The difference, <strong>${vol(after - before)}</strong>, is roughly what a rain garden, dry well or permeable paving would need to hold to keep this storm's runoff as it is now.</p>` +
      srcLine(`USDA NRCS Technical Release 55 (1986) curve numbers (table 2-2a: lawn in good condition, woods in good condition, impervious 98) with the soil's hydrologic group from SSURGO above. A planning estimate for one storm; local stormwater rules (city or county) set the storm and method a permit uses`));
  }
  $("spotmore").addEventListener("change", (e) => { if (/^pave/.test(e.target.id)) paveRender(); });
  // ---------- spill planning (v2.4): Jobson (1996), USGS WRIR 96-4013, the method behind USGS's Time of Travel tool ----------
  // Peak velocity without slope, eq. 14 (most probable) and eq. 15 (99% envelope), in SI: Vp = a + b (D'a)^0.821 (Q'a)^-0.465 Q/Da,
  // D'a = Da^1.25 g^0.5 / Qa (eq. 10), Q'a = Q / Qa (eq. 11). Unit-peak concentration eq. 7: Cup = 857 Tp^-0.760 (Q/Qa)^-0.079,
  // Tp in hours, Cup per second. Leading edge eq. 18: Tl = 0.890 Tp. Passage to 10% of peak eq. 19: Td10 = 2x10^6 / Cup seconds.
  // Peak concentration (rearranged eq. 4): Cp = Cup Mi / (10^6 Q), Mi in mg, Q in L/s, Cp in mg/L. Conservative, fully mixed.
  // Checked against the report's example 1: velocities 0.264 and 0.646 m/s reproduced; unit peaks 108 and 214 per second
  // against the report's rounded 100 and 202.
  const SPILL_INTRO = `<p class="small">For a spill of a substance that dissolves and does not break down, entered at the stream under your leaf: when the front, the peak and most of the cloud pass each drinking-water intake downstream, and how strong the peak is. USGS method (Jobson, 1996). Not for oil or floating material.</p><div class="row"><label for="spillkg">Amount spilled, kg</label><input id="spillkg" type="number" min="0" step="any" value="1000" style="inline-size:7rem"><button type="button" id="spillgo" class="mini">Estimate</button></div>`;
  function spillCalc(kg) {
    const L = W.state.leaf; if (!L) return null;
    const g = 9.80665, cfs = 0.0283168;
    let i = L.start, t = 0, tm = 0, guard = 0; const hits = [];
    const intakeAt = {}; (D.intakes || []).forEach((x) => (intakeAt[x.seg] = (intakeAt[x.seg] || []).concat([x])));
    while (i >= 0 && guard++ < 5000) {
      if (S.lake[i] >= 0) return { hits, stop: D.names[S.lake[i]] };            // the method is for rivers: it stops at a lake
      const Q = Math.max(W.state.Q[i], 0.01) * cfs, Qa = Math.max(D.q[i][0] || 0, 0.01) * cfs, Da = Math.max(S.da[i], 0.01) * 1e6;
      const Dpa = Math.pow(Da, 1.25) * Math.sqrt(g) / Qa, Qpa = Q / Qa, k = Math.pow(Dpa, 0.821) * Math.pow(Qpa, -0.465) * Q / Da;
      const len = S.len[i] * 1000 * (i === L.start ? 1 - (L.startF || 0) : 1);
      t += len / (0.020 + 0.051 * k); tm += len / (0.2 + 0.093 * k);
      if (intakeAt[i] && i !== L.start) {
        const Tp = t / 3600, Tpm = tm / 3600, QLs = Q * 1000;
        const cup = 857 * Math.pow(Tp, -0.760) * Math.pow(Qpa, -0.079), cupm = 857 * Math.pow(Tpm, -0.760) * Math.pow(Qpa, -0.079);
        hits.push({ x: intakeAt[i], Tp, Tpm, Tl: 0.89 * Tp, Tlm: 0.89 * Tpm, td: 2e6 / cup / 3600, tdm: 2e6 / cupm / 3600, cp: cup * kg * 1e6 / (1e6 * QLs), cpm: cupm * kg * 1e6 / (1e6 * QLs) });
      }
      i = S.dn[i];
    }
    return { hits };
  }
  W.spillCalc = spillCalc;   // v2.7: play.js checks its spill plume against this
  function spillRender() {
    const kg = parseFloat(($("spillkg") || {}).value); if (!(kg > 0)) return;
    const r = spillCalc(kg); if (!r) return;
    const h = (x) => W.fmtT(x * 3600), c = (v) => v >= 100 ? `${Math.round(v).toLocaleString("en-US")} mg/L` : v >= 1 ? `${v.toFixed(1)} mg/L` : v >= 0.001 ? `${Number((v * 1000).toPrecision(2)).toLocaleString("en-US")} µg/L` : "under 1 µg/L";
    const rows = r.hits.map((y) => `<div><dt>${esc([...new Set(y.x.map((z) => z.t))].join(", "))} (${esc(y.x.map((z) => z.s).join("; "))})</dt><dd>front in ${esc(h(y.Tl))}, peak ${esc(c(y.cp))} in ${esc(h(y.Tp))}, mostly past ${esc(h(y.Tl + y.td))} after the spill<span class="small"> (fastest likely: front ${esc(h(y.Tlm))}, peak ${esc(c(y.cpm))} at ${esc(h(y.Tpm))})</span></dd></div>`).join("");
    put("spill", "Spill planning: when and how strong at the intakes downstream", SPILL_INTRO +
      (rows ? `<dl class="facts">${rows}</dl>` : `<p class="small">No drinking-water intake is downstream of this spot on this page's streams${r.stop ? " before " + esc(r.stop) : ""}.</p>`) +
      (r.stop ? `<p class="small" style="color:#ffd9a0">The water reaches ${esc(r.stop)}; the method is for flowing rivers, so estimates stop there. A reservoir slows and dilutes a spill a great deal.</p>` : "") +
      `<p class="small" style="color:#ffd9a0">Planning estimates only, from today's modeled flows on this page; peak concentrations assume the substance mixes fully and none is lost, so they are a worst case for that timing. In a real spill call the Oregon Emergency Response System, 1-800-452-0311, and 911.</p>` +
      srcLine(`${A("https://doi.org/10.3133/wri964013", "Jobson (1996), USGS WRIR 96-4013")}: equations 7, 10, 11, 14, 15, 18, 19, segment by segment along this page's streams with its current flows and NHDPlus mean annual flow and drainage area; the same method as ${A("https://www.usgs.gov/tools/time-travel-beta-application", "USGS's Time of Travel tool")}. Jobson's velocity equation has an R² of 0.62; the fastest-likely line is his 99% envelope. He advises checking against measurements on the river where possible.`));
    const inp = $("spillkg"); if (inp) inp.value = String(kg);
  }
  $("spotmore").addEventListener("click", (e) => { if (e.target.id === "spillgo") spillRender(); });
  $("spotmore").addEventListener("keydown", (e) => { if (e.target.id === "spillkg" && e.key === "Enter") spillRender(); });
  // ---------- flow statistics at the leaf's stream from USGS StreamStats (v2.3): regional regression equations, on request ----------
  const SSV = "https://streamstats.usgs.gov";
  const SS_INTRO = `<p class="small">Low flows, flow durations and flood sizes estimated for the stream at your spot from USGS regression equations for Oregon (peaks: Cooper, 2005; low flows and durations: Risley and others, 2008). The equations are for streams without dams or large diversions.</p><button type="button" id="ssgo" class="mini">Estimate here (USGS StreamStats, about 30 seconds)</button>`;
  async function streamStats(my) {
    const L = W.state.leaf; if (!L) return;
    const i = Math.min(L.start, NIN - 1); const [u, v] = W.pointOnSeg(i, L.start < NIN ? L.startF : 0.5); const [lon, lat] = W.uvToLonLat(u, v);
    const step = (t) => { if (my === seq) put("ss", "Flow statistics at your stream (USGS StreamStats)", `<p class="small">${esc(t)}</p>`); };
    try {
      step("Outlining the land that drains to the stream at your spot (1 of 3)...");
      const d = await jget(`${SSV}/ss-delineate/v1/delineate/sshydro/OR?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`, undefined, 120000);
      step("Measuring that land: area, slope, rain, temperature, soils (2 of 3)...");
      const bc = await jget(`${SSV}/ss-hydro/v1/basin-characteristics/calculate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) }, 120000);
      const P = {}; for (const x of bc) P[x.code] = x.value;
      const geom = d.bcrequest.wsresp.featurecollection[0].find((x) => x.name === "globalwatershed").feature.features[0].geometry;
      step("Running the regression equations (3 of 3)...");
      const rr = (await jget(`${SSV}/nssservices/regions/OR/regressionregions/bylocation`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(geom) }, 120000)).filter((r) => r.percentWeight > 0);
      const codes = rr.map((r) => r.code).join(",");
      const sc = await jget(`${SSV}/nssservices/regions/OR/scenarios?regressionregions=${codes}&statisticgroups=2,4,5,16`, undefined, 120000);
      const out = [];
      for (const s of sc) for (const reg of s.regressionRegions) {
        const r = rr.find((x) => x.code === reg.code); reg.percentWeight = r ? r.percentWeight : 0;
        for (const p of reg.parameters) { p.value = P[p.code]; if (p.limits && p.value != null && (p.value < p.limits.min || p.value > p.limits.max)) out.push({ reg: reg.code, t: `${p.name} ${p.value} ${p.unitType ? p.unitType.abbr : ""} is outside the range its equation was built on (${p.limits.min} to ${p.limits.max}), so that estimate is less certain` }); }
      }
      const est = await jget(`${SSV}/nssservices/regions/OR/scenarios/estimate?regressionregions=${codes}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sc) }, 120000);
      if (my !== seq) return;
      const R_ = {}, used = new Set();
      for (const s of est) {
        const regs = s.regressionRegions.filter((r) => r.results && r.results.length);
        regs.forEach((r) => used.add(r.code));
        const reg = regs.find((r) => r.name === "Area-Averaged") || regs[0];
        for (const r of (reg && reg.results) || []) R_[r.code] = r;
      }
      const se = (r) => { const e = (r.errors || []).find((x) => /SEp|ASEp|SE/.test(x.code)); return e ? ` (standard error ${Math.round(e.value)}%)` : ""; };
      const ib = (r) => r.intervalBounds && r.intervalBounds.lower != null ? `, 90% prediction interval ${W.UN.q(r.intervalBounds.lower)} to ${W.UN.q(r.intervalBounds.upper)}` : "";
      const row = (label, code) => R_[code] && R_[code].value != null ? `<div><dt>${esc(label)}</dt><dd>${esc(W.UN.q(R_[code].value))}<span class="small">${esc(ib(R_[code]) + se(R_[code]))}</span></dd></div>` : "";
      const daPage = S.da[i] * 0.386102, daSS = P.DRNAREA;
      const rows = [row("7-day low flow, once in 2 years (7Q2)", "M7D2Y"), row("7-day low flow, once in 10 years (7Q10)", "M7D10Y"), row("Median flow (exceeded half the time)", "D50"),
        row("Median August flow", "AUGD50"), row("Flow exceeded 10% of the time", "D10"), row("Flow exceeded 95% of the time", "D95"),
        row("Flood, once in 2 years on average", "PK50AEP"), row("Flood, once in 10 years", "PK10AEP"), row("Flood, once in 100 years", "PK1AEP")].join("");
      const warn = [];
      if (!(daSS > 0)) warn.push("StreamStats could not outline a basin here; tap closer to the stream line.");
      else if (Math.abs(daSS / daPage - 1) > 0.25) warn.push(`StreamStats outlined ${daSS.toLocaleString("en-US")} sq mi, but this page's stream drains about ${Math.round(daPage * 10) / 10} sq mi, so it may have snapped to a different stream.`);
      // storage dams upstream of the spot: walk down from every dam-lake segment and see whether it reaches this stream
      const DAMS = ["Lost Creek Lake", "Emigrant Lake", "Applegate Lake", "Reeder Reservoir", "Fish Lake", "Willow Lake", "Agate Reservoir"];
      const up = new Set();
      for (let j = 0; j < S.lake.length; j++) { const n = S.lake[j] >= 0 ? D.names[S.lake[j]] : ""; if (!DAMS.includes(n) || up.has(n)) continue; for (let k = j, g = 0; k >= 0 && g < 5000; k = S.dn[k], g++) if (k === i) { up.add(n); break; } }
      if (up.size) warn.push(`${[...up].join(" and ")} ${up.size > 1 ? "are" : "is"} upstream of your spot, so these equations, made for streams without dams, do not apply here. Use the gauge statistics on the reference page instead.`);
      warn.push("If irrigation water is taken out upstream (common in summer in the Bear Creek and Little Butte valleys), real low flows are lower than these estimates.");
      put("ss", "Flow statistics at your stream (USGS StreamStats)",
        `<p class="small">For the stream at ${lat.toFixed(5)}, ${lon.toFixed(5)}: ${daSS > 0 ? `${daSS.toLocaleString("en-US")} square miles drain to it (StreamStats outline).` : ""}</p>` +
        (rows ? `<dl class="facts">${rows}</dl>` : `<p class="small">No estimates were returned for this spot.</p>`) +
        [...warn, ...[...new Set(out.filter((o) => used.has(o.reg)).map((o) => o.t))]].map((w) => `<p class="small" style="color:#ffd9a0">${esc(w)}</p>`).join("") +
        srcLine(`${A("https://streamstats.usgs.gov/ss/", "USGS StreamStats")} services, live, ${esc(when(now()))}: ss-delineate, ss-hydro and NSS regression equations for Oregon (${A("https://doi.org/10.3133/sir20055116", "Cooper, 2005")}; ${A("https://doi.org/10.3133/sir20085126", "Risley and others, 2008")}). Regional equations for unregulated streams; tested against measured statistics at the unregulated gauges on the methods page`));
    } catch (e) { if (my === seq) put("ss", "Flow statistics at your stream (USGS StreamStats)", `<p class="small">StreamStats did not answer (${esc(e.message || "network error")}). It can be slow or down; try again later.</p><button type="button" id="ssgo" class="mini">Try again</button>`); }
  }
  $("spotmore").addEventListener("click", (e) => { if (e.target.id === "ssgo") { e.target.disabled = true; streamStats(seq); } });
  W.HOOKS.drop.push((u, v, lon, lat) => {
    const my = ++seq; for (const k in sec) delete sec[k]; PAVE.hsg = null;
    put("ss", "Flow statistics at your stream (USGS StreamStats)", SS_INTRO);
    if (D.intakes && D.intakes.length) put("spill", "Spill planning: when and how strong at the intakes downstream", SPILL_INTRO);
    $("spotwrap").hidden = false; $("spotmore").innerHTML = `<p class="small">Looking up flood zone, geology, soil, land cover, drinking water, water rights, wells and the land that drains to this spot...</p>`;
    const ok = (f) => (...a) => { if (my === seq) f(...a); };
    const none = (k, title, src) => ok(() => put(k, title, `<p>This service isn't answering right now, so there is no answer for this spot.</p>${srcLine(src)}`));
    const P = `${lon.toFixed(6)},${lat.toFixed(6)}`;
    const NWSA = A(`https://forecast.weather.gov/MapClick.php?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, "National Weather Service");
    const pq = (base, extra) => `${base}/query?geometry=${P}&geometryType=esriGeometryPoint&inSR=4326&returnGeometry=false&f=json${extra}`;
    // NWS alerts at the spot
    jget(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`).then(ok((j) => {
      const fs = alertsOf(j);
      put("alerts", "Weather alerts here", fs.length ? fs.map((f) => `<p><strong>${esc(f.properties.event)}</strong>: ${esc(f.properties.headline || "")}</p>`).join("") + srcLine(`${A("https://www.weather.gov/mfr/", "National Weather Service")}, checked ${esc(when(now()))}`)
        : `<p>None right now.</p>${srcLine(`National Weather Service, checked ${esc(when(now()))}`)}`);
    })).catch(none("alerts", "Weather alerts here", NWSA));
    // landslide susceptibility class at the spot
    jget(`https://gis.dogami.oregon.gov/arcgis/rest/services/Public/SLIDO42_DetailedLSSus/MapServer/identify?geometry=${P}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=1&mapExtent=${X0},${Y0},${X1},${Y1}&imageDisplay=800,600,96&returnGeometry=false&f=json`).then(ok((j) => {
      if (!Array.isArray(j.results)) bad();
      const r = j.results.map((x) => ({ n: x.layerName, d: x.attributes["Raster.Description"] || x.attributes["Class"] || x.attributes["Pixel Value"] })).filter((x) => x.d);
      if (j.results.length && !r.length) bad();
      if (r.length) put("lsus", "Landslide susceptibility", `<p>${r.map((x) => `${esc(x.n.replace("Statewide Landslide Susceptibility Overview Map", "Statewide overview"))}: <strong>${esc(x.d)}</strong>`).join("; ")}.</p>${srcLine(`${A("https://www.oregongeology.org/slido/", "DOGAMI")}, live. Susceptibility is the chance ground could slide, not a forecast`)}`);
    })).catch(none("lsus", "Landslide susceptibility", A("https://www.oregongeology.org/slido/", "DOGAMI")));
    // wetlands within 150 m
    jget(`https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer/0/query?geometry=${P}&geometryType=esriGeometryPoint&inSR=4326&distance=150&units=esriSRUnit_Meter&outFields=ATTRIBUTE,WETLAND_TYPE,ACRES&returnGeometry=false&f=json&resultRecordCount=6`).then(ok((j) => {
      const fs = attrs(j, "ATTRIBUTE", "WETLAND_TYPE", "ACRES");
      put("wet", "Wetlands within 150 m", fs.length ? `<p>${fs.map((a) => `${esc(a.WETLAND_TYPE)} (${esc(a.ATTRIBUTE)}, ${esc((Math.round(a.ACRES * 10) / 10).toString())} acres)`).join("; ")}.</p>${srcLine(`${A("https://www.fws.gov/program/national-wetlands-inventory", "USFWS National Wetlands Inventory")}, live. Mapped from aerial photos; not a legal wetland determination`)}` : `<p>No mapped wetland within 150 m.</p>${srcLine("USFWS National Wetlands Inventory, live")}`);
    })).catch(none("wet", "Wetlands within 150 m", A("https://www.fws.gov/program/national-wetlands-inventory/wetlands-mapper", "USFWS National Wetlands Inventory")));
    // land manager
    jget(`https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer/1/query?geometry=${P}&geometryType=esriGeometryPoint&inSR=4326&outFields=ADMIN_AGENCY_CODE,ADMIN_UNIT_NAME,ADMIN_UNIT_TYPE&returnGeometry=false&f=json`).then(ok((j) => {
      // the map marks private land itself (code PVT), so no record and an unknown code are not private land
      const a = attrs(j, "ADMIN_AGENCY_CODE")[0], unk = !a || /^(UND|UNK)/i.test(a.ADMIN_AGENCY_CODE || "");
      if (a && !a.ADMIN_AGENCY_CODE) bad();
      const pvt = !unk && (/^(PVT|PRIVATE)/i.test(a.ADMIN_AGENCY_CODE) || /^PVT/i.test(a.ADMIN_UNIT_NAME || ""));
      put("land", "Land manager", `<p>${unk ? "The BLM map names no manager for this spot." : pvt ? "Private land (or not managed by a federal or state agency)." : `${esc(a.ADMIN_UNIT_NAME || a.ADMIN_AGENCY_CODE)}${a.ADMIN_UNIT_TYPE && a.ADMIN_UNIT_TYPE !== a.ADMIN_UNIT_NAME ? ` (${esc(a.ADMIN_UNIT_TYPE)})` : ""}.`}</p>${srcLine(`${A("https://www.blm.gov/services/geospatial", "BLM Surface Management Agency")}, live. Shows who manages the surface, not who owns minerals or water`)}`);
    })).catch(none("land", "Land manager", A("https://www.blm.gov/services/geospatial", "BLM Surface Management Agency")));
    // water quality samples within about 3 km (Water Quality Portal: DEQ, USGS and others)
    waterSamples(lon, lat, ok);
    // nearest boating access
    if (D.boats && D.boats.length) {
      const nb = D.boats.map((b) => ({ b, d: Math.hypot((b.lon - lon) * 82, (b.lat - lat) * 111) })).sort((x, y) => x.d - y.d).slice(0, 2);
      put("boat", "Nearest river access", `<p>${nb.map(({ b, d }) => `${b.url ? A(b.url, b.n) : esc(b.n)} on ${esc(b.w || "the river")}: ${esc(W.UN.km(d))} away${b.t ? `, ${esc(String(b.t).toLowerCase())}` : ""}${b.m ? `, ${esc(b.m)}` : ""}`).join("<br>")}</p><p class="small">Rogue basin rivers run cold and fast, especially in spring and below dams; wear a life jacket.</p>${srcLine(`${A("https://www.oregon.gov/osmb/Pages/index.aspx", "Oregon State Marine Board boating access sites")}, pulled Nov 30, 2026; straight-line distance`)}`);
    }
    // fish passage barriers downstream on the leaf's path
    if (D.barriers && state.leaf) {
      const onPath = new Map(); state.leaf.path.forEach((s, k) => { if (!onPath.has(s)) onPath.set(s, k); });
      const hits = D.barriers.filter((b) => onPath.has(b[2])).sort((a, b) => onPath.get(a[2]) - onPath.get(b[2]));
      const coho = S.fish && D.fishNames && (S.fish[state.leaf.start] & (1 << D.fishNames.indexOf("Coho")));
      put("fishpath", "Fish passage on this path", (hits.length ? `<p>${hits.length} mapped barrier${hits.length > 1 ? "s" : ""} downstream inside this watershed:</p><ul class="stations">${hits.slice(0, 6).map((b) => `<li>${esc(b[5] || b[4] || "Barrier")}${b[5] && b[4] ? ` (${esc(b[4].toLowerCase())})` : ""} on ${esc(D.names[S.n[b[2]]] || "an unnamed stream")}: <strong>${b[3] ? "blocks fish" : "partly passable"}</strong>${b[6] ? `, assessed ${esc(b[6])}` : ""}</li>`).join("")}</ul>${hits.length > 6 ? `<p class="small">${hits.length - 6} more.</p>` : ""}` : `<p>No barrier mapped as blocked or partial on this path inside the watershed.</p>`) +
        (coho ? `<p class="small">Coho here belong to the Southern Oregon/Northern California Coast population, listed as threatened under the federal Endangered Species Act (${A("https://www.fisheries.noaa.gov/west-coast/endangered-species-conservation/southern-oregon-northern-california-coast-coho-salmon", "NOAA Fisheries")}).</p>` : "") +
        srcLine(`${A("https://www.dfw.state.or.us/fish/passage/inventories.asp", "ODFW Oregon Fish Passage Barriers")}, barriers marked blocked or partial, matched to the mapped stream within about 130 m, pulled Nov 30, 2026. Culverts on small unmapped creeks are not shown`));
    }
    // climate normals at the spot
    const cl = climAt(lon, lat);
    if (cl) put("clim", "Climate normals", `<p>Precipitation ${esc(mmIn(cl.p))} a year (rain and snow water); mean temperature ${esc(degC(cl.t))}.</p>${srcLine(`${A("https://prism.oregonstate.edu/normals/", "PRISM 1991 to 2020 normals")} (PRISM Climate Group, Oregon State University), 4 km cells, pulled Nov 30, 2026`)}`);
    // DEQ water quality status of the stream at or near the spot
    jget(`https://arcgis.deq.state.or.us/arcgis/rest/services/WQ/WQ_Assessment_2018_2020/MapServer/3/query?geometry=${P}&geometryType=esriGeometryPoint&inSR=4326&distance=300&units=esriSRUnit_Meter&outFields=AU_Name,AU_Status,Category_5_parameters,Category_4A_parameters,Impaired_Uses,TMDLs,year_last_assessed&returnGeometry=false&f=json&resultRecordCount=5`).then(ok((j) => {
      const fs = attrs(j, "AU_Name", "AU_Status", "Category_5_parameters", "Category_4A_parameters");
      put("wq", "Water quality (streams within 300 m)", fs.length ? fs.slice(0, 3).map((a) => `<p><strong>${esc(a.AU_Name || "Stream")}</strong>: ${esc(a.AU_Status || "status n/a")}.${a.Category_5_parameters ? ` Impaired, no cleanup plan yet: ${esc(a.Category_5_parameters)}.` : ""}${a.Category_4A_parameters ? ` Impaired, cleanup plan (TMDL) in place: ${esc(a.Category_4A_parameters)}.` : ""}${a.Impaired_Uses ? ` Uses affected: ${esc(a.Impaired_Uses)}.` : ""}</p>`).join("") + srcLine(`${A("https://www.oregon.gov/deq/wq/Pages/epaApprovedIR.aspx", "Oregon DEQ 2018/2020 Integrated Report")}, live`)
        : `<p>No assessed stream within 300 m.</p>${srcLine("Oregon DEQ Integrated Report, live")}`);
    })).catch(none("wq", "Water quality (streams within 300 m)", A("https://www.oregon.gov/deq/wq/Pages/epaApprovedIR.aspx", "Oregon DEQ 2018/2020 Integrated Report")));
    // FEMA flood zone. No zone at the spot can mean two things, so FEMA's own list of mapped areas (layer 0) is asked then
    const FEMA = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer", FA = A(`https://msc.fema.gov/portal/search?AddressQuery=${lat.toFixed(5)}%2C${lon.toFixed(5)}`, "FEMA National Flood Hazard Layer");
    jget(pq(`${FEMA}/28`, "&outFields=FLD_ZONE,ZONE_SUBTY,SFHA_TF,STATIC_BFE,DFIRM_ID")).then(async (j) => {
      const z = attrs(j, "FLD_ZONE", "SFHA_TF")[0]; if (z && (!z.FLD_ZONE || !/^[TFU]$/.test(z.SFHA_TF))) bad();
      const mapped = z ? true : await jget(pq(`${FEMA}/0`, "&outFields=STUDY_ID")).then((k) => attrs(k, "STUDY_ID").length > 0).catch(() => null);
      ok(() => {
        const txt = !z ? (mapped ? "FEMA has a digital flood map here, but it gives no zone for this spot." : mapped === false ? "FEMA has no digital flood map for this spot, so its flood zone is unknown here." :
          "FEMA gives no flood zone for this spot. Whether FEMA has mapped it could not be checked, because that service isn't answering right now.") :
          `Zone ${esc(z.FLD_ZONE)}${z.ZONE_SUBTY ? ` (${esc(z.ZONE_SUBTY.toLowerCase())})` : ""}. ` + (z.SFHA_TF === "T" ? "<strong>In the 1% annual chance (100-year) floodplain.</strong>" : z.FLD_ZONE === "X" && z.SFHA_TF === "F" ? "Outside the 100-year floodplain." : "") + (z.STATIC_BFE > 0 ? ` Base flood elevation ${esc(W.UN.ft(z.STATIC_BFE))}.` : "");
        put("flood", "FEMA flood zone", `<p>${txt}</p>${srcLine(`${FA}${z ? `, map ${esc(z.DFIRM_ID)}` : ""}, live. The official map, not a forecast.`)}`);
      })();
    }).catch(none("flood", "FEMA flood zone", FA));
    // geology
    jget(`https://macrostrat.org/api/v2/geologic_units/map?lat=${lat.toFixed(5)}&lng=${lon.toFixed(5)}&scale=large`).then(ok((j) => {
      if (!j.success || !Array.isArray(j.success.data)) bad();
      const d = j.success.data[0]; if (j.success.data.length && !(d && d.name)) bad();
      put("geology", "Geology", d ? `<p><strong>${esc(d.name)}</strong>${d.b_int_name ? `, ${esc(d.t_int_name && d.t_int_name !== d.b_int_name ? `${d.b_int_name} to ${d.t_int_name}` : d.b_int_name)}` : ""}${d.b_age ? ` (${esc(Math.round(d.b_age * 10) / 10)} to ${esc(Math.round(d.t_age * 10) / 10)} million years)` : ""}.</p>${d.lith ? `<p class="small">${esc(d.lith)}</p>` : ""}${d.descrip ? `<p class="small">${esc(d.descrip.slice(0, 320))}${d.descrip.length > 320 ? "..." : ""}</p>` : ""}${srcLine(`${A(`https://macrostrat.org/map/loc/${lon.toFixed(4)}/${lat.toFixed(4)}`, "Macrostrat")} (CC-BY 4.0), map source ${esc(d.source_id)}, live`)}` : `<p>No mapped unit returned.</p>`);
    })).catch(none("geology", "Geology", A(`https://macrostrat.org/map/loc/${lon.toFixed(4)}/${lat.toFixed(4)}`, "Macrostrat")));
    // landslides
    jget(pq("https://gis.dogami.oregon.gov/arcgis/rest/services/Public/SLIDO_Inventory/MapServer/11", "&outFields=TYPE_MOVE,MOVE_CLASS,AGE,CONFIDENCE,NAME,DATE_MOVE,DESCRIPTION,MAP_UNIT_L,REF_ID_COD&spatialRel=esriSpatialRelIntersects")).then(ok((j) => {
      const z = attrs(j, "TYPE_MOVE", "DESCRIPTION")[0];
      const fan = z && /fan/i.test(z.DESCRIPTION || "");
      const what = !z ? "Not inside a mapped landslide deposit or debris fan. Mapping is incomplete in places." :
        fan ? `<strong>On a mapped fan</strong>${z.MAP_UNIT_L ? ` (map unit ${esc(z.MAP_UNIT_L)})` : ""}: ground built up by past debris flows and floods off the hills. Fans can carry debris flows in intense storms or after fires.` :
        `<strong>Inside a mapped landslide deposit</strong>${z.TYPE_MOVE || z.MOVE_CLASS ? `: ${esc(String(z.TYPE_MOVE || z.MOVE_CLASS).toLowerCase())}` : ""}${z.DESCRIPTION ? ` (${esc(z.DESCRIPTION)})` : ""}${z.AGE ? `, age ${esc(z.AGE)}` : ""}${z.CONFIDENCE ? `, confidence ${esc(z.CONFIDENCE)}` : ""}.`;
      put("slides", "Landslides and debris fans", `<p>${what}</p>${srcLine(`${A("https://www.oregongeology.org/slido/", "DOGAMI SLIDO")} deposits layer${z && z.REF_ID_COD ? `, mapped in ${esc(z.REF_ID_COD)}` : ""}, live`)}`);
    })).catch(none("slides", "Landslides and debris fans", A("https://www.oregongeology.org/slido/", "DOGAMI SLIDO")));
    // soil (dominant component of the map unit)
    const sql = `SELECT TOP 1 mu.muname, mu.farmlndcl, c.compname, c.comppct_r, c.hydgrp, c.drainagecl, c.slope_r FROM mapunit mu INNER JOIN component c ON c.mukey = mu.mukey INNER JOIN SDA_Get_Mukey_from_intersection_with_WktWgs84('point(${lon.toFixed(6)} ${lat.toFixed(6)})') k ON mu.mukey = k.mukey ORDER BY c.comppct_r DESC`;
    jget("https://SDMDataAccess.sc.egov.usda.gov/Tabular/post.rest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: sql, format: "JSON" }) }).then(ok((j) => {
      if (Array.isArray(j) || (!Array.isArray(j.Table) && Object.keys(j).length)) bad();          // {} is this service's answer for "no rows"
      const r = (j.Table || [])[0]; if ((j.Table || []).length && !(Array.isArray(r) && r.length >= 7 && r[0])) bad();
      if (r && r[4]) { PAVE.hsg = String(r[4]).split("/").pop().trim().charAt(0); paveRender(); }
      put("soil", "Soil", r ? `<p><strong>${esc(r[0])}</strong>. Main component ${esc(r[2])} (${esc(r[3])}%). Hydrologic soil group ${esc(r[4] || "n/a")} (A drains fastest, D slowest); ${esc((r[5] || "drainage n/a").toLowerCase())}. ${esc(r[1] || "")}.</p>${srcLine(`${A("https://websoilsurvey.nrcs.usda.gov/", "NRCS SSURGO")} via Soil Data Access, live`)}` : `<p>No soil survey data here.</p>`);
    })).catch(none("soil", "Soil", A("https://websoilsurvey.nrcs.usda.gov/", "NRCS Web Soil Survey")));
    // land cover
    const d = 0.0006;
    timeout(nlcdImage(lon - d, lat - d, lon + d, lat + d, 3, 3), WAIT).then(ok((im) => { const k = 4 * 4; const c = nlcdClass(im.data[k], im.data[k + 1], im.data[k + 2]);
      put("nlcd", "Land cover", `<p>${c ? esc(c[1]) : "Not classified"}.</p>${srcLine(`${A("https://www.mrlc.gov/data", "MRLC NLCD 2021")} (30 m cells), live`)}`); })).catch(none("nlcd", "Land cover", A("https://www.mrlc.gov/data", "MRLC NLCD 2021")));
    // drinking water source areas
    const PART = `<p class="small">Part of this service isn't answering right now, so this list may be missing some.</p>`;
    Promise.all([7, 6].map((L) => jget(pq(`https://arcgis.deq.state.or.us/arcgis/rest/services/DEQ_Services/DrinkingWaterSourceAreas/MapServer/${L}`, "&outFields=PWS_Name,Src_label,SDWIS_link")).then((j) => attrs(j, "PWS_Name")).catch(() => null))).then(ok(([sw, gw]) => {
      const fs = (sw || []).map((a) => ["surface water", a]).concat((gw || []).map((a) => ["groundwater", a])), part = !sw || !gw;
      if (part && !fs.length) bad();
      put("dw", "Drinking water", fs.length ? `<p>This spot drains to the public water supply of: ${fs.slice(0, 8).map(([t, a]) => `${a.SDWIS_link ? A(a.SDWIS_link, a.PWS_Name) : esc(a.PWS_Name)} (${esc(t)}${a.Src_label ? `, ${esc(a.Src_label)}` : ""})`).join("; ")}${fs.length > 8 ? `; and ${fs.length - 8} more` : ""}.</p>${part ? PART : ""}${srcLine(`${A("https://www.oregon.gov/deq/wq/programs/Pages/DWP-Maps.aspx", "Oregon DEQ drinking water source areas")}, live`)}`
        : `<p>Not inside a mapped public drinking water source area.</p>${srcLine("Oregon DEQ, live")}`);
    })).catch(none("dw", "Drinking water", A("https://www.oregon.gov/deq/wq/programs/Pages/DWP-Maps.aspx", "Oregon DEQ drinking water source areas")));
    // water rights within 400 m
    const rq = (L) => jget(`https://gis.wrd.state.or.us/server/rest/services/dynamic/PODs_By_Source_WGS84/MapServer/${L}/query?geometry=${P}&geometryType=esriGeometryPoint&inSR=4326&distance=400&units=esriSRUnit_Meter&outFields=use_code_description,rate_cfs,acre_feet,priority_date,source,wris_link,wr_type,pod_display_short&returnGeometry=false&f=json&resultRecordCount=50`).then((j) => attrs(j, "priority_date", "use_code_description")).catch(() => null);
    Promise.all([0, 2, 3, 4].map(rq)).then(ok((rs) => {
      const part = rs.some((r) => !r); if (part && !rs.some((r) => r && r.length)) bad();
      const all = rs.flatMap((r) => r || []).sort((a, b) => (a.priority_date || 0) - (b.priority_date || 0));
      const yr = (t) => (t === null || t === undefined ? "n/a" : new Date(t).getUTCFullYear());
      put("rights", "Water rights within 400 m", all.length ? `<p>${all.length} point${all.length > 1 ? "s" : ""} of diversion. Oldest first:</p><ul class="stations">${all.slice(0, 6).map((a) => `<li>${A(a.wris_link, "Right " + (a.pod_display_short || "").trim())}: ${esc((a.use_code_description || "").toLowerCase())}, from ${esc((a.source || "").toLowerCase())}${a.rate_cfs ? `, ${esc(W.UN.q(a.rate_cfs))}` : ""}${a.acre_feet ? `, ${esc(W.UN.afs(a.acre_feet))}` : ""}, priority ${esc(yr(a.priority_date))}</li>`).join("")}</ul>${all.length > 6 ? `<p class="small">${all.length - 6} more in the OWRD water rights system.</p>` : ""}${part ? PART : ""}${srcLine(`${A("https://apps.wrd.state.or.us/apps/wr/wrinfo/", "OWRD water rights")}, live. Older priority dates are served first in a shortage.`)}`
        : `<p>None within 400 m.</p>${srcLine("OWRD water rights, live")}`);
    })).catch(none("rights", "Water rights within 400 m", A("https://apps.wrd.state.or.us/apps/wr/wrinfo/", "OWRD water rights")));
    // groundwater sites within 2 km
    jget(`https://gis.wrd.state.or.us/server/rest/services/dynamic/Groundwater_Sites_Query_WGS84/MapServer/0/query?geometry=${P}&geometryType=esriGeometryPoint&inSR=4326&distance=2000&units=esriSRUnit_Meter&outFields=site_name,site_type,aquifer,aquifer_system,max_depth,meas_wl_blsd_count,water_level_date_max_combined,hydrograph_url,latitude_dec,longitude_dec&returnGeometry=false&f=json&resultRecordCount=60`).then(ok((j) => {
      const fs = attrs(j, "meas_wl_blsd_count", "latitude_dec", "longitude_dec").map((a) => (a.meas_wl_blsd_count === null || a.meas_wl_blsd_count >= 0 ? a : bad())).filter((a) => a.meas_wl_blsd_count > 0);
      fs.forEach((a) => (a.dist = Math.hypot((a.longitude_dec - lon) * 82, (a.latitude_dec - lat) * 111)));
      fs.sort((a, b) => a.dist - b.dist);
      put("wells", "Groundwater wells within 2 km", fs.length ? `<p>${fs.length} well${fs.length > 1 ? "s" : ""} with measured water levels. Nearest:</p><ul class="stations">${fs.slice(0, 4).map((a) => `<li>${A(a.hydrograph_url, (a.site_name || "Well").trim())}: ${esc(W.UN.km(a.dist))} away, ${esc(a.aquifer || a.aquifer_system || "aquifer n/a")}${a.max_depth ? `, ${esc(W.UN.ft(a.max_depth))} deep` : ""}, ${esc(a.meas_wl_blsd_count)} level readings, last ${a.water_level_date_max_combined ? esc(new Date(a.water_level_date_max_combined).getUTCFullYear()) : "n/a"}</li>`).join("")}</ul>${srcLine(`${A("https://apps.wrd.state.or.us/apps/gw/gw_info/gw_map/Default.aspx", "OWRD groundwater")}, live`)}`
        : `<p>No wells with measured levels within 2 km.</p>${srcLine("OWRD groundwater, live")}`);
    })).catch(none("wells", "Groundwater wells within 2 km", A("https://apps.wrd.state.or.us/apps/gw/gw_info/gw_map/Default.aspx", "OWRD groundwater")));
    basinFacts(lon, lat, ok);
  });

  // ---------- 6. the land that drains to this spot (USGS NLDI basin), with facts worked out here ----------
  const ringArea = (r) => { let a = 0; const k = Math.PI / 180, R = 6371.0088; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += (x2 - x1) * k * (2 + Math.sin(y1 * k) + Math.sin(y2 * k)); } return Math.abs(a * R * R / 2); };
  const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  async function basinFacts(lon, lat, ok) {
    put("basin", "Land that drains to this spot", `<p class="small">Asking USGS for the upstream basin...</p>`);
    try {
      const pos = await timeout(jget(`https://api.water.usgs.gov/nldi/linked-data/comid/position?coords=POINT(${lon.toFixed(6)}%20${lat.toFixed(6)})`), 20000);
      const comid = pos.features[0].properties.comid;
      // NLDI splits a catchment only at registered sites, so the whole local catchment is used
      const bj = await timeout(jget(`https://api.water.usgs.gov/nldi/linked-data/comid/${comid}/basin?simplified=true&splitCatchment=false`), 25000);
      const geom = (bj.features || []).map((f) => f.geometry).find((g) => g && /Polygon/.test(g.type)) || bj.geometry;
      const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates; const rings = polys.map((p) => p[0]);
      const area = polys.reduce((s, p) => s + ringArea(p[0]) - p.slice(1).reduce((t, h) => t + ringArea(h), 0), 0);
      const inside = (x, y) => rings.some((r) => inRing(x, y, r));
      // elevation and slope from the page's terrain grid (USGS 3DEP resampled), where the basin lies inside the map
      let n = 0, sum = 0, mn = 1e9, mx = -1e9, sl = 0, cover = 0, tot = 0;
      const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
      const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
      const G = 70, du = (bx1 - bx0) / G, dv = (by1 - by0) / G;
      for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) {
        const x = bx0 + i * du, y = by0 + j * dv; if (!inside(x, y)) continue; tot++;
        const [u, v] = W.lonlatToUV(x, y); if (u < 0 || u > 1 || v < 0 || v > 1) continue; cover++;
        const z = W.heightUV(u, v); n++; sum += z; mn = Math.min(mn, z); mx = Math.max(mx, z);
        const e = 0.002; const [u2, v2] = W.lonlatToUV(x + e, y), [u3, v3] = W.lonlatToUV(x, y + e);
        const gx = (W.heightUV(u2, v2) - z) / (e * 82000), gy = (W.heightUV(u3, v3) - z) / (e * 111000); sl += Math.hypot(gx, gy);
      }
      // stream length, gauges, reservoirs, fish and burned area inside the basin, from this page's layers
      let pS = 0, tS = 0, pN = 0;
      for (let i = 0; i <= G; i += 2) for (let j = 0; j <= G; j += 2) { const x = bx0 + i * du, y = by0 + j * dv; if (!inside(x, y)) continue; const c = climAt(x, y); if (c) { pS += c.p; tS += c.t; pN++; } }
      let km = 0; const lakes = new Set(), fish = new Set();
      for (let i = 0; i < NIN; i++) { const [a] = W.segPts(i); const [x, y] = W.uvToLonLat(W.XY[2 * a], W.XY[2 * a + 1]); if (!inside(x, y)) continue; if (S.lake[i] >= 0) lakes.add(D.names[S.lake[i]]); else km += S.len[i]; if (S.fish) D.fishNames.forEach((f, b) => { if (S.fish[i] & (1 << b)) fish.add(f); }); }
      const gs = D.gauges.filter((g) => { const [x, y] = W.uvToLonLat(g.u, g.v); return inside(x, y); });
      let burned = 0, bn = 0;
      for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) { const x = bx0 + i * (bx1 - bx0) / 40, y = by0 + j * (by1 - by0) / 40; if (!inside(x, y)) continue; bn++; const [u, v] = W.lonlatToUV(x, y); if ((D.fires || []).some((f) => f.r.some((r) => { let c = false; for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) { if ((r[a + 1] > v) !== (r[b + 1] > v) && u < (r[b] - r[a]) * (v - r[a + 1]) / (r[b + 1] - r[a + 1]) + r[a]) c = !c; } return c; }))) burned++; }
      // land cover shares from NLCD pixels over the basin
      let lc = "";
      try {
        const wpx = 160, hpx = Math.max(20, Math.round(160 * (by1 - by0) / ((bx1 - bx0) * 0.74)));
        const im = await timeout(nlcdImage(bx0, by0, bx1, by1, wpx, Math.min(hpx, 400)), 20000);
        const cnt = {}; let all = 0;
        for (let yy = 0; yy < im.height; yy++) for (let xx = 0; xx < im.width; xx++) {
          const x = bx0 + (xx + 0.5) / im.width * (bx1 - bx0), y = by1 - (yy + 0.5) / im.height * (by1 - by0); if (!inside(x, y)) continue;
          const k = 4 * (yy * im.width + xx); const c = nlcdClass(im.data[k], im.data[k + 1], im.data[k + 2]); if (!c) continue;
          const grp = c[0] >= 41 && c[0] <= 43 ? "forest" : c[0] >= 21 && c[0] <= 24 ? "developed" : c[0] === 81 || c[0] === 82 ? "farm and pasture" : c[0] === 52 || c[0] === 71 ? "shrub and grass" : "water, wetland or barren";
          cnt[grp] = (cnt[grp] || 0) + 1; all++;
        }
        if (all) lc = Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([g, c]) => `${Math.round(100 * c / all)}% ${g}`).join(", ");
      } catch (e) { /* NLCD not reached */ }
      const covered = tot ? cover / tot : 0;
      const facts = [
        ["Drainage area", W.UN.area(area)],
        n ? ["Elevation", `mean ${W.UN.m(sum / n)}, ${W.UN.m(mn)} to ${W.UN.m(mx)}${covered < 0.97 ? ` (the ${Math.round(covered * 100)}% inside this map)` : ""}`] : null,
        pN ? ["Precipitation (normal)", `${mmIn(pS / pN)} a year on average, about ${W.US ? `${Math.round(pS / pN / 1000 * area * 1e6 / 1233.48).toLocaleString("en-US")} acre-feet` : `${(pS / pN / 1000 * area).toFixed(1)} million m³`} of water (PRISM 1991 to 2020)`] : null,
        pN ? ["Mean temperature (normal)", degC(tS / pN)] : null,
        n ? ["Mean slope", `${Math.round(100 * sl / n)}% (from the map terrain, so gentler than true)`] : null,
        km ? ["Mapped streams", `${W.UN.km(km)}, ${(km / area).toFixed(2)} km per km² drainage density`] : null,
        lc ? ["Land cover", lc] : null,
        bn && D.fires ? ["Burned since 2000", `${Math.round(100 * burned / bn)}% of the basin (MTBS wildfires of 1,000 acres or more)`] : null,
        ["Reservoirs upstream", lakes.size ? [...lakes].join(", ") : "none mapped"],
        ["USGS gauges inside", gs.length ? gs.map((g) => g.id).join(", ") : "none"],
        S.fish ? ["Fish mapped upstream", fish.size ? [...fish].join(", ") : "none mapped"] : null,
      ].filter(Boolean);
      // draw the basin on the map
      state.basinLine = rings.map((r) => r.flatMap(([x, y]) => W.lonlatToUV(x, y))); W.drawTexture();          // off until the visitor shows it: engine.js draws it as a dashed line
      state.basin = { type: "Feature", properties: { source: "USGS NLDI basin (whole NHDPlus catchment)", comid, areaKm2: +area.toFixed(3), retrieved: now().toISOString() }, geometry: geom };
      ok(() => put("basin", "Land that drains to this spot", `<dl class="facts">${facts.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>
        <div class="row"><label class="check"><input type="checkbox" id="showbasin"${state.basinOn ? " checked" : ""}> Show its outline on the map (yellow dashes)</label> <button type="button" class="mini" id="dlbasin">Download basin (GeoJSON)</button></div>
        ${srcLine(`basin from ${A("https://api.water.usgs.gov/nldi/", "USGS NLDI")} (NHDPlus V2 catchment ${esc(comid)}, whole catchment), live; area worked out from its outline; elevation and slope from this page's 3DEP terrain; land cover from MRLC NLCD 2021 pixels; precipitation and temperature from PRISM 1991 to 2020 normals; streams, fish, reservoirs, gauges and burned area from this page's layers`)}`))();
      setTimeout(() => {
        const sb = $("showbasin"); if (sb) sb.addEventListener("change", () => { state.basinOn = sb.checked; W.drawTexture(); });
        const db = $("dlbasin"); if (db) db.addEventListener("click", () => saveFile(`Watershed ${D.name} basin at spot ${stamp()}.geojson`, JSON.stringify({ type: "FeatureCollection", features: [state.basin] }), "application/geo+json"));
      }, 0);
    } catch (e) { ok(() => put("basin", "Land that drains to this spot", `<p>This service isn't answering right now, so there is no answer for this spot.</p>${srcLine(A("https://api.water.usgs.gov/nldi/", "USGS NLDI"))}`))(); }
  }
  // ---------- 6b. water quality samples near the spot (Water Quality Portal) ----------
  const csvRows = (txt) => {
    const out = []; let row = [], cell = "", q = false;
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i];
      if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n") { row.push(cell); out.push(row); row = []; cell = ""; } else if (ch !== "\r") cell += ch;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    return out;
  };
  async function waterSamples(lon, lat, ok) {
    const d = 0.03;
    const chars = ["Escherichia coli", "Temperature, water", "Turbidity", "Phosphorus", "Dissolved oxygen (DO)"];
    // no date limit: recent Oregon DEQ results are often missing from the portal, so the latest date is shown instead
    const url = `https://www.waterqualitydata.us/data/Result/search?bBox=${(lon - d).toFixed(4)},${(lat - d).toFixed(4)},${(lon + d).toFixed(4)},${(lat + d).toFixed(4)}&siteType=Stream&${chars.map((c) => "characteristicName=" + encodeURIComponent(c)).join("&")}&mimeType=csv&zip=no&dataProfile=narrowResult`;
    ok(() => put("samples", "Water quality samples within about 3 km", `<p class="small">Asking the Water Quality Portal...</p>`))();
    try {
      const txt = await timeout(fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }), 30000);
      const rows = csvRows(txt); const hd = rows[0] || []; const col = (n) => { const k = hd.indexOf(n); return k < 0 ? bad() : k; };          // no samples still comes with the column names
      const cC = col("CharacteristicName"), cV = col("ResultMeasureValue"), cU = col("ResultMeasure/MeasureUnitCode"), cD = col("ActivityStartDate"), cS = col("MonitoringLocationIdentifier"), cO = col("OrganizationFormalName");
      const by = {};
      for (const r of rows.slice(1)) { const v = parseFloat(r[cV]); if (!isFinite(v)) continue; (by[r[cC]] = by[r[cC]] || []).push({ v, u: r[cU], d: r[cD], s: r[cS], o: r[cO] }); }
      const lines = Object.entries(by).map(([c, xs]) => {
        xs.sort((a, b) => (a.d < b.d ? 1 : -1)); const m = [...xs].sort((a, b) => a.v - b.v)[Math.floor(xs.length / 2)];
        const nice = c === "Escherichia coli" ? "E. coli" : c === "Temperature, water" ? "Water temperature" : c.replace(" (DO)", "");
        const ecoli = c === "Escherichia coli" ? ` <span class="small">(Oregon's recreation criteria: a 90-day geometric mean of 126 per 100 mL, and no single sample over 406, OAR 340-041-0009)</span>` : "";
        return `<li><strong>${esc(nice)}</strong>: ${xs.length} samples since ${esc(xs[xs.length - 1].d.slice(0, 4))}; latest ${esc(String(xs[0].v))} ${esc(xs[0].u)} on ${esc(xs[0].d)} (${esc(xs[0].o)}); median ${esc(String(m.v))} ${esc(m.u)}.${ecoli}</li>`;
      });
      ok(() => put("samples", "Water quality samples within about 3 km", lines.length ? `<ul class="stations">${lines.join("")}</ul>${srcLine(`${A("https://www.waterqualitydata.us/", "Water Quality Portal")} (Oregon DEQ, USGS, watershed councils and others), stream sites, all years, live. Recent Oregon DEQ results may be missing here; DEQ's own database (AWQMS) has the latest`)}`
        : `<p>No stream samples for E. coli, temperature, turbidity, phosphorus or oxygen within about 3 km.</p>${srcLine("Water Quality Portal, live")}`))();
    } catch (e) { ok(() => put("samples", "Water quality samples within about 3 km", `<p>This service isn't answering right now, so there is no answer for this spot.</p>${srcLine(A("https://www.waterqualitydata.us/", "Water Quality Portal"))}`))(); }
  }

  // ---------- 6c. map markers: fish passage barriers and boating access (from this page's data) ----------
  function markerLayer(points, draw) {
    const c = document.createElement("canvas"); c.width = texW; c.height = texH; const g = c.getContext("2d");
    points.forEach((p) => draw(g, p[0] * texW, p[1] * texH, p)); return c;
  }
  const MK = [];
  if (D.barriers && D.barriers.length) MK.push({ k: "barriers", t: "Fish passage barriers (ODFW)", draw: () => markerLayer(D.barriers, (g, x, y, b) => {
    const r = Math.max(3, texW / 400); g.lineWidth = Math.max(1.5, r / 2); g.strokeStyle = "#000"; g.fillStyle = b[3] ? "#ff4d4d" : "#ffb347";
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y + r); g.lineTo(x - r, y + r); g.closePath(); g.fill(); g.stroke(); }),
    note: `Triangles: red blocks fish, orange is partly passable. ${D.barriers.length} barriers on mapped streams. Source: ${A("https://www.dfw.state.or.us/fish/passage/inventories.asp", "ODFW Oregon Fish Passage Barriers")}, pulled Nov 30, 2026.` });
  if (D.boats && D.boats.length) MK.push({ k: "boats", t: "Boating and river access", draw: () => markerLayer(D.boats.map((b) => [b.u, b.v]), (g, x, y) => {
    const r = Math.max(4, texW / 330); g.fillStyle = "#3fa9ff"; g.strokeStyle = "#fff"; g.lineWidth = Math.max(1.5, r / 3); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); }),
    note: `Blue dots: ${D.boats.length} boating access sites. Source: ${A("https://www.oregon.gov/osmb/Pages/index.aspx", "Oregon State Marine Board")}, pulled Nov 30, 2026.` });
  if (MK.length) {
    $("overlays").insertAdjacentHTML("beforeend", MK.map((m) => `<label class="check"><input type="checkbox" data-mk="${m.k}"> ${esc(m.t)}</label>`).join(""));
    MK.forEach((m) => {
      m.obj = { img: null, on: false, alpha: 1 }; W.OVL.push(m.obj);
      document.querySelector(`[data-mk="${m.k}"]`).addEventListener("change", (e) => {
        m.obj.on = e.target.checked; if (m.obj.on && !m.obj.img) m.obj.img = m.draw(); W.drawTexture();
        $("mknote").innerHTML = MK.filter((x) => x.obj.on).map((x) => x.note).join("<br>");
      });
    });
  }

  // ---------- 6d. water rights in this watershed (OWRD, worked out at build time) ----------
  if (D.rights && $("rightsbox")) {
    const R = D.rights;
    $("rightsbox").innerHTML = `<p>${R.n.toLocaleString("en-US")} surface-water rights and uses inside the watershed line. Their maximum rates add up to ${esc(W.UN.q(R.total_cfs))} out of stream:</p>
      <ul class="stations">${R.by_use.map(([u, q, n]) => `<li>${esc(u)}: ${esc(W.UN.q(q))} (${n.toLocaleString("en-US")})</li>`).join("")}</ul>
      <p>${R.instream_n ? `${R.instream_n} instream rights protect flow in streams here; the largest is ${esc(W.UN.q(R.instream_max))}.` : "No instream water rights inside this watershed line."}</p>
      <p class="small">A sum of maximum rates, not water actually used. Rights run in their own seasons and limits, many uses return water (fish hatcheries, power, mining), and older rights are served first in a shortage. Large irrigation districts may divert water outside this line and bring it in. Source: ${A("https://apps.wrd.state.or.us/apps/wr/wrinfo/", "OWRD water rights")}, surface-water points of diversion (reservoirs, springs, streams), each right and use counted once, pulled Nov 30, 2026.</p>`;
  }

  // ---------- 6d. NOAA National Water Model for the card's reach (v2.4): NOAA's own estimate now and its forecasts ----------
  const NWMC = {};
  async function nwm(c, i) {
    const dl = $("card").querySelector("dl"); if (!dl || $("card").querySelector(".nwm")) return;
    const box = document.createElement("p"); box.className = "nwm small"; box.textContent = "Asking NOAA's National Water Model about this reach..."; dl.after(box);
    const ask = (s) => NWMC[c + s] || (NWMC[c + s] = jget(`https://api.water.noaa.gov/nwps/v1/reaches/${c}/streamflow?series=${s}`).catch(() => { delete NWMC[c + s]; return null; }));
    const [a, s, m] = await Promise.all([ask("analysis_assimilation"), ask("short_range"), ask("medium_range_blend")]);
    if (!a && !s && !m) { box.innerHTML = `<b>NOAA forecast for this reach:</b> this service isn't answering right now. ${srcLine(A("https://water.noaa.gov/about/nwm", "National Water Model"))}`; return; }
    const ser = (j, k) => { const d = j && j[k] && j[k].series && j[k].series.data; return Array.isArray(d) ? d.filter((x) => x && x.flow >= 0) : []; };
    const fut = (d) => d.filter((x) => new Date(x.validTime) >= Date.now() - 36e5);      // forecasts from the current hour on
    const A_ = ser(a, "analysisAssimilation"), S_ = fut(ser(s, "shortRange")), M_ = fut(ser(m, "mediumRangeBlend"));
    // NOAA's reach is found from the spot, so beside a big river it can be the river when the card is about a creek. When NOAA's flow now is more
    // than 5 times this page's or less than a fifth (1 cfs added to both, so trickles don't count), NOAA's line is left out
    const n0 = A_[A_.length - 1] || S_[0], q0 = W.state.Q[i] / W.state.mult;
    if (n0 && q0 >= 0) { const x = (n0.flow + 1) / (q0 + 1); if (x > 5 || x < 0.2) { box.innerHTML = ""; return; } }
    const at = (t) => when(new Date(t));
    const peak = (d) => d.reduce((x, y) => (y.flow > x.flow ? y : x), d[0]);
    const parts = [];
    if (A_.length) { const n = A_[A_.length - 1]; parts.push(`NOAA's model has ${esc(W.UN.q(n.flow))} here at ${esc(at(n.validTime))}` + (W.state.mult === 1 && W.state.Q[i] > 0 ? ` (this page: ${esc(W.UN.q(W.state.Q[i]))})` : "") + "."); }
    if (S_.length) { const p = peak(S_); parts.push(`Next 18 hours: highest ${esc(W.UN.q(p.flow))} at ${esc(at(p.validTime))}.`); }
    if (M_.length) { const p = peak(M_); parts.push(`Next 10 days: highest ${esc(W.UN.q(p.flow))} on ${esc(at(p.validTime))}.`); }
    box.innerHTML = parts.length ? `<b>NOAA forecast for this reach:</b> ${parts.join(" ")} <span>(${A(`https://water.noaa.gov/about/nwm`, "National Water Model")}, <span class="sciw">NHDPlus reach ${esc(c)}, </span>live; a national model, not a gauge reading)</span>` : "";
  }
  // ---------- 6e. stream segment ID on the card (USGS NLDI, looked up live so the page stays small) ----------
  const COMID = {};
  W.HOOKS.card.push((i, f) => {
    const show = (c) => {
      const det = $("card").querySelector("details.srcs"); if (!det || det.querySelector(".comid")) return;
      const p = document.createElement("p"); p.className = "comid";
      p.innerHTML = c ? `<b>Stream ID:</b> NHDPlus V2 COMID ${A(`https://api.water.usgs.gov/nldi/linked-data/comid/${c}`, String(c))} (USGS NLDI), for citing this reach or looking it up in other USGS data. ` +
        `<a href="${$("reflink") ? $("reflink").getAttribute("href") : ""}#comid=${c}">Reference tables for this reach</a>: water temperature, land use upstream, and the gauge statistics and intakes for the basin.` : "";
      det.appendChild(p);
      if (c && !W.state.past) nwm(c, i);
    };
    if (COMID[i] !== undefined) { show(COMID[i]); return; }
    const [u, v] = W.pointOnSeg(Math.min(i, NIN - 1), i < NIN ? f : 0.5); const [lon, lat] = W.uvToLonLat(u, v);
    jget(`https://api.water.usgs.gov/nldi/linked-data/comid/position?coords=POINT(${lon.toFixed(6)}%20${lat.toFixed(6)})`).then((j) => { COMID[i] = j.features[0].properties.comid; show(COMID[i]); }).catch(() => (COMID[i] = null));
  });
  // ---------- 6f. whole-watershed data download (GeoJSON made from this page's data) ----------
  $("dlshed").addEventListener("click", () => {
    const feats = [];
    for (let i = 0; i < NIN; i++) {
      const [a, b] = W.segPts(i); if (b - a < 2) continue;
      const coords = []; for (let k = a; k < b; k++) { const [lon, lat] = W.uvToLonLat(W.XY[2 * k], W.XY[2 * k + 1]); coords.push([+lon.toFixed(5), +lat.toFixed(5)]); }
      const G = D.gauges[S.g[i]];
      feats.push({ type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: {
        index: i, name: D.names[S.n[i]] || "", order: S.o[i], length_km: S.len[i], drainage_km2: S.da[i], reservoir: S.lake[i] >= 0 ? D.names[S.lake[i]] : "",
        downstream_index: S.dn[i] < NIN ? S.dn[i] : -1, erom_mean_cfs: D.q[i][0], erom_monthly_cfs: D.q[i].slice(1), erom_mean_speed_ft_s: D.v[i][0], erom_monthly_speed_ft_s: D.v[i].slice(1),
        scaled_by_gauge: G ? G.id : "", fish_odfw: S.fish && D.fishNames ? D.fishNames.filter((_, k) => S.fish[i] & (1 << k)) : [],
        model_now_cfs: +state.Q[i].toPrecision(4), model_now_speed_ft_s: +state.V[i].toFixed(3) } });
    }
    const gj = { type: "FeatureCollection", name: `${D.name} watershed streams`, metadata: { built: D.built, downloaded: now().toISOString(), version: VERSION,
      flow_mode: state.mode === "live" && state.liveOk ? "live" : "typical month", flow_percent: Math.round(state.mult * 100),
      source: "USGS NHDPlus V2 (HR inside Ashland and Wagner) lines and EROM flows; ODFW fish habitat; see the methods page", note: "Model estimates; see methods page for checks and limits." }, features: feats };
    saveFile(`Watershed ${D.name} streams ${stamp()}.geojson`, JSON.stringify(gj), "application/geo+json");
  });

  const stamp = () => { const d = now(); return `${d.getMonth() + 1} ${d.getDate()} ${String(d.getFullYear()).slice(2)}`; };
  function saveFile(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

  // ---------- 7. share link and printable summary ----------
  W.HOOKS.drop.push((u, v, lon, lat) => {
    if (!(state.leaf && state.leaf.trip)) try { history.replaceState(null, "", `#at=${lat.toFixed(5)},${lon.toFixed(5)}`); } catch (e) { /* file:// may refuse */ }
    $("sharerow").hidden = false;
  });
  $("copylink").addEventListener("click", async () => {
    const url = location.href; let okc = false;
    try { await navigator.clipboard.writeText(url); okc = true; } catch (e) { /* no clipboard */ }
    $("sharemsg").textContent = okc ? "Link copied. It opens this page with a leaf at the same spot." : `Copy this link: ${url}`;
  });
  $("printsum").addEventListener("click", () => {
    const L = state.leaf; const img = W.snap();
    const card = $("cardwrap").hidden ? "" : $("card").innerHTML;
    $("printout").innerHTML = `<h1>${esc(D.name)} watershed: where water from this spot goes</h1>
      <p>${esc($("spot").textContent)}${card ? "" : " " + esc(W.groundText())}</p><p>${esc($("leafstatus").textContent)}</p>
      <img src="${img}" alt="3D map with the leaf path">
      ${card ? `<section>${card}</section>` : ""}
      <section>${$("spotmore").innerHTML}</section>
      <p class="small">Printed ${esc(when(now()))}. Ben The Builder Inc watershed simulator, version ${esc(VERSION)}. Estimates only; sources are named next to each number. Link: ${esc(location.href)}</p>`;
    window.print();
  });
  // open with a leaf at #at=lat,lon
  const m = location.hash.match(/(?:^#|&)at=(-?\d+\.\d+),(-?\d+\.\d+)/);
  // 2.10.0: &q= carries the address or town: with #at= it names the spot, on its own it is searched for here (the "no match" link
  // from a smaller map, and the start page). It is only ever shown as text.
  const hq = (() => { const x = location.hash.match(/(?:^#|&)q=([^&]*)/); try { return x ? decodeURIComponent(x[1]).trim().slice(0, 120) : ""; } catch (e) { return ""; } })();
  // 2.10.0 "See the whole trip": a smaller map's link to the Rogue map carries the spot, the flow choice and slider, and where the water
  // enters a stream both maps have; from= names the map to go back to (only a key of SHEDS_NAV is used). Read once, before any drop.
  const hp = new URLSearchParams(location.hash.slice(1)), pts = (t) => (t || "").split("_").map((p) => p.split(",").map(Number)).filter((p) => p.length === 2 && p.every(isFinite));
  const flowNow = () => `&flow=${state.past ? state.past.iso : state.mode}` + (+W.MULT.value ? `&mult=${+W.MULT.value}` : "");
  if (hp.get("flow")) {
    const f = hp.get("flow"), x = Number(hp.get("mult") || 0);
    if (f === "live" || /^([1-9]|1[0-2])$/.test(f)) { if (f !== "live") { W.FLOW.value = f; W.FLOW.dispatchEvent(new Event("change")); } }
    else if (/^\d{4}-\d{2}-\d{2}$/.test(f)) { W.FLOW.value = "past"; $("pastbox").hidden = false; W.loadPast(f); }
    if (x && x >= -2 && x <= 2) { W.MULT.value = x; W.MULT.dispatchEvent(new Event("input")); }
  }
  const from = D.key === "rogue" ? (window.SHEDS_NAV || []).find((n) => n.key === hp.get("from") && n.key !== "rogue") : null;
  const trip = (() => {
    if (!from || !m) return null; const uv = (p) => W.lonlatToUV(p[1], p[0]), on = pts(hp.get("on"))[0], via = pts(hp.get("via")), rs = Number(hp.get("rs")), km = Number(hp.get("km")), sec = Number(hp.get("sec")), tot = Number(hp.get("tot")), lo = Number(hp.get("lo")), hi = Number(hp.get("hi"));
    return on && via.length && Number.isInteger(rs) && km >= 0 && sec >= 0 ? { rs, on: uv(on), via: [...via, on].map(uv), km, sec, tot, lo, hi, flow: `${hp.get("flow")} ${Math.pow(2, Number(hp.get("mult") || 0))}`, name: from.name } : null;
  })();
  // the link to the Rogue map for the leaf on this map, or "" where there is none; the way to the shared stream in at most 16 points
  W.tripLink = () => {
    const t = W.ROGUE && W.rogueTrip(), L = state.leaf; if (!t) return ""; const ll = (p) => { const q = W.uvToLonLat(p[0], p[1]); return `${q[1].toFixed(5)},${q[0].toFixed(5)}`; };
    const n = Math.min(16, t.via.length - 1), via = Array.from({ length: n }, (_, k) => ll(t.via[Math.round(k * (t.via.length - 1) / n)]));
    return `${W.ROGUE.href}#at=${ll([L.u0, L.v0])}${L.label ? `&q=${encodeURIComponent(L.label)}` : ""}${flowNow()}&from=${D.key}&rs=${t.rs}&on=${ll(t.on)}&km=${t.km.toFixed(3)}&sec=${Math.round(t.sec)}&tot=${Math.round(t.tot)}&lo=${Math.round(t.lo)}&hi=${Math.round(t.hi)}&via=${via.join("_")}`;
  };
  W.backLink = from && m ? { name: from.name, href: () => `${from.href}#at=${m[1]},${m[2]}${hq ? `&q=${encodeURIComponent(hq)}` : ""}${flowNow()}` } : null;
  if (m) setTimeout(() => { const uv = W.lonlatToUV(+m[2], +m[1]); if (hq) $("q").value = hq;
    if (uv[0] >= 0 && uv[0] <= 1 && uv[1] >= 0 && uv[1] <= 1) { W.flyTo(uv); W.dropLeaf(uv[0], uv[1], hq || "Shared spot", trip); } else $("searchmsg").textContent = `${hq || "That spot"} is outside the ${D.name} watershed.`; }, 1500);
  else if (hq) setTimeout(() => { $("q").value = hq; const f = $("searchform"); if (f.requestSubmit) f.requestSubmit(); else f.querySelector("button").click(); }, 1500);

  // ---------- 7b. climate trends panel ----------
  function renderClimate() {
    const box = $("climate"); if (!box || !CL) return;
    const sig = (p) => p < 0.05 ? "a real trend (p < 0.05)" : p < 0.1 ? "a weak trend (p < 0.1)" : "no clear trend";
    const pct = (x) => `${x > 0 ? "+" : ""}${x}% per decade`;
    const sn = CL.snow.map((s) => `<li><strong>${esc(s.name)}</strong>: April 1 snow water ${esc(pct(s.pct_per_decade))} (${esc(W.UN.inch(s.slope_per_decade, 1))} per decade), ${esc(s.years[0])} to ${esc(s.years[1])}, ${s.n} years: ${sig(s.p)}.</li>`).join("");
    const fl = CL.flow.map((f) => `<li><strong>${esc(f.name)}</strong>: ${f.annual ? `yearly mean flow ${esc(pct(f.annual.pct_per_decade))}, ${sig(f.annual.p)}` : ""}${f.august ? `; August flow ${esc(pct(f.august.pct_per_decade))}, ${sig(f.august.p)}` : ""} (${esc((f.annual || f.august).years[0])} to ${esc((f.annual || f.august).years[1])}).</li>`).join("");
    const reg = CL.flow.some((f) => ["14359000", "14361500"].includes(f.id)) ? `<p class="small">On the Rogue below Lost Creek Dam (Raygold, Grants Pass), August flows rose after the dam began storing winter water and releasing it in summer in 1977, so that trend reflects dam operation, not climate.</p>` : "";
    box.innerHTML = (sn ? `<h3 class="sub">Snowpack trends</h3><ul class="stations">${sn}</ul>` : "") + (fl ? `<h3 class="sub">Streamflow trends</h3><ul class="stations">${fl}</ul>${reg}` : "") +
      `<p class="small">Trend is the Theil-Sen slope; "real" means a Mann-Kendall test finds it unlikely to be chance (p &lt; 0.05). Snow: ${A("https://www.nrcs.usda.gov/resources/data-and-reports/snow-and-climate-monitoring-predefined-reports-and-maps", "NRCS SNOTEL")} April 1 readings. Flow: USGS monthly means, water years from 1950. Worked out ${esc(W.fmtDay(CL.made))}. Tap the map for the normal precipitation and temperature at any spot (PRISM 1991 to 2020).</p>`;
  }
  renderClimate();
  $("habnote").innerHTML = `Before swimming or letting pets into a lake or reservoir, check the ${A("https://www.oregon.gov/oha/ph/healthyenvironments/recreation/harmfulalgaeblooms/pages/blue-greenalgaeadvisories.aspx", "Oregon Health Authority's current cyanobacteria (toxic algae) advisories")}.`;
  $("units").addEventListener("change", () => { renderClimate(); gaugeBox.querySelectorAll("li").forEach((li) => (li.dataset.done = "")); decorateGauges(); });

  // ---------- 7c. text-only report (for screen readers, slow phones and copying) ----------
  $("textrep").addEventListener("click", () => {
    const L = state.leaf; if (!L) return;
    const legs = []; let last = null, dist = 0, t = W.ovSec(L);
    legs.push(`Start: ${$("spot").textContent} ${W.groundText()}`);
    if (L.ovKm > 0.05) legs.push(`Runs downhill ${W.UN.km(L.ovKm)} over land to the nearest mapped stream (about ${W.fmtT(t)}).`);
    for (let n = 0; n < L.path.length; n++) {
      const i = L.path[n]; const nm = D.names[S.n[i]] || "an unnamed stream"; const f0 = n === 0 ? L.startF : 0;
      const lake = S.lake[i] >= 0 ? D.names[S.lake[i]] : null;
      const len = S.len[i] * (1 - f0); dist += len; if (!lake) t += len * 1000 / (state.V[i] * 0.3048);
      const label = lake ? `through ${lake} (time behind the dam not counted)` : nm;
      if (label !== last) { legs.push(`${label}: from ${W.UN.km(dist - len)} along the path, about ${W.fmtT(t)} after the drop, flowing ${W.UN.q(state.Q[i])}.`); last = label; }
    }
    const tr = W.travel(L.start, L.startF); tr.ms.forEach((x) => legs.push(`Reaches ${x.label} in about ${W.fmtT(x.t + W.ovSec(L))} (range ${W.fmtT(Math.min(x.tl + W.ovSec(L) / 2, x.t + W.ovSec(L)))} to ${W.fmtT(Math.max(x.th + W.ovSec(L) * 2, x.t + W.ovSec(L)))}).`));
    $("textout").innerHTML = `<h2>Where water from this spot goes</h2><ol>${legs.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` +
      ($("spotmore").textContent.trim() ? `<h2>About this spot</h2>${$("spotmore").innerHTML}` : "") + `<p class="small">Estimates from the ${esc(D.name)} watershed page, version ${esc(VERSION)}, ${esc(when(now()))}. Sources are named with each item.</p>`;
    $("textdlg").showModal();
  });
  $("textclose").addEventListener("click", () => $("textdlg").close());

  // ---------- 7d. report a correction ----------
  const CORRECTIONS_EMAIL = "watershed@benthebuilderinc.com";       // 2.9.0: the contact address; empty = copy for pasting
  $("fixopen").addEventListener("click", () => { $("fixmsg").textContent = ""; $("fixdlg").showModal(); });
  $("fixclose").addEventListener("click", () => $("fixdlg").close());
  $("fixsend").addEventListener("click", async () => {
    const L = state.leaf;
    const body = `Correction for the ${D.name} watershed page (version ${VERSION})\nWhat is wrong: ${$("fixwhat").value}\nWhat it should be, and your source: ${$("fixsrc").value}\n` +
      (L ? `Spot: ${L.lat.toFixed(5)}, ${L.lon.toFixed(5)}\n` : "") + `Page: ${location.href}\nSent ${now().toISOString()}`;
    if (CORRECTIONS_EMAIL) {          // the note is copied too, for a visitor with no mail app (review 12 28 26)
      let copied = false; try { await navigator.clipboard.writeText(body); copied = true; } catch (e) {}
      $("fixmsg").textContent = `If your email app did not open, send ${copied ? "the note (it is copied)" : "this"} to ${CORRECTIONS_EMAIL}.` + (copied ? "" : `\n${body}`);
      location.href = `mailto:${CORRECTIONS_EMAIL}?subject=${encodeURIComponent("Watershed page correction")}&body=${encodeURIComponent(body)}`; return;
    }
    try { await navigator.clipboard.writeText(body); $("fixmsg").textContent = "Copied. Paste it into an email to Ben The Builder Inc."; }
    catch (e) { $("fixmsg").textContent = body; }
  });

  // ---------- 7e. addresses outside Jackson County: US Census geocoder (JSONP, only when the visitor presses Drop leaf) ----------
  function census(q) {
    return new Promise((ok, no) => {
      const cb = "censusCb" + Date.now(); const s = document.createElement("script"); let done = false;
      window[cb] = (j) => { done = true; delete window[cb]; s.remove(); ok(j); };
      s.onerror = () => { s.remove(); no(new Error("not reached")); };
      setTimeout(() => { if (!done) { s.remove(); no(new Error("timeout")); } }, 15000);
      s.src = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(q)}&benchmark=Public_AR_Current&format=jsonp&callback=${cb}`;
      document.head.appendChild(s);
    });
  }
  // The geocoder searches the whole country ("20 E Main St, Medford" is first Medford, Maine): unless the address names Oregon
  // or California, ask for it in Oregon (state before the ZIP), then California on pages that reach it, then as typed; take the
  // first match inside this page's map
  const geoQs = (q, south) => { if (/\b(OR|CA)\b/.test(q) || /oregon|california/i.test(q)) return [q];
    const st = (s) => /\d{5}(-\d{4})?\s*$/.test(q) ? q.replace(/,?\s*(\d{5}(-\d{4})?)\s*$/, `, ${s} $1`) : `${q}, ${s}`;
    return south ? [st("OR"), st("CA"), q] : [st("OR"), q]; };
  const geoPick = (ms) => (ms || []).find((m) => { const uv = W.lonlatToUV(m.coordinates.x, m.coordinates.y); return uv[0] >= 0 && uv[0] <= 1 && uv[1] >= 0 && uv[1] <= 1; }) || null;
  // 2.10.0: an address outside this page: offer it on the Rogue River map, at the spot the geocoder found (window.SHEDS_NAV has that map's box)
  const inRogue = (m) => { const b = W.ROGUE && W.ROGUE.box, c = m.coordinates; return !!b && c.x >= b[0] && c.x <= b[2] && c.y >= b[1] && c.y <= b[3]; };
  function outside(m) {
    const off = `${m.matchedAddress} is outside the ${D.name} watershed.`;
    if (!W.ROGUE) { $("searchmsg").textContent = `${off} These maps cover the Rogue River basin only.`; return; }
    if (!inRogue(m)) { $("searchmsg").textContent = `${off} It is not on the Rogue River map either; these maps cover the Rogue River basin only.`; return; }
    W.offerRogue(off, `at=${m.coordinates.y.toFixed(5)},${m.coordinates.x.toFixed(5)}&q=${encodeURIComponent(m.matchedAddress)}`, "Open this spot on the Rogue River map");
  }
  W.geo = { geoQs, geoPick, outside };
  $("searchform").addEventListener("submit", () => {
    const q = $("q").value.trim(); if (!/\d/.test(q) || q.length < 6) return;
    setTimeout(async () => {
      if (!/^No match/.test($("searchmsg").textContent)) return;
      $("searchmsg").textContent = "Not in Oregon address data. Asking the US Census geocoder...";
      let first = null, m = null;
      try { for (const x of geoQs(q, D.bbox[1] < 42)) { const cj = await census(x), ms = cj && cj.result && cj.result.addressMatches; if (!Array.isArray(ms)) bad(); first = (first && inRogue(first) ? first : ms.find(inRogue)) || first || ms[0]; m = geoPick(ms); if (m) break; } }
      catch (e) { $("searchmsg").textContent = "The US Census geocoder could not be reached. Tap the map instead."; return; }
      if (!m && first) { outside(first); return; }
      if (!m) { W.offerRogue("No match in Oregon address data or the US Census geocoder. Try adding the town, or tap the map.", "q=" + encodeURIComponent(q.slice(0, 120)), "Search on the Rogue River map"); return; }
      const uv = W.lonlatToUV(m.coordinates.x, m.coordinates.y);
      if (uv[0] < 0 || uv[0] > 1 || uv[1] < 0 || uv[1] > 1 || !W.insideBoundary(uv[0], uv[1])) { outside(m); return; }
      $("searchmsg").textContent = `Found by the US Census geocoder: ${m.matchedAddress}. Check that this is the address you meant.`;
      W.flyTo(uv); W.dropLeaf(uv[0], uv[1], m.matchedAddress);
    }, 50);
  });

  // ---------- 8. version, method page link ----------
  const VERSION = "2.10.1, 12 31 26";
  $("version").textContent = `Version ${VERSION}.`;
})();
