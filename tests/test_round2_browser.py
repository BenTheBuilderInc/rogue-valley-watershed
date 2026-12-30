"""Browser checks of the round 2 fixes (2.10.0), on the BUILT SITE, through Edge. Run it alone (GPU).

    python tests/test_round2_browser.py --site <built site folder> [--shots <folder>] [--only trip,words,desk,tour,home,fly]

USGS heights are answered here (1,900 ft); live gauges are blocked, so the maps use typical flow. localStorage is kept between pages of one check."""
import argparse, functools, os, re, socketserver, sys, threading
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay
from test_six_fixes_browser import FOLD, PH, DT, LEAF
SPOTS = {"bear": [(42.19692, -122.71442), (42.32654, -122.87562)], "ashland": [(42.17500, -122.71500), (42.12, -122.73)], "wagner": [(42.21, -122.79)], "applegate": [(42.2570, -123.0480)],
         "illinois": [(42.1628, -123.6477)], "littlebutte": [(42.4200, -122.6000)], "evans": [(42.5500, -123.1500)]}
SHARE = """() => { let n = 0, on = 0; for (let x = 6; x < innerWidth; x += 12) for (let y = 6; y < innerHeight; y += 12) { n++; const e = document.elementFromPoint(x, y); if (e && e.id === 'map') on++; } return on / n; }"""
TOT = "() => { const W = window.__shed, L = W.state.leaf, m = W.travel(L.start, L.startF).ms; return m[m.length - 1].t + W.ovSec(L); }"


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--site", required=True); ap.add_argument("--shots", default=None); ap.add_argument("--only", default="")
    a = ap.parse_args(); only = set(filter(None, a.only.split(","))); want = lambda g: not only or g in only
    if a.shots: os.makedirs(a.shots, exist_ok=True)
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Overlay, directory=a.site)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start(); base = f"http://127.0.0.1:{srv.server_address[1]}/"; fails, n = [], [0]

    def check(name, cond, detail=""):
        n[0] += 1; print((("ok   " if cond else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))[:420], flush=True)
        if not cond: fails.append(name)
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel="msedge", args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])

        def ctx_(size, calm=True):
            w, h, coarse = size; c = br.new_context(viewport={"width": w, "height": h}, has_touch=coarse, is_mobile=coarse, device_scale_factor=2 if coarse else 1, reduced_motion="reduce" if calm else "no-preference")
            pg = c.new_page(); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)))
            pg.route(re.compile(r"epqs\.nationalmap\.gov"), lambda r: r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body='{"value": 1900}'))
            pg.route(re.compile(r"api\.waterdata\.usgs\.gov"), lambda r: r.abort()); return c, pg

        def ready(pg): pg.wait_for_function("() => window.__shed && window.__shell && window.__shell.shell && window.__shell.follow", timeout=90000); pg.wait_for_timeout(1200)

        def leaf(pg): pg.wait_for_function("() => window.__shed.state.leaf", timeout=30000); pg.wait_for_timeout(1500)

        def go(pg, key, hash_=""): pg.goto(base + FOLD[key] + "/" + hash_, wait_until="load", timeout=120000); ready(pg)
        shot = lambda pg, name: a.shots and pg.screenshot(path=os.path.join(a.shots, name + ".png"))

        if want("trip"):
            for key, spots in SPOTS.items():
                for k, (lat, lon) in enumerate(spots):
                    size = PH if key in ("bear", "evans") else DT; tag = f"trip {key} {k + 1}"; c, pg = ctx_(size); go(pg, key, f"#at={lat},{lon}")
                    if not pg.evaluate("() => { try { return !!window.__shed.state.leaf; } catch (e) { return false; } }"): pg.wait_for_timeout(1500)
                    if not pg.evaluate("() => !!window.__shed.state.leaf"): check(f"{tag}: the spot drops a leaf", False); c.close(); continue
                    if k == 0: pg.evaluate("() => { const s = document.getElementById('units'); s.value = 'metric'; s.dispatchEvent(new Event('change')); const f = document.getElementById('flowmode'); f.value = '12'; f.dispatchEvent(new Event('change')); const m = document.getElementById('mult'); m.value = '-1'; m.dispatchEvent(new Event('input')); }")
                    pg.wait_for_timeout(700); t0 = pg.evaluate(TOT); a1 = pg.locator("#shtrip")
                    ok = a1.count() == 1 and a1.is_visible() and "Rogue River map" in a1.inner_text(); check(f"{tag}: the button says it opens the Rogue River map", ok, a1.inner_text() if ok else "")
                    if k == 0: shot(pg, f"round 2 trip link {key}")
                    if not ok: c.close(); continue
                    a1.click(); pg.wait_for_url(re.compile("rogue-river"), timeout=60000); ready(pg); leaf(pg); pg.wait_for_timeout(1500)
                    r = pg.evaluate("""() => { const W = window.__shed, L = W.state.leaf, a = window.__shell.follow.state().area, m = document.getElementById('map').getBoundingClientRect(), v = new THREE.Vector3(); let out = 0, n = 0; const pts = L.overland.concat(...W.leafLines()), far = pts[pts.length - 1];
                      for (const q of pts) { v.set((q[0] - .5) * W.D.wkm, W.heightUV(q[0], q[1]) / 1000 * W.D.vex, (q[1] - .5) * W.D.hkm).project(W.camera); const x = m.left + (v.x + 1) / 2 * m.width, y = m.top + (1 - v.y) / 2 * m.height; n++; if (x < a.l || x > a.r || y < a.t || y > a.b) out++; }
                      return { trip: !!L.trip, label: L.label, out, n, sea: L.path.every((i) => i < W.NIN), end: W.uvToLonLat(far[0], far[1]), us: W.US, mode: String(W.state.mode), mult: W.state.mult, u: W.uvToLonLat(L.u0, L.v0), hash: location.hash.slice(0, 40), lead: (document.querySelector('.lead') || {}).textContent }; }""")
                    check(f"{tag}: the Rogue map starts the leaf at the same spot, by the same way", r["trip"] and abs(r["u"][1] - lat) < 2e-4 and abs(r["u"][0] - lon) < 2e-4, r["u"])
                    check(f"{tag}: the whole path to the Pacific is in view", r["out"] == 0 and r["sea"] and r["end"][0] < -124.3, f"{r['out']} of {r['n']} points outside; ends at {r['end']}")
                    t1 = pg.evaluate(TOT); check(f"{tag}: the time to the Pacific agrees within 5%", abs(t1 / t0 - 1) < .05, f"{t0 / 86400:.2f} d there, {t1 / 86400:.2f} d here")
                    if k == 0: check(f"{tag}: flow, slider and units came along", r["mode"] == "12" and r["mult"] == 0.5 and r["us"] is False, r); shot(pg, f"round 2 trip rogue from {key}")
                    b = pg.locator("#shback"); check(f"{tag}: a visible way back", b.is_visible() and b.inner_text().startswith("Back to the"), b.inner_text())
                    b.click(); pg.wait_for_url(re.compile(FOLD[key]), timeout=60000); ready(pg); leaf(pg); q = pg.evaluate("() => { const W = window.__shed, L = W.state.leaf; return { u: W.uvToLonLat(L.u0, L.v0), mode: String(W.state.mode), mult: W.state.mult }; }")
                    check(f"{tag}: back on the smaller map with the same spot and flow", abs(q["u"][1] - lat) < 2e-4 and (k or q["mode"] == "12" and q["mult"] == .5), q); check(f"{tag}: no page errors", not pg.errs, pg.errs[:2]); c.close()
            c, pg = ctx_(PH); go(pg, "bear", "#at=42.19692,-122.71442"); leaf(pg); pg.evaluate("() => { window.__shed.D.rr = null; }"); pg.evaluate("() => window.__shed.dropLeaf(.5, .5)"); pg.wait_for_timeout(600)
            b = pg.locator("#shwholetrip"); check("trip: with no link possible, the button names where this map's path ends", b.is_visible() and b.inner_text() == "See the path to the Rogue River", b.inner_text()); c.close()
            c, pg = ctx_(DT); go(pg, "rogue", "#at=42.19692,-122.71442&from=javascript:alert(1)&rs=5&on=42.1,-122.7&km=1&sec=99&via=42.1,-122.7"); leaf(pg); check("trip: an unknown map name in a link gives no way back and a plain drop", not pg.locator("#shback").is_visible() and pg.evaluate("() => !window.__shed.state.leaf.trip")); c.close()

        if want("words"):
            for size, tag in ((PH, "phone"), (DT, "computer")):
                c, pg = ctx_(size); go(pg, "bear", "#at=42.19692,-122.71442"); leaf(pg)
                pg.evaluate("() => { const b = document.getElementById('cardmore'); if (b && b.offsetParent) b.click(); }"); pg.wait_for_timeout(300); T = "() => document.getElementById('card').innerText"
                s = pg.evaluate(T); bad = [w for w in ("Discharge", "Mean speed", "vs. normal", "USGS elevation data", "USGS 1 m", "NorWeST", "ODFW", "stream network", "Stream order", "n/a", "none mapped", "not modeled for") if w in s]
                check(f"words {tag}: Standard has plain words and no row without a value", not bad, bad); check(f"words {tag}: Standard keeps the flow and speed", "Water flowing here" in s and "Average speed of the water" in s and "Ground height at your spot: 1,900 ft" in s)
                pg.evaluate("() => window.__shell.setMode ? window.__shell.setMode('science') : document.querySelector('[data-mode-btn=science], #shdock button:nth-child(2)').click()"); pg.wait_for_timeout(700); s = pg.evaluate("() => document.getElementById('card').innerText + document.getElementById('groundline').innerText")
                miss = [w for w in ("Discharge (cfs", "Mean speed", "vs. normal", "Stream order", "NorWeST", "ODFW", "USGS 1 m elevation data") if w not in s]; check(f"words {tag}: Science keeps every term", not miss, miss); c.close()

        if want("desk"):
            for key in FOLD:
                c, pg = ctx_(DT); go(pg, key); check(f"desk {key}: Settings is closed on a first visit", pg.evaluate("() => document.getElementById('panel').hidden"))
                p = pg.evaluate("""() => { const W = window.__shed, v = new THREE.Vector3(), r = document.getElementById('map').getBoundingClientRect(); let best = null, bd = 1e9; for (let i = 0; i < W.NIN; i++) { const q = W.pointOnSeg(i, .5); if (!W.insideBoundary(q[0], q[1])) continue; v.set((q[0] - .5) * W.D.wkm, W.heightUV(q[0], q[1]) / 1000 * W.D.vex, (q[1] - .5) * W.D.hkm).project(W.camera);
                  const x = r.left + (v.x + 1) / 2 * r.width, y = r.top + (1 - v.y) / 2 * r.height, d = Math.hypot(x - innerWidth / 2, y - innerHeight * .6); if ((document.elementFromPoint(x, y) || {}).id === 'map' && d < bd) { bd = d; best = [x, y]; } } return best; }""")
                pg.mouse.click(*p); pg.wait_for_timeout(1500); sh = pg.evaluate(SHARE); check(f"desk {key}: at least 45% map after a tap", sh >= .45, f"{sh:.0%}")
                BOX = "() => { const f = (i) => { const b = document.getElementById(i).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }; return [f('cardwrap'), f('strip')]; }"
                m = pg.locator("#cardmore"); vis = m.count() == 1 and m.is_visible(); check(f"desk {key}: the rest of the card is behind one button", vis and not pg.locator("#card details.srcs").is_visible())
                x, y = pg.evaluate(BOX); check(f"desk {key}: the card and the elevation chart do not overlap", x[3] <= y[1] or x[2] <= y[0], (x, y))          # since round 5 the card is in the left panel, beside the chart
                if vis: m.click(); pg.wait_for_timeout(500); x, y = pg.evaluate(BOX); check(f"desk {key}: nor with the whole card open", (x[3] <= y[1] or x[2] <= y[0]) and pg.locator("#card details.srcs").is_visible(), (x, y))
                if key in ("bear", "rogue"): pg.evaluate("() => { const b = document.getElementById('cardmore'); b && b.click(); }"); pg.wait_for_timeout(300); shot(pg, f"round 2 computer after a tap {key}")
                c.close()
            c, pg = ctx_(DT); go(pg, "bear"); pg.evaluate("() => { const p = document.getElementById('panel'); if (p.hidden) document.getElementById('paneltoggle').click(); }"); pg.reload(); ready(pg); check("desk: a visitor who left Settings open finds it open", pg.evaluate("() => !document.getElementById('panel').hidden && localStorage.getItem('wsPanel') === '1'"))
            pg.click("#panelclose"); pg.reload(); ready(pg); check("desk: and closed after closing it", pg.evaluate("() => document.getElementById('panel').hidden")); c.close()

        if want("tour"):
            for size in ((360, 640, True), (360, 800, True)):
                for lang in ("en", "es"):
                    c, pg = ctx_(size); c.add_init_script(f"localStorage.setItem('wsLang', '{lang}')"); go(pg, "bear"); pg.evaluate("() => { const P = window.__play; P.tourOpen(0); }"); pg.wait_for_timeout(1500); worst, cut = 0, []
                    for s in range(12):
                        r = pg.evaluate("""() => { const b = document.getElementById('tourbox'); if (b.hidden) return null; const q = b.getBoundingClientRect(), dock = document.getElementById('shdock').getBoundingClientRect(); const out = [];
                          for (const i of ['tourback', 'tournext', 'tourexit']) { const e = document.getElementById(i), k = e.getBoundingClientRect(), h = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2); if (k.left < 0 || k.right > innerWidth || k.bottom > dock.top + 1 || k.top < q.top || e.scrollWidth > e.clientWidth + 1 || !(h && (h === e || e.contains(h))) || k.height < 43.5) out.push(i); }
                          return { share: q.height / innerHeight, out, side: b.scrollWidth - b.clientWidth }; }""")
                        if not r: break
                        worst = max(worst, r["share"]); cut += [f"step {s + 1}: {x}" for x in r["out"]] + ([f"step {s + 1}: sideways"] if r["side"] > 1 else [])
                        if s == 1: shot(pg, f"round 2 tour {size[0]}x{size[1]} {lang}")
                        pg.evaluate("() => document.getElementById('tournext').click()"); pg.wait_for_timeout(700)
                    check(f"tour {size[0]}x{size[1]} {lang}: Back, Next and Exit in reach on every step", s > 1 and not cut, cut[:6]); check(f"tour {size[0]}x{size[1]} {lang}: at most 42% of the screen covered", worst <= .42, f"{worst:.0%}"); c.close()

        if want("home"):
            for size, tag in (((360, 740, True), "360x740"), (PH, "375x812"), ((820, 1180, True), "820x1180"), (DT, "1440x900"), ((1920, 1080, False), "1920x1080")):
                c, pg = ctx_(size); pg.goto(base, wait_until="load"); pg.wait_for_timeout(500)
                r = pg.evaluate("""() => { const t = document.body.innerText, i = document.querySelector('img.hero'), b = i.getBoundingClientRect(), f = document.querySelector('#find button').getBoundingClientRect(), est = [...document.querySelectorAll('p')].find((p) => /Times are estimates/.test(p.textContent)), e = est && est.getBoundingClientRect(), y = (s) => t.indexOf(s);
                  return { btn: f.bottom, est: !!e, near: e ? e.top - f.bottom : 999, img: [b.width / document.documentElement.clientWidth, b.height, b.top], over: document.documentElement.scrollWidth - innerWidth, h: innerHeight, beta: t.search(/\\bBeta\\b/) / t.length, ver: y('Beta, version') / t.length, maps: y('Bear Creek') / t.length, safety: /flood or safety/i.test(t), teach: !!document.querySelector('a[href$="guides/#teach"]'), nat: i.naturalWidth / i.naturalHeight, shown: b.width / b.height }; }""")
                check(f"home {tag}: version and Beta after the maps, at the bottom", r["beta"] > .7 and r["ver"] > .7 and r["maps"] < r["beta"], (r["beta"], r["ver"])); check(f"home {tag}: 'Times are estimates' right by the button, flood and safety warning on the page", r["est"] and r["near"] < 130 and r["safety"], r["near"])
                check(f"home {tag}: a wide picture, shown whole", r["img"][0] > .98 and abs(r["nat"] / r["shown"] - 1) < .02, r["img"]); check(f"home {tag}: the address box and its button on the first screen, nothing sideways", r["btn"] < r["h"] and r["over"] <= 0, r["btn"]); check(f"home {tag}: a link for teachers", r["teach"]); shot(pg, f"round 2 home {tag}")
                if a.shots and tag in ("375x812", "1440x900"): pg.screenshot(path=os.path.join(a.shots, f"round 2 home whole page {tag}.png"), full_page=True)
                c.close()
        if want("fly"):
            from PIL import Image
            import io
            def look(pg):          # pure pink pixels, and how many pixels wide the change from pink to not pink is, on the middle rows
                im = Image.open(io.BytesIO(pg.screenshot())).convert("RGB"); w, h = im.size; px = im.load(); n = 0; edges = []
                pure = lambda c: abs(c[0] - 255) < 14 and abs(c[1] - 61) < 14 and abs(c[2] - 187) < 14
                for y in range(int(h * .15), int(h * .5), 6):
                    x = 0
                    while x < w:
                        if not pure(px[x, y]): x += 1; continue
                        a = x
                        while x < w and pure(px[x, y]): x += 1
                        n += x - a
                        if x - a > 12 and x < w - 60:
                            k = 0
                            while k < 60 and px[x + k, y][0] > 70 and px[x + k, y][0] > px[x + k, y][1] * 1.6: k += 1
                            edges.append(k)
                edges.sort(); return n, edges[len(edges) // 2] if edges else 99
            for key in ("bear", "rogue"):
                for size, tag in ((PH, "375x812"), (DT, "1440x900")):
                    c, pg = ctx_(size, calm=False); go(pg, key, "#at=42.19692,-122.71442"); leaf(pg); kids = pg.evaluate("() => window.__shed.scene.children.length")
                    pg.evaluate("() => { window.__play.start(); document.querySelectorAll('#flyshield ~ *').length; }"); pg.wait_for_timeout(1500)
                    pg.add_style_tag(content=".lbl, #flybar, #flycap { opacity: 0 !important; }")
                    SET = "(v) => { const e = document.getElementById('flyscrub'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }"
                    pg.evaluate(SET, 60); pg.wait_for_timeout(1200); n0, edge = look(pg); check(f"fly {key} {tag}: the path has a sharp edge close to the camera", n0 > 500 and edge <= (6 if size[2] else 3), f"{n0} pink pixels, edge {edge} px"); shot(pg, f"round 2 flythrough {key} {tag}")
                    z = pg.evaluate("() => { const e = document.getElementById('profile'), d = Math.min(devicePixelRatio, 2); return [e.width, Math.round(e.clientWidth * d), e.height, Math.round(e.clientHeight * d)]; }"); check(f"fly {key} {tag}: the elevation chart is redrawn at its own size (no doubled labels)", z[0] == z[1] and z[2] == z[3], z)
                    ns = []
                    for k in range(6): pg.evaluate(SET, 60 + k * .5); pg.wait_for_timeout(350); ns.append(look(pg)[0])
                    check(f"fly {key} {tag}: no flicker while the camera moves a little", all(abs(b / a_ - 1) < .2 for a_, b in zip(ns, ns[1:])) if all(ns) else False, ns)
                    # round 4: the flythrough uses the map's own drawn lines (the ribbons are gone); they lie on the drawn ground
                    g = pg.evaluate("""() => { const m = window.__shed.scene.children.find((o) => o.name === 'line-path'); if (!m || !m.visible) return null; const a = m.children[0].geometry.attributes.iA.array; let low = 1e9, high = -1e9; for (let i = 0; i < a.length; i += 3) { const d = a[i + 1] - window.__play.meshY(a[i], a[i + 2]); low = Math.min(low, d); high = Math.max(high, d); } return { low: low * 1000, high: high * 1000, n: a.length / 3 }; }""")
                    check(f"fly {key} {tag}: the path lies on the ground", bool(g) and g["n"] > 20 and g["low"] > -1 and g["high"] < 1, g)
                    pg.evaluate("() => window.__play.stop()"); pg.wait_for_timeout(300); check(f"fly {key} {tag}: gone after the flight, no page errors", bool(g) and pg.evaluate("() => window.__shed.scene.children.length") == kids and not pg.errs, pg.errs[:1]); c.close()
        br.close()
    srv.shutdown(); print(f"{n[0] - len(fails)} of {n[0]} ok"); [print("  failed:", f) for f in fails]; sys.exit(1 if fails else 0)


if __name__ == "__main__": main()
